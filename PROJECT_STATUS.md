# Project Status — Krikbuzz Live

## Phase Roadmap

| Phase       | Scope                                                                                                                                                                                                                                                                  | Status                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| **Phase 1** | Foundation: npm workspace, TS/ESLint/Prettier, env validation, Express + centralized errors, `GET /api/health`, Prisma + Docker Compose config, Vite + React + Tailwind shell, tests, docs                                                                             | **Complete**                                           |
| **Phase 2** | PostgreSQL Prisma schema (`User`, `Match`, `MatchCycle`, `Player`, `Ball`, `Prediction`, `ChatMessage`), initial migration SQL, idempotent seed, bcrypt/JWT auth, RBAC, rate limiting                                                                                  | **Implemented (DB apply pending locally)**             |
| **Phase 3** | Pure T20 cricket rules engine (India vs Australia), always-live `"demo"` match simulator, looping cycles, monotonic ball sequences, `GET /api/matches`, `GET /api/matches/:id/balls?since=`, admin-only `POST /api/matches/:id/simulate`, committed delivery event bus | **Complete (in-memory tested; live DB apply pending)** |
| **Phase 4** | Native `ws` WebSocket server (`/ws?matchId=<id>&since=<seq>`), race-free reconnect replay + buffering, heartbeat & slow-client protection, React `useMatchSocket` hook, WS tests, and 50-client local load-test script                                                 | **Complete (in-memory & local benchmark verified)**    |
| **Phase 5** | Match centre UI: original dark navy + emerald design system, Sign in/up, live scoreboard, sticky mobile score bar, Scorecard, Ball-by-Ball feed with filters, protected Admin simulation panel, responsive 360px–1440px                                                | **Complete (tests & build pass)**                      |
| **Phase 6** | Next-over bucket predictions (`0-5`, `6-10`, `11+`), race-free over-start locking, transactional idempotent settlement, partial/unplayed over cancellation, live leaderboard with deterministic tie-breaking, WS leaderboard broadcasts, and Predictions UI            | **Complete (in-memory & UI tested; live DB pending)**  |
| **Phase 7** | AI integration (Gemini / Groq provider abstraction) & live fan chat                                                                                                                                                                                                    | Pending                                                |
| **Phase 8** | End-to-end hardening, performance checks, polish, and final deployment/demo prep                                                                                                                                                                                       | Pending                                                |

## Mandatory Challenge Requirements (M1–M7)

> Note: Exact wording of M1–M7 from the official challenge prompt should be pasted or confirmed here so each ID stays strictly aligned with the judging rubric. Below is the working tracking map covering all required capabilities.

| ID     | Requirement Area (Working Label)                                                                               | Planned Phase | Status                                                |
| ------ | -------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------------- |
| **M1** | Project foundation, clean architecture, PostgreSQL + Prisma setup, environment validation, and health endpoint | Phase 1–2     | Implemented (live DB migration not yet run)           |
| **M2** | Authentication & authorization using JWT and bcrypt with server-side input validation                          | Phase 2       | **Complete (integration-tested)**                     |
| **M3** | Live match simulation / ball-by-ball scoring persisted to PostgreSQL                                           | Phase 3       | **Complete (engine & API tested; live DB pending)**   |
| **M4** | Real-time updates delivered via native WebSockets (`ws`) with reconnect handling                               | Phase 4       | **Complete (tests & 50-client local load test pass)** |
| **M5** | Live cricket match centre UI (scoreboard, commentary feed, scorecard, match analytics)                         | Phase 5       | **Complete (tested & built)**                         |
| **M6** | Configurable AI match assistant / commentary / insights (Gemini or Groq) grounded in live match data           | Phase 7       | Pending                                               |
| **M7** | Interactive fan engagement (predictions, live leaderboard, chat), testing, and documentation                   | Phase 6–8     | In progress (Predictions & Leaderboard complete)      |

## Phase 6 Notes

- Added `ADJACENT` and `CANCELLED` to `PredictionStatus`, plus `predicted_bucket`, `actual_bucket`, and nullable `predicted_runs` via additive migration SQL at `backend/prisma/migrations/20261223000000_predictions_buckets/migration.sql`.
- Prediction acceptance (`POST /api/matches/:id/predictions`) and ball simulation share `matchStore.withMatchLock`, preventing submission vs. over-start races.
- Partial overs (innings ending mid-over) and unplayed overs are cancelled with `0` points (documented in `ARCHITECTURE.md`).
- Completed overs settle idempotently (`WHERE status = 'PENDING'`) with extras included in `actualRuns`, awarding `10` / `3` / `0` points, and broadcast `{ type: "leaderboard", ... }` over `/ws` without altering ball `seq`.
- Frontend `PredictionsView` provides three bucket buttons, server-driven open/locked state, submission confirmation, history table with actual runs and awarded points, and live leaderboard with current-user highlighting.
- PostgreSQL remains offline locally (`127.0.0.1:5432` returns `ECONNREFUSED`), so live migration deployment and Postgres-backed integration verification still require a running PostgreSQL instance.
