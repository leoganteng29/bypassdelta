import { beforeEach, describe, expect, it } from "vitest";
import { checkRateLimit, resetRateLimitForTests } from "@/lib/rate-limit";

beforeEach(() => {
  resetRateLimitForTests();
});

describe("checkRateLimit", () => {
  it("allows requests up to the limit and blocks the next one", () => {
    const now = 1_000_000;
    for (let index = 0; index < 3; index += 1) {
      const result = checkRateLimit("client", 3, 60_000, now + index);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(2 - index);
    }

    const blocked = checkRateLimit("client", 3, 60_000, now + 3);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.headers["Retry-After"]).toBeDefined();
  });

  it("keeps independent buckets per key", () => {
    const now = 1_000_000;
    expect(checkRateLimit("a", 1, 60_000, now).allowed).toBe(true);
    expect(checkRateLimit("a", 1, 60_000, now).allowed).toBe(false);
    expect(checkRateLimit("b", 1, 60_000, now).allowed).toBe(true);
  });

  it("expires hits outside the sliding window", () => {
    const start = 1_000_000;
    expect(checkRateLimit("client", 1, 60_000, start).allowed).toBe(true);
    expect(checkRateLimit("client", 1, 60_000, start + 59_999).allowed).toBe(false);
    expect(checkRateLimit("client", 1, 60_000, start + 60_001).allowed).toBe(true);
  });

  it("returns standard rate-limit headers", () => {
    const result = checkRateLimit("client", 10, 60_000, 1_000_000);
    expect(result.headers).toMatchObject({
      "X-RateLimit-Limit": "10",
      "X-RateLimit-Remaining": "9",
    });
    expect(Number(result.headers["X-RateLimit-Reset"])).toBeGreaterThan(0);
  });
});
