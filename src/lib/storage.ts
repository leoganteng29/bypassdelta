import { Pool } from "pg";
import { getConfig } from "./config";
import type {
  AnalysisResult,
  AnalysisStatus,
  AnalysisSummary,
  HistoryStats,
  StorageHealth,
  StoredAnalysis,
} from "./types";

const MAX_MEMORY_RECORDS = 200;
const RUNNING_STALE_MS = 150_000;

const globalStore = globalThis as unknown as {
  __deltaStore?: AnalysisStore;
  __deltaMemory?: StoredAnalysis[];
  __deltaPool?: Pool;
  __deltaSchemaReady?: Promise<void>;
};

export interface ListOptions {
  limit: number;
  status?: AnalysisStatus | "all";
  query?: string;
}

export interface AnalysisStore {
  readonly driver: "postgres" | "memory";
  init(): Promise<void>;
  health(): Promise<StorageHealth>;
  create(record: AnalysisSummary & { result: null }): Promise<void>;
  complete(id: string, result: AnalysisResult): Promise<void>;
  fail(id: string, code: string): Promise<void>;
  get(id: string): Promise<StoredAnalysis | null>;
  list(options: ListOptions): Promise<{ items: AnalysisSummary[]; total: number }>;
  stats(): Promise<HistoryStats>;
  deleteOne(id: string): Promise<boolean>;
  deleteAll(): Promise<number>;
}

function isStaleRunning(record: StoredAnalysis): boolean {
  if (record.status !== "running") return false;
  return Date.now() - new Date(record.createdAt).getTime() > RUNNING_STALE_MS;
}

function normalizeSummary(record: StoredAnalysis): AnalysisSummary {
  const { result: _result, ...summary } = record;
  if (isStaleRunning(record)) {
    return { ...summary, status: "error", errorCode: "STALE_RUNNING" };
  }
  return summary;
}

function clampLimit(limit: number): number {
  return Math.min(100, Math.max(1, Math.floor(limit)));
}

function matchesQuery(record: StoredAnalysis, query: string): boolean {
  if (!query) return true;
  const needle = query.toLowerCase();
  return (
    record.inputUrlRedacted.toLowerCase().includes(needle) ||
    record.host.toLowerCase().includes(needle) ||
    (record.finalUrlRedacted ?? "").toLowerCase().includes(needle)
  );
}

function computeStats(records: StoredAnalysis[]): HistoryStats {
  const since = Date.now() - 24 * 60 * 60 * 1000;
  const stale = records.filter((record) => isStaleRunning(record));
  const active = records.filter((record) => !isStaleRunning(record));
  return {
    total: records.length,
    completed: active.filter((record) => record.status === "complete").length,
    needsUserAction: active.filter((record) => record.status === "needs_user_action").length,
    blocked: active.filter((record) => record.status === "blocked").length,
    expired: active.filter((record) => record.status === "expired").length,
    // A stale "running" row is reported as an error by normalizeSummary, so it
    // must be counted as failed here too instead of silently disappearing.
    failed: active.filter((record) => record.status === "error").length + stale.length,
    running: active.filter((record) => record.status === "running").length,
    last24h: records.filter((record) => new Date(record.createdAt).getTime() >= since).length,
  };
}

class MemoryStore implements AnalysisStore {
  readonly driver = "memory" as const;
  private fallbackDetail: string;

  constructor(fallbackDetail = "Memory mode: history is limited to a warm Function instance.") {
    this.fallbackDetail = fallbackDetail;
  }

  private get records(): StoredAnalysis[] {
    if (!globalStore.__deltaMemory) globalStore.__deltaMemory = [];
    return globalStore.__deltaMemory;
  }

  async init(): Promise<void> {
    // Nothing to initialise.
  }

  async health(): Promise<StorageHealth> {
    return {
      driver: "memory",
      persistent: false,
      connected: true,
      detail: this.fallbackDetail,
    };
  }

  async create(record: AnalysisSummary & { result: null }): Promise<void> {
    this.records.unshift({ ...record });
    if (this.records.length > MAX_MEMORY_RECORDS) {
      this.records.length = MAX_MEMORY_RECORDS;
    }
  }

  async complete(id: string, result: AnalysisResult): Promise<void> {
    const record = this.records.find((item) => item.id === id);
    if (!record) return;
    record.status = result.status;
    record.finishedAt = result.finishedAt;
    record.finalUrlRedacted = result.finalUrlRedacted;
    record.durationMs = result.durationMs;
    record.stageCount = result.stats.stageCount;
    record.redirectCount = result.stats.redirectCount;
    record.manualActionRequired = result.manualAction.required;
    record.errorCode = result.errors[0]?.code ?? null;
    record.result = result;
  }

  async fail(id: string, code: string): Promise<void> {
    const record = this.records.find((item) => item.id === id);
    if (!record) return;
    record.status = "error";
    record.finishedAt = new Date().toISOString();
    record.errorCode = code;
  }

  async get(id: string): Promise<StoredAnalysis | null> {
    const record = this.records.find((item) => item.id === id);
    if (!record) return null;
    return structuredClone(record);
  }

  async list(options: ListOptions): Promise<{ items: AnalysisSummary[]; total: number }> {
    const limit = clampLimit(options.limit);
    const filtered = this.records.filter((record) => {
      const status = options.status && options.status !== "all" ? options.status : null;
      return (
        (!status || normalizeSummary(record).status === status) &&
        matchesQuery(record, options.query ?? "")
      );
    });
    return {
      items: filtered.slice(0, limit).map(normalizeSummary),
      total: filtered.length,
    };
  }

  async stats(): Promise<HistoryStats> {
    return computeStats(this.records);
  }

  async deleteOne(id: string): Promise<boolean> {
    const index = this.records.findIndex((item) => item.id === id);
    if (index === -1) return false;
    this.records.splice(index, 1);
    return true;
  }

  async deleteAll(): Promise<number> {
    const count = this.records.length;
    this.records.length = 0;
    return count;
  }
}

interface AnalysisRow {
  id: string;
  created_at: Date | string;
  finished_at: Date | string | null;
  status: string;
  host: string;
  input_url: string;
  final_url: string | null;
  duration_ms: number | null;
  stage_count: number;
  redirect_count: number;
  manual_action: boolean;
  error_code: string | null;
  result: AnalysisResult | string | null;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function rowToStored(row: AnalysisRow): StoredAnalysis {
  let result: AnalysisResult | null = null;
  if (row.result) {
    result = typeof row.result === "string" ? (JSON.parse(row.result) as AnalysisResult) : row.result;
  }
  return {
    id: row.id,
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    finishedAt: toIso(row.finished_at),
    status: row.status as StoredAnalysis["status"],
    host: row.host,
    inputUrlRedacted: row.input_url,
    finalUrlRedacted: row.final_url,
    durationMs: row.duration_ms,
    stageCount: row.stage_count,
    redirectCount: row.redirect_count,
    manualActionRequired: row.manual_action,
    errorCode: row.error_code,
    result,
  };
}

class PostgresStore implements AnalysisStore {
  readonly driver = "postgres" as const;
  private pool: Pool;
  private connectionString: string;

  constructor(connectionString: string) {
    this.connectionString = connectionString;
    this.pool = this.getPool();
  }

  private getPool(): Pool {
    if (!globalStore.__deltaPool) {
      const needsSsl =
        !/localhost|127\.0\.0\.1/i.test(this.connectionString) &&
        !/sslmode=/i.test(this.connectionString);
      globalStore.__deltaPool = new Pool({
        connectionString: this.connectionString,
        max: 3,
        idleTimeoutMillis: 10_000,
        connectionTimeoutMillis: 5_000,
        query_timeout: 5_000,
        ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
      });
      globalStore.__deltaPool.on("error", () => {
        // Idle-client errors are surfaced by the next query; avoid crashing the function.
      });
    }
    return globalStore.__deltaPool;
  }

  async init(): Promise<void> {
    if (!globalStore.__deltaSchemaReady) {
      globalStore.__deltaSchemaReady = this.ensureSchema().catch((error: unknown) => {
        globalStore.__deltaSchemaReady = undefined;
        throw error;
      });
    }
    await globalStore.__deltaSchemaReady;
  }

  private async ensureSchema(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS delta_analyses (
        id uuid PRIMARY KEY,
        created_at timestamptz NOT NULL DEFAULT now(),
        finished_at timestamptz,
        status text NOT NULL,
        host text NOT NULL,
        input_url text NOT NULL,
        final_url text,
        duration_ms integer,
        stage_count integer NOT NULL DEFAULT 0,
        redirect_count integer NOT NULL DEFAULT 0,
        manual_action boolean NOT NULL DEFAULT false,
        error_code text,
        result jsonb
      )
    `);
    await this.pool.query(
      `CREATE INDEX IF NOT EXISTS delta_analyses_created_at_idx ON delta_analyses (created_at DESC)`,
    );
    await this.pool.query(
      `CREATE INDEX IF NOT EXISTS delta_analyses_status_idx ON delta_analyses (status)`,
    );
  }

  async health(): Promise<StorageHealth> {
    try {
      await this.pool.query("SELECT 1");
      return {
        driver: "postgres",
        persistent: true,
        connected: true,
        detail: "Postgres is reachable.",
      };
    } catch {
      return {
        driver: "postgres",
        persistent: true,
        connected: false,
        detail: "Postgres is configured but not reachable.",
      };
    }
  }

  async create(record: AnalysisSummary & { result: null }): Promise<void> {
    await this.pool.query(
      `INSERT INTO delta_analyses
        (id, created_at, status, host, input_url)
       VALUES ($1, $2, $3, $4, $5)`,
      [record.id, record.createdAt, record.status, record.host, record.inputUrlRedacted],
    );
  }

  async complete(id: string, result: AnalysisResult): Promise<void> {
    await this.pool.query(
      `UPDATE delta_analyses SET
        finished_at = $2,
        status = $3,
        final_url = $4,
        duration_ms = $5,
        stage_count = $6,
        redirect_count = $7,
        manual_action = $8,
        error_code = $9,
        result = $10::jsonb
       WHERE id = $1`,
      [
        id,
        result.finishedAt,
        result.status,
        result.finalUrlRedacted,
        result.durationMs,
        result.stats.stageCount,
        result.stats.redirectCount,
        result.manualAction.required,
        result.errors[0]?.code ?? null,
        JSON.stringify(result),
      ],
    );
  }

  async fail(id: string, code: string): Promise<void> {
    await this.pool.query(
      `UPDATE delta_analyses SET finished_at = now(), status = 'error', error_code = $2 WHERE id = $1`,
      [id, code],
    );
  }

  async get(id: string): Promise<StoredAnalysis | null> {
    const { rows } = await this.pool.query<AnalysisRow>(
      `SELECT id, created_at, finished_at, status, host, input_url, final_url, duration_ms,
              stage_count, redirect_count, manual_action, error_code, result
       FROM delta_analyses WHERE id = $1`,
      [id],
    );
    return rows[0] ? rowToStored(rows[0]) : null;
  }

  async list(options: ListOptions): Promise<{ items: AnalysisSummary[]; total: number }> {
    const limit = clampLimit(options.limit);
    const params: unknown[] = [];
    const clauses: string[] = [];

    if (options.status && options.status !== "all") {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    if (options.query) {
      params.push(`%${options.query.replace(/[%_\\]/g, "\\$&")}%`);
      clauses.push(
        `(input_url ILIKE $${params.length} OR host ILIKE $${params.length} OR final_url ILIKE $${params.length})`,
      );
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const countResult = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM delta_analyses ${where}`,
      params,
    );

    params.push(limit);
    const { rows } = await this.pool.query<AnalysisRow>(
      `SELECT id, created_at, finished_at, status, host, input_url, final_url, duration_ms,
              stage_count, redirect_count, manual_action, error_code, result
       FROM delta_analyses ${where}
       ORDER BY created_at DESC
       LIMIT $${params.length}`,
      params,
    );

    return {
      items: rows.map(rowToStored).map(normalizeSummary),
      total: Number.parseInt(countResult.rows[0]?.count ?? "0", 10),
    };
  }

  async stats(): Promise<HistoryStats> {
    const { rows } = await this.pool.query<{
      total: string;
      completed: string;
      needs_user_action: string;
      blocked: string;
      expired: string;
      failed: string;
      running: string;
      last24h: string;
    }>(`
      SELECT
        COUNT(*)::text AS total,
        COUNT(*) FILTER (WHERE status = 'complete')::text AS completed,
        COUNT(*) FILTER (WHERE status = 'needs_user_action')::text AS needs_user_action,
        COUNT(*) FILTER (WHERE status = 'blocked')::text AS blocked,
        COUNT(*) FILTER (WHERE status = 'expired')::text AS expired,
        COUNT(*) FILTER (WHERE status = 'error')::text AS failed,
        COUNT(*) FILTER (
          WHERE status = 'running' AND created_at > now() - interval '150 seconds'
        )::text AS running,
        COUNT(*) FILTER (WHERE created_at > now() - interval '24 hours')::text AS last24h
      FROM delta_analyses
    `);
    const row = rows[0];
    return {
      total: Number.parseInt(row?.total ?? "0", 10),
      completed: Number.parseInt(row?.completed ?? "0", 10),
      needsUserAction: Number.parseInt(row?.needs_user_action ?? "0", 10),
      blocked: Number.parseInt(row?.blocked ?? "0", 10),
      expired: Number.parseInt(row?.expired ?? "0", 10),
      failed: Number.parseInt(row?.failed ?? "0", 10),
      running: Number.parseInt(row?.running ?? "0", 10),
      last24h: Number.parseInt(row?.last24h ?? "0", 10),
    };
  }

  async deleteOne(id: string): Promise<boolean> {
    const result = await this.pool.query(`DELETE FROM delta_analyses WHERE id = $1`, [id]);
    return (result.rowCount ?? 0) > 0;
  }

  async deleteAll(): Promise<number> {
    const result = await this.pool.query(`DELETE FROM delta_analyses`);
    return result.rowCount ?? 0;
  }
}

export async function getStore(): Promise<AnalysisStore> {
  if (globalStore.__deltaStore) return globalStore.__deltaStore;

  const config = getConfig();
  const wantsPostgres =
    config.storageDriver === "postgres" ||
    (config.storageDriver === "auto" && Boolean(config.databaseUrl));

  if (!wantsPostgres) {
    globalStore.__deltaStore = new MemoryStore(
      config.storageDriver === "postgres"
        ? "STORAGE_DRIVER=postgres but DATABASE_URL is not configured; using memory."
        : "Memory mode: history is limited to a warm Function instance and is not durable.",
    );
    return globalStore.__deltaStore;
  }

  if (!config.databaseUrl) {
    globalStore.__deltaStore = new MemoryStore(
      "STORAGE_DRIVER=postgres but DATABASE_URL is not configured; using memory.",
    );
    return globalStore.__deltaStore;
  }

  const postgres = new PostgresStore(config.databaseUrl);
  try {
    await postgres.init();
    globalStore.__deltaStore = postgres;
  } catch {
    globalStore.__deltaStore = new MemoryStore(
      "Postgres initialization failed; history is temporarily stored in memory.",
    );
  }
  return globalStore.__deltaStore;
}

export function resetStoreForTests(): void {
  globalStore.__deltaStore = undefined;
  globalStore.__deltaMemory = [];
  globalStore.__deltaSchemaReady = undefined;
  globalStore.__deltaPool = undefined;
}
