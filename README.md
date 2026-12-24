# Krikbuzz Live

Real-time AI-powered cricket match centre built incrementally for the India AI Open Full Stack Developer challenge.

> **Current state:** Phases 1–8 implemented — workspace foundation, PostgreSQL Prisma schema + migrations, JWT/bcrypt auth with `fan`/`admin` roles, India vs Australia T20 simulator, native `ws` real-time streaming with reconnect replay, dark navy + emerald match centre UI, next-over predictions + live leaderboard, AI-moderated match chat (Gemini or Groq), non-blocking AI ball commentary, and grounded Ask the Match (`POST /api/matches/:id/ask`). Live PostgreSQL migration/seed and live AI API calls remain pending local DB and API-key configuration.

## Tech Stack

- **Frontend:** React 19, Vite 6, TypeScript, Tailwind CSS 4
- **Backend:** Node.js, Express 5, TypeScript, Zod, bcrypt, jsonwebtoken, express-rate-limit
- **Database:** PostgreSQL 16 with Prisma ORM
- **Realtime:** native WebSockets (`ws`)
- **AI Moderation:** configurable Gemini or Groq provider (fail-closed structured output `{allowed: boolean}`)
- **Testing:** Vitest, Supertest, React Testing Library

## Repository Layout

```text
├── backend/                  # Express + TypeScript + Prisma API + ws server
│   ├── prisma/
│   │   ├── migrations/       # Initial + prediction bucket SQL migrations
│   │   ├── schema.prisma     # User, Match, MatchCycle, Player, Ball, Prediction, ChatMessage
│   │   └── seed.ts           # Idempotent env-driven seed for demo accounts & "demo" match
│   ├── scripts/              # ws-load-test.ts (50-client local benchmark)
│   ├── src/
│   │   ├── config/env.ts
│   │   ├── cricket/          # Pure T20 engine, demo match roster, prediction scoring
│   │   ├── db/prisma.ts
│   │   ├── middleware/       # auth.ts, rateLimit.ts, errorHandler.ts, requestLogger.ts
│   │   ├── routes/           # health.ts, auth.ts, matches.ts, index.ts
│   │   ├── services/         # auth, matchStore, simulator, predictions, chat, aiModerator, rateLimiter, events
│   │   ├── ws/               # matchSocketServer.ts (/ws?matchId=<id>&since=<seq>)
│   │   ├── app.ts
│   │   └── server.ts
│   └── tests/                # Unit & integration tests + in-memory match store helper
├── frontend/                 # React + Vite + Tailwind client
│   └── src/
│       ├── components/       # Header, ScoreboardHero, LiveMatchView, ScorecardView, BallFeedView, PredictionsView, ChatPanel, AdminView, AuthView
│       ├── hooks/            # useAuth.tsx, useMatchSocket.ts
│       ├── lib/              # api.ts, auth.ts, env.ts, format.ts
│       ├── types/cricket.ts
│       ├── App.tsx
│       └── main.tsx
├── docker-compose.yml        # Local PostgreSQL 16 service
├── ARCHITECTURE.md
├── PROJECT_STATUS.md
└── .env.example
```

## Prerequisites

- Node.js `>= 20.19.0` (verified on `v24.13.0`)
- npm `10+`
- PostgreSQL 16 (local installation or Docker Compose)
- Gemini or Groq API key (required for live AI chat moderation; moderation fails closed when missing)

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create your local environment file:

   ```bash
   cp .env.example .env
   ```

   Configure:
   - `DATABASE_URL` — PostgreSQL connection string (also copy into `backend/.env` or export it for Prisma CLI commands)
   - `JWT_SECRET` — strong random string of at least 32 characters (required outside `test`)
   - `SEED_DEMO_ADMIN_PASSWORD` and `SEED_DEMO_FAN_PASSWORD` — strong passwords (min 8 chars) before running `npm run db:seed`
   - `AI_PROVIDER` (`gemini` or `groq`), plus the matching `GEMINI_API_KEY` or `GROQ_API_KEY` for live chat moderation
   - Optional overrides: `GEMINI_MODEL`, `GROQ_MODEL`, `AI_TIMEOUT_MS` (default `5000`), `CHAT_RATE_LIMIT_WINDOW_MS` (default `10000`), `CHAT_RATE_LIMIT_MAX` (default `5`)

3. Start PostgreSQL (if Docker is installed), apply migrations, and seed:

   ```bash
   npm run db:up
   npm run db:deploy
   npm run db:seed
   ```

4. Run backend and frontend together in development mode:

   ```bash
   npm run dev
   ```

   - Backend API: `http://localhost:4000`
   - WebSocket endpoint: `ws://localhost:4000/ws?matchId=demo&since=0`
   - Frontend app: `http://localhost:5173` (proxies `/api` and `/ws` to port `4000`)

## API Endpoints (Current)

| Method | Path                            | Auth   | Description                                                                         |
| ------ | ------------------------------- | ------ | ----------------------------------------------------------------------------------- |
| `GET`  | `/api/health`                   | Public | Returns exact `{"status":"ok"}` (`200`)                                             |
| `POST` | `/api/auth/signup`              | Public | `{ email, password, name }` → `201` `{ token, user }` (always creates `fan` role)   |
| `POST` | `/api/auth/login`               | Public | `{ email, password }` → `200` `{ token, user }`                                     |
| `GET`  | `/api/matches`                  | Public | Lists matches with computed live scorecards                                         |
| `GET`  | `/api/matches/:id/balls?since=` | Public | Returns `{ balls }` after `since` sequence in ascending order                       |
| `POST` | `/api/matches/:id/simulate`     | Admin  | Advances match by one persisted delivery and broadcasts via WebSocket               |
| `POST` | `/api/matches/:id/predictions`  | User   | `{ innings, over, bucket }` (`"0-5"`, `"6-10"`, `"11+"`) → locks on over start      |
| `GET`  | `/api/matches/:id/predictions`  | User   | Signed-in user's prediction history and current open target over                    |
| `GET`  | `/api/matches/:id/leaderboard`  | Public | Match leaderboard ranked deterministically across all cycles                        |
| `GET`  | `/api/matches/:id/chat?limit=`  | Public | Recent moderated chat history (default `50`, max `100`)                             |
| `POST` | `/api/matches/:id/chat`         | User   | `{ text }` → rate-limited (5/10s), AI-moderated (`422` if blocked, `503` fail-safe) |
| `POST` | `/api/matches/:id/ask`          | Public | `{ question }` → `{ answer }` grounded in verified match stats (10/60s rate limit)  |

## Available Scripts

| Command                | Description                                            |
| ---------------------- | ------------------------------------------------------ |
| `npm run dev`          | Run backend and frontend dev servers concurrently      |
| `npm run dev:backend`  | Run only the backend (`tsx watch`)                     |
| `npm run dev:frontend` | Run only the frontend (Vite)                           |
| `npm run build`        | Build backend and frontend for production              |
| `npm run typecheck`    | Run TypeScript checks across both workspaces           |
| `npm run lint`         | Run ESLint across the repository                       |
| `npm run format:check` | Check Prettier formatting                              |
| `npm run test`         | Run Vitest suites in backend and frontend              |
| `npm run loadtest:ws`  | Run 50-client local WebSocket benchmark                |
| `npm run db:up`        | Start PostgreSQL container via Docker Compose          |
| `npm run db:down`      | Stop Docker Compose services                           |
| `npm run db:validate`  | Validate `backend/prisma/schema.prisma`                |
| `npm run db:generate`  | Generate Prisma Client                                 |
| `npm run db:migrate`   | Run `prisma migrate dev` against PostgreSQL            |
| `npm run db:deploy`    | Apply committed migrations via `prisma migrate deploy` |
| `npm run db:seed`      | Run idempotent env-driven database seed                |

## Docs

- [ARCHITECTURE.md](./ARCHITECTURE.md) — system architecture and conventions
- [PROJECT_STATUS.md](./PROJECT_STATUS.md) — phase roadmap and mandatory requirements M1–M7
