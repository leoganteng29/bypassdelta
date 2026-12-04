import { getConfig } from "./config";
import { traceFlow } from "./http-trace";
import { getStore } from "./storage";
import type { AnalysisResult, AnalysisSummary, Stage } from "./types";
import { redactUrl } from "./url";

export interface CreateJobResult {
  created: boolean;
  driver: "postgres" | "memory";
  warning: string | null;
  createdAt: string;
}

export async function createJob(id: string, url: URL): Promise<CreateJobResult> {
  const store = await getStore();
  const createdAt = new Date().toISOString();
  const summary: AnalysisSummary & { result: null } = {
    id,
    createdAt,
    finishedAt: null,
    status: "running",
    host: url.hostname,
    inputUrlRedacted: redactUrl(url),
    finalUrlRedacted: null,
    durationMs: null,
    stageCount: 0,
    redirectCount: 0,
    manualActionRequired: false,
    errorCode: null,
    result: null,
  };

  try {
    await store.create(summary);
    return { created: true, driver: store.driver, warning: null, createdAt };
  } catch {
    return {
      created: false,
      driver: store.driver,
      warning: "The run could not be persisted; the result is still returned but may not appear in history.",
      createdAt,
    };
  }
}

export async function executeJob(options: {
  id: string;
  url: URL;
  deepScan: boolean;
  createdAt: string;
  canStore: boolean;
  driver: "postgres" | "memory";
  signal?: AbortSignal;
  onProgress?: (stage: Stage) => void;
}): Promise<AnalysisResult> {
  const config = getConfig();
  const store = await getStore();

  const result = await traceFlow(options.url, {
    timeoutMs: config.timeoutMs,
    totalBudgetMs: config.totalBudgetMs,
    maxRedirects: config.maxRedirects,
    maxResponseBytes: config.maxResponseBytes,
    allowedDomains: config.allowedDomains,
    clientBundleScan: config.clientBundleScan && options.deepScan,
    clientBundleMaxBytes: config.clientBundleMaxBytes,
    signal: options.signal,
    onProgress: options.onProgress,
  });

  result.id = options.id;
  result.createdAt = options.createdAt;

  let stored = options.canStore;
  let warning: string | null = options.canStore
    ? null
    : "The run could not be persisted; the result is still returned but may not appear in history.";

  result.persistence = { driver: options.driver, stored, warning };

  if (stored) {
    try {
      await store.complete(options.id, result);
    } catch {
      stored = false;
      warning = "The completed result could not be written to storage.";
      result.persistence = { driver: options.driver, stored: false, warning };
    }
  }

  return result;
}

export async function failJob(id: string, code: string): Promise<void> {
  try {
    const store = await getStore();
    await store.fail(id, code);
  } catch {
    // A storage outage must not mask the original API error.
  }
}
