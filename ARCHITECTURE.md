# Krikbuzz Live — Architecture

Krikbuzz Live is a real-time AI-powered cricket match centre built as an npm workspace monorepo (`backend/` + `frontend/`) targeting a single authoritative Node.js process backed by persistent PostgreSQL.

## System Architecture Diagram

```text
                        ┌────────────────────────────────────┐
                        │   React 19 + Vite PWA Frontend     │
                        │  - Scoreboard, Scorecard, Feed     │
                        │  - Predictions, Chat, Ask (+Voice) │
                        │  - Service Worker (public shell +  │
                        │    GET /api/matches only)          │
                        └──────┬─────────────────────▲───────┘
                               │ HTTPS /api/*        │ WSS /ws?matchId=<id>&since=<seq>
                               ▼                     │
┌──────────────────────────────────────────────────────────────────────┐
│                   Node.js + Express 5 + ws Server                    │
│  ┌────────────────┐  ┌───────────────────┐  ┌─────────────────────┐  │
│  │ REST Routers   │  │ Auth & RBAC       │  │ Rate Limiters       │  │
│  │ health, auth,  │  │ JWT + bcrypt      │  │ auth, chat (5/10s), │  │
│  │ matches, ask   │  │ fan / admin       │  │ ask (10/60s)        │  │
│  └───────┬────────┘  └─────────┬─────────┘  └──────────┬──────────┘  │
│          │                     │                       │             │
│  ┌───────▼─────────────────────▼───────────────────────▼──────────┐  │
│  │ Domain Services & Pure Cricket Rules                           │  │
│  │ engine.ts | predictions.ts | matchQa.ts | demoMatch.ts         │  │
│  │ simulatorService | predictionService | chatService | askService│  │
│  └───────┬────────────────────────────────────────────┬───────────┘  │
│          │ Post-commit DeliveryEventBus               │ Bounded Async│
│          ├──────────────────────┐                     │ Workers      │
│          ▼                      ▼                     ▼              │
│  ┌───────────────┐   ┌───────────────────┐  ┌─────────────────────┐  │
│  │ matchSocket   │   │ commentaryWorker  │  │ inningsSummary      │  │
│  │ Server (ws)   │   │ (bounded queue,   │  │ Worker (exact 3     │  │
│  │ replay buffer │   │ retry, fallback)  │  │ factual highlights) │  │
│  └───────────────┘   └─────────┬─────────┘  └──────────┬──────────┘  │
└──────────┬─────────────────────┼───────────────────────┼─────────────┘
           │ Prisma ORM          │                       │
           │ (SELECT FOR UPDATE) ▼                       ▼
           ▼           ┌────────────────────────────────────────────┐
   ┌───────────────┐   │   Configurable AI Client (aiClient.ts)     │
   │ PostgreSQL 16 │   │   Gemini or Groq (timeout, JSON guardrails)│
   │ (Neon / Local)│   └────────────────────────────────────────────┘
   └───────────────┘
```

## Data Model (`backend/prisma/schema.prisma`)

All schema changes are tracked in 4 committed SQL migrations under `backend/prisma/migrations/`:

1. `20261221000000_init`
2. `20261223000000_predictions_buckets`
3. `20261224000000_ai_commentary`
4. `20261225000000_innings_summaries`

| Model / Table                                | Purpose                                                                                   | Key Constraints & Indexes                                                                                                                                                |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `User` (`users`)                             | Accounts with `role` (`fan` \| `admin`), bcrypt `passwordHash` (never serialized)         | `@unique email`                                                                                                                                                          |
| `Match` (`matches`)                          | Match metadata; looping public match has stable ID `"demo"` (`isDemo: true`)              | Tracks `currentCycleNumber` and monotonic `lastSequence`                                                                                                                 |
| `MatchCycle` (`match_cycles`)                | Individual game loops of the same match (`in_progress` \| `completed` \| `abandoned`)     | `@@unique([matchId, cycleNumber])`, `@@index([matchId, status])`                                                                                                         |
| `Player` (`players`)                         | Team roster entries (22 illustrative India/Australia players for `"demo"`)                | `@@unique([matchId, teamSide, battingOrder])`, `@@index([matchId, teamSide])`                                                                                            |
| `Ball` (`balls`)                             | Persisted deliveries with runs, extras, wicket metadata, `commentary`, `commentarySource` | `@@unique([matchId, sequence])`, `@@index([matchId, cycleId, sequence])`, `@@index([matchId, cycleId, innings, overNumber, sequence])`                                   |
| `Prediction` (`predictions`)                 | Next-over bucket guesses (`"0-5"`, `"6-10"`, `"11+"`), `status`, `actualRuns`, `points`   | `@@unique([userId, cycleId, innings, overNumber])`, `@@index([cycleId, innings, overNumber, status])`, `@@index([matchId, status, points])`, `@@index([userId, points])` |
| `ChatMessage` (`chat_messages`)              | Moderated accepted fan chat messages only (blocked messages are never inserted)           | `@@index([matchId, createdAt, id])`, `@@index([userId, createdAt])`                                                                                                      |
| `InningsSummaryRecord` (`innings_summaries`) | Persisted innings recap (`summary`, `highlights[]`, `source`)                             | `@@unique([cycleId, innings])`, `@@index([matchId, createdAt])`                                                                                                          |

Enums: `UserRole`, `MatchStatus`, `CycleStatus`, `TeamSide`, `PlayerRole`, `BallExtraType`, `CommentarySource` (`deterministic` \| `ai` \| `fallback`), `WicketType`, `PredictionStatus` (`pending` \| `correct` \| `adjacent` \| `incorrect` \| `cancelled`).

## Authentication, Authorization & Security Boundaries

- **Passwords & JWT (`authService.ts`):** bcrypt hashing (`BCRYPT_ROUNDS`, default `12`), dummy-hash comparison on unknown emails to reduce timing leaks, `HS256` JWT signed with `JWT_SECRET` (`>= 32` chars required outside `test`). `toPublicUser()` always strips `passwordHash`.
- **RBAC (`middleware/auth.ts`):** Public signup unconditionally sets `role = FAN` (prevents privilege escalation). `createRequireAuth` verifies the Bearer token and re-reads the user from the database; `requireRole('admin')` protects `POST /api/matches/:id/simulate`.
- **HTTP hardening (`app.ts`):** `helmet()`, `x-powered-by` disabled, explicit `CORS_ORIGIN` allowlist (comma-separated) with `credentials: true`, `1mb` JSON body limit, Zod validation on every route/query/env input.
- **PWA isolation (`frontend/public/sw.js`):** Caches only the app shell and unauthenticated `GET /api/matches`. Never caches `Authorization` requests, `/api/auth/*`, predictions, chat, ask, or WebSocket traffic.

## Reconnection Replay Mechanism (`/ws?matchId=<id>&since=<seq>`)

Implemented in `backend/src/ws/matchSocketServer.ts` and consumed by `frontend/src/hooks/useMatchSocket.ts`:

1. **Upgrade validation:** Rejects wrong paths (`404`), malformed `matchId`/`since` (`400`), and unknown matches (`404`). Subscribes sockets inside `clientsByMatch` so rooms never leak across matches.
2. **Post-commit broadcast only:** Subscribes strictly to `deliveryEvents.onCommitted`, emitted after `prisma.$transaction()` succeeds. Rolled-back deliveries never broadcast.
3. **Race-free replay boundary:**
   - Immediately upon upgrade, the client registers with `isReplaying = true` and `lastSentSeq = since` **before** querying PostgreSQL.
   - Any live delivery committed while the DB replay query is running is appended to `client.buffer` (bounded by `maxReplayBuffer = 500`; overflowing slow clients are terminated with code `1013`).
   - `matchStore.getReplayBundle(matchId, since)` fetches missed balls and their cycle context inside one consistent snapshot transaction.
   - Missed messages are reconstructed with exact per-ball scorecards via pure `computeCycleState` and sent in ascending `seq` order.
   - In the same synchronous event-loop turn, `client.buffer` is sorted by `seq`, deduplicated against `lastSentSeq`, flushed in order, and `isReplaying` is switched to `false`.
4. **Heartbeat & backpressure:** `ping`/`pong` interval (`WS_HEARTBEAT_INTERVAL_MS`, default `30000 ms`) terminates dead sockets; `WS_MAX_BUFFERED_BYTES` (default `1 MiB`) drops stalled writers; closed/errored sockets are removed immediately from all maps.
5. **Typed secondary events:** `leaderboard`, `chat`, `commentary`, and `innings_summary` messages share the same match-scoped WS room without mutating ball `seq` counters or disrupting ball replay/gap detection.
6. **Client recovery:** `useMatchSocket` auto-converts `http(s)` to `ws(s)`, applies bounded exponential backoff (`500 ms` → `15 s`), deduplicates by `seq`, triggers gap recovery when `msg.seq > lastSeq + 1`, and re-syncs when the browser fires `online`.

## Cricket Engine & Single-Simulator Protection

- **Pure scoring (`cricket/engine.ts`):** Wides and no-balls never increment legal ball count; 6 legal balls complete an over; strike rotation, wickets, innings transitions, target chasing, CRR/RRR, and match results are derived solely from persisted ball state.
- **Continuous demo loop:** On startup (when `SIMULATOR_ENABLED=true`), `ensureDemoMatch()` initializes `"demo"` if absent and starts a single timer (`SIMULATOR_INTERVAL_MS`, default `3000 ms`). When a cycle completes, the next delivery starts a new `MatchCycle` while `Match.lastSequence` strictly increases forever.
- **Concurrency safety:** Per-match in-process serialization queue in `simulatorService.ts` plus PostgreSQL `SELECT ... FOR UPDATE` row locking in `matchStore.ts` prevent automatic ticks and admin `POST /api/matches/:id/simulate` calls from generating conflicting sequence numbers.

## Prediction Locking, Scoring & Settlement

- **Buckets & points (`cricket/predictions.ts`):** `"0-5"`, `"6-10"`, `"11+"` scored on total over runs (including wides, no-balls, byes, leg-byes). Exact = `10 pts` (`CORRECT`), adjacent = `3 pts` (`ADJACENT`), otherwise `0 pts` (`INCORRECT`).
- **Race-free lock:** Both prediction submission and ball simulation run inside `withMatchLock(matchId, ...)`. The very first delivery of an over (legal or illegal) immediately locks that over (`409 OVER_LOCKED`). `@@unique([userId, cycleId, innings, overNumber])` blocks simultaneous duplicate inserts. Frontend clocks are never trusted.
- **Idempotent settlement:** Completing the 6th legal ball settles `PENDING` predictions inside the same DB transaction via conditional `WHERE status = 'PENDING'` updates.
- **Partial & unplayed over policy:**
  - If an innings finishes **mid-over** (e.g., all out or chase complete before 6 legal balls), pending predictions for that incomplete over are marked `CANCELLED` (`points = 0`, `actualRuns` recorded) and never scored.
  - Pending predictions for **unplayed overs** are marked `CANCELLED` (`points = 0`, `actualRuns = null`).
  - If an innings ends on the 6th legal ball, that completed over settles normally before later unplayed overs are cancelled.
- **Deterministic leaderboard:** Aggregated across all cycles of the match, sorted by `points DESC`, `correctCount DESC`, `adjacentCount DESC`, `name ASC` (case-insensitive), `userId ASC`.

## AI Grounding, Moderation & Guardrails

All AI calls route through `services/aiClient.ts` (configurable `gemini` or `groq`, strict `AI_TIMEOUT_MS`).

1. **Chat Moderation (`aiModerator.ts` + `chatService.ts`):**
   - Server enforces `5 messages / 10 s` per user (`chatRateLimiter.ts`, `HTTP 429`) before calling the provider.
   - Treats chat text strictly as untrusted data inside the prompt; requires structured `{ allowed: boolean }`.
   - Blocks abusive content (`HTTP 422`) and **fails closed** (`HTTP 503`) on timeout, malformed JSON, or missing API key. Unmoderated text is never stored or broadcast.
2. **Non-Blocking Ball Commentary (`commentaryWorker.ts`):**
   - Ball persistence and WS broadcast happen immediately with a deterministic baseline line.
   - A bounded worker queue (`AI_COMMENTARY_MAX_QUEUE`, default `100`) invokes the AI with only trusted ball fields, retries transiently, rejects invalid/hallucinated outputs, persists the updated commentary, and emits a separate `commentary` WS event linked by `seq`. Failures record `source: "fallback"` honestly.
3. **Ask the Match (`askService.ts` + `matchQa.ts`):**
   - Rate-limited (`10 / 60 s` per client). No arbitrary SQL and no private user data/tokens/secrets are ever sent to the model.
   - Factual metrics (top scorer, CRR, balls remaining, most wickets, runs required, boundaries) are computed deterministically by the backend from verified match state.
   - Prompts instruct the model to ignore injected instructions; numeric outputs are checked against verified stats; unsupported or off-topic questions receive a clear refusal.
4. **Innings Summaries (`inningsSummaryWorker.ts`):**
   - Runs asynchronously on innings completion, generating a concise recap and **exact 3** factual highlights grounded in verified innings totals, stored idempotently per `(cycleId, innings)` with `source: "ai" | "fallback"`.

## Scaling Limitations & Engineering Trade-offs

| Trade-off                        | Choice Made                                                | Benefit                                          | Limitation                                                                     |
| -------------------------------- | ---------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------ |
| Single-process WS & simulator    | In-memory `clientsByMatch`, event bus, and simulator mutex | Simple, zero-broker ops, low local latency       | Cannot horizontally scale backend replicas without Redis Pub/Sub & leader lock |
| In-memory rate limiters          | `express-rate-limit` & `chatRateLimiter`                   | Fast, atomic per-process concurrency safety      | State resets on restart and is not shared across multiple replicas             |
| Full cycle replay reconstruction | Rebuild scorecard from `cycleContextBalls` in pure code    | Guaranteed identical score state after reconnect | O(balls in cycle) CPU per reconnecting client (fine for T20, heavier at scale) |
| Fail-closed moderation           | Reject (`503`) if AI provider errors/times out             | Never publishes unchecked abusive content        | Chat pauses briefly during AI outages                                          |
| `trust proxy` not enabled yet    | Default Express IP resolution                              | Accurate in direct local testing                 | Behind reverse proxies, `req.ip` can bucket multiple users onto one IP         |

## What May Fail First at 100,000 Concurrent Fans

1. **WebSocket fan-out & memory on a single Node.js process (fails first):**
   - Holding 100,000 open TLS/WS sockets hits OS file descriptor (`ulimit`), RAM (~tens of KB per socket + replay buffers), and single-threaded event-loop CPU for `ws.send()` fan-out. Every ball broadcast serializes once but still queues 100,000 socket writes every 3 seconds (~33,333 msgs/sec), plus chat and commentary bursts.
   - _Mitigation:_ Horizontal WS gateway fleet behind a load balancer using Redis Pub/Sub (or NATS/Kafka) with sharded match channels and backpressure shedding.
2. **PostgreSQL read/connection saturation during reconnect storms:**
   - If 100,000 clients drop and reconnect simultaneously after a brief network blip, 100,000 concurrent `getReplayBundle` transactions + leaderboard/chat history reads will exhaust the DB connection pool immediately (`SELECT ... FOR UPDATE` only locks writes, but connection exhaustion stalls the simulator too).
   - _Mitigation:_ Read replicas + Redis/CDN caching of serialized ball history by `(matchId, seq)` range + jittered exponential backoff (already capped at `15 s` on client, add random jitter).
3. **External AI API rate limits, latency & cost:**
   - Even though commentary and innings summaries run once per ball/innings, 100,000 fans using **chat** (moderation per message) and **Ask the Match** will immediately hit Gemini/Groq RPM/TPM quotas and balloon latency/bills.
   - _Mitigation:_ Pre-tier deterministic answers for Ask (cache identical stats per `seq`), strict per-user/IP distributed rate limits, circuit breakers, and queued batch moderation.
4. **Reverse-proxy IP bucketing & single-node simulator availability:**
   - Without `trust proxy` + Redis-backed rate limits, all users behind a cloud proxy could trip the shared `10 / 60 s` Ask limit together. And if the single Node.js container restarts, live ball delivery pauses until it boots again.
   - _Mitigation:_ Enable `trust proxy`, move rate limiters to Redis, and coordinate simulator leadership via Postgres advisory lock or Redis lease (Phase 9 Feature 4).
