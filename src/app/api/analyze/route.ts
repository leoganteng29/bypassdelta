import {
  analyzeRequestSchema,
  assertSameOrigin,
  enforceRateLimit,
  failure,
  jsonResponse,
  logEvent,
  readJsonBody,
  requestId,
  success,
  zodIssues,
} from "@/lib/http-api";
import { createJob, executeJob, failJob } from "@/lib/analyze-service";
import { getConfig } from "@/lib/config";
import { AppError, toAppError } from "@/lib/errors";
import { assertSafeUrl } from "@/lib/ssrf";
import { normalizeInputUrl } from "@/lib/url";
import type { Stage } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function ndjsonHeaders(requestIdValue: string, rateHeaders: Record<string, string>): Record<string, string> {
  return {
    "content-type": "application/x-ndjson; charset=utf-8",
    "cache-control": "no-store, no-transform",
    "x-accel-buffering": "no",
    "X-Request-Id": requestIdValue,
    ...rateHeaders,
  };
}

export async function POST(request: Request): Promise<Response> {
  const rid = requestId();
  const rate = enforceRateLimit(request, "analyze");
  if (!rate.allowed) {
    return failure(
      new AppError(
        "RATE_LIMITED",
        `Too many analysis requests. Retry in ${rate.retryAfterSeconds} seconds.`,
        429,
      ),
      rid,
      rate.headers,
    );
  }

  let url: URL | null = null;
  let id = "";
  try {
    const config = getConfig();
    assertSameOrigin(request, config.appUrl);

    const raw = await readJsonBody(request);
    const parsed = analyzeRequestSchema.safeParse(raw);
    if (!parsed.success) {
      throw new AppError("VALIDATION_ERROR", "The request body is invalid.", 422, {
        issues: zodIssues(parsed.error),
      });
    }

    url = normalizeInputUrl(parsed.data.url);
    assertSafeUrl(url, config.allowedDomains);

    id = requestId();
    const deepScan = parsed.data.deepScan !== false;
    const job = await createJob(id, url);
    const acceptsStream = (request.headers.get("accept") ?? "").includes("application/x-ndjson");

    if (acceptsStream) {
      const encoder = new TextEncoder();
      const abort = new AbortController();
      const abortHandler = () => abort.abort();
      if (request.signal.aborted) abort.abort();
      request.signal.addEventListener("abort", abortHandler, { once: true });

      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          let closed = false;
          const send = (payload: unknown) => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
            } catch {
              closed = true;
            }
          };

          send({
            type: "start",
            id,
            createdAt: job.createdAt,
            storage: {
              driver: job.driver,
              persistent: job.driver === "postgres",
              warning: job.warning,
            },
          });

          try {
            const result = await executeJob({
              id,
              url: url as URL,
              deepScan,
              createdAt: job.createdAt,
              canStore: job.created,
              driver: job.driver,
              signal: abort.signal,
              onProgress: (stage: Stage) => send({ type: "stage", stage }),
            });
            send({ type: "complete", id, result });
            logEvent("info", "analyze.stream.complete", {
              rid,
              id,
              host: url?.hostname,
              status: result.status,
              durationMs: result.durationMs,
              stored: result.persistence.stored,
            });
          } catch (error) {
            const appError = toAppError(error);
            await failJob(id, appError.code);
            logEvent("error", "analyze.stream.failed", {
              rid,
              id,
              code: appError.code,
            });
            send({
              type: "error",
              requestId: rid,
              error: { code: appError.code, message: appError.message },
            });
          } finally {
            request.signal.removeEventListener("abort", abortHandler);
            if (!closed) {
              try {
                controller.close();
              } catch {
                // Stream already closed by the client.
              }
            }
          }
        },
        cancel() {
          abort.abort();
        },
      });

      return new Response(stream, {
        status: 200,
        headers: ndjsonHeaders(rid, rate.headers),
      });
    }

    const result = await executeJob({
      id,
      url,
      deepScan,
      createdAt: job.createdAt,
      canStore: job.created,
      driver: job.driver,
    });

    logEvent("info", "analyze.complete", {
      rid,
      id,
      host: url.hostname,
      status: result.status,
      durationMs: result.durationMs,
      stored: result.persistence.stored,
    });

    return success(
      {
        id,
        status: result.status,
        result,
        storage: {
          driver: job.driver,
          stored: result.persistence.stored,
          warning: result.persistence.warning,
        },
      },
      rid,
      rate.headers,
    );
  } catch (error) {
    const appError = toAppError(error);
    if (id) await failJob(id, appError.code);
    logEvent("warn", "analyze.rejected", {
      rid,
      id: id || undefined,
      host: url?.hostname,
      code: appError.code,
      httpStatus: appError.httpStatus,
    });
    return failure(appError, rid, rate.headers);
  }
}

export async function GET(): Promise<Response> {
  const rid = requestId();
  return jsonResponse(
    {
      ok: false,
      requestId: rid,
      error: {
        code: "METHOD_NOT_ALLOWED",
        message: "Use POST /api/analyze with a JSON body.",
      },
    },
    405,
    rid,
    { Allow: "POST" },
  );
}
