import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { LookupFunction } from "node:net";
import { Agent } from "undici";
import { isDomainAllowed } from "./config";
import { AppError, SsrfError } from "./errors";

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

function parseIpv4(value: string): number[] | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : NaN));
  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return null;
  return octets;
}

function parseIpv6(value: string): number[] | null {
  let input = value.trim().toLowerCase();
  if (input.startsWith("[") && input.endsWith("]")) input = input.slice(1, -1);
  const zoneIndex = input.indexOf("%");
  if (zoneIndex !== -1) input = input.slice(0, zoneIndex);
  if (!input.includes(":")) return null;

  if (input.includes(".")) {
    const lastColon = input.lastIndexOf(":");
    if (lastColon === -1) return null;
    const ipv4 = parseIpv4(input.slice(lastColon + 1));
    if (!ipv4) return null;
    const high = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const low = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    input = `${input.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = input.split("::");
  if (halves.length > 2) return null;

  let groups: string[];
  if (halves.length === 2) {
    const left = halves[0] ? halves[0].split(":") : [];
    const right = halves[1] ? halves[1].split(":") : [];
    const missing = 8 - left.length - right.length;
    if (missing < 0) return null;
    groups = [...left, ...Array.from({ length: missing }, () => "0"), ...right];
  } else {
    groups = input.split(":");
  }

  if (groups.length !== 8) return null;
  const parsed: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    parsed.push(Number.parseInt(group, 16));
  }
  return parsed;
}

export function isPrivateIpv4(address: string): boolean {
  const octets = parseIpv4(address);
  if (!octets) return false;
  const [a, b, c] = octets;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local + cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true; // 6to4 relay anycast
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

export function isPrivateIpv6(address: string): boolean {
  const groups = parseIpv6(address);
  if (!groups) return false;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;

  if (groups.every((group) => group === 0)) return true; // ::
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 1) {
    return true; // ::1
  }
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((g0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return true; // documentation
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true; // 100::/64 discard
  if (g0 === 0x2002) return true; // 6to4 can embed private IPv4
  if (g0 === 0x2001 && g1 === 0) return true; // Teredo
  if (g0 === 0x0064 && g1 === 0xff9b) return true; // NAT64 can map private IPv4

  // IPv4-mapped addresses such as ::ffff:127.0.0.1
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    const embedded = `${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`;
    return isPrivateIpv4(embedded);
  }

  const zeroPrefix =
    g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0;
  if (zeroPrefix) {
    const embedded = `${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`;
    return isPrivateIpv4(embedded);
  }

  return false;
}

export function isPrivateIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) return isPrivateIpv6(address);
  return true;
}

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[/, "").replace(/\]$/, "").replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost") return true;
  if (host.endsWith(".localhost")) return true;
  if (host.endsWith(".local")) return true;
  if (host.endsWith(".localdomain")) return true;
  if (host.endsWith(".internal")) return true;
  if (host.endsWith(".home.arpa")) return true;
  if (host.endsWith(".lan")) return true;
  if (host === "metadata" || host === "metadata.google.internal") return true;
  if (host === "instance-data" || host === "instance-data.ec2.internal") return true;
  if (host.endsWith(".nip.io") || host.endsWith(".sslip.io") || host.endsWith(".xip.io")) {
    return true;
  }
  return false;
}

export function assertSafeUrl(url: URL, allowedDomains: string[]): void {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SsrfError("UNSAFE_SCHEME", "Only HTTP and HTTPS destinations are permitted.");
  }
  if (url.username || url.password) {
    throw new SsrfError("UNSAFE_URL", "Destinations with embedded credentials are not permitted.");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new SsrfError("UNSAFE_PORT", "Only ports 80 and 443 are permitted.");
  }
  if (!url.hostname) {
    throw new SsrfError("UNSAFE_URL", "Destination has no hostname.");
  }
  if (!isDomainAllowed(url.hostname, allowedDomains)) {
    throw new AppError(
      "DOMAIN_NOT_ALLOWED",
      `Destination "${url.hostname}" is not in ALLOWED_DOMAINS.`,
      422,
    );
  }
  if (isBlockedHostname(url.hostname)) {
    throw new SsrfError("PRIVATE_HOSTNAME", "Internal, local, or metadata hostnames are blocked.");
  }
  if (isIP(url.hostname) !== 0 && isPrivateIp(url.hostname)) {
    throw new SsrfError("PRIVATE_ADDRESS_BLOCKED", "Private or reserved IP destinations are blocked.");
  }
}

export async function resolvePublicAddresses(
  hostname: string,
  options: { allowPrivate?: boolean } = {},
): Promise<ResolvedAddress[]> {
  const host = hostname.toLowerCase().replace(/^\[/, "").replace(/\]$/, "").replace(/\.$/, "");

  if (isIP(host) !== 0) {
    if (!options.allowPrivate && isPrivateIp(host)) {
      throw new SsrfError("PRIVATE_ADDRESS_BLOCKED", "Private or reserved IP destinations are blocked.");
    }
    return [{ address: host, family: isIP(host) === 6 ? 6 : 4 }];
  }

  if (!options.allowPrivate && isBlockedHostname(host)) {
    throw new SsrfError("PRIVATE_HOSTNAME", "Internal, local, or metadata hostnames are blocked.");
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new AppError("DNS_LOOKUP_FAILED", `DNS lookup failed for "${host}".`, 502);
  }
  if (records.length === 0) {
    throw new AppError("DNS_LOOKUP_FAILED", `No DNS records found for "${host}".`, 502);
  }

  const unique = new Map<string, 4 | 6>();
  for (const record of records) {
    if (!options.allowPrivate && isPrivateIp(record.address)) {
      throw new SsrfError(
        "DNS_RESOLVES_PRIVATE",
        "DNS resolution returned a private or reserved address; the request was blocked.",
      );
    }
    unique.set(record.address, record.family === 6 ? 6 : 4);
  }

  return Array.from(unique.entries())
    .map(([address, family]) => ({ address, family }))
    .sort((a, b) => a.family - b.family);
}

/**
 * Pin the validated IP for the actual TCP connection. This closes the usual
 * DNS-rebinding window between validation and connection.
 */
export function createPinnedAgent(addresses: ResolvedAddress[]): Agent {
  const pinned = addresses[0];
  if (!pinned) {
    throw new SsrfError("DNS_LOOKUP_FAILED", "No validated address available for the connection.");
  }

  const pinnedLookup: LookupFunction = (_hostname, lookupOptions, callback) => {
    // Node's net.connect may request all addresses. Returning a bare string in
    // that mode makes undici throw ERR_INVALID_IP_ADDRESS, so mirror the shape
    // it asked for while still only ever returning the pre-validated address.
    if (lookupOptions && (lookupOptions as { all?: boolean }).all) {
      (callback as unknown as (
        error: NodeJS.ErrnoException | null,
        addresses: ResolvedAddress[],
      ) => void)(null, [pinned]);
      return;
    }
    callback(null, pinned.address, pinned.family);
  };

  return new Agent({
    connect: {
      timeout: 5_000,
      lookup: pinnedLookup,
    },
  });
}
