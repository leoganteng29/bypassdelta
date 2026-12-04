import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { resetStoreForTests, getStore } from "@/lib/storage";
import { makeResult } from "./helpers";
import type { AnalysisSummary } from "@/lib/types";

function summary(id: string, createdAt = new Date().toISOString()): AnalysisSummary & {
  result: null;
} {
  return {
    id,
    createdAt,
    finishedAt: null,
    status: "running",
    host: "auth.platorelay.com",
    inputUrlRedacted: "https://auth.platorelay.com/a?d=REDACTED_6",
    finalUrlRedacted: null,
    durationMs: null,
    stageCount: 0,
    redirectCount: 0,
    manualActionRequired: false,
    errorCode: null,
    result: null,
  };
}

beforeEach(() => {
  resetStoreForTests();
});

describe("memory storage fallback", () => {
  it("selects memory mode when Postgres is not configured", async () => {
    const store = await getStore();
    expect(store.driver).toBe("memory");
    const health = await store.health();
    expect(health).toMatchObject({ driver: "memory", persistent: false, connected: true });
    expect(health.detail).toMatch(/not durable|limited to a warm/i);
  });

  it("creates, completes, and retrieves a record", async () => {
    const store = await getStore();
    const id = randomUUID();
    await store.create(summary(id));
    const running = await store.get(id);
    expect(running?.status).toBe("running");
    expect(running?.result).toBeNull();

    const result = makeResult(id);
    await store.complete(id, result);
    const stored = await store.get(id);
    expect(stored?.status).toBe("complete");
    expect(stored?.finalUrlRedacted).toBe(result.finalUrlRedacted);
    expect(stored?.stageCount).toBe(1);
    expect(stored?.result?.status).toBe("complete");
  });

  it("lists newest first, filters by status, and searches redacted values", async () => {
    const store = await getStore();
    const first = randomUUID();
    const second = randomUUID();
    await store.create(summary(first, "2026-01-01T00:00:00.000Z"));
    await store.create(summary(second, "2026-01-02T00:00:00.000Z"));
    await store.complete(second, makeResult(second));

    const all = await store.list({ limit: 10 });
    expect(all.total).toBe(2);
    expect(all.items[0]?.id).toBe(second);

    const completed = await store.list({ limit: 10, status: "complete" });
    expect(completed.items.map((item) => item.id)).toEqual([second]);

    const searched = await store.list({ limit: 10, query: "platorelay" });
    expect(searched.total).toBe(2);

    const missing = await store.list({ limit: 10, query: "no-such-host" });
    expect(missing.total).toBe(0);
  });

  it("aggregates stats including a 24h window", async () => {
    const store = await getStore();
    const recent = randomUUID();
    const old = randomUUID();
    await store.create(summary(recent));
    await store.create(summary(old, "2024-01-01T00:00:00.000Z"));
    await store.complete(recent, makeResult(recent));

    const stats = await store.stats();
    expect(stats.total).toBe(2);
    expect(stats.completed).toBe(1);
    expect(stats.last24h).toBe(1);
  });

  it("marks stale running rows as errors without counting them as active", async () => {
    const store = await getStore();
    const stale = randomUUID();
    await store.create(summary(stale, "2024-01-01T00:00:00.000Z"));
    const listed = await store.list({ limit: 10 });
    expect(listed.items[0]).toMatchObject({ status: "error", errorCode: "STALE_RUNNING" });
    const stats = await store.stats();
    expect(stats.running).toBe(0);
    expect(stats.failed).toBe(1);
  });

  it("fails a record without dropping it", async () => {
    const store = await getStore();
    const id = randomUUID();
    await store.create(summary(id));
    await store.fail(id, "TIMEOUT");
    const stored = await store.get(id);
    expect(stored?.status).toBe("error");
    expect(stored?.errorCode).toBe("TIMEOUT");
    expect(stored?.finishedAt).not.toBeNull();
  });

  it("deletes one record and all records", async () => {
    const store = await getStore();
    const a = randomUUID();
    const b = randomUUID();
    await store.create(summary(a));
    await store.create(summary(b));
    expect(await store.deleteOne(a)).toBe(true);
    expect(await store.deleteOne(a)).toBe(false);
    expect((await store.list({ limit: 10 })).total).toBe(1);
    expect(await store.deleteAll()).toBe(1);
    expect((await store.list({ limit: 10 })).total).toBe(0);
  });

  it("caps memory history at 200 records", async () => {
    const store = await getStore();
    for (let index = 0; index < 205; index += 1) {
      await store.create(summary(randomUUID(), new Date(Date.now() + index).toISOString()));
    }
    const listed = await store.list({ limit: 100 });
    expect(listed.items).toHaveLength(100);
    expect(listed.total).toBe(200);
    const health = await store.health();
    expect(health.persistent).toBe(false);
  });
});
