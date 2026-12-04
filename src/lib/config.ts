import type { PublicConfig } from "./types";

export const DEFAULT_ALLOWED_DOMAINS = [
  "auth.platorelay.com",
  "platorelay.com",
  "*.platorelay.com",
] as const;

export interface ServerConfig {
  appUrl: string | null;
  nodeEnv: string;
  allowedDomains: string[];
  timeoutMs: number;
  totalBudgetMs: number;
  maxRedirects: number;
  maxResponseBytes: number;
  maxRequestBodyBytes: number;
  maxRequestsPerMinute: number;
  clientBundleScan: boolean;
  clientBundleMaxBytes: number;
  databaseUrl: string | null;
  storageDriver: "auto" | "postgres" | "memory";
  rateLimitWindowMs: number;
}

function readInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function readBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw == null || raw === "") return fallback;
  return ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
}

export function parseAllowedDomains(raw: string | undefined): string[] {
  const source = raw?.trim() ? raw : DEFAULT_ALLOWED_DOMAINS.join(",");
  const entries = source
    .split(",")
    .map((value) => value.trim().toLowerCase().replace(/\.$/, ""))
    .filter(Boolean)
    .filter((value) => {
      if (value === "*") return true;
      const host = value.startsWith("*.") ? value.slice(2) : value;
      return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(host);
    });
  return entries.length > 0 ? Array.from(new Set(entries)) : [...DEFAULT_ALLOWED_DOMAINS];
}

function readStorageDriver(raw: string | undefined): "auto" | "postgres" | "memory" {
  const value = (raw ?? "auto").trim().toLowerCase();
  if (value === "postgres" || value === "memory") return value;
  return "auto";
}

function readDatabaseUrl(env: NodeJS.ProcessEnv): string | null {
  const value =
    env.DATABASE_URL ||
    env.POSTGRES_URL ||
    env.POSTGRES_PRISMA_URL ||
    env.NEON_DATABASE_URL ||
    "";
  return value.trim() || null;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const appUrlRaw = (env.APP_URL ?? "").trim().replace(/\/+$/, "");
  let appUrl: string | null = null;
  if (appUrlRaw) {
    try {
      const parsed = new URL(appUrlRaw);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        appUrl = parsed.origin;
      }
    } catch {
      appUrl = null;
    }
  }

  return {
    appUrl,
    nodeEnv: env.NODE_ENV ?? "development",
    allowedDomains: parseAllowedDomains(env.ALLOWED_DOMAINS),
    timeoutMs: readInt(env.REQUEST_TIMEOUT, 12_000, 1_000, 30_000),
    totalBudgetMs: readInt(env.ANALYSIS_TIME_BUDGET, 35_000, 5_000, 55_000),
    maxRedirects: readInt(env.MAX_REDIRECTS, 10, 0, 20),
    maxResponseBytes: readInt(env.MAX_RESPONSE_BYTES, 524_288, 16_384, 4_194_304),
    maxRequestBodyBytes: readInt(env.MAX_REQUEST_BODY_BYTES, 8_192, 1_024, 1_048_576),
    maxRequestsPerMinute: readInt(env.MAX_REQUESTS_PER_MINUTE, 20, 1, 600),
    clientBundleScan: readBool(env.CLIENT_BUNDLE_SCAN, true),
    clientBundleMaxBytes: readInt(env.CLIENT_BUNDLE_MAX_BYTES, 196_608, 16_384, 1_048_576),
    databaseUrl: readDatabaseUrl(env),
    storageDriver: readStorageDriver(env.STORAGE_DRIVER),
    rateLimitWindowMs: readInt(env.RATE_LIMIT_WINDOW_MS, 60_000, 10_000, 3_600_000),
  };
}

let cached: ServerConfig | null = null;

export function getConfig(): ServerConfig {
  if (!cached) cached = readConfig(process.env);
  return cached;
}

/** Test helper: drop the memoized config after mutating process.env. */
export function resetConfigForTests(): void {
  cached = null;
}

export function getPublicConfig(config: ServerConfig = getConfig()): PublicConfig {
  return {
    appUrl: config.appUrl,
    nodeEnv: config.nodeEnv,
    runtime: "nodejs",
    region: process.env.VERCEL_REGION ?? null,
    commit: process.env.VERCEL_GIT_COMMIT_SHA
      ? process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7)
      : null,
    allowedDomains: config.allowedDomains,
    timeoutMs: config.timeoutMs,
    totalBudgetMs: config.totalBudgetMs,
    maxRedirects: config.maxRedirects,
    maxResponseBytes: config.maxResponseBytes,
    maxRequestsPerMinute: config.maxRequestsPerMinute,
    clientBundleScan: config.clientBundleScan,
    storageDriver: config.storageDriver,
    databaseConfigured: Boolean(config.databaseUrl),
    environment: {
      appUrl: Boolean(config.appUrl),
      database: Boolean(config.databaseUrl),
      allowedDomains: Boolean(process.env.ALLOWED_DOMAINS?.trim()),
    },
  };
}

/**
 * Exact host match, or a `*.example.com` entry which also covers the apex.
 * A literal `*` enables any public host (SSRF checks still apply).
 */
export function isDomainAllowed(hostname: string, allowedDomains: string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  for (const entry of allowedDomains) {
    if (entry === "*") return true;
    if (entry.startsWith("*.")) {
      const apex = entry.slice(2);
      if (host === apex || host.endsWith(`.${apex}`)) return true;
      continue;
    }
    if (host === entry) return true;
  }
  return false;
}
