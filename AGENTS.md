# AGENTS.md — PREVENTA Architecture & Engineering Invariants

PREVENTA is a full-stack risk-prevention and approval-gated operations platform designed for export to **Qoder** and autonomous execution on a **Fly.io Sprite** via a **Sprites Connector**.

## 1. Folder Responsibilities

- `server.ts`
  - Express HTTP server entrypoint. Initializes SQLite, runs schema migrations, seeds initial records if empty, executes an initial scan if needed, attaches security headers & JSON error handlers, optionally runs the periodic background agent loop (`ENABLE_BACKGROUND_AGENT`), mounts `/api/*` routes, and serves Vite middleware in development or `dist/` in production on `PORT` (default `3000` in development, `8080` in production).
- `src/shared/`
  - `types.ts`: Strict TypeScript domain contracts shared between server and client. No `any`.
  - `schemas.ts`: Zod runtime input-validation schemas for all API endpoints.
- `src/server/db/`
  - `connection.ts`: Persistent SQLite connection (`better-sqlite3`, WAL mode, foreign keys). Explicitly rejects `:memory:` and fails loudly rather than falling back to in-memory arrays.
  - `migrations.ts`: Idempotent versioned schema migrations (`v1` core tables, `v2` `investigations`, `operator_auth`, `deadlines.category`, `agent_runs.retry_count`/`error_detail`).
  - `repositories.ts`: Parameterized SQLite data-access layer (`PreventaRepository`). No string-concatenated SQL.
  - `seed.ts`: Deterministic initial seed dataset covering duplicate invoices, near-duplicate invoices, legitimate distinct recurring invoices, operational tasks, technology events (including dependency change), and deadlines/commitments/contract expiries.
- `src/server/detectors/`
  - `scoring.ts`: Deterministic `0–100` scoring, severity banding (`low` 0–29, `medium` 30–59, `high` 60–84, `critical` 85–100), entity normalization, and cross-domain correlation (`+10` escalation points per correlated sibling domain, capped at `+24`).
  - `duplicateInvoiceDetector.ts`: Exact/near-duplicate invoice matching and unusual financial activity detection (peer outliers, `$25,000+` thresholds, past-due scheduled payouts).
  - `operationalRiskDetector.ts`: SLA breaches, approaching SLAs, missing sign-offs, blocked workflow stages, and supplier performance degradation aggregation.
  - `technologyRiskDetector.ts`: HTTP `5xx`/`429` failures, elevated error rates (`>= 5%`), latency spikes (`>= 1500ms`), stale config syncs (`>= 48h`), CI build failures, and dependency changes.
  - `deadlineHumanErrorDetector.ts`: Overdue/approaching deadlines, missed commitments, contract expiry warnings, timezone mismatches, calculation discrepancies, and unit mismatches.
  - `engine.ts`: Orchestrates all detectors, cross-domain correlation, finding upserts, and persisted deterministic investigations.
- `src/server/services/`
  - `actionGuard.ts`: Server-side execution gate. Strictly blocks financial and destructive actions with HTTP `403` unless `status === 'approved'` in SQLite. Records every block, decision, and execution in `audit_logs`.
  - `operatorAuth.ts`: `scrypt` passcode hashing, `PREVENTA_ADMIN_PASSCODE` override, first-run atomic claim flow, and HMAC-SHA256 Bearer session verification protecting all mutating routes.
  - `investigationService.ts`: Persists deterministic investigation reports and optional server-side `@google/genai` (`gemini-4-hydrogen`) AI investigation enrichment with prompt-injection delimiters and Zod output validation.
- `src/server/agent/`
  - `spritesConnector.ts`: Reads `SPRITES_CONNECTOR_URL`, optional `SPRITES_CONNECTOR_TOKEN`, `SPRITE_APP_NAME`, `SPRITE_ID`, and `OUTBOUND_GATEWAY_TIMEOUT_MS` strictly on the server, validates the official `api.sprites.dev` gateway URL with SSRF-safe host/path checks, uses runtime-injected Sprite identity without sending a bearer token to the official gateway, retries transient errors with exponential backoff, and supports `local_loopback` mode.
  - `githubMonitor.ts`: Optional server-side GitHub REST API poller (`GITHUB_REPO` plus direct `GITHUB_TOKEN` or Sprites `GITHUB_GATEWAY_URL`) ingesting CI workflow failures and `package.json` dependency updates into `tech_events`.
  - `spriteWorker.ts`: Autonomous Sprite agent runner (`npm run agent:scan` / `npm run agent:worker` / `POST /api/agent/scan`).
- `src/server/routes/`
  - `api.ts`: Validated REST endpoints with `requireOperatorAuth` on all state-mutating routes.
- `tests/`
  - `preventa.test.ts`: Automated test suite (`npm test`) covering DB persistence, detectors, correlation, auth, action guard, and API validation.
  - `spritesConnector.test.ts`: Gateway URL validation, Sprite-identity dispatch, and GitHub gateway routing tests.

## 2. Non-Negotiable Invariants

1. **No In-Memory Fallback**: Database persistence must always use disk-backed SQLite (`DATABASE_PATH`, default `./data/preventa.db`).
2. **Strict Action Guard & Auth**: Protected financial and destructive actions must NEVER execute unless authenticated via `requireOperatorAuth` AND `risk_findings.status === 'approved'` in SQLite.
3. **Zero Secrets in Frontend**: Never import server modules, read private tokens, or prefix private credentials with `VITE_`. Session Bearer tokens live strictly in JS memory (never `localStorage`).
4. **Deterministic Detectors**: All risk scores, severity bands, and cross-domain escalations must remain pure, reproducible functions of persisted input records.
5. **Parameterized Queries & Input Validation**: Every `POST`/`GET` route in `src/server/routes/api.ts` must validate inputs with Zod (`src/shared/schemas.ts`), and every SQL query in `repositories.ts` must use bound parameters.
6. **Preserved Human Decisions**: Re-running `runDetectionEngine` updates scores/evidence for an existing `fingerprint` without overwriting an existing `approved`, `rejected`, or `executedAt` state.

## 3. Running & Testing

- Development server (Express + Vite): `npm run dev`
- Production server: `npm start` (set `PORT=8080` on Sprites)
- Typecheck (`strict: true`): `npm run lint`
- Automated test suite: `npm test`
- Production build: `npm run build`
- One-shot Sprite worker scan: `npm run agent:scan`
- Continuous Fly.io Sprite worker: `npm run agent:worker`
