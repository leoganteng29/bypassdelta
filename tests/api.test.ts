import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as analyzeGet, POST as analyzePost } from "@/app/api/analyze/route";
import { GET as detailGet } from "@/app/api/analyze/[id]/route";
import { DELETE as historyDelete, GET as historyGet } from "@/app/api/history/route";
import { GET as healthGet } from "@/app/api/health/route";
import { resetConfigForTests } from "@/lib/config";
import { resetRateLimitForTests } from "@/lib/rate-limit";
import { getStore, resetStoreForTests } from "@/lib/storage";
import { makeResult } from "./helpers";
import type { AnalysisSummary } from "@/lib/types";

function jsonRequest(url: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function summary(id = randomUUID()): AnalysisSummary & { result: null } {
  return {
    id,
    createdAt: new Date().toISOString(),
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

beforeAll(() => {
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  delete process.env.POSTGRES_PRISMA_URL;
  delete process.env.NEON_DATABASE_URL;
  process.env.STORAGE_DRIVER = "memory";
  resetConfigForTests();
});

beforeEach(() => {
  resetStoreForTests();
  resetRateLimitForTests();
});

describe("POST /api/analyze validation", () => {
  it("rejects unsupported methods on the analyze endpoint", async () => {
    const response = await analyzeGet();
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    const payload = await response.json();
    expect(payload.error.code).toBe("METHOD_NOT_ALLOWED");
  });

  it("requires JSON content type", async () => {
    const response = await analyzePost(
      new Request("http://localhost/api/analyze", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "https://auth.platorelay.com/a?d=TEST",
      }),
    );
    expect(response.status).toBe(415);
    expect((await response.json()).error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });

  it("rejects malformed JSON", async () => {
    const response = await analyzePost(
      new Request("http://localhost/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not json",
      }),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("INVALID_JSON");
  });

  it("rejects an empty body", async () => {
    const response = await analyzePost(
      new Request("http://localhost/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
      }),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("EMPTY_BODY");
  });

  it("enforces the request body size limit", async () => {
    const response = await analyzePost(
      new Request("http://localhost/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json", "content-length": "999999" },
        body: "{}",
      }),
    );
    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("validates the request schema", async () => {
    const missing = await analyzePost(jsonRequest("http://localhost/api/analyze", {}));
    expect(missing.status).toBe(422);
    const missingBody = await missing.json();
    expect(missingBody.error.code).toBe("VALIDATION_ERROR");
    expect(missingBody.error.details.issues[0].path).toBe("url");

    const wrongType = await analyzePost(
      jsonRequest("http://localhost/api/analyze", { url: 42 }),
    );
    expect(wrongType.status).toBe(422);
  });

  it("rejects hosts outside the allowlist", async () => {
    const response = await analyzePost(
      jsonRequest("http://localhost/api/analyze", { url: "https://example.com/" }),
    );
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("DOMAIN_NOT_ALLOWED");
  });

  it("blocks an allowlisted private IP with an SSRF error", async () => {
    const previous = process.env.ALLOWED_DOMAINS;
    process.env.ALLOWED_DOMAINS = "127.0.0.1";
    resetConfigForTests();
    try {
      const response = await analyzePost(
        jsonRequest("http://localhost/api/analyze", { url: "http://127.0.0.1/secret" }),
      );
      expect(response.status).toBe(403);
      expect((await response.json()).error.code).toBe("PRIVATE_ADDRESS_BLOCKED");
    } finally {
      process.env.ALLOWED_DOMAINS = previous;
      resetConfigForTests();
    }
  });

  it("rejects cross-site requests via Origin/Sec-Fetch-Site", async () => {
    const response = await analyzePost(
      jsonRequest(
        "http://localhost/api/analyze",
        { url: "https://auth.platorelay.com/a?d=TEST" },
        { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      ),
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("CROSS_ORIGIN_BLOCKED");
  });
});

describe("GET /api/analyze/[id]", () => {
  it("rejects non-UUID ids", async () => {
    const response = await detailGet(new Request("http://localhost/api/analyze/nope"), {
      params: Promise.resolve({ id: "nope" }),
    });
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("INVALID_ID");
  });

  it("returns 404 for an unknown analysis", async () => {
    const id = randomUUID();
    const response = await detailGet(new Request(`http://localhost/api/analyze/${id}`), {
      params: Promise.resolve({ id }),
    });
    expect(response.status).toBe(404);
    const payload = await response.json();
    expect(payload.error.code).toBe("NOT_FOUND");
    expect(payload.error.details.storageDriver).toBe("memory");
  });

  it("returns a stored analysis", async () => {
    const id = randomUUID();
    const store = await getStore();
    await store.create(summary(id));
    await store.complete(id, makeResult(id));

    const response = await detailGet(new Request(`http://localhost/api/analyze/${id}`), {
      params: Promise.resolve({ id }),
    });
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.data.analysis.id).toBe(id);
    expect(payload.data.analysis.result.status).toBe("complete");
    expect(payload.data.storage.driver).toBe("memory");
  });
});

describe("GET /api/history", () => {
  it("returns an empty history envelope", async () => {
    const response = await historyGet(new Request("http://localhost/api/history?limit=10"));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.data.items).toEqual([]);
    expect(payload.data.total).toBe(0);
    expect(payload.data.storage).toMatchObject({ driver: "memory", persistent: false });
    expect(JSON.stringify(payload)).not.toContain("DATABASE_URL=");
  });

  it("returns stored items and stats", async () => {
    const store = await getStore();
    const id = randomUUID();
    await store.create(summary(id));
    await store.complete(id, makeResult(id));

    const response = await historyGet(new Request("http://localhost/api/history?limit=10"));
    const payload = await response.json();
    expect(payload.data.total).toBe(1);
    expect(payload.data.items[0].id).toBe(id);
    expect(payload.data.stats.completed).toBe(1);
  });

  it("rejects invalid limit and status filters", async () => {
    const badLimit = await historyGet(new Request("http://localhost/api/history?limit=abc"));
    expect(badLimit.status).toBe(422);
    expect((await badLimit.json()).error.code).toBe("INVALID_QUERY");

    const badStatus = await historyGet(
      new Request("http://localhost/api/history?status=weird"),
    );
    expect(badStatus.status).toBe(422);
  });
});

describe("DELETE /api/history", () => {
  it("rejects an invalid id", async () => {
    const response = await historyDelete(
      new Request("http://localhost/api/history?id=nope", { method: "DELETE" }),
    );
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("INVALID_ID");
  });

  it("returns 404 for a missing id", async () => {
    const response = await historyDelete(
      new Request(`http://localhost/api/history?id=${randomUUID()}`, { method: "DELETE" }),
    );
    expect(response.status).toBe(404);
  });

  it("deletes one record", async () => {
    const id = randomUUID();
    const store = await getStore();
    await store.create(summary(id));

    const response = await historyDelete(
      new Request(`http://localhost/api/history?id=${id}`, { method: "DELETE" }),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).data.deleted).toBe(1);
    expect(await store.get(id)).toBeNull();
  });

  it("deletes all records", async () => {
    const store = await getStore();
    await store.create(summary());
    await store.create(summary());

    const response = await historyDelete(
      new Request("http://localhost/api/history", { method: "DELETE" }),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).data.deleted).toBe(2);
    expect((await store.list({ limit: 10 })).total).toBe(0);
  });

  it("blocks cross-origin deletes", async () => {
    const response = await historyDelete(
      new Request("http://localhost/api/history", {
        method: "DELETE",
        headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      }),
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("CROSS_ORIGIN_BLOCKED");
  });
});

describe("GET /api/health", () => {
  it("reports memory mode honestly without leaking secrets", async () => {
    const response = await healthGet(new Request("http://localhost/api/health"));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.ok).toBe(true);
    expect(payload.data.status).toBe("degraded");
    expect(payload.data.storage.driver).toBe("memory");
    expect(payload.data.storage.persistent).toBe(false);
    expect(payload.data.safety).toEqual({
      bypassesAccessControls: false,
      executesJavaScript: false,
      collectsCredentials: false,
      storesCookies: false,
    });
    expect(JSON.stringify(payload)).not.toContain("DATABASE_URL=");
    expect(JSON.stringify(payload)).not.toContain("postgres://");
    expect(JSON.stringify(payload)).not.toContain("postgresql://");
  });
});
