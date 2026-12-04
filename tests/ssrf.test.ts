import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import { createPinnedAgent, resolvePublicAddresses } from "@/lib/ssrf";
import {
  assertSafeUrl,
  isBlockedHostname,
  isPrivateIp,
  isPrivateIpv4,
  isPrivateIpv6,
} from "@/lib/ssrf";

describe("private IPv4 detection", () => {
  const blocked = [
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.8",
    "192.0.2.10",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.9",
    "203.0.113.9",
    "224.0.0.1",
    "255.255.255.255",
  ];

  it.each(blocked)("blocks %s", (address) => {
    expect(isPrivateIpv4(address)).toBe(true);
    expect(isPrivateIp(address)).toBe(true);
  });

  const allowed = ["1.1.1.1", "8.8.8.8", "93.184.216.34", "203.0.114.1"];
  it.each(allowed)("allows public %s", (address) => {
    expect(isPrivateIpv4(address)).toBe(false);
    expect(isPrivateIp(address)).toBe(false);
  });

  it("does not treat malformed strings as private IPv4", () => {
    expect(isPrivateIpv4("999.1.1.1")).toBe(false);
    expect(isPrivateIpv4("1.2.3")).toBe(false);
  });
});

describe("private IPv6 detection", () => {
  const blocked = [
    "::",
    "::1",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "ff02::1",
    "2001:db8::1",
    "2002:7f00:1::1",
    "2001:0000::1",
    "64:ff9b::1",
    "::ffff:127.0.0.1",
    "::127.0.0.1",
  ];

  it.each(blocked)("blocks %s", (address) => {
    expect(isPrivateIpv6(address)).toBe(true);
    expect(isPrivateIp(address)).toBe(true);
  });

  it("allows public IPv6", () => {
    expect(isPrivateIpv6("2606:4700:4700::1111")).toBe(false);
    expect(isPrivateIp("2606:4700:4700::1111")).toBe(false);
  });

  it("treats non-IP input as unsafe", () => {
    expect(isPrivateIp("not-an-ip")).toBe(true);
    expect(isPrivateIp("")).toBe(true);
  });
});

describe("blocked hostnames", () => {
  it.each([
    "localhost",
    "app.localhost",
    "printer.local",
    "service.localdomain",
    "metadata.google.internal",
    "foo.internal",
    "thing.home.arpa",
    "router.lan",
    "metadata",
    "instance-data",
    "127.0.0.1.nip.io",
    "10.0.0.1.sslip.io",
    "10.0.0.1.xip.io",
  ])("blocks %s", (host) => {
    expect(isBlockedHostname(host)).toBe(true);
  });

  it("allows normal public hostnames", () => {
    expect(isBlockedHostname("auth.platorelay.com")).toBe(false);
    expect(isBlockedHostname("example.com")).toBe(false);
  });
});

describe("assertSafeUrl", () => {
  const allow = ["auth.platorelay.com", "*.platorelay.com"];

  it("accepts allowlisted public HTTPS URLs", () => {
    expect(() => assertSafeUrl(new URL("https://auth.platorelay.com/a?d=1"), allow)).not.toThrow();
  });

  it("rejects non-allowlisted hosts", () => {
    expect(() => assertSafeUrl(new URL("https://example.com/"), allow)).toThrowError(
      /not in ALLOWED_DOMAINS/,
    );
  });

  it("rejects non-http schemes", () => {
    expect(() => assertSafeUrl(new URL("ftp://platorelay.com/"), allow)).toThrowError(
      /Only HTTP and HTTPS/,
    );
  });

  it("rejects embedded credentials", () => {
    expect(() =>
      assertSafeUrl(new URL("https://user:pass@auth.platorelay.com/"), allow),
    ).toThrowError(/credentials/);
  });

  it("rejects non-standard ports", () => {
    expect(() => assertSafeUrl(new URL("https://auth.platorelay.com:8443/"), allow)).toThrowError(
      /Only ports 80 and 443/,
    );
  });

  it("rejects private IP literals even when allowlisted", () => {
    expect(() => assertSafeUrl(new URL("http://127.0.0.1/"), ["127.0.0.1"])).toThrowError(
      /Private or reserved IP/,
    );
    expect(() =>
      assertSafeUrl(new URL("http://169.254.169.254/latest/meta-data"), ["169.254.169.254"]),
    ).toThrowError(/Private or reserved IP/);
  });

  it("rejects internal hostnames even when allowlisted", () => {
    expect(() => assertSafeUrl(new URL("http://localhost/"), ["localhost"])).toThrowError(
      /Internal, local, or metadata/,
    );
  });

  it("throws AppError instances with stable codes", () => {
    try {
      assertSafeUrl(new URL("https://example.com/"), allow);
      expect.unreachable("expected assertSafeUrl to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("DOMAIN_NOT_ALLOWED");
    }
  });
});

describe("resolvePublicAddresses", () => {
  it("rejects private IP literals by default", async () => {
    await expect(resolvePublicAddresses("127.0.0.1")).rejects.toMatchObject({
      code: "PRIVATE_ADDRESS_BLOCKED",
    });
  });

  it("permits private addresses only in explicit test mode", async () => {
    const addresses = await resolvePublicAddresses("127.0.0.1", { allowPrivate: true });
    expect(addresses).toEqual([{ address: "127.0.0.1", family: 4 }]);
  });

  it("blocks metadata hostnames before DNS", async () => {
    await expect(resolvePublicAddresses("metadata.google.internal")).rejects.toMatchObject({
      code: "PRIVATE_HOSTNAME",
    });
  });

  it("resolves localhost only when test mode is enabled", async () => {
    const addresses = await resolvePublicAddresses("localhost", { allowPrivate: true });
    expect(addresses.length).toBeGreaterThan(0);
    expect(addresses.every((entry) => isPrivateIp(entry.address))).toBe(true);
  });
});

describe("createPinnedAgent", () => {
  it("creates and destroys an undici agent", () => {
    const agent = createPinnedAgent([{ address: "127.0.0.1", family: 4 }]);
    expect(typeof agent.destroy).toBe("function");
    agent.destroy();
  });

  it("refuses to create an agent without an address", () => {
    expect(() => createPinnedAgent([])).toThrowError(/No validated address/);
  });
});
