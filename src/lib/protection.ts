import type { ClientAppInfo, ProtectionSignal } from "./types";

const CAPTCHA_RE = /(?:captcha|recaptcha|hcaptcha|turnstile|cf-turnstile|challenge-platform)/i;
const CLOUDFLARE_RE = /(?:cdn-cgi\/challenge-platform|_cf_chl_opt|cf-mitigated|just a moment|attention required|enable javascript and cookies to continue)/i;
const VERIFY_TEXT_RE = /(?:verify (?:that )?you are (?:a )?human|human verification|are you a robot|unusual traffic|access denied|you have been blocked|complete the (?:security )?check|checking your browser)/i;
const LOGIN_FORM_RE = /<form\b[\s\S]{0,4000}?<input\b[^>]*(?:type=["']?password|name=["']?password)[^>]*>/i;
const PASSWORD_INPUT_RE = /<input\b[^>]*type=["']?password[^>]*>/i;
const EXPIRED_RE =
  /(?:link (?:has |is )?expired|expired (?:or|and) (?:invalid|used)|this link is (?:no longer|invalid|expired)|invalid (?:key|token|link)|key (?:not found|is invalid|has expired)|token (?:expired|invalid)|already (?:been )?used|link not found)/i;

export function stripNonVisible(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractTitle(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i);
  if (!match) return null;
  const title = stripNonVisible(match[1]).slice(0, 160);
  return title || null;
}

export function detectProtection(input: {
  status: number;
  headers: Record<string, string>;
  body: string;
  url: string;
}): ProtectionSignal {
  const contentType = (input.headers["content-type"] ?? "").toLowerCase();
  const isHtml = contentType.includes("text/html") || input.body.includes("<html");
  const raw = isHtml ? input.body.slice(0, 300_000) : input.body.slice(0, 50_000);
  const visible = isHtml ? stripNonVisible(raw) : raw;
  const headerBlob = Object.entries(input.headers)
    .map(([key, value]) => `${key}: ${value}`)
    .join("\n");

  const captcha = CAPTCHA_RE.test(raw) || CAPTCHA_RE.test(input.url);
  const cloudflareChallenge =
    /cf-mitigated\s*:\s*challenge/i.test(headerBlob) ||
    CLOUDFLARE_RE.test(raw) ||
    CLOUDFLARE_RE.test(input.url);
  const loginForm = LOGIN_FORM_RE.test(raw) || PASSWORD_INPUT_RE.test(raw);
  const verificationText = VERIFY_TEXT_RE.test(visible);
  const authStatus = input.status === 401 || input.status === 403;
  const rateLimited = input.status === 429;

  const reasons: string[] = [];
  if (cloudflareChallenge) reasons.push("Cloudflare-style challenge/interstitial detected.");
  if (captcha) reasons.push("CAPTCHA or challenge widget indicators detected.");
  if (loginForm) reasons.push("A password/login form is present.");
  if (verificationText) reasons.push("Human-verification or access-denied text detected.");
  if (input.status === 401) reasons.push("HTTP 401: authorization is required.");
  if (input.status === 403) reasons.push("HTTP 403: the upstream refused the request.");
  if (rateLimited) reasons.push("HTTP 429: upstream rate limit reached.");

  const manualRequired =
    cloudflareChallenge || captcha || loginForm || verificationText || input.status === 401;
  const blocked =
    rateLimited || (input.status === 403 && (cloudflareChallenge || verificationText || captcha));

  return {
    detected: reasons.length > 0,
    manualRequired,
    blocked,
    reasons,
    signals: {
      captcha,
      cloudflareChallenge,
      loginForm,
      verificationText,
      authStatus,
      rateLimited,
    },
  };
}

export function detectExpired(
  status: number,
  body: string,
  contentType: string,
): { expired: boolean; evidence: string | null } {
  if (!/text\/html|text\/plain|application\/json/i.test(contentType)) {
    return { expired: false, evidence: null };
  }
  const visible = /text\/html/i.test(contentType) ? stripNonVisible(body.slice(0, 300_000)) : body;
  const match = visible.match(EXPIRED_RE);
  if (!match) return { expired: false, evidence: null };
  if ([400, 401, 403, 404, 410, 422].includes(status) || visible.length < 5_000) {
    return { expired: true, evidence: match[0] };
  }
  return { expired: false, evidence: null };
}

export interface StaticRedirect {
  url: string;
  evidence: "meta_refresh" | "inline_script";
}

export function extractStaticRedirects(html: string, baseUrl: string): StaticRedirect[] {
  const results: StaticRedirect[] = [];
  const seen = new Set<string>();

  const metaMatches = Array.from(
    html.matchAll(
      /<meta[^>]+http-equiv=["']?refresh["']?[^>]*content=["']?\s*\d+\s*;\s*url=([^"'>\s]+)/gi,
    ),
  );
  for (const match of metaMatches) {
    const resolved = safeResolve(match[1], baseUrl);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      results.push({ url: resolved, evidence: "meta_refresh" });
    }
  }

  const scriptMatches = Array.from(
    html.matchAll(
      /(?:window\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']|location\.(?:replace|assign)\(\s*["']([^"']+)["']/g,
    ),
  );
  for (const match of scriptMatches) {
    const candidate = match[1] ?? match[2];
    const resolved = safeResolve(candidate, baseUrl);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      results.push({ url: resolved, evidence: "inline_script" });
    }
  }

  return results.slice(0, 3);
}

function safeResolve(value: string | undefined, baseUrl: string): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || /^(?:javascript|data|blob|mailto|tel):/i.test(trimmed)) return null;
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

export function extractScriptSources(html: string, baseUrl: string): string[] {
  const base = new URL(baseUrl);
  const sources = new Set<string>();
  const matches = Array.from(
    html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi),
  );
  for (const match of matches) {
    try {
      const resolved = new URL(match[1], baseUrl);
      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      if (resolved.origin !== base.origin) continue;
      sources.add(resolved.toString());
    } catch {
      // Ignore malformed script URLs.
    }
  }
  return Array.from(sources).slice(0, 8);
}

export function detectClientApp(
  html: string,
  headers: Record<string, string>,
  url: string,
  title: string | null,
): ClientAppInfo {
  const visible = stripNonVisible(html);
  const lower = html.toLowerCase();
  const hints = new Set<string>();

  const scriptSources = extractScriptSources(html, url);
  const hasModuleScript = /<script\b[^>]*type=["']module["']/i.test(html);
  const mountContainer =
    /<div[^>]+id=["'](?:app|root|__next|svelte)["'][^>]*>/i.test(html) ||
    /<body[^>]+id=["']app["']/i.test(html);

  if (lower.includes("__next_data__") || lower.includes("/_next/")) hints.add("Next.js");
  if (lower.includes("_nuxt/") || lower.includes("__nuxt")) hints.add("Nuxt");
  if (hasModuleScript && /\/assets\/[^"']+\.js/i.test(html)) hints.add("Vite-style bundle");
  if (mountContainer && /id=["']root["']/i.test(html)) hints.add("React-style mount");
  if (mountContainer && /id=["']app["']/i.test(html)) hints.add("Vue/Vite-style mount");
  if (lower.includes("ng-version")) hints.add("Angular");
  if (lower.includes("svelte")) hints.add("Svelte");
  if (/x-powered-by["']?\s*[:=]\s*["']?express/i.test(JSON.stringify(headers))) hints.add("Express");

  const sparseMarkup = visible.length < 320;
  const hasFrameworkSignal = hints.size > 0 && (scriptSources.length > 0 || hasModuleScript);
  const detected = (mountContainer && hasFrameworkSignal && sparseMarkup) || lower.includes("__next_data__");

  return {
    detected,
    title,
    frameworkHints: Array.from(hints),
    scriptCount: scriptSources.length,
    bundlesScanned: 0,
    bundlesTruncated: false,
    endpoints: [],
    apiHosts: [],
    notes: detected
      ? [
          "The server returned a client-side application shell rather than a terminal page.",
          "Navigation and link validation happen in JavaScript, which Vercel Functions cannot execute.",
          "Final client-side destination cannot be proven without a browser; no bypass is attempted.",
        ]
      : [],
  };
}
