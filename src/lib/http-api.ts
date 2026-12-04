import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getConfig } from "./config";
import { AppError } from "./errors";
import { checkRateLimit } from "./rate-limit";

export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0, must-revalidate",
  "X-Content-Type-Options": "nosniff",
} as const;

export function requestId(): string {
  return randomUUID();
}

export function jsonResponse(
  body: unknown,
  status: number,
  requestIdValue: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...NO_STORE_HEADERS,
      "X-Request-Id": requestIdValue,
      ...extraHeaders,
    },
  });
}

export function success<T>(data: T, requestIdValue: string, extraHeaders: Record<string, string> = {}): Response {
  return jsonResponse({ ok: true, requestId: requestIdValue, data }, 200, requestIdValue, extraHeaders);
}

export function failure(
  error: AppError,
  requestIdValue: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return jsonResponse(
    {
      ok: false,
      requestId: requestIdValue,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    },
    error.httpStatus,
    requestIdValue,
    extraHeaders,
  );
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return (
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("cf-connecting-ip")?.trim() ||
    "unknown"
  );
}

export function enforceRateLimit(
  request: Request,
  scope: string,
  limit?: number,
): { allowed: boolean; headers: Record<string, string>; retryAfterSeconds: number } {
  const config = getConfig();
  const ip = getClientIp(request);
  const result = checkRateLimit(
    `${scope}:${ip}`,
    limit ?? config.maxRequestsPerMinute,
    config.rateLimitWindowMs,
  );
  return {
    allowed: result.allowed,
    headers: result.headers,
    retryAfterSeconds: result.retryAfterSeconds,
  };
}

export function assertSameOrigin(request: Request, appUrl: string | null): void {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && !["same-origin", "same-site", "none"].includes(fetchSite)) {
    throw new AppError("CROSS_ORIGIN_BLOCKED", "Cross-site requests are not allowed.", 403);
  }

  const origin = request.headers.get("origin");
  if (!origin) return;

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AppError("CROSS_ORIGIN_BLOCKED", "Invalid Origin header.", 403);
  }

  const requestHost = request.headers.get("host");
  const configuredHost = appUrl ? new URL(appUrl).host : null;
  if (originHost !== requestHost && originHost !== configuredHost) {
    throw new AppError("CROSS_ORIGIN_BLOCKED", "Cross-origin requests are not allowed.", 403);
  }
}

async function readTextCapped(request: Request, maxBytes: number): Promise<string> {
  const lengthHeader = request.headers.get("content-length");
  if (lengthHeader) {
    const length = Number.parseInt(lengthHeader, 10);
    if (Number.isFinite(length) && length > maxBytes) {
      throw new AppError("PAYLOAD_TOO_LARGE", `Request body exceeds ${maxBytes} bytes.`, 413);
    }
  }

  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new AppError("PAYLOAD_TOO_LARGE", `Request body exceeds ${maxBytes} bytes.`, 413);
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

export async function readJsonBody(request: Request, maxBytes?: number): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new AppError(
      "UNSUPPORTED_MEDIA_TYPE",
      "Content-Type must be application/json.",
      415,
    );
  }

  const text = await readTextCapped(request, maxBytes ?? getConfig().maxRequestBodyBytes);
  if (!text.trim()) {
    throw new AppError("EMPTY_BODY", "Request body is required.", 400);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }
}

export const analyzeRequestSchema = z
  .object({
    url: z
      .string({ error: "url must be a string" })
      .min(1, "url is required")
      .max(4096, "url must be 4096 characters or fewer"),
    deepScan: z.boolean().optional(),
  })
  .strict();

export const idSchema = z.string().uuid();

export function zodIssues(error: z.ZodError): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "(root)",
    message: issue.message,
  }));
}

type LogLevel = "info" | "warn" | "error";

export function logEvent(level: LogLevel, event: string, meta: Record<string, unknown> = {}): void {
  const entry = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...meta,
  });
  if (level === "error") console.error(entry);
  else if (level === "warn") console.warn(entry);
  else console.log(entry);
}

export function sanitizeFilename(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}
