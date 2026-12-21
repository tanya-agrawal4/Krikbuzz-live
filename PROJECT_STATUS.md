# Project Status — Krikbuzz Live

## Phase Roadmap

| Phase       | Scope                                                                                                                                                                                      | Status                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| **Phase 1** | Foundation: npm workspace, TS/ESLint/Prettier, env validation, Express + centralized errors, `GET /api/health`, Prisma + Docker Compose config, Vite + React + Tailwind shell, tests, docs | **Complete**                               |
| **Phase 2** | PostgreSQL Prisma schema (`User`, `Match`, `MatchCycle`, `Player`, `Ball`, `Prediction`, `ChatMessage`), initial migration SQL, idempotent seed, bcrypt/JWT auth, RBAC, rate limiting      | **Implemented (DB apply pending locally)** |
| **Phase 3** | Match REST APIs and live WebSocket transport (`ws`)                                                                                                                                        | Pending                                    |
| **Phase 4** | Live match simulation / ball-by-ball scoring persisted transactionally across looping demo cycles                                                                                          | Pending                                    |
| **Phase 5** | Match centre UI: live scoreboard, ball-by-ball feed, scorecard, auth flows, and visualizations                                                                                             | Pending                                    |
| **Phase 6** | AI integration (Gemini / Groq provider abstraction): grounded commentary, insights, and analyst Q&A                                                                                        | Pending                                    |
| **Phase 7** | Live fan chat, match predictions/polls, and leaderboard                                                                                                                                    | Pending                                    |
| **Phase 8** | End-to-end hardening, performance checks, polish, and final deployment/demo prep                                                                                                           | Pending                                    |

## Mandatory Challenge Requirements (M1–M7)

> Note: Exact wording of M1–M7 from the official challenge prompt should be pasted or confirmed here so each ID stays strictly aligned with the judging rubric. Below is the working tracking map covering all required capabilities.

| ID     | Requirement Area (Working Label)                                                                               | Planned Phase | Status                                      |
| ------ | -------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------- |
| **M1** | Project foundation, clean architecture, PostgreSQL + Prisma setup, environment validation, and health endpoint | Phase 1–2     | Implemented (live DB migration not yet run) |
| **M2** | Authentication & authorization using JWT and bcrypt with server-side input validation                          | Phase 2       | **Complete (integration-tested)**           |
| **M3** | Live match simulation / ball-by-ball scoring persisted to PostgreSQL                                           | Phase 4       | Pending                                     |
| **M4** | Real-time updates delivered via native WebSockets (`ws`) with reconnect handling                               | Phase 3–5     | Pending                                     |
| **M5** | Live cricket match centre UI (scoreboard, commentary feed, scorecard, match analytics)                         | Phase 5       | Pending                                     |
| **M6** | Configurable AI match assistant / commentary / insights (Gemini or Groq) grounded in live match data           | Phase 6       | Pending                                     |
| **M7** | Interactive fan engagement (real-time chat and/or predictions), testing, and documentation                     | Phase 7–8     | Pending                                     |

## Phase 2 Notes

- All 7 Prisma models, enums, unique constraints, and query indexes are defined in `backend/prisma/schema.prisma`.
- Initial SQL migration generated via `prisma migrate diff` at `backend/prisma/migrations/20261221000000_init/migration.sql`.
- Neither Docker nor a local PostgreSQL server is available in this environment (`127.0.0.1:5432` refused connections), so `prisma migrate deploy` and `npm run db:seed` could not be executed against a live database yet.
- Auth integration tests run the full Express + Zod + rate limiter + bcrypt + JWT + `requireAuth` + `requireRole` + error-handler stack against an in-memory `UserStore` matching Prisma's `P2002` uniqueness semantics.
