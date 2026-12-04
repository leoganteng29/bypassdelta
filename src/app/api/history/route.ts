import {
  assertSameOrigin,
  enforceRateLimit,
  failure,
  idSchema,
  logEvent,
  requestId,
  success,
} from "@/lib/http-api";
import { getConfig } from "@/lib/config";
import { AppError, toAppError } from "@/lib/errors";
import { getStore } from "@/lib/storage";
import type { AnalysisStatus } from "@/lib/types";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

const STATUSES: AnalysisStatus[] = [
  "running",
  "complete",
  "needs_user_action",
  "blocked",
  "expired",
  "error",
];

export async function GET(request: Request): Promise<Response> {
  const rid = requestId();
  const rate = enforceRateLimit(request, "history-get", 90);
  if (!rate.allowed) {
    return failure(
      new AppError("RATE_LIMITED", "Too many history requests. Try again shortly.", 429),
      rid,
      rate.headers,
    );
  }

  try {
    const url = new URL(request.url);
    const limitRaw = url.searchParams.get("limit") ?? "30";
    const limit = z.coerce.number().int().min(1).max(100).safeParse(limitRaw);
    if (!limit.success) {
      throw new AppError("INVALID_QUERY", "limit must be an integer between 1 and 100.", 422);
    }

    const statusRaw = url.searchParams.get("status") ?? "all";
    if (statusRaw !== "all" && !STATUSES.includes(statusRaw as AnalysisStatus)) {
      throw new AppError("INVALID_QUERY", "Unknown status filter.", 422, { allowed: STATUSES });
    }

    const query = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
    const status = statusRaw as AnalysisStatus | "all";

    const store = await getStore();
    const [list, stats, health] = await Promise.all([
      store.list({ limit: limit.data, status, query }),
      store.stats(),
      store.health(),
    ]);

    return success(
      {
        items: list.items,
        total: list.total,
        stats,
        storage: health,
        filters: { status, query, limit: limit.data },
      },
      rid,
      rate.headers,
    );
  } catch (error) {
    const appError = toAppError(error);
    if (appError.code === "INTERNAL_ERROR") {
      return failure(
        new AppError("STORAGE_ERROR", "History storage is temporarily unavailable.", 503),
        rid,
        rate.headers,
      );
    }
    return failure(appError, rid, rate.headers);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const rid = requestId();
  const rate = enforceRateLimit(request, "history-delete", 10);
  if (!rate.allowed) {
    return failure(
      new AppError("RATE_LIMITED", "Too many delete requests. Try again shortly.", 429),
      rid,
      rate.headers,
    );
  }

  try {
    assertSameOrigin(request, getConfig().appUrl);
    const url = new URL(request.url);
    const idRaw = url.searchParams.get("id");
    const store = await getStore();

    if (idRaw) {
      const parsed = idSchema.safeParse(idRaw);
      if (!parsed.success) {
        throw new AppError("INVALID_ID", "History id must be a UUID.", 422);
      }
      const deleted = await store.deleteOne(parsed.data);
      if (!deleted) throw new AppError("NOT_FOUND", "History item not found.", 404);
      logEvent("info", "history.delete.one", { rid, id: parsed.data });
      return success({ deleted: 1 }, rid, rate.headers);
    }

    const deleted = await store.deleteAll();
    logEvent("info", "history.delete.all", { rid, deleted });
    return success({ deleted }, rid, rate.headers);
  } catch (error) {
    return failure(toAppError(error), rid, rate.headers);
  }
}
