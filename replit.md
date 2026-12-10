# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Structure

```text
artifacts-monorepo/
├── artifacts/              # Deployable applications
│   └── api-server/         # Express API server
├── lib/                    # Shared libraries
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas from OpenAPI
│   └── db/                 # Drizzle ORM schema + DB connection
├── scripts/                # Utility scripts (single workspace package)
│   └── src/                # Individual .ts scripts, run via `pnpm --filter @workspace/scripts run <script>`
├── pnpm-workspace.yaml     # pnpm workspace (artifacts/*, lib/*, lib/integrations/*, scripts)
├── tsconfig.base.json      # Shared TS options (composite, bundler resolution, es2022)
├── tsconfig.json           # Root TS project references
└── package.json            # Root package with hoisted devDeps
```

## TypeScript & Composite Projects

Every package extends `tsconfig.base.json` which sets `composite: true`. The root `tsconfig.json` lists all packages as project references. This means:

- **Always typecheck from the root** — run `pnpm run typecheck` (which runs `tsc --build --emitDeclarationOnly`). This builds the full dependency graph so that cross-package imports resolve correctly. Running `tsc` inside a single package will fail if its dependencies haven't been built yet.
- **`emitDeclarationOnly`** — we only emit `.d.ts` files during typecheck; actual JS bundling is handled by esbuild/tsx/vite...etc, not `tsc`.
- **Project references** — when package A depends on package B, A's `tsconfig.json` must list B in its `references` array. `tsc --build` uses this to determine build order and skip up-to-date packages.

## Root Scripts

- `pnpm run build` — runs `typecheck` first, then recursively runs `build` in all packages that define it
- `pnpm run typecheck` — runs `tsc --build --emitDeclarationOnly` using project references

## Packages

### `artifacts/api-server` (`@workspace/api-server`)

Express 5 API server. Routes live in `src/routes/` and use `@workspace/api-zod` for request and response validation and `@workspace/db` for persistence.

- Entry: `src/index.ts` — reads `PORT`, starts Express
- App setup: `src/app.ts` — mounts CORS, JSON/urlencoded parsing, routes at `/api`
- Routes: `src/routes/index.ts` mounts sub-routers; `src/routes/health.ts` exposes `GET /health` (full path: `/api/health`)
- Depends on: `@workspace/db`, `@workspace/api-zod`
- `pnpm --filter @workspace/api-server run dev` — run the dev server
- `pnpm --filter @workspace/api-server run build` — production esbuild bundle (`dist/index.cjs`)
- Build bundles an allowlist of deps (express, cors, pg, drizzle-orm, zod, etc.) and externalizes the rest

### `lib/db` (`@workspace/db`)

Database layer using Drizzle ORM with PostgreSQL. Exports a Drizzle client instance and schema models.

- `src/index.ts` — creates a `Pool` + Drizzle instance, exports schema
- `src/schema/index.ts` — barrel re-export of all models
- `src/schema/<modelname>.ts` — table definitions with `drizzle-zod` insert schemas (no models definitions exist right now)
- `drizzle.config.ts` — Drizzle Kit config (requires `DATABASE_URL`, automatically provided by Replit)
- Exports: `.` (pool, db, schema), `./schema` (schema only)

Production migrations are handled by Replit when publishing. In development, we just use `pnpm --filter @workspace/db run push`, and we fallback to `pnpm --filter @workspace/db run push-force`.

### `lib/api-spec` (`@workspace/api-spec`)

Owns the OpenAPI 3.1 spec (`openapi.yaml`) and the Orval config (`orval.config.ts`). Running codegen produces output into two sibling packages:

1. `lib/api-client-react/src/generated/` — React Query hooks + fetch client
2. `lib/api-zod/src/generated/` — Zod schemas

Run codegen: `pnpm --filter @workspace/api-spec run codegen`

### `lib/api-zod` (`@workspace/api-zod`)

Generated Zod schemas from the OpenAPI spec (e.g. `HealthCheckResponse`). Used by `api-server` for response validation.

### `lib/api-client-react` (`@workspace/api-client-react`)

Generated React Query hooks and fetch client from the OpenAPI spec (e.g. `useHealthCheck`, `healthCheck`).

### `scripts` (`@workspace/scripts`)

Utility scripts package. Each script is a `.ts` file in `src/` with a corresponding npm script in `package.json`. Run scripts via `pnpm --filter @workspace/scripts run <script>`. Scripts can import any workspace package (e.g., `@workspace/db`) by adding it as a dependency in `scripts/package.json`.

## EV Charger Monitoring System

Full-stack system with four running services:

| Service | Port | Purpose |
|---|---|---|
| `artifacts/ev-dashboard` | 25455 | React+Vite+Tailwind dashboard |
| `artifacts/api-server` | 8080 | Express REST API |
| `artifacts/go-backend` | 9000 | Go OCPP 1.6J WebSocket server |
| `artifacts/bess-simulator` | 1502 | Node.js Modbus TCP BESS simulator |

### Database schema (`lib/db/src/schema/ev.ts`)

- `location` — physical locations for chargers
- `charge_point` — registered EV chargers (id, status, vendor, model)
- `session` — charging sessions (start/stop, meterStart/Stop, idTag)
- `telemetry` — per-measurand meter values from MeterValues OCPP messages
- `bess_system` — BESS configs (Modbus TCP host/port/registers/scale)
- `bess_telemetry` — BESS polling data (SOC, power, voltage, current, temp)
- `ocpp_log` — structured OCPP event log (category: event/error/session, level: info/warn/error)

### Go OCPP Server (`artifacts/go-backend/main.go`)
Instruments every OCPP handler with `writeLog()` → writes to `ocpp_log`. Categories:
- **event**: Connected, Disconnected, BootNotification, Heartbeat, StatusNotification (no error), Authorize, DataTransfer
- **error**: StatusNotification with non-NoError errorCode, DB errors
- **session**: StartTransaction, StopTransaction, MeterValues

### BESS Manager (`artifacts/api-server/src/mqtt/bess-manager.ts`)
Pure Node.js `net` Modbus TCP poller (FC03 Read Holding Registers). Scale factor is a divisor.

### BESS Simulator (`artifacts/bess-simulator/index.mjs`)
300 kWh simulated BESS cycling at 150× speed on port 1502. Auto-registers itself via `POST /api/v1/bess`.

### API routes
- `GET/POST /api/v1/bess`, `DELETE/GET /api/v1/bess/:id`, `GET /api/v1/bess/:id/telemetry`
- `GET /api/v1/logs` — query params: `category`, `level`, `chargePointId`, `limit`, `offset`
- `GET /api/v1/logs/stats` — 24h category counts + recent errors
- `DELETE /api/v1/logs` — prune by category or age

### Dashboard routes
- `/` — main dashboard (chargers, BESS section, sessions; click any session row to open detail view)
- `/logs` — structured log viewer (Errors / Events / Sessions tabs, charger filter, auto-poll 5s)
- `/sessions/:id` — full session detail view (summary stats, telemetry graph with metric toggles, event timeline, raw data table)

### Security

Authentication and security hardening is fully implemented:

- **Authentication**: JWT stored in httpOnly cookie (`ev_session`, 7-day expiry). Single shared team password stored in `AUTH_PASSWORD` secret. JWT signed with `AUTH_SECRET` (auto-generated).
- **Login page**: `/login` — dark-themed form matching dashboard style. Auto-redirects from all protected routes.
- **Protected routes**: All `/api/v1/*` endpoints require the cookie. `/api/healthz` and `/api/auth/*` are public.
- **Security headers** (Helmet.js): CSP, HSTS (1 year), X-Frame-Options: SAMEORIGIN, X-Content-Type-Options: nosniff.
- **Rate limiting**: Auth endpoint — 10 attempts per 15 min per IP. General API — 500 req per 15 min per IP.
- **CORS**: Open in development, restricted to `CORS_ORIGIN` env var in production.
- **Sign out**: Button visible in top-right of Dashboard and Logs pages.
- **Dev mode**: If `AUTH_SECRET` is not set, auth is skipped (local dev convenience). In production, always enforced.

Required secrets: `AUTH_SECRET` (auto-set), `AUTH_PASSWORD` (set by user).

### Production deployment
The API server (`artifacts/api-server`) is the single production entry point. In `NODE_ENV=production` it:
1. Serves the built Vite dashboard from `artifacts/ev-dashboard/dist/public` as static files at `/`
2. Handles all `/api/...` routes normally
3. Falls back to `index.html` for all unknown routes (SPA routing)

Build command:
```bash
PORT=3000 BASE_PATH=/ pnpm --filter @workspace/ev-dashboard run build && cd artifacts/go-backend && go build -o ev-backend .
```

Run command (VM deployment):
```bash
artifacts/go-backend/ev-backend & pnpm --filter @workspace/api-server run start
```

Deploy type: **VM** (required for Go OCPP WebSocket server persistent connections)
