# Delta Key Auto Flow

A Vercel-native flow analyzer for Delta Key / Platoboost-style links such as:

```text
https://auth.platorelay.com/a?d=TOKEN
```

It validates the input, applies SSRF and allowlist protections, follows HTTP
redirects manually, inspects each reachable stage, detects verification walls and
client-side application shells, and reports exactly how far automation can
honestly go. It never solves CAPTCHAs, bypasses access controls, executes
JavaScript, or invents a final destination.

Built with Next.js App Router, React, TypeScript, Tailwind CSS, Lucide icons,
Zod, and Vercel Functions. No VPS, no separate backend, no Playwright, no
persistent Chromium, and no persistent local filesystem are required.

---

## What it does

- Normalizes and validates Delta Key URLs.
- Inspects the token parameter (`d`) format, length, and entropy **without
  decoding, decrypting, or forging it**.
- Follows only allowed redirects, re-checking SSRF rules on every hop.
- Detects redirect loops, redirect limits, timeouts, and oversized responses.
- Detects CAPTCHA, Cloudflare challenges, login forms, 401/403/429 responses,
  and explicit expired-link evidence.
- Detects client-side application shells (Vite/React/Vue/Next-style) and states
  that the final client-side destination cannot be proven without a browser.
- Optionally performs a **static text scan** of same-origin public JavaScript
  bundles to list plausible endpoint strings. JavaScript is never executed.
- Stores redacted history in Postgres when configured, otherwise in a capped
  in-memory store with a visible non-persistence warning.
- Streams progress to the analyzer UI as NDJSON while the analysis runs.

## What it deliberately does not do

- It does not execute page JavaScript.
- It does not render or drive a browser.
- It does not solve CAPTCHA or verification challenges.
- It does not submit login forms or collect credentials.
- It does not store cookies or authenticated sessions.
- It does not decrypt, decode, or forge the `d` token.
- It does not claim a final destination when the flow ends in a client-side app.

For `https://auth.platorelay.com/a?d=TEST`, the live page is a Cloudflare-served
Platoboost SPA shell with no server redirect. The honest result is
`needs_user_action` with reason `CLIENT_SIDE_APPLICATION`, not a fabricated final
URL.

---

## Pages

| Route | Purpose |
| --- | --- |
| `/` | Dashboard: API status, recent runs, aggregate stats, quick analyzer link |
| `/analyzer` | URL input, live NDJSON stage console, full result view |
| `/history` | Searchable/filterable stored analyses, delete actions |
| `/history/[id]` | Stored analysis detail |
| `/settings` | Runtime configuration, storage mode, environment readiness, safety notes |

## API

All API routes run on the Node.js runtime.

### `POST /api/analyze`

Request:

```json
{ "url": "https://auth.platorelay.com/a?d=TEST", "deepScan": true }
```

`deepScan` is optional (default `true`). Setting it to `false` disables the
static bundle scan for that run.

Response (`application/json`):

```json
{
  "ok": true,
  "requestId": "…",
  "data": {
    "id": "…",
    "status": "needs_user_action",
    "result": { "...": "AnalysisResult" },
    "storage": { "driver": "memory", "stored": true, "warning": null }
  }
}
```

Progress streaming: send `Accept: application/x-ndjson`. The response is a
newline-delimited stream of `start`, `stage`, `complete`, or `error` events.

Errors use a consistent envelope with `ok: false`, `requestId`, and
`error.code` / `error.message`. Validation errors include `error.details.issues`.

### `GET /api/analyze/[id]`

Returns one stored analysis. Rejects non-UUID ids and returns `404` when absent.

### `GET /api/history`

Query parameters:

- `limit` — 1–100 (default 30)
- `status` — `all`, `complete`, `needs_user_action`, `blocked`, `expired`,
  `error`, or `running`
- `q` — search in redacted URL, host, or final URL

Returns `items`, `total`, aggregate `stats`, storage health, and applied filters.

### `DELETE /api/history`

- `DELETE /api/history?id=UUID` deletes one record.
- `DELETE /api/history` deletes all records.

### `GET /api/health`

Reports runtime, storage mode, public configuration, safety flags, and limits.
Memory mode is reported as `degraded` because history is not durable across cold
starts or across multiple Function instances.

---

## Environment variables

Copy `.env.example` to `.env.local` for local development. In production, set
these in the Vercel Dashboard under **Project → Settings → Environment
Variables**, then **redeploy** so the new values take effect.

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `NODE_ENV` | Recommended | `development` | Use `production` on Vercel |
| `APP_URL` | Recommended | empty | Canonical origin, e.g. `https://your-app.vercel.app` |
| `DATABASE_URL` | Optional | empty | Postgres connection string for durable history |
| `MAX_REQUESTS_PER_MINUTE` | Recommended | `20` | Best-effort per-instance rate limit |
| `REQUEST_TIMEOUT` | Recommended | `12000` | Per-request upstream timeout (ms) |
| `MAX_REDIRECTS` | Recommended | `10` | Maximum redirect hops |
| `MAX_RESPONSE_BYTES` | Optional | `524288` | Max response bytes read per hop |
| `MAX_REQUEST_BODY_BYTES` | Optional | `8192` | Max incoming JSON body |
| `ALLOWED_DOMAINS` | Required in practice | Delta defaults | Comma-separated destination allowlist |
| `ANALYSIS_TIME_BUDGET` | Optional | `35000` | Total analysis budget (ms) |
| `RATE_LIMIT_WINDOW_MS` | Optional | `60000` | Rate-limit window (ms) |
| `CLIENT_BUNDLE_SCAN` | Optional | `true` | Enable static same-origin bundle scan |
| `CLIENT_BUNDLE_MAX_BYTES` | Optional | `196608` | Max bytes scanned per bundle |
| `STORAGE_DRIVER` | Optional | `auto` | `auto`, `postgres`, or `memory` |

`POSTGRES_URL`, `POSTGRES_PRISMA_URL`, and `NEON_DATABASE_URL` are also accepted
as database URL aliases, which helps with Vercel/Neon integrations.

### Allowlist behavior

- Exact entries match one hostname.
- `*.example.com` matches both `example.com` and subdomains.
- `*` allows any public hostname, but SSRF and private-address protections still
  apply.
- Empty or entirely malformed input falls back to the Delta defaults:
  `auth.platorelay.com, platorelay.com, *.platorelay.com`.

If you analyze links on another provider, add that provider's hosts explicitly.
Wildcards are intentionally limited to one suffix level.

### Persistent history with Postgres

The app works without a database, but history is then limited to a warm Function
instance. For durable history:

1. Create a Postgres database (Vercel Marketplace, Neon, or another provider).
2. Set `DATABASE_URL` (or use the integration-provided variable).
3. Redeploy.
4. Check `GET /api/health`; storage should report `postgres` and `persistent: true`.

The app creates its history table lazily and stores only redacted URLs and
analysis metadata.

---

## Local development

Requirements: Node.js 20.18.1+ and npm.

```bash
npm install
cp .env.example .env.local
# edit .env.local if needed
npm run dev
```

Open `http://localhost:3000`.

### Production build locally

```bash
npm run build
npm start
```

### Verification commands

```bash
npm run typecheck
npm run lint
npm test
npm run verify   # typecheck + lint + tests + production build
```

Tests use Vitest and local HTTP fixtures. They cover URL validation and
redaction, private/reserved IP detection, SSRF decisions, redirects, redirect
loops and limits, CAPTCHA/login/expired detection, SPA detection, bundle text
extraction, storage behavior, rate limiting, API validation, cross-origin
blocking, history CRUD, and health reporting.

---

## Security model

- **Allowlist first:** every input URL and every redirect hop must match
  `ALLOWED_DOMAINS`.
- **Private address blocking:** loopback, RFC1918, CGNAT, link-local,
  multicast, documentation, benchmarking, and cloud metadata ranges are blocked
  for IPv4 and IPv6.
- **DNS rebinding mitigation:** hostnames are resolved once, every returned
  address is validated, and the validated address is pinned for the actual TCP
  connection via an undici agent.
- **Manual redirects:** redirects are followed one hop at a time and revalidated;
  loops and limits stop the run.
- **No credential handling:** URLs containing userinfo are rejected. No cookies
  are stored, and no login forms are submitted.
- **Token safety:** the full `d` value is never returned or persisted; only
  length, format, entropy, and a mask are reported.
- **Bounded work:** request timeouts, a total analysis budget, redirect limits,
  response-size caps, body-size caps, and rate limits.
- **Safe headers:** CSP, HSTS in production, `X-Content-Type-Options`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP/CORP, and
  `Cache-Control: no-store` on APIs.
- **Same-origin API guard:** browser requests with a cross-site
  `Origin`/`Sec-Fetch-Site` are rejected.
- **No secrets in responses or logs:** database URLs are never exposed; logs
  contain request ids, hosts, statuses, and durations, not tokens.

Rate limiting is best-effort per Function instance. Vercel may run multiple
isolated instances, so it is an abuse guard, not a global quota.

---

## Vercel deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for the full GitHub → Vercel → environment
variables → deploy → verification walkthrough. Short version:

```bash
git init
git add .
git commit -m "Delta Key Auto Flow"
git branch -M main
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

Then import the repository at Vercel, add the environment variables, deploy, and
verify `/api/health`, the pages, and `POST /api/analyze` in production.

Everything runs on Vercel Functions. There is no separate server to deploy.

---

## Project structure

```text
src/
  app/
    api/analyze/route.ts        JSON + NDJSON analysis endpoint
    api/analyze/[id]/route.ts   Stored analysis detail
    api/history/route.ts        History list + delete
    api/health/route.ts         Health and public configuration
    analyzer/page.tsx           Live analyzer UI
    history/…                   History list and detail
    settings/page.tsx           Runtime configuration view
    page.tsx                    Dashboard
  components/                   Shared UI components
  lib/
    http-trace.ts               Redirect/SSRF/SPA engine
    ssrf.ts                     IP validation and pinned DNS agent
    protection.ts               CAPTCHA/login/expiry/SPA detection
    client-app.ts               Static bundle text scanner
    storage.ts                  Postgres + memory abstraction
    rate-limit.ts               Sliding-window limiter
    url.ts                      URL validation, redaction, token inspection
    config.ts                   Environment parsing
    types.ts                    Shared types
tests/                          Vitest unit and integration tests
```

---

## Honest limitations

- A server-side HTTP client cannot see where client-side JavaScript navigates.
  When a flow ends in an SPA shell, the result is `needs_user_action` and the
  final URL is marked unknown.
- Static bundle scanning is text matching, not execution. It can miss dynamically
  constructed endpoints and can include unused literals.
- CAPTCHA, login, and anti-bot walls require the user to act in a real browser.
- Short-lived tokens may expire between analysis runs.
- Memory-mode history is not durable across cold starts and is not shared between
  concurrent Function instances.
- Rate limiting is per instance and best-effort.
- The app analyzes flows; it does not grant rewards, redeem keys, or guarantee
  that a destination is legitimate.

## License

MIT. See [LICENSE](./LICENSE).
