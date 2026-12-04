# Verification and Test Matrix

Last local verification: 2026-12-04 (Asia/Singapore environment).

This document reports what was actually executed in this workspace. It does not
claim a Vercel deployment, GitHub push, or External database test that was not
performed.

## Commands run

```bash
npm install --no-audit --no-fund
npm run typecheck
npm run lint
npm test
npm run build
npm run verify
```

Local production smoke test:

```bash
PORT=3100 npm start
```

Then HTTP requests were made against `http://127.0.0.1:3100` for the pages, API
routes, a real target analysis, NDJSON streaming, history lookup, single delete,
and delete-all.

## Results

| Area | Result | Evidence |
| --- | --- | --- |
| Dependency install | PASSED | 399 packages installed; lockfile present |
| TypeScript (`tsc --noEmit`) | PASSED | 0 errors |
| ESLint | PASSED | 0 errors, 4 warnings (`react-hooks/set-state-in-effect` in client pages that fetch on mount) |
| Unit/integration tests | PASSED | 9 files, 182 tests passed |
| Production build (`next build --webpack`) | PASSED | All pages and API routes compiled |
| Local production pages | PASSED | `/`, `/analyzer`, `/history`, `/settings` returned HTTP 200; unknown route returned 404 |
| Health API | PASSED | HTTP 200, memory mode reported `degraded`, `persistent: false`, safety flags all false |
| Analyze API (JSON) | PASSED | Real target returned `needs_user_action` / `CLIENT_SIDE_APPLICATION`, `finalUrlKnown: false` |
| Analyze API (NDJSON) | PASSED | Events: `start`, `stage`, `stage`, `stage`, `complete` |
| Token redaction | PASSED | Raw `d` value absent from API responses; only length/format/mask/entropy reported |
| Allowlist rejection | PASSED | `https://example.com/` → `DOMAIN_NOT_ALLOWED` |
| Detail API | PASSED | Stored analysis returned for valid UUID |
| History search/filter | PASSED | `q=platorelay` returned matching redacted records |
| Delete one / delete all | PASSED | Records removed; history total became 0 |
| Real target observation | PASSED | Cloudflare-served Platoboost SPA shell; final destination correctly marked unknown |
| Static bundle scan | PASSED | Same-origin bundle scanned without execution; plausible endpoint strings only |
| Vercel production deployment | BLOCKED | No Vercel account/credentials or project available in this environment |
| GitHub push | BLOCKED | No authenticated GitHub remote/credentials in this environment |
| Postgres storage mode | NOT TESTED | No Postgres instance/connection string available |
| Browser E2E / visual regression | NOT TESTED | No browser automation in this environment; the app intentionally ships without a browser runtime |

## Test coverage summary

- `tests/config.test.ts` — allowlist parsing, wildcard matching, numeric clamps,
  database aliases, boolean parsing.
- `tests/ssrf.test.ts` — private/reserved IPv4 and IPv6 detection, blocked
  hostnames, URL safety, DNS validation, pinned agent creation.
- `tests/url.test.ts` — normalization, rejection cases, redaction, token format
  classification, entropy, URL flags, provider hints.
- `tests/protection.test.ts` — CAPTCHA, Cloudflare challenge, login, auth status,
  rate limit, expired evidence, static redirects, script extraction, SPA
  detection.
- `tests/client-app.test.ts` — static endpoint extraction, redaction, rejection
  of minified string fragments and standards namespaces.
- `tests/http-trace.test.ts` — terminal responses, relative/absolute redirects,
  loops, redirect limit, CAPTCHA/login/expired/blocked/error statuses, meta and
  inline-script redirects, SPA behavior, SSRF blocking, timeout, truncation,
  binary responses, progress ordering, token redaction.
- `tests/storage.test.ts` — memory mode, CRUD, search, stats, stale runs,
  failure handling, delete, capacity.
- `tests/rate-limit.test.ts` — allow/block boundaries, independent buckets,
  sliding-window expiry, headers.
- `tests/api.test.ts` — method/media/body/schema validation, allowlist and SSRF
  rejection, cross-origin rejection, detail/history/health routes, delete
  behavior, secret non-exposure.

## Notes

- Lint warnings are non-blocking and come from the standard "fetch data on mount"
  client pattern. They do not affect the build or API safety.
- The memory store is intentionally capped and non-durable. Postgres mode is
  implemented but was not exercised against a live database here.
- The real target result is a limitation of server-side HTTP analysis, not a
  test failure: the final destination only exists after client-side JavaScript
  executes, which this app deliberately does not do.
