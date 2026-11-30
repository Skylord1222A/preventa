# PREVENTA

**PREVENTA** is a full-stack operational risk-prevention and approval-gated execution platform built with TypeScript, React, Express, and persistent SQLite storage. It is structured for export to **Qoder AI** and autonomous worker deployment on **Fly.io Sprites** using a **Sprites Connector**.

---

## Core Architecture

- **Frontend (`src/`)**: React 19 + Vite + Tailwind CSS operations console with four views (`Overview`, `Findings`, `Records`, `Agent & Audit`) and an inline operator session claim/unlock workflow using in-memory `Authorization: Bearer` tokens.
- **API & Server (`server.ts`, `src/server/routes/api.ts`)**: Express server with Zod runtime input validation, security response headers, malformed JSON handling, background monitoring loop, and Vite middleware in development (static `dist/` in production) on `PORT` (default `3000` in development, `8080` in production).
- **Deterministic Risk & Intelligence Engine (`src/server/detectors/`)**:
  - **Financial Guard**: Exact and near-duplicate invoice detection (normalized invoice numbers, vendor entity normalization, PO/date/amount windows) plus unusual financial activity detection (peer outliers, `$25,000+` dual-control thresholds, past-due scheduled payouts), ignoring legitimate distinct recurring invoices.
  - **Operations Guard**: SLA breach detection, missing sign-off gates, workflow bottlenecks, and supplier performance degradation aggregation.
  - **Technology Guard**: HTTP `5xx`/`429` integration failures, error-rate and latency spikes, stale config syncs, CI build failures, dependency manifest changes, and optional live GitHub repository monitoring through direct GitHub API or a Sprites GitHub gateway (`GITHUB_REPO` plus `GITHUB_TOKEN` or `GITHUB_GATEWAY_URL`).
  - **Human Guard**: Overdue deadlines, missed commitments, contract expiry warnings, timezone mismatches, and calculation/unit anomalies.
  - **Cross-Domain Correlation**: Escalates deterministic risk scores (`0–100`) and severity bands (`low`, `medium`, `high`, `critical`) when independent signals share an entity across multiple domains.
- **Persisted Investigations & Action Guard (`src/server/services/`)**:
  - `investigationService.ts`: Synthesizes and persists structured investigation reports into SQLite (`investigations`), with optional server-side enrichment via `@google/genai` (`gemini-4-hydrogen`) when `GEMINI_API_KEY` is configured.
  - `actionGuard.ts`: Server-side execution gate blocking financial (`financial_payment`, `financial_transfer`, `financial_payout`) and destructive (`destructive_delete`, `destructive_revoke`, `destructive_state_change`) actions with HTTP `403` unless `status === 'approved'` in SQLite.
  - `operatorAuth.ts`: `scrypt` passcode hashing + HMAC-SHA256 Bearer sessions protecting all approval, execution, submission, and scan routes.
- **Persistent SQLite Storage (`src/server/db/`)**: Disk-backed `better-sqlite3` with WAL mode, foreign keys, and versioned migrations (`schema_migrations`). Explicitly rejects `:memory:`.
- **Autonomous Sprite Worker & Connector (`src/server/agent/`)**:
  - `spriteWorker.ts`: Runs standalone via `npm run agent:scan` (one-shot) or `npm run agent:worker` (continuous loop), or inside `server.ts` when `ENABLE_BACKGROUND_AGENT=true`.
  - `spritesConnector.ts`: Reads `SPRITES_CONNECTOR_URL` on the server, validates the official `api.sprites.dev` gateway format with SSRF-safe host/path checks, authenticates through the runtime-injected Sprite identity, and retries transient failures with exponential backoff; falls back cleanly to `local_loopback` mode when no external gateway URL is configured. `SPRITES_CONNECTOR_TOKEN` is optional and is not sent to the official gateway.

---

## Local Installation & Startup

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

On first run, if `PREVENTA_ADMIN_PASSCODE` is unset in your environment, use the inline **First-Run Setup: Claim Operator Access** form in the UI to register your operator name and passcode (hashed via `scrypt` in SQLite).

### Available Commands

- `npm run dev` — Start Express + Vite development server on port `3000`
- `npm run build` — Build frontend bundle into `dist/`
- `npm run start` — Run the production server on `PORT` (default `8080`)
- `npm run lint` — Run strict TypeScript check (`tsc --noEmit`)
- `npm test` — Run automated test suite (`tsx --test tests/*.test.ts`)
- `npm run agent:scan` — Run a single autonomous Sprite worker detection pass
- `npm run agent:worker` — Run continuous Fly.io Sprite worker polling loop

---

## Environment Variables (Server-Side Only)

See `.env.example` for all supported variables. Never prefix private tokens with `VITE_`.

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_PATH` | No (default `./data/preventa.db`) | Path to persistent SQLite file on disk (mount a persistent volume path in production) |
| `PORT` | No | HTTP listen port; defaults to `3000` in development and `8080` in production |
| `PREVENTA_ADMIN_PASSCODE` | No | Optional preset operator passcode (if unset, use first-run inline claim flow) |
| `SESSION_SECRET` | Recommended in prod | Signing secret for operator Bearer session tokens (falls back to ephemeral random bytes in memory) |
| `SPRITES_CONNECTOR_URL` | Required for live Sprite gateway | Exact `https://api.sprites.dev/v1/gateway/<provider>/<connection_id>/<path>` URL from the Connectors dashboard (`local_loopback` mode used if unset) |
| `SPRITES_CONNECTOR_TOKEN` | No | Optional legacy value; not sent to the official `api.sprites.dev` gateway because Sprite identity is injected by the runtime |
| `SPRITE_APP_NAME` | No | Fly.io Sprite application name identifier |
| `SPRITE_ID` | No | Sprite worker instance identifier |
| `SPRITE_AGENT_INTERVAL_MS` | No (default `60000`) | Background monitoring poll interval in milliseconds |
| `ENABLE_BACKGROUND_AGENT` | No (default `true`) | Enables periodic background scans inside `server.ts` |
| `GITHUB_REPO` | No | Optional `owner/repo` slug for live GitHub Actions build & `package.json` dependency monitoring |
| `GITHUB_GATEWAY_URL` | No | Optional `https://api.sprites.dev/v1/gateway/github/<connection_id>` base URL; when set, no raw GitHub token is required or sent |
| `GITHUB_TOKEN` | No | Optional GitHub token for direct `api.github.com` calls to private repos / higher API limits |
| `GEMINI_API_KEY` | No | Optional Gemini API key for on-demand AI investigation enrichment (`gemini-4-hydrogen`) |

---

## Integration Status & Deployment Notes

- **Verified Locally**: Persistent SQLite migrations, deterministic multi-domain risk detectors, cross-domain correlation, persisted investigation reports, operator `scrypt` auth, strict server-side `403` action guard, and local Sprite loopback scans.
- **Requires Post-Deployment / External Configuration**:
  - **Fly.io Sprite & Sprites Connector**: Provision your Sprite runtime (`https://sprites.dev/docs`), keep `DATABASE_PATH` on the Sprite's persistent filesystem, create the connector in the dashboard, grant that Sprite access, and copy the exact gateway URL into `SPRITES_CONNECTOR_URL`. Do not set `SPRITES_CONNECTOR_TOKEN` for `api.sprites.dev` gateway calls.
  - **Live GitHub Repo Monitoring**: Set `GITHUB_REPO` and either `GITHUB_GATEWAY_URL` for a Sprites GitHub connector or `GITHUB_TOKEN` for direct GitHub API access.
  - **AI Investigation Enrichment**: Set `GEMINI_API_KEY` in server secrets to enable the optional `Enrich Investigation with Gemini AI` action.
