import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { traceFlow, type TraceOptions } from "@/lib/http-trace";

let server: Server;
let base: string;

function html(body: string, title = "Fixture"): string {
  return `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
}

beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const route = url.pathname;

    const send = (
      status: number,
      contentType: string,
      body: string | Buffer,
      headers: Record<string, string> = {},
    ) => {
      response.writeHead(status, { "content-type": contentType, ...headers });
      response.end(body);
    };

    if (route === "/ok") return send(200, "text/html", html("<p>Flow complete</p>", "Reward"));
    if (route === "/redirect") return send(302, "text/html", "", { location: "/ok" });
    if (route === "/loop") return send(302, "text/html", "", { location: "/loop" });
    if (route === "/captcha")
      return send(
        200,
        "text/html",
        html('<div class="h-captcha" data-sitekey="x"></div>', "Verify"),
      );
    if (route === "/login")
      return send(
        200,
        "text/html",
        html('<form><input type="password" name="password"></form>', "Sign in"),
      );
    if (route === "/expired")
      return send(200, "text/html", html("<p>This link has expired.</p>", "Expired"));
    if (route === "/gone") return send(410, "text/html", html("<p>Gone.</p>"));
    if (route === "/forbidden") return send(403, "text/plain", "Forbidden");
    if (route === "/rate-limited") return send(429, "text/plain", "Too many requests");
    if (route === "/server-error") return send(500, "text/plain", "boom");
    if (route === "/meta")
      return send(
        200,
        "text/html",
        html('<meta http-equiv="refresh" content="0; url=/ok">'),
      );
    if (route === "/script-redirect")
      return send(
        200,
        "text/html",
        html('<script>window.location.href = "/ok";</script>'),
      );
    if (route === "/external-redirect")
      return send(302, "text/html", "", { location: "https://example.com/elsewhere" });
    if (route === "/spa")
      return send(
        200,
        "text/html",
        `<!doctype html><html><head><title>Platoboost</title>
          <script type="module" crossorigin src="/assets/app.js"></script>
          </head><body><div id="root"></div></body></html>`,
      );
    if (route === "/assets/app.js")
      return send(
        200,
        "application/javascript",
        `
          const api = "https://api.example.com/v1/verify?token=SUPERSECRETVALUE";
          const local = "/api/session";
          console.log("public bundle");
        `,
      );
    if (route === "/large")
      return send(200, "text/html", html(`<p>${"A".repeat(50_000)}</p>`));
    if (route === "/binary")
      return send(200, "application/octet-stream", Buffer.from([0, 1, 2, 3, 4]));
    if (route === "/never") {
      // Intentionally never responds; the trace timeout must abort it.
      return;
    }
    if (route.startsWith("/chain/")) {
      const step = Number.parseInt(route.split("/")[2] ?? "0", 10);
      return send(302, "text/html", "", { location: `/chain/${step + 1}` });
    }
    return send(404, "text/html", html("<p>Not found</p>"));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("fixture server failed to bind");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const baseOptions: TraceOptions = {
  timeoutMs: 1_200,
  totalBudgetMs: 8_000,
  maxRedirects: 5,
  maxResponseBytes: 64 * 1024,
  allowedDomains: ["127.0.0.1"],
  clientBundleScan: true,
  clientBundleMaxBytes: 64 * 1024,
  allowPrivate: true,
};

function trace(path: string, overrides: Partial<TraceOptions> = {}) {
  return traceFlow(new URL(`${base}${path}`), { ...baseOptions, ...overrides });
}

describe("http-trace integration", () => {
  it("completes on a terminal 200 HTML response", async () => {
    const result = await trace("/ok");
    expect(result.status).toBe("complete");
    expect(result.statusReason).toBe("TERMINAL_HTTP_RESPONSE");
    expect(result.finalUrlKnown).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.stats.requestCount).toBe(1);
    expect(result.stats.stageCount).toBeGreaterThanOrEqual(2);
    expect(result.finalUrlRedacted).toContain("/ok");
  });

  it("follows a relative HTTP redirect manually", async () => {
    const result = await trace("/redirect");
    expect(result.status).toBe("complete");
    expect(result.redirects).toHaveLength(1);
    expect(result.redirects[0]).toMatchObject({ statusCode: 302, evidence: "http" });
    expect(result.redirects[0]?.to).toContain("/ok");
    expect(result.finalUrlRedacted).toContain("/ok");
  });

  it("detects a redirect loop", async () => {
    const result = await trace("/loop");
    expect(result.status).toBe("error");
    expect(result.errors[0]?.code).toBe("REDIRECT_LOOP");
    expect(result.finalUrlKnown).toBe(false);
  });

  it("stops at the configured redirect limit", async () => {
    const result = await trace("/chain/0", { maxRedirects: 2 });
    expect(result.status).toBe("error");
    expect(result.errors[0]?.code).toBe("MAX_REDIRECTS");
    expect(result.redirects).toHaveLength(2);
  });

  it("stops at a CAPTCHA instead of bypassing it", async () => {
    const result = await trace("/captcha");
    expect(result.status).toBe("needs_user_action");
    expect(result.errors[0]?.code).toBe("HUMAN_VERIFICATION_REQUIRED");
    expect(result.manualAction.required).toBe(true);
    expect(result.manualAction.instructions.join(" ")).toMatch(/yourself/i);
    expect(result.finalUrlKnown).toBe(false);
  });

  it("stops at a login form", async () => {
    const result = await trace("/login");
    expect(result.status).toBe("needs_user_action");
    expect(result.errors[0]?.code).toBe("LOGIN_REQUIRED");
    expect(result.manualAction.code).toBe("LOGIN_REQUIRED");
  });

  it("reports explicit expired-link evidence", async () => {
    const result = await trace("/expired");
    expect(result.status).toBe("expired");
    expect(result.errors[0]?.code).toBe("LINK_EXPIRED");
    expect(result.finalUrlKnown).toBe(false);
  });

  it("treats HTTP 410 as expired", async () => {
    const result = await trace("/gone");
    expect(result.status).toBe("expired");
    expect(result.errors[0]?.code).toBe("LINK_EXPIRED");
  });

  it("blocks a 403 response", async () => {
    const result = await trace("/forbidden");
    expect(result.status).toBe("blocked");
    expect(result.errors[0]?.code).toBe("ACCESS_BLOCKED");
  });

  it("blocks a 429 response and marks it retryable", async () => {
    const result = await trace("/rate-limited");
    expect(result.status).toBe("blocked");
    expect(result.errors[0]).toMatchObject({ code: "RATE_LIMITED", retryable: true });
  });

  it("returns an error for an unmapped 5xx response", async () => {
    const result = await trace("/server-error");
    expect(result.status).toBe("error");
    expect(result.errors[0]?.code).toBe("HTTP_500");
    expect(result.errors[0]?.retryable).toBe(true);
  });

  it("follows a server-rendered meta refresh", async () => {
    const result = await trace("/meta");
    expect(result.status).toBe("complete");
    expect(result.redirects[0]?.evidence).toBe("meta_refresh");
    expect(result.finalUrlRedacted).toContain("/ok");
  });

  it("follows a literal inline-script redirect as redacted evidence", async () => {
    const result = await trace("/script-redirect");
    expect(result.status).toBe("complete");
    expect(result.redirects[0]?.evidence).toBe("inline_script");
  });

  it("reports a client-side SPA shell as needs_user_action", async () => {
    const result = await trace("/spa");
    expect(result.status).toBe("needs_user_action");
    expect(result.statusReason).toBe("CLIENT_SIDE_APPLICATION");
    expect(result.clientApp.detected).toBe(true);
    expect(result.clientApp.bundlesScanned).toBe(1);
    expect(result.clientApp.endpoints.some((endpoint) => endpoint.includes("/api/session"))).toBe(
      true,
    );
    expect(JSON.stringify(result)).not.toContain("SUPERSECRETVALUE");
    expect(result.finalUrlKnown).toBe(false);
  });

  it("blocks an off-allowlist redirect and does not claim a proven destination", async () => {
    const result = await trace("/external-redirect");
    expect(result.status).toBe("blocked");
    expect(result.errors[0]?.code).toBe("DOMAIN_NOT_ALLOWED");
    expect(result.finalUrlKnown).toBe(false);
  });

  it("blocks loopback targets before any request when private mode is off", async () => {
    const result = await traceFlow(new URL("http://127.0.0.1/ok"), {
      ...baseOptions,
      allowPrivate: false,
    });
    expect(result.status).toBe("blocked");
    expect(result.errors[0]?.code).toBe("PRIVATE_ADDRESS_BLOCKED");
    expect(result.stats.requestCount).toBe(0);
  });

  it("aborts a hanging upstream with TIMEOUT", async () => {
    const started = Date.now();
    const result = await trace("/never", { timeoutMs: 1_000, totalBudgetMs: 4_000 });
    expect(result.status).toBe("error");
    expect(result.errors[0]?.code).toBe("TIMEOUT");
    expect(Date.now() - started).toBeLessThan(4_500);
  });

  it("truncates oversized bodies and says so", async () => {
    const result = await trace("/large", { maxResponseBytes: 1_024 });
    expect(result.status).toBe("complete");
    expect(result.stats.truncatedResponses).toBe(1);
  });

  it("does not try to parse binary content as HTML", async () => {
    const result = await trace("/binary");
    expect(result.status).toBe("complete");
    expect(result.stages.some((stage) => stage.title)).toBe(false);
  });

  it("streams monotonic progress stages through onProgress", async () => {
    const indexes: number[] = [];
    const result = await trace("/redirect", {
      onProgress: (stage) => indexes.push(stage.index),
    });
    expect(result.status).toBe("complete");
    expect(indexes.length).toBe(result.stages.length);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });

  it("records URL inspection without exposing the token", async () => {
    const result = await traceFlow(new URL(`${base}/ok?d=SUPERSECRETVALUE`), baseOptions);
    expect(result.urlAnalysis.queryParams[0]?.key).toBe("d");
    expect(result.tokenInspection.present).toBe(true);
    expect(JSON.stringify(result)).not.toContain("SUPERSECRETVALUE");
  });
});
