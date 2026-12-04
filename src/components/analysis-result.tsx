import type { LucideIcon } from "lucide-react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  Database,
  FileJson,
  Fingerprint,
  Globe,
  KeyRound,
  Link2,
  ListFilter,
  Lock,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Timer,
  Zap,
} from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { StatusBadge } from "@/components/status-badge";
import { cn, formatBytes, formatDuration, formatTime, metaFor } from "@/lib/format";
import type { AnalysisResult, Stage } from "@/lib/types";

const REASON_COPY: Record<string, string> = {
  TERMINAL_HTTP_RESPONSE:
    "Every observable HTTP hop was followed. The flow ended at a terminal response that Vercel could inspect.",
  CLIENT_SIDE_APPLICATION:
    "The server returned a client-side application shell. On-page navigation happens in JavaScript, which is not executed by this Vercel deployment, so the final client-side destination cannot be proven.",
  HUMAN_VERIFICATION_REQUIRED:
    "A verification check (CAPTCHA, challenge, or human-verification text) was detected. The analyzer stopped instead of attempting a bypass.",
  LOGIN_REQUIRED: "The upstream requires a signed-in session. No credentials are collected or replayed.",
  AUTH_REQUIRED: "The upstream returned an authorization challenge.",
  ACCESS_BLOCKED:
    "The upstream refused access. This may be bot protection, a geo restriction, or an access policy.",
  RATE_LIMITED: "The upstream rate limit was reached. Retry later; no bypass is attempted.",
  LINK_EXPIRED:
    "The upstream explicitly stated that this link is expired or invalid. This is based on observed text, not a guess.",
  MAX_REDIRECTS: "The redirect chain exceeded the configured safety limit.",
  REDIRECT_LOOP: "The same URL appeared twice in the redirect chain.",
  TIMEOUT: "An upstream request exceeded the configured timeout.",
  TIME_BUDGET_EXCEEDED: "The total analysis budget was exhausted before a terminal page was reached.",
  NETWORK_ERROR: "No HTTP response was received from the upstream.",
  DNS_LOOKUP_FAILED: "The destination hostname could not be resolved.",
  DOMAIN_NOT_ALLOWED: "The destination is outside the configured ALLOWED_DOMAINS allowlist.",
  PRIVATE_ADDRESS_BLOCKED: "The destination resolved to a private or reserved address and was blocked.",
  DNS_RESOLVES_PRIVATE: "DNS returned a private address; the request was blocked to prevent SSRF.",
  PRIVATE_HOSTNAME: "Internal or metadata hostnames are blocked.",
  UNSAFE_PORT: "Only ports 80 and 443 are permitted.",
  UNSAFE_SCHEME: "Only HTTP and HTTPS destinations are permitted.",
  UNSAFE_URL: "The destination URL failed the safety checks.",
  INVALID_REDIRECT: "The upstream returned a redirect that could not be parsed safely.",
  CLIENT_ABORTED: "The client stopped the analysis before it finished.",
  STALE_RUNNING: "The run stopped reporting progress and is considered stale.",
};

const SIGNAL_LABELS: Record<string, string> = {
  captcha: "CAPTCHA",
  cloudflareChallenge: "Challenge",
  loginForm: "Login form",
  verificationText: "Verification text",
  authStatus: "HTTP auth",
  rateLimited: "Rate limit",
};

function Panel({
  title,
  icon: Icon,
  action,
  children,
  className,
}: {
  title: string;
  icon: LucideIcon;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("panel overflow-hidden", className)}>
      <header className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-muted">
            <Icon size={13.5} strokeWidth={1.9} />
          </span>
          <h2 className="text-[12.5px] font-semibold tracking-[-0.01em] text-white">{title}</h2>
        </div>
        {action}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function Detail({
  label,
  value,
  mono = false,
  className,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-[10px] font-medium uppercase tracking-[0.13em] text-dim">{label}</dt>
      <dd className={cn("mt-1.5 break-words text-[12.5px] text-[#dbe3eb]", mono && "font-mono text-[11.5px]")}>
        {value || "—"}
      </dd>
    </div>
  );
}

function Flag({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "warn" | "danger" }) {
  const tones = {
    neutral: "border-white/[0.09] bg-white/[0.03] text-muted",
    warn: "border-warn/25 bg-warn/[0.07] text-warn",
    danger: "border-danger/25 bg-danger/[0.07] text-danger",
  };
  return <span className={cn("chip", tones[tone])}>{children}</span>;
}

function StageRow({ stage, isLast }: { stage: Stage; isLast: boolean }) {
  const meta = metaFor(stage.status);
  const protection = stage.protection;
  const signals = protection
    ? Object.entries(protection.signals)
        .filter(([, active]) => active)
        .map(([key]) => SIGNAL_LABELS[key] ?? key)
    : [];

  return (
    <li className="relative grid grid-cols-[22px_1fr] gap-3 pb-6 last:pb-0">
      {!isLast ? (
        <span
          aria-hidden="true"
          className="absolute bottom-0 left-[10px] top-5 w-px bg-gradient-to-b from-white/[0.14] to-white/[0.03]"
        />
      ) : null}
      <span
        className={cn(
          "relative z-10 mt-1 flex h-[22px] w-[22px] items-center justify-center rounded-full border bg-[#080c10] font-mono text-[9px] font-medium",
          meta.border,
          meta.text,
        )}
        aria-hidden="true"
      >
        {stage.index}
      </span>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={stage.status} size="sm" />
          <span className="font-mono text-[10px] text-dim">
            {stage.kind}
            {stage.httpStatus ? ` · HTTP ${stage.httpStatus}` : ""}
            {stage.durationMs != null ? ` · ${formatDuration(stage.durationMs)}` : ""}
          </span>
          <span className="ml-auto font-mono text-[9.5px] text-dim">{formatTime(stage.at)}</span>
        </div>

        <p className="mt-2 text-[12px] leading-relaxed text-[#c6d0da]">{stage.message}</p>

        <p className="mt-1.5 break-all font-mono text-[10.5px] leading-relaxed text-dim">
          {stage.url}
        </p>

        {stage.title ? (
          <p className="mt-1.5 text-[11px] text-muted">
            <span className="text-dim">Title:</span> {stage.title}
          </p>
        ) : null}

        {protection?.detected ? (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {signals.map((signal) => (
              <Flag key={signal} tone="warn">
                {signal}
              </Flag>
            ))}
          </div>
        ) : null}

        {stage.clientApp?.endpoints && stage.clientApp.endpoints.length > 0 ? (
          <div className="mt-3 rounded-xl border border-white/[0.06] bg-black/20 p-3">
            <p className="micro">Observed string literals · static scan</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {stage.clientApp.endpoints.slice(0, 10).map((endpoint) => (
                <span
                  key={endpoint}
                  className="max-w-full truncate rounded-md border border-white/[0.07] bg-white/[0.025] px-1.5 py-0.5 font-mono text-[9.5px] text-muted"
                  title={endpoint}
                >
                  {endpoint}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {stage.findings && stage.findings.length > 0 ? (
          <ul className="mt-2.5 space-y-1">
            {stage.findings.slice(0, 8).map((finding, index) => (
              <li key={`${stage.index}-${index}`} className="flex gap-2 text-[10.5px] leading-relaxed text-dim">
                <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-white/20" />
                <span className="break-words">{finding}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </li>
  );
}

export function AnalysisResultView({
  result,
  compact = false,
}: {
  result: AnalysisResult;
  compact?: boolean;
}) {
  const meta = metaFor(result.status);
  const reason = REASON_COPY[result.statusReason] ?? "The analysis finished with this status.";
  const finalLabel = result.finalUrlKnown ? "Final destination" : "Last reachable URL";

  return (
    <div className={cn("space-y-4", compact && "space-y-3")}>
      <section className="panel reveal overflow-hidden">
        <div className="relative overflow-hidden p-5 sm:p-6">
          <div
            className="pointer-events-none absolute -right-24 -top-32 h-72 w-72 rounded-full blur-3xl"
            style={{ background: "radial-gradient(circle, rgba(201,242,78,0.12), transparent 65%)" }}
            aria-hidden="true"
          />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={result.status} />
                <span className="chip">{result.host}</span>
                {result.provider ? <span className="chip text-lime/90">{result.provider.name}</span> : null}
                {result.clientApp.detected ? <Flag tone="warn">Client-side app</Flag> : null}
              </div>
              <h2 className="mt-4 text-[1.25rem] font-semibold tracking-[-0.025em] text-white">
                {meta.label}
                <span className="ml-2 font-mono text-[10px] font-normal tracking-normal text-dim">
                  {result.statusReason}
                </span>
              </h2>
              <p className="mt-2 max-w-2xl text-pretty text-[12.5px] leading-relaxed text-muted">
                {reason}
              </p>
            </div>

            <div className="grid shrink-0 grid-cols-3 gap-px overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.06]">
              {[
                { label: "Duration", value: formatDuration(result.durationMs) },
                { label: "Hops", value: String(result.stats.redirectCount) },
                { label: "Requests", value: String(result.stats.requestCount) },
              ].map((item) => (
                <div key={item.label} className="min-w-[86px] bg-[#080c10] px-3 py-3 text-center">
                  <p className="font-mono text-[15px] leading-none text-white">{item.value}</p>
                  <p className="mt-1.5 text-[9px] uppercase tracking-[0.12em] text-dim">{item.label}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="relative mt-5 flex flex-col gap-2 rounded-xl border border-white/[0.07] bg-black/25 p-3.5 sm:flex-row sm:items-center">
            <span className="micro shrink-0">{finalLabel}</span>
            <p className="min-w-0 flex-1 break-all font-mono text-[11px] leading-relaxed text-[#cbd5df]">
              {result.finalUrlRedacted ?? "—"}
            </p>
            {result.finalUrlRedacted ? (
              <CopyButton
                value={result.finalUrlRedacted}
                label="Copy URL"
                className="shrink-0 self-start sm:self-center"
              />
            ) : null}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10px] text-dim">
            <span className="inline-flex items-center gap-1.5">
              <Lock size={10} /> Token values are redacted in every stored/returned URL.
            </span>
            <span className="font-mono">id {result.id.slice(0, 8)}</span>
            <span className="font-mono">{result.createdAt}</span>
            {!result.finalUrlKnown && result.status !== "complete" ? (
              <span className="text-warn">Destination not proven</span>
            ) : null}
          </div>
        </div>

        {result.manualAction.required || result.manualAction.instructions.length > 0 ? (
          <div className="border-t border-warn/20 bg-warn/[0.045] px-5 py-4 sm:px-6">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-warn/25 bg-warn/10 text-warn">
                <AlertTriangle size={14} />
              </span>
              <div>
                <p className="text-[12px] font-semibold text-warn">
                  {result.manualAction.code ?? "Manual action"}
                </p>
                {result.manualAction.reason ? (
                  <p className="mt-1 text-[11.5px] leading-relaxed text-[#d8c9a8]">
                    {result.manualAction.reason}
                  </p>
                ) : null}
                <ul className="mt-2 space-y-1">
                  {result.manualAction.instructions.map((instruction) => (
                    <li key={instruction} className="flex gap-2 text-[11px] leading-relaxed text-[#b8ad96]">
                      <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-warn/60" />
                      {instruction}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : null}

        {result.persistence.warning ? (
          <div className="border-t border-white/[0.06] bg-black/20 px-5 py-3 text-[11px] text-warn sm:px-6">
            {result.persistence.warning}
          </div>
        ) : null}
      </section>

      <Panel
        title="Flow timeline"
        icon={Terminal}
        action={
          <span className="font-mono text-[10px] text-dim">
            {result.stages.length} stage{result.stages.length === 1 ? "" : "s"}
          </span>
        }
      >
        {result.stages.length === 0 ? (
          <p className="text-[12px] text-dim">No stages were recorded.</p>
        ) : (
          <ol className="mt-1">
            {result.stages.map((stage, index) => (
              <StageRow
                key={`${stage.index}-${stage.at}`}
                stage={stage}
                isLast={index === result.stages.length - 1}
              />
            ))}
          </ol>
        )}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="URL inspection" icon={Link2}>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
            <Detail label="Protocol" value={result.urlAnalysis.protocol.replace(":", "")} mono />
            <Detail label="Port" value={result.urlAnalysis.port} mono />
            <Detail label="Host" value={result.urlAnalysis.host} mono className="col-span-2" />
            <Detail label="Path" value={result.urlAnalysis.path} mono className="col-span-2" />
            <Detail label="Query parameters" value={String(result.urlAnalysis.queryParamCount)} mono />
            <Detail label="Sensitive params" value={String(result.urlAnalysis.flags.sensitiveParamCount)} mono />
          </dl>

          <div className="mt-4 flex flex-wrap gap-1.5">
            {result.urlAnalysis.flags.isIpLiteral ? <Flag tone="warn">IP literal</Flag> : null}
            {result.urlAnalysis.flags.nonStandardPort ? <Flag tone="warn">Non-standard port</Flag> : null}
            {result.urlAnalysis.flags.longUrl ? <Flag tone="warn">Long URL</Flag> : null}
            {result.urlAnalysis.flags.punycodeHost ? <Flag tone="warn">Punycode host</Flag> : null}
            {result.urlAnalysis.flags.hasUserInfo ? <Flag tone="danger">User info</Flag> : null}
            {result.urlAnalysis.hashPresent ? <Flag>Fragment present</Flag> : null}
            <Flag>Allowlist checked</Flag>
          </div>

          <div className="mt-4 overflow-hidden rounded-xl border border-white/[0.06]">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-white/[0.06] bg-white/[0.02]">
                  {["Key", "Pattern", "Length", "Value"].map((heading) => (
                    <th key={heading} className="px-2.5 py-2 text-[9px] font-medium uppercase tracking-[0.12em] text-dim">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.urlAnalysis.queryParams.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-2.5 py-3 text-[11px] text-dim">
                      No query parameters.
                    </td>
                  </tr>
                ) : (
                  result.urlAnalysis.queryParams.map((param) => (
                    <tr key={param.key} className="border-b border-white/[0.04] last:border-0">
                      <td className="max-w-[110px] truncate px-2.5 py-2 font-mono text-[10.5px] text-[#d5dee7]">
                        {param.key}
                      </td>
                      <td className="px-2.5 py-2 font-mono text-[9.5px] text-dim">{param.pattern}</td>
                      <td className="px-2.5 py-2 font-mono text-[10px] text-muted">{param.valueLength}</td>
                      <td className="max-w-[150px] truncate px-2.5 py-2 font-mono text-[10px] text-dim">
                        {param.sensitive ? "••••••" : param.maskedValue || "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Token inspection" icon={KeyRound}>
          {result.tokenInspection.present ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="micro">Parameter</p>
                  <p className="mt-1 font-mono text-[13px] text-white">{result.tokenInspection.paramName}</p>
                </div>
                <span className="chip border-lime/25 bg-lime/[0.07] text-lime">Opaque</span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.06]">
                {[
                  { label: "Length", value: String(result.tokenInspection.length) },
                  { label: "Format", value: result.tokenInspection.format },
                  { label: "Entropy", value: `${result.tokenInspection.entropyBitsPerChar}` },
                ].map((item) => (
                  <div key={item.label} className="bg-[#080c10] px-3 py-2.5">
                    <p className="font-mono text-[12px] text-white">{item.value}</p>
                    <p className="mt-1 text-[9px] uppercase tracking-[0.12em] text-dim">{item.label}</p>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-black/25 px-3 py-2.5">
                <span className="font-mono text-[12px] tracking-[0.18em] text-dim">
                  {result.tokenInspection.masked}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[9.5px] text-dim">
                  <Lock size={10} /> masked
                </span>
              </div>

              <ul className="mt-4 space-y-1.5">
                {result.tokenInspection.notes.map((note) => (
                  <li key={note} className="flex gap-2 text-[11px] leading-relaxed text-muted">
                    <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-lime/50" />
                    {note}
                  </li>
                ))}
              </ul>

              <div className="mt-4 rounded-xl border border-ice/15 bg-ice/[0.04] px-3 py-2.5">
                <p className="flex items-center gap-1.5 text-[10.5px] font-medium text-ice">
                  <ShieldCheck size={12} /> No decryption attempted
                </p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-[#9db8bb]">
                  Parameter <span className="font-mono">d</span> is treated as an opaque token. This
                  tool does not guess algorithms, mint tokens, or forge credentials.
                </p>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-white/[0.06] bg-black/20 p-4">
              <p className="text-[12px] font-medium text-white">No token parameter detected</p>
              <p className="mt-1 text-[11px] leading-relaxed text-dim">
                This may not be a Delta Key URL. The analyzer still follows safe HTTP redirects, but
                no token was inspected.
              </p>
            </div>
          )}
        </Panel>
      </div>

      {result.clientApp.detected ? (
        <Panel title="Client-side application" icon={Fingerprint}>
          <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <dl className="grid grid-cols-2 gap-4">
                <Detail label="Title" value={result.clientApp.title ?? "—"} />
                <Detail label="Bundles scanned" value={String(result.clientApp.bundlesScanned)} mono />
                <Detail label="Script tags" value={String(result.clientApp.scriptCount)} mono />
                <Detail label="Truncated" value={result.clientApp.bundlesTruncated ? "Yes" : "No"} mono />
              </dl>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {result.clientApp.frameworkHints.map((hint) => (
                  <Flag key={hint}>{hint}</Flag>
                ))}
              </div>
            </div>
            <div>
              <p className="micro">Reason</p>
              <ul className="mt-2 space-y-1.5">
                {result.clientApp.notes.map((note) => (
                  <li key={note} className="flex gap-2 text-[11px] leading-relaxed text-muted">
                    <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-ice/50" />
                    {note}
                  </li>
                ))}
              </ul>
              {result.clientApp.apiHosts.length > 0 ? (
                <>
                  <p className="micro mt-4">API hosts observed</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {result.clientApp.apiHosts.slice(0, 8).map((host) => (
                      <Flag key={host}>{host}</Flag>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <Panel title="Run details" icon={Activity}>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
            <Detail label="Provider" value={result.provider?.name ?? "Not identified"} />
            <Detail label="Requests" value={String(result.stats.requestCount)} mono />
            <Detail label="Redirects" value={String(result.stats.redirectCount)} mono />
            <Detail label="Bytes read" value={formatBytes(result.stats.bytesRead)} mono />
            <Detail label="Truncated bodies" value={String(result.stats.truncatedResponses)} mono />
            <Detail label="Storage" value={result.persistence.driver} mono />
            <Detail label="Timeout" value={formatDuration(result.limits.timeoutMs)} mono />
            <Detail label="Budget" value={formatDuration(result.limits.totalBudgetMs)} mono />
            <Detail label="Max redirects" value={String(result.limits.maxRedirects)} mono />
          </dl>

          <div className="mt-4 border-t border-white/[0.06] pt-3">
            <p className="micro">Allowlist applied</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {result.limits.allowedDomains.map((domain) => (
                <Flag key={domain}>{domain}</Flag>
              ))}
            </div>
          </div>

          {result.errors.length > 0 ? (
            <div className="mt-4 space-y-2">
              {result.errors.map((error, index) => (
                <div
                  key={`${error.code}-${index}`}
                  className="rounded-xl border border-danger/15 bg-danger/[0.04] px-3 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] text-danger">{error.code}</span>
                    {error.retryable ? <span className="text-[9px] text-dim">retryable</span> : null}
                  </div>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-[#c9aeb3]">{error.message}</p>
                </div>
              ))}
            </div>
          ) : null}
        </Panel>

        <Panel
          title="Raw result"
          icon={FileJson}
          action={<CopyButton value={JSON.stringify(result, null, 2)} label="Copy JSON" />}
        >
          <div className="flex flex-wrap gap-1.5">
            <Flag>{result.id}</Flag>
            <Flag>{result.finishedAt}</Flag>
            <Flag>{result.stats.stageCount} stages</Flag>
            <Flag>{result.finalUrlKnown ? "destination proven" : "destination unproven"}</Flag>
          </div>
          <pre className="mt-3 max-h-56 overflow-auto rounded-xl border border-white/[0.06] bg-black/30 p-3 font-mono text-[9.5px] leading-relaxed text-[#9fb0bf]">
            {JSON.stringify(
              {
                id: result.id,
                status: result.status,
                statusReason: result.statusReason,
                host: result.host,
                finalUrlKnown: result.finalUrlKnown,
                redirects: result.redirects,
                stats: result.stats,
                errors: result.errors,
                persistence: result.persistence,
              },
              null,
              2,
            )}
          </pre>
          <p className="mt-2 text-[10px] leading-relaxed text-dim">
            Full version includes every redacted stage, finding, and URL inspection. It never
            contains the raw token.
          </p>
        </Panel>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-1">
        <span className="inline-flex items-center gap-1.5 text-[10px] text-dim">
          <ShieldCheck size={11} /> No CAPTCHA solving · No credential capture · No token forgery
        </span>
        <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] text-dim">
          <Zap size={11} /> Vercel Node runtime
        </span>
      </div>
    </div>
  );
}

export function ResultLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[10px] text-dim">
      <span className="inline-flex items-center gap-1.5">
        <Globe size={11} /> allowlisted host
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Server size={11} /> static server fetch
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Timer size={11} /> hard timeout
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Database size={11} /> optional history
      </span>
      <span className="inline-flex items-center gap-1.5">
        <ListFilter size={11} /> SSRF filters
      </span>
    </div>
  );
}
