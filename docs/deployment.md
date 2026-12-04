# Deployment

Two ways to put the project online: the console alone in mock mode, which needs no backend, or the full stack with a database, the API and a model.

## Console demo (mock mode)

The console runs entirely in the browser against deterministic fixtures: the five demo stories, the replay timeline, approvals, policy diffs and two eval runs. The login page shows the mock passcode (`larkspur-demo` unless `NEXT_PUBLIC_MOCK_PASSCODE` is set).

With the Vercel CLI, from `web/`:

```bash
vercel link --project policy-safe-action-agent
vercel deploy --prod --build-env NEXT_PUBLIC_API_MODE=mock --build-env ENABLE_EXPERIMENTAL_COREPACK=1
```

`ENABLE_EXPERIMENTAL_COREPACK=1` makes Vercel use the pnpm version pinned in `package.json`. Any static-capable Next.js host works the same way: build `web/` with `NEXT_PUBLIC_API_MODE=mock`.

## Full stack

The pieces are the ones `infra/docker-compose.yml` runs locally:

| Piece | Image or command | Notes |
|---|---|---|
| Postgres 16 | managed Postgres | `DATABASE_URL` must use the `postgresql+psycopg://` scheme; add `?sslmode=require` for most managed providers |
| Migrations and seed data | API image: `alembic upgrade head`, then `python -m psa.seed load --seed 42 --now 2026-11-21T12:00:00Z --if-empty` | Run once per deploy, before the API starts. The seed step skips a database that already has customers |
| API | `infra/api.Dockerfile` (`uvicorn psa.api.main:app` on port 8000) | |
| Follow-up worker | API image: `python -m psa.scheduler` | Optional; without it, scheduled follow-ups don't fire |
| Console | `infra/web.Dockerfile` with build args `NEXT_PUBLIC_API_URL=<public API URL>` and `NEXT_PUBLIC_API_MODE=live` | `NEXT_PUBLIC_*` values are baked in at build time |
| Model | a hosted provider reachable from the API | Free hosts have no GPU; use `groq`, `openrouter`, `huggingface` or `openai_compat` (see SETUP.md §4) |

API environment:

| Variable | Value |
|---|---|
| `DATABASE_URL` | managed Postgres URL, `postgresql+psycopg://…` |
| `DEMO_PASSCODE` | the operator passcode; pick a long random one |
| `APP_AUTH_SECRET` | 32+ random characters: `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
| `WEB_ORIGIN` | the console's public origin, for CORS (for example `https://console.example.com`) |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` | hosted model settings; the same for `SIM_LLM_*` only if evals run there |
| `STRIPE_SECRET_KEY` | an `sk_test_` key, or leave the placeholder to use the simulator. A live key stops the app |
| `REPORTS_DIR` | directory with eval report JSON files for the eval dashboard (default `evals/reports`) |
| `PSA_TRACE_EXPORTER`, `OTEL_EXPORTER_OTLP_*` | optional tracing (SETUP.md, Tracing) |

### Authentication

Every route except `/api/health` requires a bearer token. The console gets one from `POST /api/auth/demo-login` with the passcode; tokens are HMAC-signed with `APP_AUTH_SECRET` and expire after `TOKEN_TTL_SECONDS` (default 24 hours). This is a single shared operator login for a demo, not per-user accounts, and the data is synthetic. Serve both the API and the console over HTTPS.

### Checks after deploying

1. `GET /api/health` returns `{"status": "ok", …}` with the expected policy version.
2. The console login works with the passcode, and `/conversations`, `/approvals` and `/policies` load without errors.
3. The live Playwright suite passes against the deployment: `E2E_LIVE=1 E2E_LIVE_PASSCODE=<passcode> E2E_BASE_URL=<console URL> pnpm test:e2e live` (it needs at least one eval report in `REPORTS_DIR`).
