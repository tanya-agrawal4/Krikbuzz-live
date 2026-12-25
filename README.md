# Krikbuzz Live

Real-time AI-powered cricket match centre built for the **India AI Open Full Stack Developer** challenge.

An always-live India vs Australia T20 simulator streams persisted, monotonically sequenced deliveries over native WebSockets (`ws`) with race-free reconnect replay, next-over run predictions with a deterministic leaderboard, AI-moderated fan chat (fail-closed Gemini/Groq), non-blocking AI ball commentary, grounded Ask the Match Q&A (with optional voice input), AI innings summaries, and offline PWA support.

> **Deployment status:** Production Blueprint ([render.yaml](./render.yaml)) is ready for a single-instance Node.js host with native WebSockets and persistent PostgreSQL. **No public URL is deployed yet.**

## Tech Stack

- **Frontend:** React 19, Vite 6, TypeScript, Tailwind CSS 4, Web Speech API (optional), Service Worker PWA
- **Backend:** Node.js (`>= 20.19.0`), Express 5, TypeScript, Zod, bcrypt, jsonwebtoken, helmet, cors, express-rate-limit
- **Database:** PostgreSQL 16 with Prisma ORM (`6.x`)
- **Realtime:** Native WebSockets (`ws`) on `/ws?matchId=<id>&since=<seq>`
- **AI:** Configurable Gemini or Groq provider (chat moderation, async commentary, grounded Ask the Match, async innings summaries)
- **Testing:** Vitest, Supertest, React Testing Library, 50-client local WS load test

## Feature Status

| Area                              | Status                                                                 |
| --------------------------------- | ---------------------------------------------------------------------- |
| **M1** Auth & server-side roles   | Implemented & integration-tested (seed requires user-supplied env)     |
| **M2** Persistent T20 live feed   | Implemented & unit/API-tested; 4 Prisma migrations applied on Neon DB  |
| **M3** Native WS + replay         | Implemented; 50-client local loopback load test passed (`p99 = 14 ms`) |
| **M4** Predictions & leaderboard  | Implemented & tested (locking, idempotent settlement, tie-breaking)    |
| **M5** Fan chat + AI moderation   | Implemented; mocked tests + live Gemini moderation probe passed        |
| **M6** AI commentary + Ask        | Implemented; mocked tests pass (live Gemini Ask via DB not verified)   |
| **M7** Responsive UI + a11y       | Implemented, built, and RTL-tested (Chrome visual sweep unavailable)   |
| **Optional: AI Innings Summary**  | Implemented & tested (async, exactly 3 grounded highlights)            |
| **Optional: Offline PWA**         | Implemented & tested (`manifest.webmanifest`, `sw.js`, public cache)   |
| **Optional: Voice Ask the Match** | Implemented & tested (click-to-listen, edit before send, fallback)     |
| **Optional: Redis Scaling**       | Pending (Redis not installed locally; single-instance mode preserved)  |

## Repository Layout

```text
├── backend/                  # Express 5 + TypeScript + Prisma + ws server
│   ├── prisma/
│   │   ├── migrations/       # 4 SQL migrations (init, predictions, commentary, summaries)
│   │   ├── schema.prisma     # User, Match, MatchCycle, Player, Ball, Prediction, ChatMessage, InningsSummaryRecord
│   │   └── seed.ts           # Idempotent env-driven seed (refuses empty passwords)
│   ├── scripts/              # ws-load-test.ts (50-client local benchmark)
│   ├── src/
│   │   ├── config/env.ts     # Zod environment validation
│   │   ├── cricket/          # Pure engine, demoMatch roster, predictions, matchQa
│   │   ├── db/prisma.ts
│   │   ├── middleware/       # auth, rateLimit, errorHandler, requestLogger
│   │   ├── routes/           # health, auth, matches, index
│   │   ├── services/         # auth, matchStore, simulator, predictions, chat, ask, ai*, workers
│   │   └── ws/               # matchSocketServer.ts (/ws?matchId=<id>&since=<seq>)
│   └── tests/                # 9 Vitest test files (65 tests)
├── frontend/                 # React 19 + Vite 6 + Tailwind 4 PWA
│   ├── public/               # icon.svg, manifest.webmanifest, sw.js
│   └── src/
│       ├── components/       # Header, ScoreboardHero, LiveMatchView, ScorecardView, BallFeedView,
│       │                     # PredictionsView, ChatPanel, AskMatchView, AdminView, AuthView, StickyScoreBar
│       ├── hooks/            # useAuth.tsx, useMatchSocket.ts
│       ├── lib/              # api.ts, auth.ts, env.ts, format.ts, pwa.ts
│       └── *.test.tsx        # 6 Vitest / RTL test files (14 tests)
├── docker-compose.yml        # Local PostgreSQL 16 service
├── render.yaml               # Production Render Blueprint (single backend instance)
├── ARCHITECTURE.md           # Diagrams, data model, replay, AI guardrails, 100k-fan analysis
├── PROJECT_STATUS.md         # Phase roadmap and official M1–M7 tracking
├── SUBMISSION_CHECKLIST.md   # Pre-submission audit evidence checklist
└── .env.example              # Safe placeholder environment variables
```

## Local Setup

### Prerequisites

- Node.js `>= 20.19.0` (verified on `v24.13.0`)
- npm `10+`
- PostgreSQL 16 (local server, Docker Compose, or a managed DB such as Neon)
- A Gemini or Groq API key (optional for offline tests; required for live AI moderation/generation)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

```bash
cp .env.example .env
```

Never commit `.env`. Key variables:

| Variable                                        | Required              | Notes                                                                        |
| ----------------------------------------------- | --------------------- | ---------------------------------------------------------------------------- |
| `DATABASE_URL`                                  | Yes (non-test)        | PostgreSQL URL (`postgresql://...`). Add `?sslmode=require` on Neon/cloud.   |
| `JWT_SECRET`                                    | Yes (non-test)        | Random secret, minimum 32 characters.                                        |
| `CORS_ORIGIN`                                   | Yes (prod)            | Exact frontend origin(s), comma-separated (default `http://localhost:5173`). |
| `SEED_DEMO_ADMIN_EMAIL` / `_PASSWORD` / `_NAME` | For `npm run db:seed` | Password min 8 chars; seed refuses empty passwords.                          |
| `SEED_DEMO_FAN_EMAIL` / `_PASSWORD` / `_NAME`   | For `npm run db:seed` | Password min 8 chars; seed refuses empty passwords.                          |
| `SIMULATOR_ENABLED` / `SIMULATOR_INTERVAL_MS`   | No                    | Defaults to `true` (non-test) and `3000` ms (1 ball every 3 s).              |
| `AI_PROVIDER`                                   | No                    | `gemini` (default) or `groq`.                                                |
| `GEMINI_API_KEY` / `GEMINI_MODEL`               | For live Gemini       | Default model `gemini-2.0-flash`.                                            |
| `GROQ_API_KEY` / `GROQ_MODEL`                   | For live Groq         | Default model `llama-3.1-8b-instant`.                                        |
| `AI_TIMEOUT_MS` / `AI_COMMENTARY_MAX_QUEUE`     | No                    | Defaults `5000` ms and `100` queued tasks.                                   |
| `CHAT_RATE_LIMIT_WINDOW_MS` / `_MAX`            | No                    | Defaults `10000` ms and `5` messages/user.                                   |
| `ASK_RATE_LIMIT_WINDOW_MS` / `_MAX`             | No                    | Defaults `60000` ms and `10` requests/client.                                |
| `VITE_API_BASE_URL`                             | Prod frontend         | Leave empty in dev (Vite proxy). Set to HTTPS backend URL in prod.           |

### 3. Database Migration & Seed

Start PostgreSQL (if using Docker Compose), apply committed migrations, and seed:

```bash
npm run db:up
npm run db:generate
npm run db:deploy
npm run db:seed
```

### Safe Demo Login Instructions

No passwords are hardcoded in the repository or seed script. To create local demo accounts:

1. Add strong passwords (min 8 characters) to `SEED_DEMO_ADMIN_PASSWORD` and `SEED_DEMO_FAN_PASSWORD` in your local `.env`.
2. Run `npm run db:seed` (idempotent — existing users are never overwritten).
3. Sign in via the UI or `POST /api/auth/login` with your configured `SEED_DEMO_FAN_EMAIL` (standard `fan` role) or `SEED_DEMO_ADMIN_EMAIL` (protected `admin` simulation panel).
4. Public signups via `POST /api/auth/signup` always create `fan` accounts; any client-supplied `role` field is rejected/ignored server-side.

## Development & Production Commands

| Command                    | Purpose                                                                |
| -------------------------- | ---------------------------------------------------------------------- |
| `npm run dev`              | Run backend (`:4000`) and frontend (`:5173` with `/api` & `/ws` proxy) |
| `npm run dev:backend`      | Run only backend (`tsx watch src/server.ts`)                           |
| `npm run dev:frontend`     | Run only frontend (Vite dev server)                                    |
| `npm run build`            | Build backend (`tsc`) and frontend (`vite build`)                      |
| `npm run start -w backend` | Start compiled backend (`node dist/server.js`)                         |
| `npm run db:validate`      | Validate `backend/prisma/schema.prisma`                                |
| `npm run db:migrate`       | Create/apply dev migrations (`prisma migrate dev`)                     |
| `npm run db:deploy`        | Apply committed migrations (`prisma migrate deploy`)                   |
| `npm run db:seed`          | Run idempotent env-driven seed script                                  |

## API & WebSocket Contract

| Method | Path                                 | Auth   | Description                                                                          |
| ------ | ------------------------------------ | ------ | ------------------------------------------------------------------------------------ |
| `GET`  | `/api/health`                        | Public | Returns exact `{"status":"ok"}` (`200`)                                              |
| `POST` | `/api/auth/signup`                   | Public | `{ email, password, name }` → `201` `{ token, user }` (always `fan`)                 |
| `POST` | `/api/auth/login`                    | Public | `{ email, password }` → `200` `{ token, user }`                                      |
| `GET`  | `/api/matches`                       | Public | Returns `{ matches }` including always-live `"demo"` with live scorecards            |
| `GET`  | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls }` after `since` in ascending `sequence` order                      |
| `POST` | `/api/matches/:id/predictions`       | User   | `{ innings, over, bucket }` (`"0-5"`, `"6-10"`, `"11+"`) → `201`                     |
| `GET`  | `/api/matches/:id/predictions`       | User   | Authenticated user's predictions & open target over                                  |
| `GET`  | `/api/matches/:id/leaderboard`       | Public | Deterministically ranked leaderboard across all cycles                               |
| `GET`  | `/api/matches/:id/chat?limit=`       | Public | Recent moderated chat messages (default `50`, max `100`)                             |
| `POST` | `/api/matches/:id/chat`              | User   | `{ text }` → `201` (`429` rate limit, `422` abusive, `503` AI unavailable)           |
| `POST` | `/api/matches/:id/ask`               | Public | `{ question }` → `200` `{ answer }` grounded in verified match stats                 |
| `POST` | `/api/matches/:id/simulate`          | Admin  | Advances match by one persisted delivery & broadcasts post-commit (`201`)            |
| `GET`  | `/api/matches/:id/summaries`         | Public | Recent persisted AI innings summaries (summary + 3 factual highlights)               |
| `WS`   | `/ws?matchId=<id>&since=<seq>`       | Public | Ordered replay + live `ball`, `leaderboard`, `chat`, `commentary`, `innings_summary` |

## Testing & Verification Commands

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test
npm run build
npm run loadtest:ws
```

### Latest Verified Results (Pre-Submission Audit)

- `format:check`, `lint`, `typecheck`, `build`: **passed**
- `npm run test`: **backend 65/65 (9 files)**, **frontend 14/14 (6 files)**
- `npm run loadtest:ws` (**local loopback `127.0.0.1` only**, in-memory store): **50 clients**, 20 deliveries/client, **1,000 total messages**, **0 missing**, **0 duplicate**, **0 out-of-order**, **0 scorecard mismatches**, latency **p50 = 6 ms, p95 = 11 ms, p99 = 14 ms, max = 14 ms**. _(Local loopback measurements do not represent remote deployment latency.)_
- Live Neon PostgreSQL migrations: **4/4 applied** via `prisma migrate deploy` earlier in this session.
- Live Gemini moderation check (`gemini-4-hydrogen` via `.env`): clean cricket message returned `{"allowed":true}`, abusive message returned `{"allowed":false}`.
- Live end-to-end DB smoke test (`live-verify.mjs`): **blocked by `P1001` / DNS name resolution failure** for the Neon pooler host at audit time — not claimed as verified.

## Production Deployment Notes

Use [render.yaml](./render.yaml) (or an equivalent host such as Railway or Fly.io) that supports:

- Long-running Node.js processes with native WebSockets (`wss://` over HTTPS)
- Persistent PostgreSQL (`DATABASE_URL` with TLS)
- **Exactly one** backend instance (`numInstances: 1`) so duplicate simulators cannot start
- Explicit `CORS_ORIGIN` matching the deployed frontend origin

## Honest AI Usage Log

1. **Runtime AI in the app (optional, configurable Gemini or Groq):**
   - **Chat moderation (`aiModerator.ts`):** Sends only untrusted chat text inside a strict classification prompt expecting `{ "allowed": boolean }`. Blocks abusive messages (`HTTP 422`) and fails closed (`HTTP 503`) on timeout/error. Keyword filters are not misrepresented as AI moderation.
   - **Ball commentary (`commentaryWorker.ts`):** Runs asynchronously off a bounded queue after delivery commit/broadcast. Uses only trusted ball data, validates generated output, and labels fallback text explicitly as `source: "fallback"` (never misrepresented as `"ai"`).
   - **Ask the Match (`askService.ts` + `matchQa.ts`):** Computes factual statistics deterministically on the backend, passes only minimal verified context, rejects hallucinated numbers/prompt injections, and refuses unsupported questions. Never sends passwords, tokens, or private user records to the AI provider.
   - **Innings summaries (`inningsSummaryWorker.ts`):** Runs asynchronously when an innings finishes to store a concise recap and **exact 3** grounded highlights (with explicit `source: "ai" | "fallback"`).
2. **Development assistance:** An AI coding assistant (Antigravity) was used to scaffold, implement, audit, and document the repository incrementally across Phases 1–9 under user direction and review. Automated tests, linting, typechecking, builds, migrations, and benchmarks were actually executed; unverified items (public URL, Redis scaling, Chrome DevTools visual sweep, live DB smoke test after DNS failure) are disclosed explicitly.

## Docs

- [ARCHITECTURE.md](./ARCHITECTURE.md)
- [PROJECT_STATUS.md](./PROJECT_STATUS.md)
- [SUBMISSION_CHECKLIST.md](./SUBMISSION_CHECKLIST.md)
