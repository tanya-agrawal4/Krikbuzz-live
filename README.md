# Krikbuzz Live

Real-time AI-powered cricket match centre built incrementally for the India AI Open Full Stack Developer challenge.

> **Current state:** Phase 1 complete, Phase 2 implemented — workspace foundation, PostgreSQL Prisma schema + initial migration SQL, idempotent seed script, and secure JWT/bcrypt authentication with `fan`/`admin` roles and rate limiting. Live DB migration execution is pending a running PostgreSQL instance. No simulator or match UI has been implemented yet.

## Tech Stack

- **Frontend:** React 19, Vite 6, TypeScript, Tailwind CSS 4
- **Backend:** Node.js, Express 5, TypeScript, Zod, bcrypt, jsonwebtoken, express-rate-limit
- **Database:** PostgreSQL 16 with Prisma ORM
- **Realtime (planned):** native WebSockets (`ws`)
- **AI (planned):** configurable Gemini or Groq provider
- **Testing:** Vitest, Supertest, React Testing Library

## Repository Layout

```text
├── backend/                  # Express + TypeScript + Prisma API
│   ├── prisma/
│   │   ├── migrations/       # Initial SQL migration + migration_lock.toml
│   │   ├── schema.prisma     # User, Match, MatchCycle, Player, Ball, Prediction, ChatMessage
│   │   └── seed.ts           # Idempotent env-driven seed for demo accounts & "demo" match
│   ├── src/
│   │   ├── config/env.ts
│   │   ├── db/prisma.ts
│   │   ├── middleware/       # auth.ts, rateLimit.ts, errorHandler.ts, requestLogger.ts
│   │   ├── routes/           # health.ts, auth.ts, index.ts
│   │   ├── services/         # authService.ts, userStore.ts
│   │   ├── types/            # Express Request augmentation
│   │   ├── app.ts
│   │   └── server.ts
│   └── tests/                # health.test.ts, auth.test.ts
├── frontend/                 # React + Vite + Tailwind client
│   └── src/
│       ├── lib/
│       ├── test/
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
- PostgreSQL 16 (either local installation or Docker Compose)

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create your local environment file:

   ```bash
   cp .env.example .env
   ```

   Configure at least:
   - `DATABASE_URL` — PostgreSQL connection string (also place a copy in `backend/.env` or export it in your shell for Prisma CLI commands)
   - `JWT_SECRET` — strong random string of at least 32 characters (required outside `test`)
   - `SEED_DEMO_ADMIN_PASSWORD` and `SEED_DEMO_FAN_PASSWORD` — strong passwords (min 8 chars) before running `npm run db:seed`

3. Start PostgreSQL (if Docker is installed), apply migrations, and seed:

   ```bash
   npm run db:up
   npm run db:deploy
   npm run db:seed
   ```

   `npm run db:seed` is idempotent: it skips existing user emails and upserts the `"demo"` match and cycle #1 without destroying existing data.

4. Run backend and frontend together in development mode:

   ```bash
   npm run dev
   ```

   - Backend API: `http://localhost:4000`
   - Frontend app: `http://localhost:5173` (proxies `/api` to `http://localhost:4000`)

## API Endpoints (Current)

| Method | Path               | Description                                                                            |
| ------ | ------------------ | -------------------------------------------------------------------------------------- |
| `GET`  | `/api/health`      | Returns exact `{"status":"ok"}` (`200`)                                                |
| `POST` | `/api/auth/signup` | Body `{ email, password, name }` → `201` `{ token, user }` (always creates `fan` role) |
| `POST` | `/api/auth/login`  | Body `{ email, password }` → `200` `{ token, user }`                                   |

Both auth routes validate input with Zod, hash/verify passwords with bcrypt, never return `passwordHash`, and enforce IP-based rate limiting. Protected routes use `Authorization: Bearer <token>` with reusable `createRequireAuth` and `requireRole` middleware.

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
