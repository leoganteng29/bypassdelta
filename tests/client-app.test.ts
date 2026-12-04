import { describe, expect, it } from "vitest";
import { extractStaticEndpoints } from "@/lib/client-app";

describe("extractStaticEndpoints", () => {
  it("keeps dotted absolute URLs and redacts sensitive query values", () => {
    const result = extractStaticEndpoints(
      'fetch("https://api.example.com/v1/verify?token=SUPERSECRETVALUE")',
    );
    expect(result.apiHosts).toEqual(["api.example.com"]);
    expect(result.endpoints).toHaveLength(1);
    expect(result.endpoints[0]).toContain("api.example.com/v1/verify");
    expect(result.endpoints[0]).toContain("REDACTED_");
    expect(result.endpoints.join(" ")).not.toContain("SUPERSECRETVALUE");
  });

  it("ignores pseudo-URL fragments and standards namespaces", () => {
    const result = extractStaticEndpoints(`
      const a = "http://www/";
      const b = "https://js/";
      const c = "https://jo/";
      const svg = "http://www.w3.org/2000/svg";
    `);
    expect(result.endpoints).toEqual([]);
    expect(result.apiHosts).toEqual([]);
  });

  it("rejects minified string-concatenation fragments", () => {
    const result = extractStaticEndpoints(`
      const x = "/key/reset", y = "style", z = "/wasm/capt";
      const noise = "/start','bOjWO','WXYar','WFIGu','nBLDT','hiPgO'";
    `);
    expect(result.endpoints).toContain("/key/reset");
    expect(result.endpoints).toContain("/wasm/capt");
    expect(result.endpoints.join(" ")).not.toContain("','");
    expect(result.endpoints.join(" ")).not.toContain("style");
  });

  it("drops asset paths and redacts long opaque path segments", () => {
    const result = extractStaticEndpoints(`
      const a = "/assets/app.js";
      const b = "/styles/main.css";
      const c = "/reset/AbCdEfGhIjKlMnOpQrStUvWxYz012345/done";
      const d = "/";
    `);
    expect(result.endpoints).toEqual(["/reset/REDACTED_32/done"]);
  });

  it("deduplicates repeated literals", () => {
    const result = extractStaticEndpoints(`
      const a = "/api/session";
      const b = '/api/session';
      const c = "https://api.example.com/x";
      const d = "https://api.example.com/x";
    `);
    expect(result.endpoints.filter((item) => item === "/api/session")).toHaveLength(1);
    expect(result.endpoints.filter((item) => item.includes("api.example.com"))).toHaveLength(1);
  });
});
