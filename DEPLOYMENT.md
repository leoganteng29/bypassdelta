# Deployment Guide — GitHub to Vercel

This app is designed to run entirely on Vercel:

- Next.js App Router pages and Route Handlers
- Vercel Functions on the Node.js runtime
- Fetch/Streams for upstream requests and NDJSON progress
- Optional Vercel Postgres/Neon for durable history

There is no VPS, Railway, Render, Heroku, external browser service, Playwright, or
persistent Chromium deployment. Do not deploy the API separately.

---

## 1. Prerequisites

- A GitHub account.
- A Vercel account.
- Node.js 20.18.1+ and npm locally (for validation before pushing).
- Optional: a Postgres database if you want durable history.

Confirm the project builds locally:

```bash
npm install
npm run verify
```

`npm run verify` runs type checking, ESLint, Vitest, and a production build.

---

## 2. Push the project to GitHub

From the project root:

```bash
git init
git add .
git commit -m "Delta Key Auto Flow"
git branch -M main
git remote add origin https://github.com/<YOUR_ACCOUNT>/<YOUR_REPO>.git
git push -u origin main
```

Never commit `.env`, `.env.local`, `node_modules`, or `.next`. The included
`.gitignore` already excludes them.

If the repository already exists, skip `git init`/`git remote add` and push to the
existing remote instead.

---

## 3. Import the repository into Vercel

1. Sign in to <https://vercel.com>.
2. Choose **Add New → Project**.
3. Select the GitHub repository.
4. Framework preset: **Next.js** (detected automatically).
5. Root directory: the repository root.
6. Build command: leave the default (`next build`).
7. Output directory: leave the default.
8. Do not add a separate server or external backend.

The repository includes `vercel.json` with:

- `framework: "nextjs"`
- region `sin1`
- `maxDuration: 60` for `POST /api/analyze`
- shorter durations for the read-only API routes

Vercel uses the Node.js runtime for all API routes because each route exports
`runtime = "nodejs"`.

---

## 4. Configure environment variables

In Vercel: **Project → Settings → Environment Variables**.

At minimum, set the variables needed by your deployment. Apply them to
**Production**, **Preview**, and **Development** as appropriate.

| Variable | Example | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | Set for Production |
| `APP_URL` | `https://your-project.vercel.app` | Canonical origin, no trailing slash |
| `DATABASE_URL` | `postgres://…` | Optional; enables durable history |
| `MAX_REQUESTS_PER_MINUTE` | `20` | Per-instance best-effort limit |
| `REQUEST_TIMEOUT` | `12000` | Milliseconds |
| `MAX_REDIRECTS` | `10` | Redirect hop limit |
| `MAX_RESPONSE_BYTES` | `524288` | Per-response read cap |
| `MAX_REQUEST_BODY_BYTES` | `8192` | Incoming JSON body cap |
| `ALLOWED_DOMAINS` | `auth.platorelay.com,platorelay.com,*.platorelay.com` | Required for every fetched host |
| `ANALYSIS_TIME_BUDGET` | `35000` | Total analysis budget in ms |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window |
| `CLIENT_BUNDLE_SCAN` | `true` | Static same-origin bundle text scan |
| `CLIENT_BUNDLE_MAX_BYTES` | `196608` | Bundle scan cap |
| `STORAGE_DRIVER` | `auto` | `auto`, `postgres`, or `memory` |

`POSTGRES_URL`, `POSTGRES_PRISMA_URL`, and `NEON_DATABASE_URL` are accepted as
database URL aliases.

### Important: redeploy after changing variables

Vercel Functions read environment variables at runtime, but a running deployment
is not automatically restarted with new values. After adding or changing
variables, open **Deployments → … → Redeploy** (or push a new commit) and wait
for the new deployment to become Ready. Then check `/api/health` to confirm the
new configuration.

### Allowlist examples

Only allow hosts you actually need:

```text
auth.platorelay.com,platorelay.com,*.platorelay.com
```

`*.platorelay.com` matches the apex `platorelay.com` and subdomains. Lookalike
suffixes such as `evilplatorelay.com` do not match. A literal `*` allows any
public host, but SSRF checks still block private/reserved addresses.

### Database setup

If `DATABASE_URL` is empty:

- The app runs in memory mode.
- History is limited to a warm Function instance.
- `/api/health` reports `degraded` and `persistent: false`.
- The UI displays a non-persistence warning.

To enable durable history:

1. Create a Postgres database (Vercel Marketplace, Neon, or another provider).
2. Copy the connection string.
3. Add it as `DATABASE_URL` in Vercel.
4. Redeploy.
5. Open `/api/health` and confirm `storage.driver` is `postgres` and
   `storage.persistent` is `true`.

The app creates its table lazily on first use.

---

## 5. Deploy

1. Click **Deploy**.
2. Watch the build log until the deployment is **Ready**.
3. If the build fails, open the log and check:
   - Node version compatibility
   - TypeScript errors
   - Missing environment variables
   - Whether `npm install` completed

A successful build should show these routes:

```text
○ /
○ /analyzer
○ /history
ƒ /history/[id]
○ /settings
ƒ /api/analyze
ƒ /api/analyze/[id]
ƒ /api/health
ƒ /api/history
```

`ƒ` routes run as Vercel Functions.

---

## 6. Production verification

Replace `https://YOUR-PROJECT.vercel.app` with the real deployment URL.

### 6.1 Health check

```bash
curl -sS https://YOUR-PROJECT.vercel.app/api/health
```

Expected:

- HTTP 200
- `"ok": true`
- `"status": "ok"` with Postgres, or `"degraded"` in memory mode
- `safety` flags all `false`
- no database URL or token in the response

### 6.2 Pages

```bash
curl -sSI https://YOUR-PROJECT.vercel.app/
curl -sSI https://YOUR-PROJECT.vercel.app/analyzer
curl -sSI https://YOUR-PROJECT.vercel.app/history
curl -sSI https://YOUR-PROJECT.vercel.app/settings
```

All should return HTTP 200. Open them in a browser and confirm the layout is
responsive and the API status panel loads.

### 6.3 JSON analysis

```bash
curl -sS -X POST https://YOUR-PROJECT.vercel.app/api/analyze \
  -H 'content-type: application/json' \
  -H 'accept: application/json' \
  --data '{"url":"https://auth.platorelay.com/a?d=TEST"}'
```

Expected for the current live target:

- HTTP 200
- `status: "needs_user_action"`
- `statusReason: "CLIENT_SIDE_APPLICATION"`
- `finalUrlKnown: false`
- no raw `d` token value in the response

A different result is acceptable if the target changes, but the response must
remain internally consistent and must not fabricate a final destination.

### 6.4 Streaming analysis

```bash
curl -N -X POST https://YOUR-PROJECT.vercel.app/api/analyze \
  -H 'content-type: application/json' \
  -H 'accept: application/x-ndjson' \
  --data '{"url":"https://auth.platorelay.com/a?d=TEST"}'
```

Expected event sequence:

```text
{"type":"start",...}
{"type":"stage",...}
...
{"type":"complete",...}
```

### 6.5 History

```bash
curl -sS 'https://YOUR-PROJECT.vercel.app/api/history?limit=5'
```

Then use the returned id:

```bash
curl -sS https://YOUR-PROJECT.vercel.app/api/analyze/<ID>
curl -sS -X DELETE 'https://YOUR-PROJECT.vercel.app/api/history?id=<ID>'
```

### 6.6 Safety checks

```bash
# Non-allowlisted host must be rejected
curl -sS -X POST https://YOUR-PROJECT.vercel.app/api/analyze \
  -H 'content-type: application/json' \
  --data '{"url":"https://example.com/"}'

# Wrong content type must be rejected
curl -sS -X POST https://YOUR-PROJECT.vercel.app/api/analyze \
  -H 'content-type: text/plain' \
  --data 'hello'

# Cross-site browser request must be rejected
curl -sS -X POST https://YOUR-PROJECT.vercel.app/api/analyze \
  -H 'content-type: application/json' \
  -H 'origin: https://evil.example' \
  -H 'sec-fetch-site: cross-site' \
  --data '{"url":"https://auth.platorelay.com/a?d=TEST"}'
```

Expected codes: `DOMAIN_NOT_ALLOWED`, `UNSUPPORTED_MEDIA_TYPE`, and
`CROSS_ORIGIN_BLOCKED`.

---

## 7. Logs and monitoring

Use **Vercel → Project → Logs** (or the deployment’s Functions tab).

Structured log events include:

- `analyze.complete` — request id, analysis id, host, status, duration, stored
- `analyze.stream.complete`
- `analyze.rejected` — request id, host, error code, HTTP status
- `analyze.stream.failed`

Logs intentionally exclude token values and database URLs. If you need more
debugging, do not add raw URLs or tokens to logs; add the request id and error
code instead.

Useful checks:

- Function duration close to the configured budget
- `TIMEOUT`, `MAX_REDIRECTS`, `REDIRECT_LOOP`, or `DNS_LOOKUP_FAILED` trends
- `RATE_LIMITED` spikes
- Storage health changes after database changes

---

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `DOMAIN_NOT_ALLOWED` | Target host not in `ALLOWED_DOMAINS` | Add the exact host or a scoped wildcard, then redeploy |
| `PRIVATE_ADDRESS_BLOCKED` / `DNS_RESOLVES_PRIVATE` | Host resolves to a private/reserved IP | Expected security behavior; use a public target |
| `DNS_LOOKUP_FAILED` | DNS/network failure | Retry; check the target host |
| `TIMEOUT` | Upstream slow or blocking | Increase `REQUEST_TIMEOUT` within limits, or retry later |
| History disappears | Memory mode / cold start | Configure `DATABASE_URL` and redeploy |
| Health says `degraded` | No persistent database | Expected in memory mode; configure Postgres for durability |
| Cross-origin error in browser | `Origin`/`Sec-Fetch-Site` mismatch | Use the deployment’s own origin and redeploy after changing `APP_URL` |
| New environment variables ignored | Deployment not restarted | Redeploy the project |
| Build fails locally on unusual ARM/Termux setups | Native optional dependency mismatch | Build on a standard Node 20+ environment or Vercel; exclude `node_modules` from the repository |

---

## 9. Deployment boundaries

- The analyzer observes HTTP behavior. It cannot prove a destination that only
  exists after client-side JavaScript navigation.
- It does not bypass CAPTCHA, login, Cloudflare challenges, or access controls.
- Memory mode is not durable and is not shared across Function instances.
- Rate limiting is per instance and best-effort.
- No external browser or backend is part of this deployment.

For the product overview, API reference, and security model, see
[README.md](./README.md).
