# Krikbuzz Live — Architecture

This document describes the architecture of Krikbuzz Live across phases. Phases 1–4 are implemented (foundation, database schema + auth, cricket simulation engine, and native WebSocket real-time streaming).

## High-Level Overview

```text
┌───────────────────────────┐
│   React + Vite Frontend   │
│  (TypeScript + Tailwind)  │
└──────┬──────────────▲─────┘
       │ HTTP /api/*  │ WebSocket /ws?matchId=<id>&since=<seq>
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

- `backend/` — Express 5 REST API, environment validation, Prisma schema/migrations/seed, bcrypt + JWT auth, RBAC middleware, pure T20 cricket rules engine, match simulator, native `ws` WebSocket server, and load-test script.
- `frontend/` — React 19 + Vite 6 + Tailwind CSS 4 client with reusable `useMatchSocket` hook. During development, Vite proxies both `/api` and `/ws` to `localhost:4000`.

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
- **`ChatMessage` (`chat_messages`)**: Persisted match chat linked to `match` and `user`.

## Authentication & Authorization (Phase 2)

- **Service (`src/services/authService.ts`)** & **store (`src/services/userStore.ts`)**: Zod validation, lowercase email normalization, bcrypt hashing (`BCRYPT_ROUNDS`), dummy-hash compare for unknown emails, `HS256` JWT sign/verify, hardcoded `role: 'FAN'` on signup, `409 EMAIL_EXISTS` duplicate handling, and `toPublicUser()` omitting `passwordHash`.
- **Middleware (`src/middleware/auth.ts`)**: `createRequireAuth` (verifies Bearer JWT and re-reads current user from storage) and `requireRole(...allowedRoles)`.
- **Rate Limiting (`src/middleware/rateLimit.ts`)**: Separate `express-rate-limit` limiters on signup and login returning `429 RATE_LIMITED`.

## Cricket Engine & Simulator (Phase 3)

- **Pure engine (`src/cricket/engine.ts`)**: Pure functions for dot/run balls, wides, no-balls, wickets, strike rotation, overs, CRR/RRR, innings transitions, match results, and trusted scorecard computation.
- **Demo match (`src/cricket/demoMatch.ts`)**: Always-live `"demo"` India vs Australia T20 match with 22 illustrative players.
- **Persistence & locking (`src/services/matchStore.ts`)**: `prisma.$transaction()` with PostgreSQL `SELECT ... FOR UPDATE` row-level locks, monotonic `lastSequence`, and transactional `getReplayBundle` snapshot reads.
- **Simulator (`src/services/simulatorService.ts`)**: Per-match serialization queue (with leak-free cleanup), single-timer guard per match, automatic cycle rollover on match completion, and post-commit event emission through `src/services/deliveryEvents.ts`.

## Real-Time WebSocket Layer (Phase 4)

- **Endpoint**: `/ws?matchId=<id>&since=<seq>` served by the native `ws` package attached to the same HTTP server as Express (`src/ws/matchSocketServer.ts`).
- **Validation & isolation**: HTTP upgrade rejects wrong paths (`404`), invalid `matchId`/`since` (`400`), and unknown matches (`404`). Subscriptions are stored in `clientsByMatch` so broadcasts never cross matches.
- **Message contracts**:
  - Delivery broadcast: `{ type: "ball", seq, matchId, cycleId, cycleNumber, cycleStarted, sentAt, ball, scorecard }`.
  - Leaderboard broadcast (Phase 6): `{ type: "leaderboard", matchId, sentAt, leaderboard, settledOver? }` — emitted strictly after settlement commits and kept separate from ball `seq` so ball replay/gap logic is unaffected.
- **Post-commit guarantee**: `matchSocketServer` subscribes only to `deliveryEvents.onCommitted`, which fires after the database transaction commits. Failed/rolled-back transactions never broadcast.
- **Race-free reconnection replay**:
  1. New socket registers with `isReplaying: true` and `lastSentSeq = since` _before_ querying the database so concurrent live commits are captured in `client.buffer`.
  2. `matchStore.getReplayBundle(matchId, since)` reads a consistent point-in-time snapshot of missed deliveries and their cycle context inside a transaction.
  3. Missed deliveries are emitted in ascending `seq` order, updating `lastSentSeq`.
  4. In the same synchronous turn, `client.buffer` is sorted by `seq`, deduplicated against `lastSentSeq`, flushed in order, and `isReplaying` is flipped to `false`.
- **Heartbeat & slow-client safety**: Periodic `ping`/`pong` terminates dead connections (`WS_HEARTBEAT_INTERVAL_MS`, default `30000ms`), `maxBufferedBytes` (`WS_MAX_BUFFERED_BYTES`, default `1MB`) protects against stalled sockets, `maxReplayBuffer` (`500`) bounds per-client replay buffering, and closed/errored clients are immediately removed from tracking maps.
- **Frontend hook (`frontend/src/hooks/useMatchSocket.ts`)**: Reusable React hook exposing `status`, `lastSeq`, `lastBall`, `reconnectAttempt`, `error`, and `reconnect` with bounded exponential backoff, sequence deduplication, gap detection/recovery, and unmount cleanup.
- **Single-node note**: Redis pub/sub is intentionally not added yet; this architecture targets a single backend process.

## Backend Conventions

- **App factory (`src/app.ts`)**: Construct Express without binding a port for Supertest.
- **Environment validation (`src/config/env.ts`)**: Zod-validated config; `DATABASE_URL` and `JWT_SECRET` required outside `test`.
- **Centralized errors (`src/middleware/errorHandler.ts`)**: Consistent `{ error: { code, message, details? } }` responses.
- **Health contract**: `GET /api/health` returns exact `{"status":"ok"}`.

## Predictions & Live Leaderboard (Phase 6)

- **Pure scoring (`src/cricket/predictions.ts`)**:
  - Buckets: `"0-5"`, `"6-10"`, `"11+"` scored against total runs in the over (including wides, no-balls, byes, and leg-byes).
  - Scoring: `10` points exact bucket (`CORRECT`), `3` points adjacent bucket (`ADJACENT`), `0` points otherwise (`INCORRECT`).
  - Target over recommendation (`computeTargetOver`) is computed solely on the backend from trusted match state; the frontend clock is never trusted.
- **Race-free acceptance & over-start locking**:
  - Both `POST /api/matches/:id/predictions` and `simulateNextBall` execute inside `matchStore.withMatchLock(matchId, ...)` (PostgreSQL `SELECT ... FOR UPDATE`).
  - Any delivery for an over (including an illegal delivery like a wide or no-ball) immediately locks that over against new predictions (`409 OVER_LOCKED`).
  - Unique constraint `@@unique([userId, cycleId, innings, overNumber])` guarantees at most one prediction per fan per over and match cycle even under simultaneous duplicate requests.
- **Idempotent settlement & partial/unplayed over policy**:
  - When an over reaches 6 legal balls, `PENDING` predictions for that `(cycleId, innings, overNumber)` are settled inside the same DB transaction via conditional updates (`WHERE status = 'PENDING'`), preventing double scoring.
  - If an innings ends **before a full over is completed** (e.g., all out or chase finished mid-over), pending predictions for that incomplete over are marked `CANCELLED` (`points = 0`, `actualRuns` recorded for transparency) and never scored.
  - Any pending predictions for **unplayed overs** remaining in an ended innings or completed cycle are also marked `CANCELLED` (`points = 0`, `actualRuns = null`).
  - If an innings ends on the 6th legal ball of an over, that completed over settles normally before later unplayed overs are cancelled.
- **Leaderboard & tie-breaking**:
  - Derived strictly from settled prediction points accumulated across **all cycles** of the match.
  - Deterministic sort order: `points DESC`, `correctCount DESC`, `adjacentCount DESC`, `name ASC` (case-insensitive), `userId ASC`.

## Planned Subsystems (Phases 7+)

- **AI Service Abstraction**: Configurable Gemini / Groq provider grounded strictly in persisted match context.
- **Live Fan Chat**: Real-time persisted match chat room.
