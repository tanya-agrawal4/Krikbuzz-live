# Project Status — Krikbuzz Live

## Phase Roadmap

| Phase       | Scope                                                                                                                                                                                                                                                                  | Status                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| **Phase 1** | Foundation: npm workspace, TS/ESLint/Prettier, env validation, Express + centralized errors, `GET /api/health`, Prisma + Docker Compose config, Vite + React + Tailwind shell, tests, docs                                                                             | **Complete**                                           |
| **Phase 2** | PostgreSQL Prisma schema (`User`, `Match`, `MatchCycle`, `Player`, `Ball`, `Prediction`, `ChatMessage`), initial migration SQL, idempotent seed, bcrypt/JWT auth, RBAC, rate limiting                                                                                  | **Implemented (DB apply pending locally)**             |
| **Phase 3** | Pure T20 cricket rules engine (India vs Australia), always-live `"demo"` match simulator, looping cycles, monotonic ball sequences, `GET /api/matches`, `GET /api/matches/:id/balls?since=`, admin-only `POST /api/matches/:id/simulate`, committed delivery event bus | **Complete (in-memory tested; live DB apply pending)** |
| **Phase 4** | Real-time WebSocket transport (`ws`) broadcasting committed deliveries with reconnect replay                                                                                                                                                                           | Pending                                                |
| **Phase 5** | Match centre UI: live scoreboard, ball-by-ball feed, scorecard, auth flows, and visualizations                                                                                                                                                                         | Pending                                                |
| **Phase 6** | AI integration (Gemini / Groq provider abstraction): grounded commentary, insights, and analyst Q&A                                                                                                                                                                    | Pending                                                |
| **Phase 7** | Live fan chat, match predictions/polls, and leaderboard                                                                                                                                                                                                                | Pending                                                |
| **Phase 8** | End-to-end hardening, performance checks, polish, and final deployment/demo prep                                                                                                                                                                                       | Pending                                                |

## Mandatory Challenge Requirements (M1–M7)

> Note: Exact wording of M1–M7 from the official challenge prompt should be pasted or confirmed here so each ID stays strictly aligned with the judging rubric. Below is the working tracking map covering all required capabilities.

| ID     | Requirement Area (Working Label)                                                                               | Planned Phase | Status                                              |
| ------ | -------------------------------------------------------------------------------------------------------------- | ------------- | --------------------------------------------------- |
| **M1** | Project foundation, clean architecture, PostgreSQL + Prisma setup, environment validation, and health endpoint | Phase 1–2     | Implemented (live DB migration not yet run)         |
| **M2** | Authentication & authorization using JWT and bcrypt with server-side input validation                          | Phase 2       | **Complete (integration-tested)**                   |
| **M3** | Live match simulation / ball-by-ball scoring persisted to PostgreSQL                                           | Phase 3       | **Complete (engine & API tested; live DB pending)** |
| **M4** | Real-time updates delivered via native WebSockets (`ws`) with reconnect handling                               | Phase 4       | Pending                                             |
| **M5** | Live cricket match centre UI (scoreboard, commentary feed, scorecard, match analytics)                         | Phase 5       | Pending                                             |
| **M6** | Configurable AI match assistant / commentary / insights (Gemini or Groq) grounded in live match data           | Phase 6       | Pending                                             |
| **M7** | Interactive fan engagement (real-time chat and/or predictions), testing, and documentation                     | Phase 7–8     | Pending                                             |

## Phase 3 Notes

- Pure cricket rules and scorecard calculation live in `backend/src/cricket/engine.ts`, separate from database access and HTTP handlers.
- Illustrative India vs Australia T20 demo roster (22 players) lives in `backend/src/cricket/demoMatch.ts` and is reused by both `seed.ts` and `matchStore.ensureDemoMatch()`.
- Concurrency protection combines an in-process per-match promise mutex (`simulatorService.ts`) with a PostgreSQL `SELECT ... FOR UPDATE` row-level lock inside `prisma.$transaction()` (`matchStore.ts`).
- Committed delivery events are emitted strictly after transaction commit via `backend/src/services/deliveryEvents.ts` so Phase 4 WebSockets can subscribe cleanly.
- Neither Docker nor a local PostgreSQL server is running in this environment (`127.0.0.1:5432` returns `ECONNREFUSED`), so live migration/seed and real-Postgres transaction locking still need verification once PostgreSQL is connected.
