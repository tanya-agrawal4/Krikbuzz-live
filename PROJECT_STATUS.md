# Project Status — Krikbuzz Live

## Phase Roadmap

| Phase       | Scope                                                                                                                                                                                                                                                                  | Status                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| **Phase 1** | Foundation: npm workspace, TS/ESLint/Prettier, env validation, Express + centralized errors, `GET /api/health`, Prisma + Docker Compose config, Vite + React + Tailwind shell, tests, docs                                                                             | **Complete**                                           |
| **Phase 2** | PostgreSQL Prisma schema (`User`, `Match`, `MatchCycle`, `Player`, `Ball`, `Prediction`, `ChatMessage`), initial migration SQL, idempotent seed, bcrypt/JWT auth, RBAC, rate limiting                                                                                  | **Implemented (DB apply pending locally)**             |
| **Phase 3** | Pure T20 cricket rules engine (India vs Australia), always-live `"demo"` match simulator, looping cycles, monotonic ball sequences, `GET /api/matches`, `GET /api/matches/:id/balls?since=`, admin-only `POST /api/matches/:id/simulate`, committed delivery event bus | **Complete (in-memory tested; live DB apply pending)** |
| **Phase 4** | Native `ws` WebSocket server (`/ws?matchId=<id>&since=<seq>`), race-free reconnect replay + buffering, heartbeat & slow-client protection, React `useMatchSocket` hook, WS tests, and 50-client local load-test script                                                 | **Complete (in-memory & local benchmark verified)**    |
| **Phase 5** | Match centre UI: original dark navy + emerald design system, Sign in/up, live scoreboard, sticky mobile score bar, Scorecard, Ball-by-Ball feed with filters, protected Admin simulation panel, responsive 360px–1440px                                                | **Complete (tests & build pass)**                      |
| **Phase 6** | AI integration (Gemini / Groq provider abstraction): grounded commentary, insights, and analyst Q&A                                                                                                                                                                    | Pending                                                |
| **Phase 7** | Live fan chat, match predictions/polls, and leaderboard                                                                                                                                                                                                                | Pending                                                |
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
| **M6** | Configurable AI match assistant / commentary / insights (Gemini or Groq) grounded in live match data           | Phase 6       | Pending                                               |
| **M7** | Interactive fan engagement (real-time chat and/or predictions), testing, and documentation                     | Phase 7–8     | Pending                                               |

## Phase 5 Notes

- Original dark navy (`#0b1220`) and emerald green (`#10b981`) design system with tabular numerals, red wicket highlights, reduced-motion support, and zero fake buttons/links.
- Functional screens wired directly to backend APIs and `/ws`: Sign up, Sign in, Live Match Dashboard, Detailed Scorecard, Ball-by-Ball Feed (with `All`, `Wickets`, `Boundaries`, `Extras` filters), and protected Admin Simulation Panel.
- Authentication handles Bearer JWT storage, expiry checks on load/interval, logout, and automatic session-expired redirect on `401`.
- Mobile layout includes compact header, sticky score summary bar (grouped inside the sticky top wrapper to avoid fixed-offset overlap), scrollable nav tabs with touch targets, and horizontally scrollable tables to prevent page overflow across 360px, 390px, 768px, and 1440px.
- Upcoming Phase 6–7 modules (`Ask AI Analyst`, `Over Predictions`, `Leaderboard`, `Live Fan Chat`) are shown as plain-text roadmap items only — not clickable placeholder buttons.
- Browser verification caveat: Chrome remote debugging was unavailable (`DevToolsActivePort` ENOENT), so visual screenshot/viewport inspection in Chrome still needs to be run once remote debugging is enabled; live Vite serving and `/api/matches` proxying were verified directly over HTTP.
- PostgreSQL remains offline in this environment (`127.0.0.1:5432` returns `ECONNREFUSED`), so live end-to-end verification against Postgres still requires starting PostgreSQL and running `npm run db:deploy` + `npm run db:seed`.
