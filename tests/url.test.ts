import { describe, expect, it } from "vitest";
import {
  analyzeUrl,
  classifyToken,
  detectProvider,
  inspectToken,
  normalizeInputUrl,
  redactUrl,
  shannonEntropy,
} from "@/lib/url";

describe("normalizeInputUrl", () => {
  it("adds https when the scheme is omitted", () => {
    expect(normalizeInputUrl("auth.platorelay.com/a?d=TEST").toString()).toBe(
      "https://auth.platorelay.com/a?d=TEST",
    );
  });

  it("accepts protocol-relative input", () => {
    expect(normalizeInputUrl("//auth.platorelay.com/a").toString()).toBe(
      "https://auth.platorelay.com/a",
    );
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeInputUrl("  https://auth.platorelay.com/a  ").toString()).toBe(
      "https://auth.platorelay.com/a",
    );
  });

  it("rejects unsupported schemes", () => {
    expect(() => normalizeInputUrl("javascript:alert(1)")).toThrowError(/Only http/);
    expect(() => normalizeInputUrl("ftp://example.com/file")).toThrowError(/Only http/);
  });

  it("rejects embedded credentials", () => {
    expect(() => normalizeInputUrl("https://user:pass@example.com/")).toThrowError(/credentials/);
  });

  it("rejects control characters", () => {
    expect(() => normalizeInputUrl("https://example.com/\nnext")).toThrowError(/control/);
  });

  it("rejects empty and overlong input", () => {
    expect(() => normalizeInputUrl("   ")).toThrowError(/required/);
    expect(() => normalizeInputUrl(`https://example.com/${"a".repeat(4100)}`)).toThrowError(
      /4096/,
    );
  });
});

describe("redactUrl", () => {
  it("redacts the d token and other sensitive query values", () => {
    const redacted = redactUrl("https://auth.platorelay.com/a?d=SUPERSECRET&token=abcdef123456");
    expect(redacted).toContain("d=REDACTED_11");
    expect(redacted).toContain("token=REDACTED_12");
    expect(redacted).not.toContain("SUPERSECRET");
    expect(redacted).not.toContain("abcdef123456");
  });

  it("keeps benign query parameters readable", () => {
    expect(redactUrl("https://example.com/page?lang=en&page=2")).toBe(
      "https://example.com/page?lang=en&page=2",
    );
  });

  it("redacts long high-entropy values even under benign keys", () => {
    const entropy = "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6";
    const redacted = redactUrl(`https://example.com/?ref=${entropy}`);
    expect(redacted).toContain(`ref=REDACTED_${entropy.length}`);
    expect(redacted).not.toContain(entropy);
  });

  it("redacts high-entropy path segments", () => {
    const segment = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
    const redacted = redactUrl(`https://example.com/reset/${segment}/done`);
    expect(redacted).toContain(`REDACTED_${segment.length}`);
    expect(redacted).not.toContain(segment);
  });

  it("redacts long fragments", () => {
    const redacted = redactUrl(`https://example.com/#${"a".repeat(40)}`);
    expect(redacted.endsWith("#REDACTED")).toBe(true);
  });

  it("returns a placeholder for invalid input", () => {
    expect(redactUrl("not a url")).toBe("[invalid-url]");
  });
});

describe("token inspection", () => {
  it("classifies common token shapes", () => {
    expect(classifyToken("")).toBe("empty");
    expect(classifyToken("123e4567-e89b-42d3-a456-426614174000")).toBe("uuid");
    expect(classifyToken("aaaabbbb.ccccdddd.eeeeffff")).toBe("jwt");
    expect(classifyToken("deadbeefcafebabe")).toBe("hex");
    expect(classifyToken("AbCdEfGh12345678")).toBe("base64url");
    expect(classifyToken("12345678")).toBe("alphanumeric");
    expect(classifyToken("short")).toBe("opaque");
  });

  it("inspects the d parameter without decoding it", () => {
    const inspection = inspectToken(new URL("https://auth.platorelay.com/a?d=TEST"));
    expect(inspection.present).toBe(true);
    expect(inspection.paramName).toBe("d");
    expect(inspection.length).toBe(4);
    expect(inspection.decoded).toBe(false);
    expect(inspection.decryptionAttempted).toBe(false);
    expect(inspection.masked).not.toContain("TEST");
    expect(inspection.notes.join(" ")).toMatch(/opaque/i);
  });

  it("reports a missing token honestly", () => {
    const inspection = inspectToken(new URL("https://auth.platorelay.com/a"));
    expect(inspection.present).toBe(false);
    expect(inspection.paramName).toBeNull();
    expect(inspection.notes.join(" ")).toMatch(/may not be a Delta Key URL/i);
  });

  it("computes Shannon entropy in bits per character", () => {
    expect(shannonEntropy("aaaa")).toBe(0);
    expect(shannonEntropy("abab")).toBeCloseTo(1, 5);
    expect(shannonEntropy("abcd")).toBeCloseTo(2, 5);
  });
});

describe("analyzeUrl", () => {
  it("derives host, port, path, and flags", () => {
    const analysis = analyzeUrl(new URL("http://127.0.0.1:8080/a?d=TEST#frag"));
    expect(analysis.protocol).toBe("http:");
    expect(analysis.host).toBe("127.0.0.1:8080");
    expect(analysis.port).toBe("8080");
    expect(analysis.path).toBe("/a");
    expect(analysis.hashPresent).toBe(true);
    expect(analysis.queryParamCount).toBe(1);
    expect(analysis.flags.isIpLiteral).toBe(true);
    expect(analysis.flags.nonStandardPort).toBe(true);
    expect(analysis.flags.sensitiveParamCount).toBe(1);
  });

  it("applies default ports", () => {
    expect(analyzeUrl(new URL("https://example.com/")).port).toBe("443");
    expect(analyzeUrl(new URL("http://example.com/")).port).toBe("80");
  });

  it("masks sensitive values in the per-parameter table", () => {
    const analysis = analyzeUrl(new URL("https://example.com/?d=SECRETVALUE&page=2"));
    const d = analysis.queryParams.find((param) => param.key === "d");
    const page = analysis.queryParams.find((param) => param.key === "page");
    expect(d?.sensitive).toBe(true);
    expect(d?.maskedValue).not.toContain("SECRETVALUE");
    expect(page?.sensitive).toBe(false);
    expect(page?.maskedValue).toBe("2");
  });
});

describe("provider detection", () => {
  it("uses host and title evidence", () => {
    const hint = detectProvider(
      new URL("https://auth.platorelay.com/a"),
      "Platoboost verification",
    );
    expect(hint).toMatchObject({ name: "Platoboost", confidence: "host+title" });
  });

  it("falls back to host-only evidence", () => {
    const hint = detectProvider(new URL("https://auth.platorelay.com/a"), null);
    expect(hint).toMatchObject({ name: "Platoboost / Platorelay", confidence: "host" });
  });

  it("falls back to title-only evidence", () => {
    const hint = detectProvider(new URL("https://unknown.example/a"), "Delta Key unlock");
    expect(hint).toMatchObject({ name: "Delta Key", confidence: "title" });
  });

  it("returns null when nothing matches", () => {
    expect(detectProvider(new URL("https://example.com/"), "Example Domain")).toBeNull();
  });
});
