import { describe, expect, it } from "vitest";
import {
  DEFAULT_ALLOWED_DOMAINS,
  isDomainAllowed,
  parseAllowedDomains,
  readConfig,
} from "@/lib/config";

describe("parseAllowedDomains", () => {
  it("falls back to the Delta Key defaults when unset or empty", () => {
    expect(parseAllowedDomains(undefined)).toEqual([...DEFAULT_ALLOWED_DOMAINS]);
    expect(parseAllowedDomains("   ")).toEqual([...DEFAULT_ALLOWED_DOMAINS]);
  });

  it("normalizes case, whitespace, trailing dots, and duplicates", () => {
    const parsed = parseAllowedDomains(
      " Auth.PlatoRelay.com. , platorelay.com, AUTH.PLATORELAY.COM, *.Example.COM ",
    );
    expect(parsed).toEqual(["auth.platorelay.com", "platorelay.com", "*.example.com"]);
  });

  it("filters malformed entries but keeps * and wildcards", () => {
    const parsed = parseAllowedDomains("*.example.com, bad domain, -nope.com, *");
    expect(parsed).toEqual(["*.example.com", "*"]);
  });

  it("keeps the default allowlist if every entry is malformed", () => {
    expect(parseAllowedDomains("not a host!, ###")).toEqual([...DEFAULT_ALLOWED_DOMAINS]);
  });
});

describe("isDomainAllowed", () => {
  const list = ["auth.platorelay.com", "*.platorelay.com", "exact.example.net"];

  it("matches exact hosts case-insensitively", () => {
    expect(isDomainAllowed("AUTH.PLATORELAY.COM", list)).toBe(true);
    expect(isDomainAllowed("exact.example.net", list)).toBe(true);
    expect(isDomainAllowed("exact.example.net.", list)).toBe(true);
  });

  it("treats *.example.com as apex plus subdomains", () => {
    expect(isDomainAllowed("platorelay.com", list)).toBe(true);
    expect(isDomainAllowed("deep.auth.platorelay.com", list)).toBe(true);
  });

  it("does not match lookalike suffixes", () => {
    expect(isDomainAllowed("evilplatorelay.com", list)).toBe(false);
    expect(isDomainAllowed("platorelay.com.evil.test", list)).toBe(false);
    expect(isDomainAllowed("notexample.net", list)).toBe(false);
  });

  it("allows every host when the literal * entry is present", () => {
    expect(isDomainAllowed("anything.example.org", ["*"])).toBe(true);
  });

  it("rejects everything for an empty allowlist", () => {
    expect(isDomainAllowed("platorelay.com", [])).toBe(false);
  });
});

describe("readConfig", () => {
  it("applies safe defaults", () => {
    const config = readConfig({} as unknown as NodeJS.ProcessEnv);
    expect(config.timeoutMs).toBe(12_000);
    expect(config.totalBudgetMs).toBe(35_000);
    expect(config.maxRedirects).toBe(10);
    expect(config.maxResponseBytes).toBe(524_288);
    expect(config.maxRequestsPerMinute).toBe(20);
    expect(config.storageDriver).toBe("auto");
    expect(config.databaseUrl).toBeNull();
    expect(config.allowedDomains).toEqual([...DEFAULT_ALLOWED_DOMAINS]);
  });

  it("clamps numeric values to their supported ranges", () => {
    const config = readConfig({
      REQUEST_TIMEOUT: "1",
      ANALYSIS_TIME_BUDGET: "999999",
      MAX_REDIRECTS: "-4",
      MAX_RESPONSE_BYTES: "999999999",
      MAX_REQUESTS_PER_MINUTE: "0",
      MAX_REQUEST_BODY_BYTES: "1",
    } as unknown as NodeJS.ProcessEnv);
    expect(config.timeoutMs).toBe(1_000);
    expect(config.totalBudgetMs).toBe(55_000);
    expect(config.maxRedirects).toBe(0);
    expect(config.maxResponseBytes).toBe(4_194_304);
    expect(config.maxRequestsPerMinute).toBe(1);
    expect(config.maxRequestBodyBytes).toBe(1_024);
  });

  it("normalizes APP_URL and rejects non-http values", () => {
    expect(readConfig({ APP_URL: "https://example.com/path/" } as unknown as NodeJS.ProcessEnv).appUrl).toBe(
      "https://example.com",
    );
    expect(readConfig({ APP_URL: "javascript:alert(1)" } as unknown as NodeJS.ProcessEnv).appUrl).toBeNull();
    expect(readConfig({ APP_URL: "not a url" } as unknown as NodeJS.ProcessEnv).appUrl).toBeNull();
  });

  it("reads database URLs from supported aliases", () => {
    for (const key of ["DATABASE_URL", "POSTGRES_URL", "POSTGRES_PRISMA_URL", "NEON_DATABASE_URL"]) {
      const config = readConfig({ [key]: "postgres://user:pass@host/db" } as unknown as NodeJS.ProcessEnv);
      expect(config.databaseUrl).toBe("postgres://user:pass@host/db");
    }
  });

  it("parses booleans defensively", () => {
    expect(readConfig({ CLIENT_BUNDLE_SCAN: "off" } as unknown as NodeJS.ProcessEnv).clientBundleScan).toBe(
      false,
    );
    expect(readConfig({ CLIENT_BUNDLE_SCAN: "YES" } as unknown as NodeJS.ProcessEnv).clientBundleScan).toBe(
      true,
    );
  });
});
