# Krikbuzz Live — Architecture

This document describes the architecture of Krikbuzz Live across phases. Phase 1 (foundation) and Phase 2 (database schema + authentication) are implemented.

## High-Level Overview

```text
┌───────────────────────────┐
│   React + Vite Frontend   │
│  (TypeScript + Tailwind)  │
└──────┬──────────────▲─────┘
       │ HTTP /api/*  │ WebSocket /ws (planned)
       ▼              │
┌─────────────────────┴─────┐
│   Node.js + Express API   │
│  (TypeScript + Zod + ws)  │
└───┬───────────────────┬───┘
    │ Prisma ORM        │ Provider Adapter (planned)
    ▼                   ▼
┌─────────────┐   ┌────────────────────┐
│ PostgreSQL  │   │  Gemini / Groq AI  │
└─────────────┘   └────────────────────┘
```

## Monorepo Structure

An npm workspace keeps frontend and backend in a single repository with shared linting, formatting, and one lockfile:

- `backend/` — Express 5 REST API, environment validation, Prisma schema/migrations/seed, bcrypt + JWT auth, RBAC middleware, and (in later phases) WebSocket server, match simulation engine, and AI services.
- `frontend/` — React 19 + Vite 6 + Tailwind CSS 4 client. During development, Vite proxies `/api` requests to `http://localhost:4000`; in production, `VITE_API_BASE_URL` configures the API origin.

## Database Schema (Phase 2)

Defined in `backend/prisma/schema.prisma` with initial migration SQL at `backend/prisma/migrations/20261221000000_init/migration.sql`:

- **`User` (`users`)**: Unique lowercase `email`, bcrypt `passwordHash`, `name`, `role` (`fan` | `admin`, default `fan`).
- **`Match` (`matches`)**: Public match metadata. The looping public match uses stable ID `"demo"` (`isDemo: true`) and tracks `currentCycleNumber` and monotonic `lastSequence`.
- **`MatchCycle` (`match_cycles`)**: Supports repeating cycles of the same match (`@@unique([matchId, cycleNumber])`, indexed on `[matchId, status]`).
- **`Player` (`players`)**: Team roster entries per match (`@@unique([matchId, teamSide, battingOrder])`, indexed on `[matchId, teamSide]`).
- **`Ball` (`balls`)**: Ball-by-ball deliveries referencing `match`, `cycle`, `batter`, `nonStriker`, `bowler`, and optional `dismissedPlayer`.
  - `@@unique([matchId, sequence])` guarantees unique, strictly increasing ball sequence numbers across repeated demo cycles.
  - `@@index([matchId, cycleId, sequence])` and `@@index([matchId, cycleId, innings, overNumber, sequence])` support fast ordered history and reconnect replay.
- **`Prediction` (`predictions`)**: Per-over run predictions linked to `user`, `match`, and `cycle`.
  - `@@unique([userId, cycleId, innings, overNumber])` enforces one prediction per user, cycle, innings, and over.
  - Indexes on `[cycleId, innings, overNumber, status]`, `[matchId, status, points]`, and `[userId, points]` support resolution and leaderboard queries.
- **`ChatMessage` (`chat_messages`)**: Persisted match chat linked to `match` and `user`, indexed on `[matchId, createdAt, id]` for cursor-ordered history and `[userId, createdAt]`.

## Authentication & Authorization (Phase 2)

- **Service (`src/services/authService.ts`)** & **store (`src/services/userStore.ts`)**:
  - `signup`: Validates `{ email, password, name }` with Zod, normalizes email to lowercase, hashes password with bcrypt (`BCRYPT_ROUNDS`, default `12`), always persists `role: 'FAN'`, ignores any client-supplied role fields, and handles duplicate emails (`409 EMAIL_EXISTS`) including database `P2002` races.
  - `login`: Validates credentials, compares against a dummy bcrypt hash if the email is unknown to avoid timing leaks, and returns identical `401 INVALID_CREDENTIALS` responses.
  - Tokens: Signed and verified strictly with `HS256` and `JWT_SECRET` (>= 32 chars, required outside `test`).
  - Serialization: `toPublicUser()` explicitly picks `{ id, email, name, role, createdAt }` and never exposes `passwordHash`.
- **Middleware (`src/middleware/auth.ts`)**:
  - `createRequireAuth(authService)`: Validates `Authorization: Bearer <token>`, verifies JWT signature/expiry/payload, and re-loads the current user from storage so role changes or deleted accounts take effect immediately.
  - `requireRole(...allowedRoles)`: Returns `401` if unauthenticated and `403 FORBIDDEN` if the server-side role is not permitted.
- **Rate Limiting (`src/middleware/rateLimit.ts`)**: Separate `express-rate-limit` limiters on `POST /api/auth/signup` and `POST /api/auth/login` returning standard `429 RATE_LIMITED` JSON responses.
- **Seeding (`backend/prisma/seed.ts`)**: Idempotent seed driven exclusively by environment variables (`SEED_DEMO_ADMIN_*`, `SEED_DEMO_FAN_*`); creates missing accounts and upserts the `"demo"` match + cycle #1 without overwriting or deleting existing rows.

## Backend Conventions

- **App factory (`src/app.ts`)**: `createApp()` / `createAppWithContext()` construct Express without binding a port so Supertest tests run directly against it.
- **Environment validation (`src/config/env.ts`)**: Validates env vars with Zod at startup. Outside `test`, both `DATABASE_URL` and `JWT_SECRET` are required.
- **Centralized error handling (`src/middleware/errorHandler.ts`)**: Consistent `{ error: { code, message, details? } }` responses for `AppError`, `ZodError`, malformed JSON, unknown routes (`404`), and unexpected errors (`500`).
- **Health contract**: `GET /api/health` returns exact JSON `{"status":"ok"}` (`200`).

## Planned Subsystems (Phases 3+)

- **Real-Time Transport**: Native `ws` WebSocket server attached to the Express HTTP server with sequence-based reconnect resync.
- **Live Match Simulator**: Server-side engine atomically advancing `Match.lastSequence` inside a transaction before persisting balls and looping cycles on `"demo"`.
- **AI Service Abstraction**: Configurable Gemini / Groq provider grounded strictly in persisted match context.
- **Match Centre UI, Chat & Predictions**: Live scoreboard, ball-by-ball feed, scorecard charts, chat room, predictions, and leaderboard.
