interface Bucket {
  hits: number[];
}

interface RateState {
  buckets: Map<string, Bucket>;
  lastSweep: number;
}

const globalRate = globalThis as unknown as { __deltaRate?: RateState };

function state(): RateState {
  if (!globalRate.__deltaRate) {
    globalRate.__deltaRate = { buckets: new Map(), lastSweep: Date.now() };
  }
  return globalRate.__deltaRate;
}

function sweep(current: RateState, now: number, windowMs: number): void {
  if (now - current.lastSweep < 30_000 && current.buckets.size < 2_000) return;
  for (const [key, bucket] of current.buckets) {
    if (bucket.hits.length === 0 || now - bucket.hits[bucket.hits.length - 1] > windowMs) {
      current.buckets.delete(key);
    }
  }
  current.lastSweep = now;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
  headers: Record<string, string>;
}

/**
 * Per-instance sliding window. Vercel may run several isolated instances, so
 * this is a best-effort abuse guard rather than a global quota.
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs = 60_000,
  now = Date.now(),
): RateLimitResult {
  const current = state();
  sweep(current, now, windowMs);

  const bucket = current.buckets.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((timestamp) => now - timestamp < windowMs);

  const allowed = bucket.hits.length < limit;
  if (allowed) bucket.hits.push(now);
  current.buckets.set(key, bucket);

  const oldest = bucket.hits[0] ?? now;
  const resetAt = oldest + windowMs;
  const remaining = Math.max(0, limit - bucket.hits.length);

  return {
    allowed,
    limit,
    remaining,
    resetAt,
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
    headers: {
      "X-RateLimit-Limit": String(limit),
      "X-RateLimit-Remaining": String(remaining),
      "X-RateLimit-Reset": String(Math.ceil(resetAt / 1000)),
      ...(allowed ? {} : { "Retry-After": String(Math.max(1, Math.ceil((resetAt - now) / 1000))) }),
    },
  };
}

export function resetRateLimitForTests(): void {
  globalRate.__deltaRate = undefined;
}
