import { isIP } from "node:net";
import { AppError } from "./errors";
import type {
  ProviderHint,
  QueryParamInspection,
  TokenFormat,
  TokenInspection,
  UrlAnalysis,
} from "./types";

const SENSITIVE_KEY_PATTERN =
  /(^|[-_])(d|token|key|apikey|api_key|auth|authorization|code|sig|signature|session|sessionid|jwt|access_token|id_token|refresh_token|secret|password|passwd|pwd)([-_]|$)/i;

const TOKEN_PATH_SEGMENT = /^[A-Za-z0-9_-]{24,}$/;

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key) || /token|secret|password|session|signature/i.test(key);
}

export function maskSecret(length: number): string {
  if (length <= 0) return "";
  return "•".repeat(Math.min(Math.max(length, 4), 12)) + (length > 12 ? "…" : "");
}

export function normalizeInputUrl(input: string): URL {
  if (typeof input !== "string") {
    throw new AppError("INVALID_URL", "URL must be a string.", 400);
  }
  const trimmed = input.trim();
  if (!trimmed) {
    throw new AppError("INVALID_URL", "URL is required.", 400);
  }
  if (trimmed.length > 4096) {
    throw new AppError("URL_TOO_LONG", "URL exceeds the 4096 character limit.", 400);
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new AppError("INVALID_URL", "URL contains control characters.", 400);
  }

  let candidate = trimmed;
  if (candidate.startsWith("//")) candidate = `https:${candidate}`;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) candidate = `https://${candidate}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new AppError("INVALID_URL", "The supplied value is not a valid absolute URL.", 400);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError("UNSUPPORTED_PROTOCOL", "Only http:// and https:// URLs are supported.", 400);
  }
  if (parsed.username || parsed.password) {
    throw new AppError(
      "URL_HAS_CREDENTIALS",
      "URLs containing embedded credentials are rejected.",
      400,
    );
  }
  if (!parsed.hostname) {
    throw new AppError("INVALID_URL", "URL is missing a hostname.", 400);
  }

  return parsed;
}

function shouldMaskPathSegment(segment: string): boolean {
  if (!TOKEN_PATH_SEGMENT.test(segment)) return false;
  return shannonEntropy(segment) >= 3.1;
}

/**
 * Human-readable redaction. Sensitive query values and high-entropy path
 * segments are replaced before a URL is stored, logged, or returned.
 */
export function redactUrl(input: string | URL): string {
  let url: URL;
  try {
    url = typeof input === "string" ? new URL(input) : new URL(input.toString());
  } catch {
    return "[invalid-url]";
  }

  const query: string[] = [];
  for (const [key, value] of url.searchParams.entries()) {
    if (isSensitiveKey(key) || (value.length >= 32 && shannonEntropy(value) >= 3.2)) {
      query.push(`${encodeURIComponent(key)}=REDACTED_${value.length}`);
    } else {
      query.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
    }
  }

  const path = url.pathname
    .split("/")
    .map((segment) => (shouldMaskPathSegment(segment) ? `REDACTED_${segment.length}` : segment))
    .join("/");

  const hash =
    url.hash && (url.hash.length > 24 || isSensitiveKey(url.hash.slice(1).split("=")[0] ?? ""))
      ? "#REDACTED"
      : url.hash;

  return `${url.protocol}//${url.host}${path}${query.length > 0 ? `?${query.join("&")}` : ""}${hash}`;
}

export function shannonEntropy(value: string): number {
  if (!value) return 0;
  const counts = new Map<string, number>();
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const probability = count / value.length;
    entropy -= probability * Math.log2(probability);
  }
  return entropy;
}

export function classifyToken(value: string): TokenFormat {
  if (!value) return "empty";
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    return "uuid";
  }
  const jwtParts = value.split(".");
  if (
    jwtParts.length === 3 &&
    jwtParts.every((part) => /^[A-Za-z0-9_-]{4,}$/.test(part))
  ) {
    return "jwt";
  }
  // Pure digits are reported as alphanumeric: they are valid hex, but the
  // shape alone cannot distinguish a decimal id from a hex token.
  if (/^[0-9a-f]+$/i.test(value) && /[a-f]/i.test(value) && value.length >= 8) {
    return "hex";
  }
  if (/^[A-Za-z0-9_-]+={0,2}$/.test(value) && value.length >= 16) return "base64url";
  if (/^[A-Za-z0-9]+$/.test(value) && value.length >= 8) return "alphanumeric";
  return "opaque";
}

function findTokenParam(url: URL): [string, string] | null {
  const entries = Array.from(url.searchParams.entries());
  const preferred = entries.find(([key]) => key.toLowerCase() === "d");
  if (preferred) return preferred;
  const sensitive = entries.find(([key]) => isSensitiveKey(key));
  return sensitive ?? null;
}

export function inspectToken(url: URL): TokenInspection {
  const found = findTokenParam(url);
  if (!found) {
    return {
      present: false,
      paramName: null,
      length: 0,
      format: "empty",
      entropyBitsPerChar: 0,
      masked: "",
      notes: [
        "No token-like query parameter was found. This may not be a Delta Key URL.",
        "No decryption or decoding is attempted.",
      ],
      decoded: false,
      decryptionAttempted: false,
    };
  }

  const [paramName, value] = found;
  const format = classifyToken(value);
  const entropy = Number(shannonEntropy(value).toFixed(2));
  const notes: string[] = [
    "The value is treated as opaque. The analyzer never decrypts, decodes, or forges parameter values.",
  ];

  if (value.length < 8) notes.push("The value is unusually short and may be truncated.");
  if (value.length > 2048) notes.push("The value is unusually long; the upstream may reject it.");
  if (entropy > 0 && entropy < 2.5) notes.push("Low character diversity; this may be a placeholder value.");
  if (format === "jwt") notes.push("The value structurally resembles a JWT (three base64url segments).");
  if (format === "uuid") notes.push("The value is formatted as a UUID.");
  if (format === "hex") notes.push("The value is hexadecimal.");
  if (format === "base64url") notes.push("The value uses a base64url-compatible charset.");
  if (format === "opaque") notes.push("The value contains characters outside common token charsets.");

  return {
    present: true,
    paramName,
    length: value.length,
    format,
    entropyBitsPerChar: entropy,
    masked: maskSecret(value.length),
    notes,
    decoded: false,
    decryptionAttempted: false,
  };
}

export function analyzeUrl(url: URL, originalInput?: string): UrlAnalysis {
  const queryParams: QueryParamInspection[] = [];
  for (const [key, value] of url.searchParams.entries()) {
    queryParams.push({
      key,
      valueLength: value.length,
      sensitive: isSensitiveKey(key),
      maskedValue: isSensitiveKey(key) ? maskSecret(value.length) : value.slice(0, 80),
      pattern: classifyToken(value),
    });
  }

  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  const hostname = url.hostname.toLowerCase();

  return {
    originalLength: (originalInput ?? url.toString()).length,
    normalizedRedacted: redactUrl(url),
    protocol: url.protocol as "http:" | "https:",
    host: url.host,
    port,
    path: url.pathname || "/",
    queryParamCount: queryParams.length,
    queryParams,
    hashPresent: Boolean(url.hash),
    flags: {
      isIpLiteral: isIP(hostname) !== 0,
      nonStandardPort: port !== "80" && port !== "443",
      hasUserInfo: Boolean(url.username || url.password),
      longUrl: (originalInput ?? url.toString()).length > 2048,
      unicodeHost: /[^\x00-\x7f]/.test(originalInput ?? ""),
      punycodeHost: hostname.startsWith("xn--") || hostname.includes(".xn--"),
      sensitiveParamCount: queryParams.filter((param) => param.sensitive).length,
    },
  };
}

const PROVIDER_HOSTS: Array<{ match: RegExp; name: string }> = [
  { match: /(^|\.)platorelay\.com$/i, name: "Platoboost / Platorelay" },
  { match: /(^|\.)linkvertise\.(com|net)$/i, name: "Linkvertise" },
  { match: /(^|\.)lootlabs\./i, name: "LootLabs" },
  { match: /(^|\.)loot-link\.com$/i, name: "Loot-Link" },
  { match: /(^|\.)work\.ink$/i, name: "Work.ink" },
  { match: /(^|\.)rekonise\.com$/i, name: "Rekonise" },
  { match: /(^|\.)sub2get\.com$/i, name: "Sub2Get" },
  { match: /(^|\.)sub2unlock\./i, name: "Sub2Unlock" },
];

const PROVIDER_TITLES: Array<{ match: RegExp; name: string }> = [
  { match: /platoboost/i, name: "Platoboost" },
  { match: /platorelay/i, name: "Platorelay" },
  { match: /linkvertise/i, name: "Linkvertise" },
  { match: /lootlabs/i, name: "LootLabs" },
  { match: /work\.ink/i, name: "Work.ink" },
  { match: /rekonise/i, name: "Rekonise" },
  { match: /delta\s*key/i, name: "Delta Key" },
];

export function detectProvider(url: URL, title: string | null): ProviderHint | null {
  const hostMatch = PROVIDER_HOSTS.find((entry) => entry.match.test(url.hostname));
  const titleMatch = title
    ? PROVIDER_TITLES.find((entry) => entry.match.test(title))
    : undefined;

  if (hostMatch && titleMatch) {
    return {
      name: titleMatch.name,
      confidence: "host+title",
      evidence: `Host ${url.hostname} and page title "${title}" agree.`,
    };
  }
  if (hostMatch) {
    return {
      name: hostMatch.name,
      confidence: "host",
      evidence: `Host matches a known flow provider: ${url.hostname}.`,
    };
  }
  if (titleMatch) {
    return {
      name: titleMatch.name,
      confidence: "title",
      evidence: `Page title references a flow provider: "${title}".`,
    };
  }
  return null;
}
