import { fetch as undiciFetch } from "undici";
import { createPinnedAgent, resolvePublicAddresses } from "./ssrf";
import { redactUrl } from "./url";
import type { ClientAppInfo } from "./types";

interface ScanOptions {
  pageUrl: URL;
  scripts: string[];
  maxBytes: number;
  timeoutMs: number;
  signal?: AbortSignal;
  allowPrivate?: boolean;
}

const ABSOLUTE_URL_RE = /https?:\/\/[^\s"'`<>)\\]+/g;
const PATH_LITERAL_RE = /["'`](\/[A-Za-z0-9._~!$&*+;=:@%/-]{1,120})["'`]/g;
const IGNORED_HOSTS = new Set(["w3.org", "www.w3.org", "schema.org", "www.schema.org"]);

function sanitizePath(path: string): string {
  return path
    .split("/")
    .map((segment) =>
      /^[A-Za-z0-9_-]{24,}$/.test(segment) ? `REDACTED_${segment.length}` : segment,
    )
    .join("/");
}

function isUsefulPath(path: string): boolean {
  if (path.length < 2 || path.startsWith("//")) return false;
  if (path.includes("..") || path.endsWith(".") || path.endsWith(",")) return false;
  if (/\.(?:js|mjs|css|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|map|wasm)$/i.test(path)) {
    return false;
  }
  return !["/", "/favicon.ico"].includes(path);
}

/**
 * Extract only plausible endpoint strings from bundle text. Minified code is
 * full of fragments that look path-shaped but are actually regex pieces,
 * class names, or string concatenation. Requiring a real dotted host for
 * absolute URLs and a safe character set for paths keeps the report honest.
 */
export function extractStaticEndpoints(text: string): {
  endpoints: string[];
  apiHosts: string[];
} {
  const endpoints = new Set<string>();
  const apiHosts = new Set<string>();

  for (const match of text.matchAll(ABSOLUTE_URL_RE)) {
    const candidate = match[0].replace(/[.,;:!?]+$/, "");
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      continue;
    }
    const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
    if (!host.includes(".") || IGNORED_HOSTS.has(host)) continue;
    apiHosts.add(host);
    endpoints.add(redactUrl(parsed));
  }

  for (const match of text.matchAll(PATH_LITERAL_RE)) {
    const path = sanitizePath(match[1]);
    if (isUsefulPath(path)) endpoints.add(path);
  }

  return { endpoints: Array.from(endpoints), apiHosts: Array.from(apiHosts) };
}

async function readCapped(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<{ text: string; truncated: boolean }> {
  if (!body) return { text: "", truncated: false };
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let truncated = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const remaining = maxBytes - received;
    if (remaining <= 0) {
      truncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value.byteLength > remaining ? value.slice(0, remaining) : value);
    received += Math.min(value.byteLength, remaining);
    if (value.byteLength > remaining) {
      truncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
  }

  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder("utf-8", { fatal: false }).decode(merged), truncated };
}

/**
 * Static text scan of public same-origin bundles. JavaScript is never executed,
 * so this cannot solve challenges, mint tokens, or reveal private state.
 */
export async function scanClientBundles(
  options: ScanOptions,
  current: ClientAppInfo,
): Promise<ClientAppInfo> {
  const info: ClientAppInfo = { ...current, endpoints: [], apiHosts: [], notes: [...current.notes] };
  if (options.scripts.length === 0) return info;

  const scripts = options.scripts.slice(0, 2);
  const deadline = Date.now() + Math.min(options.timeoutMs, 8_000);
  const endpoints = new Set<string>();
  const apiHosts = new Set<string>();

  for (const script of scripts) {
    const remaining = deadline - Date.now();
    if (remaining < 1_000) break;

    let url: URL;
    try {
      url = new URL(script);
    } catch {
      continue;
    }

    try {
      const addresses = await resolvePublicAddresses(url.hostname, {
        allowPrivate: options.allowPrivate,
      });
      const agent = createPinnedAgent(addresses);
      const timeoutSignal = AbortSignal.timeout(Math.min(4_000, remaining));
      const signal = options.signal
        ? AbortSignal.any([timeoutSignal, options.signal])
        : timeoutSignal;

      try {
        const response = await undiciFetch(url.toString(), {
          method: "GET",
          redirect: "manual",
          signal,
          dispatcher: agent,
          headers: {
            "user-agent": "DeltaKeyAutoFlow/1.0 (+static-bundle-inspection; no-execution)",
            accept: "text/javascript, application/javascript, text/plain, */*;q=0.5",
          },
        });

        if (!response.ok || !response.body) {
          continue;
        }

        const { text, truncated } = await readCapped(
          response.body as unknown as ReadableStream<Uint8Array> | null,
          options.maxBytes,
        );
        info.bundlesScanned += 1;
        if (truncated) info.bundlesTruncated = true;

        const extracted = extractStaticEndpoints(text);
        for (const endpoint of extracted.endpoints) endpoints.add(endpoint);
        for (const host of extracted.apiHosts) apiHosts.add(host);
      } finally {
        agent.destroy();
      }
    } catch {
      info.notes.push("One public bundle could not be scanned; results may be incomplete.");
    }
  }

  info.endpoints = Array.from(endpoints).slice(0, 25);
  info.apiHosts = Array.from(apiHosts).slice(0, 15);
  if (info.bundlesScanned > 0) {
    info.notes.push(
      `Static scan of ${info.bundlesScanned} public bundle(s). JavaScript was not executed.`,
    );
  }
  return info;
}
