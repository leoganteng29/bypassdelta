import { enforceRateLimit, failure, requestId, success } from "@/lib/http-api";
import { getConfig, getPublicConfig } from "@/lib/config";
import { AppError } from "@/lib/errors";
import { getStore } from "@/lib/storage";
import { SERVICE_DESCRIPTION, SERVICE_NAME, SERVICE_VERSION } from "@/lib/version";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

export async function GET(request: Request): Promise<Response> {
  const rid = requestId();
  const rate = enforceRateLimit(request, "health", 180);
  if (!rate.allowed) {
    return failure(
      new AppError("RATE_LIMITED", "Too many health checks. Try again shortly.", 429),
      rid,
      rate.headers,
    );
  }

  try {
    const config = getConfig();
    const store = await getStore();
    const storage = await store.health();
    const publicConfig = getPublicConfig(config);

    const status = !storage.connected ? "degraded" : storage.persistent ? "ok" : "degraded";

    return success(
      {
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        description: SERVICE_DESCRIPTION,
        status,
        time: new Date().toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
        checks: {
          runtime: {
            status: "pass",
            detail: `Node ${process.version} · Vercel Node runtime`,
          },
          storage: {
            status: storage.connected ? (storage.persistent ? "pass" : "warn") : "fail",
            detail: storage.detail,
          },
          environment: {
            status: publicConfig.databaseConfigured ? "pass" : "warn",
            detail: publicConfig.databaseConfigured
              ? "DATABASE_URL is configured."
              : "DATABASE_URL is not set; history is non-persistent.",
          },
        },
        storage,
        config: publicConfig,
        safety: {
          bypassesAccessControls: false,
          executesJavaScript: false,
          collectsCredentials: false,
          storesCookies: false,
        },
        limits: {
          rateLimitWindowSeconds: Math.round(config.rateLimitWindowMs / 1000),
          requestTimeoutMs: config.timeoutMs,
          analysisBudgetMs: config.totalBudgetMs,
          maxRedirects: config.maxRedirects,
          maxResponseBytes: config.maxResponseBytes,
        },
      },
      rid,
      rate.headers,
    );
  } catch {
    return failure(
      new AppError("HEALTH_CHECK_FAILED", "Health check could not complete.", 503),
      rid,
      rate.headers,
    );
  }
}
