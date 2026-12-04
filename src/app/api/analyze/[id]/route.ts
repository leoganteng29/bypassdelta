import { enforceRateLimit, failure, idSchema, success } from "@/lib/http-api";
import { AppError, toAppError } from "@/lib/errors";
import { getStore } from "@/lib/storage";
import { requestId } from "@/lib/http-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const rid = requestId();
  const rate = enforceRateLimit(request, "analyze-get", 120);
  if (!rate.allowed) {
    return failure(
      new AppError("RATE_LIMITED", "Too many retrieval requests. Try again shortly.", 429),
      rid,
      rate.headers,
    );
  }

  try {
    const params = await context.params;
    const parsed = idSchema.safeParse(params.id);
    if (!parsed.success) {
      throw new AppError("INVALID_ID", "Analysis id must be a UUID.", 422);
    }

    const store = await getStore();
    const record = await store.get(parsed.data);
    if (!record) {
      throw new AppError(
        "NOT_FOUND",
        "Analysis not found. Memory-mode results do not survive a cold start.",
        404,
        { storageDriver: store.driver },
      );
    }

    return success(
      {
        analysis: record,
        storage: {
          driver: store.driver,
          persistent: store.driver === "postgres",
        },
      },
      rid,
      rate.headers,
    );
  } catch (error) {
    return failure(toAppError(error), rid, rate.headers);
  }
}
