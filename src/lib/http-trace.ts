import { fetch as undiciFetch } from "undici";
import { scanClientBundles } from "./client-app";
import { isDomainAllowed } from "./config";
import { AppError, SsrfError, isAbortError } from "./errors";
import {
  detectClientApp,
  detectExpired,
  detectProtection,
  extractScriptSources,
  extractStaticRedirects,
  extractTitle,
} from "./protection";
import {
  assertSafeUrl,
  createPinnedAgent,
  resolvePublicAddresses,
} from "./ssrf";
import type {
  AnalysisError,
  AnalysisResult,
  ClientAppInfo,
  FlowStatus,
  ProviderHint,
  RedirectHop,
  Stage,
  StageKind,
  StageStatus,
} from "./types";
import {
  analyzeUrl,
  detectProvider,
  inspectToken,
  redactUrl,
} from "./url";

export interface TraceOptions {
  timeoutMs: number;
  totalBudgetMs: number;
  maxRedirects: number;
  maxResponseBytes: number;
  allowedDomains: string[];
  clientBundleScan: boolean;
  clientBundleMaxBytes: number;
  /** Test-only: permits loopback targets. Never set by the API route. */
  allowPrivate?: boolean;
  signal?: AbortSignal;
  onProgress?: (stage: Stage) => void;
}

interface BodyRead {
  body: string;
  bytesRead: number;
  truncated: boolean;
  contentType: string;
}

const BINARY_CONTENT_RE =
  /^(?:image|audio|video|font)\/|application\/(?:octet-stream|zip|pdf|gzip|x-protobuf)/i;

const REQUEST_HEADERS = {
  "user-agent": "DeltaKeyAutoFlow/1.0 (+authorized-flow-analysis; no-bypass)",
  accept: "text/html,application/xhtml+xml,application/json;q=0.9,text/plain;q=0.8,*/*;q=0.5",
  "accept-language": "en-US,en;q=0.8",
  "cache-control": "no-cache",
  pragma: "no-cache",
};

async function readCapped(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<{ text: string; bytesRead: number; truncated: boolean }> {
  if (!body) return { text: "", bytesRead: 0, truncated: false };
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - received;
      if (remaining <= 0) {
        truncated = true;
        break;
      }
      chunks.push(value.byteLength > remaining ? value.slice(0, remaining) : value);
      received += Math.min(value.byteLength, remaining);
      if (value.byteLength > remaining) {
        truncated = true;
        break;
      }
    }
  } finally {
    if (truncated) await reader.cancel().catch(() => undefined);
  }

  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return {
    text: new TextDecoder("utf-8", { fatal: false }).decode(merged),
    bytesRead: total,
    truncated,
  };
}

function selectedHeaders(headers: { get(name: string): string | null }): Record<string, string> {
  const keep = [
    "content-type",
    "content-length",
    "location",
    "server",
    "cf-mitigated",
    "retry-after",
    "x-powered-by",
  ];
  const selected: Record<string, string> = {};
  for (const key of keep) {
    const value = headers.get(key);
    if (value) selected[key] = value.slice(0, 512);
  }
  return selected;
}

function errorMessage(error: unknown): string {
  if (isAbortError(error)) return "The request was aborted before it completed.";
  if (error instanceof AppError) return error.message;
  return "The upstream request failed before a response was received.";
}

export async function traceFlow(inputUrl: URL, options: TraceOptions): Promise<AnalysisResult> {
  const startedAtDate = new Date();
  const startedAt = startedAtDate.toISOString();
  const started = Date.now();
  const deadline = started + options.totalBudgetMs;

  const stages: Stage[] = [];
  const redirects: RedirectHop[] = [];
  const errors: AnalysisError[] = [];
  const seen = new Set<string>();
  const protectionReasons = new Set<string>();

  const tokenInspection = inspectToken(inputUrl);
  const urlAnalysis = analyzeUrl(inputUrl, inputUrl.toString());

  let current = new URL(inputUrl.toString());
  let lastReachable = redactUrl(current);
  let finalUrlKnown = false;
  let provider: ProviderHint | null = detectProvider(current, null);
  let clientApp: ClientAppInfo = {
    detected: false,
    title: null,
    frameworkHints: [],
    scriptCount: 0,
    bundlesScanned: 0,
    bundlesTruncated: false,
    endpoints: [],
    apiHosts: [],
    notes: [],
  };
  let bytesRead = 0;
  let truncatedResponses = 0;
  let requestCount = 0;
  let stageIndex = 0;

  function pushStage(partial: Omit<Stage, "index" | "at" | "url" | "host">): Stage {
    stageIndex += 1;
    const stage: Stage = {
      index: stageIndex,
      at: new Date().toISOString(),
      url: redactUrl(current),
      host: current.hostname,
      ...partial,
    };
    stages.push(stage);
    try {
      options.onProgress?.(stage);
    } catch {
      // A disconnected stream must not break the analysis.
    }
    return stage;
  }

  pushStage({
    kind: "analysis",
    status: "ok",
    message: "URL normalized, parameters inspected, and secret values redacted.",
    findings: [
      `${urlAnalysis.queryParamCount} query parameter(s), ${urlAnalysis.flags.sensitiveParamCount} sensitive.`,
      tokenInspection.present
        ? `Token parameter "${tokenInspection.paramName}": ${tokenInspection.length} chars, ${tokenInspection.format}, entropy ${tokenInspection.entropyBitsPerChar}/char.`
        : "No token-like parameter detected.",
      provider ? `Provider hint: ${provider.name} (${provider.confidence}).` : "No provider hint from host.",
    ],
  });

  function build(status: FlowStatus, statusReason: string, forceKnown = false): AnalysisResult {
    const finishedAt = new Date().toISOString();
    const manualRequired = status === "needs_user_action";
    const reasons = Array.from(protectionReasons);

    let code: string | null = null;
    let reason: string | null = null;
    const instructions: string[] = [];

    if (manualRequired) {
      if (statusReason === "CLIENT_SIDE_APPLICATION") {
        code = "CLIENT_SIDE_APP";
        reason = "The last reachable URL is a client-side application shell.";
        instructions.push(
          "Open the last reachable URL in a normal browser and complete the on-page flow yourself.",
          "This analyzer does not execute JavaScript, solve challenges, or bypass access controls.",
          "Re-run the analysis on any new URL the application exposes after you act.",
        );
      } else if (statusReason === "LOGIN_REQUIRED") {
        code = "LOGIN_REQUIRED";
        reason = "The upstream requires an authenticated session.";
        instructions.push(
          "Sign in with your own account in a normal browser.",
          "Never share session cookies or credentials with this analyzer.",
        );
      } else {
        code = "HUMAN_VERIFICATION_REQUIRED";
        reason = reasons[0] ?? "A human verification step was detected.";
        instructions.push(
          "Open the last reachable URL in a normal browser.",
          "Complete the CAPTCHA/challenge/verification yourself.",
          "Do not automate or outsource the challenge; this tool will not bypass it.",
        );
      }
    }

    return {
      id: "",
      createdAt: startedAt,
      finishedAt,
      durationMs: Date.now() - started,
      inputUrlRedacted: redactUrl(inputUrl),
      host: inputUrl.hostname,
      status,
      statusReason,
      urlAnalysis,
      tokenInspection,
      provider,
      stages,
      redirects,
      finalUrlRedacted: lastReachable,
      finalUrlKnown: forceKnown || finalUrlKnown,
      manualAction: { required: manualRequired, code, reason, instructions },
      protection: {
        detected: reasons.length > 0,
        manualRequired: manualRequired || stages.some((stage) => stage.protection?.manualRequired),
        reasons,
      },
      clientApp,
      stats: {
        stageCount: stages.length,
        redirectCount: redirects.length,
        requestCount,
        bytesRead,
        truncatedResponses,
      },
      errors,
      limits: {
        timeoutMs: options.timeoutMs,
        totalBudgetMs: options.totalBudgetMs,
        maxRedirects: options.maxRedirects,
        maxResponseBytes: options.maxResponseBytes,
        allowedDomains: options.allowedDomains,
        clientBundleScan: options.clientBundleScan,
      },
      persistence: { driver: "unknown", stored: false, warning: null },
    };
  }

  function validateHop(url: URL): void {
    if (options.allowPrivate) {
      // Test-only mode: loopback fixtures may listen on ephemeral ports. The
      // API route never sets allowPrivate, so production traffic still gets the
      // full assertSafeUrl check (allowlist, scheme, port, hostname, IP).
      if (!isDomainAllowed(url.hostname, options.allowedDomains)) {
        throw new AppError(
          "DOMAIN_NOT_ALLOWED",
          `Destination "${url.hostname}" is not in ALLOWED_DOMAINS.`,
          422,
        );
      }
      return;
    }
    assertSafeUrl(url, options.allowedDomains);
  }

  function fail(
    status: FlowStatus,
    code: string,
    message: string,
    stageMessage: string,
    retryable = false,
    kind: StageKind = "request",
    statusOverride?: StageStatus,
  ): AnalysisResult {
    const stage = pushStage({
      kind,
      status: statusOverride ?? status,
      message: stageMessage,
    });
    errors.push({
      code,
      message,
      stageIndex: stage.index,
      retryable,
    });
    return build(status, code);
  }

  try {
    validateHop(current);
  } catch (error) {
    const appError = error instanceof AppError ? error : null;
    return fail(
      "blocked",
      appError?.code ?? "UNSAFE_DESTINATION",
      appError?.message ?? "The destination was blocked.",
      "The input URL failed the domain allowlist or SSRF checks.",
      false,
      "analysis",
      "blocked",
    );
  }

  for (;;) {
    if (Date.now() >= deadline - 250) {
      return fail(
        "error",
        "TIME_BUDGET_EXCEEDED",
        "The analysis exceeded its total time budget.",
        "Total analysis budget exhausted.",
        true,
        "analysis",
        "error",
      );
    }

    const key = current.toString();
    if (seen.has(key)) {
      return fail(
        "error",
        "REDIRECT_LOOP",
        "A redirect loop was detected.",
        "The same URL appeared twice in the redirect chain.",
        false,
        "analysis",
        "error",
      );
    }
    seen.add(key);

    try {
      validateHop(current);
    } catch (error) {
      const appError = error instanceof AppError ? error : null;
      const code = appError?.code ?? "UNSAFE_DESTINATION";
      return fail(
        "blocked",
        code,
        appError?.message ?? "The destination was blocked.",
        `Blocked before request: ${appError?.message ?? "unsafe destination"}`,
        false,
        "request",
        "blocked",
      );
    }

    let addresses;
    try {
      addresses = await resolvePublicAddresses(current.hostname, {
        allowPrivate: options.allowPrivate,
      });
    } catch (error) {
      if (error instanceof SsrfError) {
        return fail(
          "blocked",
          error.code,
          error.message,
          "DNS or address validation rejected the destination.",
          false,
          "request",
          "blocked",
        );
      }
      if (error instanceof AppError) {
        return fail(
          "error",
          error.code,
          error.message,
          "DNS resolution failed before the request could be sent.",
          true,
          "request",
          "error",
        );
      }
      return fail(
        "error",
        "DNS_LOOKUP_FAILED",
        "DNS resolution failed.",
        "DNS resolution failed before the request could be sent.",
        true,
        "request",
        "error",
      );
    }

    requestCount += 1;
    const hopStarted = Date.now();
    const remaining = deadline - Date.now();
    const requestTimeout = Math.max(1_000, Math.min(options.timeoutMs, remaining));
    const timeoutSignal = AbortSignal.timeout(requestTimeout);
    const signal = options.signal
      ? AbortSignal.any([timeoutSignal, options.signal])
      : timeoutSignal;
    const agent = createPinnedAgent(addresses);

    let response: Awaited<ReturnType<typeof undiciFetch>>;
    let bodyRead: BodyRead;
    try {
      response = await undiciFetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        dispatcher: agent,
        signal,
        headers: REQUEST_HEADERS,
      });
      const headers = selectedHeaders(response.headers);
      const contentType = headers["content-type"] ?? "unknown";
      if (BINARY_CONTENT_RE.test(contentType)) {
        await response.body?.cancel().catch(() => undefined);
        bodyRead = { body: "", bytesRead: 0, truncated: false, contentType };
      } else {
        const read = await readCapped(
          response.body as unknown as ReadableStream<Uint8Array> | null,
          options.maxResponseBytes,
        );
        bodyRead = {
          body: read.text,
          bytesRead: read.bytesRead,
          truncated: read.truncated,
          contentType,
        };
      }
    } catch (error) {
      if (options.signal?.aborted) {
        return fail(
          "error",
          "CLIENT_ABORTED",
          "The client aborted the analysis.",
          "The request was aborted by the client.",
          false,
          "request",
          "error",
        );
      }
      if (signal.aborted) {
        return fail(
          "error",
          "TIMEOUT",
          `The upstream did not respond within ${requestTimeout} ms.`,
          "Upstream request timed out.",
          true,
          "request",
          "error",
        );
      }
      return fail(
        "error",
        "NETWORK_ERROR",
        errorMessage(error),
        "No HTTP response was received from the upstream.",
        true,
        "request",
        "error",
      );
    } finally {
      agent.destroy();
    }

    const durationMs = Date.now() - hopStarted;
    bytesRead += bodyRead.bytesRead;
    if (bodyRead.truncated) truncatedResponses += 1;
    lastReachable = redactUrl(current);

    const { status } = response;
    const headers = selectedHeaders(response.headers);
    const isHtml =
      bodyRead.contentType.includes("text/html") || bodyRead.body.includes("<html");
    const title = isHtml ? extractTitle(bodyRead.body.slice(0, 300_000)) : null;
    if (title) {
      const titleProvider = detectProvider(current, title);
      if (titleProvider && (!provider || titleProvider.confidence !== "host")) {
        provider = titleProvider;
      }
    }

    const protection = detectProtection({
      status,
      headers,
      body: bodyRead.body,
      url: current.toString(),
    });
    for (const reason of protection.reasons) protectionReasons.add(reason);

    const locationHeader = response.headers.get("location");
    let nextUrl: URL | null = null;
    if (status >= 300 && status < 400 && locationHeader) {
      try {
        nextUrl = new URL(locationHeader, current);
      } catch {
        return fail(
          "error",
          "INVALID_REDIRECT",
          "The upstream returned an unparseable Location header.",
          `HTTP ${status} redirect with an invalid Location header.`,
          false,
          "request",
          "error",
        );
      }
    }

    if (nextUrl) {
      if (redirects.length >= options.maxRedirects) {
        return fail(
          "error",
          "MAX_REDIRECTS",
          `The flow exceeded the ${options.maxRedirects} redirect limit.`,
          "Redirect limit reached; the next hop was not followed.",
          false,
          "redirect",
          "error",
        );
      }
      redirects.push({
        index: redirects.length + 1,
        from: redactUrl(current),
        to: redactUrl(nextUrl),
        statusCode: status,
        evidence: "http",
      });
      lastReachable = redactUrl(nextUrl);

      try {
        validateHop(nextUrl);
      } catch (error) {
        const appError = error instanceof AppError ? error : null;
        const code = appError?.code ?? "UNSAFE_DESTINATION";
        pushStage({
          kind: "redirect",
          status: "blocked",
          message: `HTTP ${status} redirect to a destination that was blocked: ${appError?.message ?? "unsafe destination"}`,
          httpStatus: status,
          location: redactUrl(nextUrl),
          durationMs,
          contentType: bodyRead.contentType,
          title,
          protection,
          findings: [title ? `Page title: ${title}` : "No title", `Location: ${redactUrl(nextUrl)}`],
        });
        errors.push({
          code,
          message: appError?.message ?? "The redirect destination was blocked.",
          retryable: false,
        });
        return build("blocked", code, false);
      }

      pushStage({
        kind: "redirect",
        status: "redirect",
        message: `HTTP ${status} redirect to ${redactUrl(nextUrl)}`,
        httpStatus: status,
        location: redactUrl(nextUrl),
        durationMs,
        contentType: bodyRead.contentType,
        title,
        findings: [title ? `Page title: ${title}` : "No title"],
      });

      current = nextUrl;
      continue;
    }

    if (protection.manualRequired) {
      const reasonCode = protection.signals.loginForm
        ? "LOGIN_REQUIRED"
        : protection.signals.captcha || protection.signals.cloudflareChallenge
          ? "HUMAN_VERIFICATION_REQUIRED"
          : "AUTH_REQUIRED";
      pushStage({
        kind: "request",
        status: "needs_user_action",
        message: `HTTP ${status}: verification or authentication is required. Automation stopped.`,
        httpStatus: status,
        durationMs,
        contentType: bodyRead.contentType,
        title,
        protection,
        findings: protection.reasons,
      });
      errors.push({
        code: reasonCode,
        message: "A user-controlled verification step prevents automated progression.",
        retryable: false,
      });
      return build("needs_user_action", reasonCode);
    }

    const expired = detectExpired(status, bodyRead.body, bodyRead.contentType);
    if (expired.expired || status === 410) {
      pushStage({
        kind: "terminal",
        status: "expired",
        message: expired.evidence
          ? `Expired/invalid link evidence: "${expired.evidence}".`
          : "HTTP 410 Gone indicates the resource is no longer available.",
        httpStatus: status,
        durationMs,
        contentType: bodyRead.contentType,
        title,
        protection,
        findings: expired.evidence ? [`Matched text: ${expired.evidence}`] : ["HTTP 410"],
      });
      errors.push({
        code: "LINK_EXPIRED",
        message: "The upstream explicitly indicates that this link is expired or invalid.",
        retryable: false,
      });
      return build("expired", "LINK_EXPIRED", false);
    }

    if (protection.blocked || status === 403 || status === 429) {
      const code = status === 429 ? "RATE_LIMITED" : "ACCESS_BLOCKED";
      pushStage({
        kind: "terminal",
        status: "blocked",
        message:
          status === 429
            ? "HTTP 429: the upstream rate limit blocked the request."
            : "HTTP 403: the upstream denied access.",
        httpStatus: status,
        durationMs,
        contentType: bodyRead.contentType,
        title,
        protection,
        findings: protection.reasons,
      });
      errors.push({
        code,
        message:
          status === 429
            ? "The upstream rate limit prevented further analysis."
            : "The upstream access control prevented further analysis.",
        retryable: status === 429,
      });
      return build("blocked", code, false);
    }

    if (isHtml) {
      const staticRedirects = extractStaticRedirects(bodyRead.body, current.toString());
      const meta = staticRedirects[0];
      if (meta) {
        if (redirects.length >= options.maxRedirects) {
          return fail(
            "error",
            "MAX_REDIRECTS",
            `The flow exceeded the ${options.maxRedirects} redirect limit.`,
            "Static redirect limit reached; the next hop was not followed.",
            false,
            "redirect",
            "error",
          );
        }
        let metaUrl: URL | null = null;
        try {
          metaUrl = new URL(meta.url);
        } catch {
          metaUrl = null;
        }
        if (metaUrl) {
          redirects.push({
            index: redirects.length + 1,
            from: redactUrl(current),
            to: redactUrl(metaUrl),
            statusCode: status,
            evidence: meta.evidence,
          });
          lastReachable = redactUrl(metaUrl);
          try {
            validateHop(metaUrl);
          } catch (error) {
            const appError = error instanceof AppError ? error : null;
            const code = appError?.code ?? "UNSAFE_DESTINATION";
            pushStage({
              kind: "redirect",
              status: "blocked",
              message: `Static ${meta.evidence.replace("_", " ")} redirect was blocked: ${appError?.message ?? "unsafe destination"}`,
              httpStatus: status,
              location: redactUrl(metaUrl),
              durationMs,
              contentType: bodyRead.contentType,
              title,
              protection,
            });
            errors.push({ code, message: appError?.message ?? "Blocked destination.", retryable: false });
            return build("blocked", code, false);
          }
          pushStage({
            kind: "redirect",
            status: "redirect",
            message: `Static ${meta.evidence.replace("_", " ")} redirect detected to ${redactUrl(metaUrl)}.`,
            httpStatus: status,
            location: redactUrl(metaUrl),
            durationMs,
            contentType: bodyRead.contentType,
            title,
            protection,
            findings: ["Detected in server-returned HTML; no JavaScript was executed."],
          });
          current = metaUrl;
          continue;
        }
      }
    }

    const detectedClient = isHtml
      ? detectClientApp(bodyRead.body, headers, current.toString(), title)
      : clientApp;

    if (detectedClient.detected) {
      clientApp = detectedClient;
      pushStage({
        kind: "terminal",
        status: "needs_user_action",
        message:
          "A client-side application shell was returned. Navigation occurs in JavaScript, which Vercel Functions cannot execute.",
        httpStatus: status,
        durationMs,
        contentType: bodyRead.contentType,
        title,
        protection,
        clientApp,
        findings: [
          ...detectedClient.notes,
          ...(detectedClient.frameworkHints.length > 0
            ? [`Framework hints: ${detectedClient.frameworkHints.join(", ")}`]
            : []),
        ],
      });

      if (options.clientBundleScan && detectedClient.scriptCount > 0) {
        const scanBudget = Math.max(1_000, deadline - Date.now());
        if (scanBudget > 1_500) {
          clientApp = await scanClientBundles(
            {
              pageUrl: current,
              scripts: extractScriptSources(bodyRead.body, current.toString()),
              maxBytes: options.clientBundleMaxBytes,
              timeoutMs: Math.min(scanBudget, 8_000),
              signal: options.signal,
              allowPrivate: options.allowPrivate,
            },
            clientApp,
          );
          pushStage({
            kind: "inspection",
            status: "ok",
            message: `Static bundle inspection completed (${clientApp.bundlesScanned} bundle(s), no execution).`,
            findings: [
              ...(clientApp.endpoints.length > 0
                ? [`Observed string literals: ${clientApp.endpoints.slice(0, 6).join(", ")}`]
                : ["No endpoint-like string literals extracted."]),
              ...clientApp.notes.slice(-1),
            ],
            clientApp,
          });
        }
      }

      return build("needs_user_action", "CLIENT_SIDE_APPLICATION");
    }

    if (status >= 200 && status < 300) {
      pushStage({
        kind: "terminal",
        status: "complete",
        message: `Terminal HTTP ${status} response reached.`,
        httpStatus: status,
        durationMs,
        contentType: bodyRead.contentType,
        title,
        protection,
        findings: [
          title ? `Page title: ${title}` : "No HTML title",
          `Content-Type: ${bodyRead.contentType}`,
          ...(bodyRead.truncated ? ["Response body was truncated at the configured byte limit."] : []),
        ],
      });
      finalUrlKnown = true;
      return build("complete", "TERMINAL_HTTP_RESPONSE", true);
    }

    pushStage({
      kind: "terminal",
      status: "error",
      message: `HTTP ${status} did not produce a terminal page or a usable redirect.`,
      httpStatus: status,
      durationMs,
      contentType: bodyRead.contentType,
      title,
      protection,
      findings: protection.reasons,
    });
    errors.push({
      code: `HTTP_${status}`,
      message: `The upstream returned HTTP ${status}.`,
      retryable: status >= 500,
    });
    return build("error", `HTTP_${status}`);
  }
}

export function createAnalysisError(code: string, message: string, retryable = false): AnalysisError {
  return { code, message, retryable };
}
