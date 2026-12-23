import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Prisma } from '@prisma/client';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createAppWithContext } from '../src/app.js';
import {
  classifyRunsBucket,
  rankLeaderboard,
  scorePredictionBucket,
} from '../src/cricket/predictions.js';
import type { DeliveryOutcome } from '../src/cricket/types.js';
import { createDeliveryEventBus } from '../src/services/deliveryEvents.js';
import { createSimulatorService } from '../src/services/simulatorService.js';
import type { CreateUserInput, StoredUser, UserStore } from '../src/services/userStore.js';
import {
  createMatchSocketServer,
  type LeaderboardBroadcastMessage,
} from '../src/ws/matchSocketServer.js';
import { createInMemoryMatchStore } from './helpers/inMemoryMatchStore.js';

const TEST_JWT_SECRET = 'test-only-jwt-secret-that-is-longer-than-32-chars';

function createInMemoryUserStore() {
  const users = new Map<string, StoredUser>();
  const userStore: UserStore = {
    async findByEmail(email) {
      for (const user of users.values()) {
        if (user.email === email) return user;
      }
      return null;
    },
    async findById(id) {
      return users.get(id) ?? null;
    },
    async create(input: CreateUserInput) {
      for (const existing of users.values()) {
        if (existing.email === input.email) {
          throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
            code: 'P2002',
            clientVersion: 'test',
          });
        }
      }
      const now = new Date();
      const user: StoredUser = {
        id: crypto.randomUUID(),
        ...input,
        createdAt: now,
        updatedAt: now,
      };
      users.set(user.id, user);
      return user;
    },
  };
  return { users, userStore };
}

async function setupPredictionTestEnv(options?: {
  oversPerInnings?: number;
  outcomes?: DeliveryOutcome[];
}) {
  const { users, userStore } = createInMemoryUserStore();
  let outcomeIndex = 0;
  const outcomes: DeliveryOutcome[] = options?.outcomes ?? [{ kind: 'runs', runs: 1 }];

  const store = createInMemoryMatchStore({
    oversPerInnings: options?.oversPerInnings ?? 2,
    userNameLookup: (userId) => users.get(userId)?.name,
  });
  const deliveryEvents = createDeliveryEventBus();
  const simulatorService = createSimulatorService({
    matchStore: store.matchStore,
    deliveryEvents,
    nextOutcome: () => {
      const next = outcomes[outcomeIndex % outcomes.length]!;
      outcomeIndex += 1;
      return next;
    },
  });

  await simulatorService.ensureDemoMatch();

  const ctx = createAppWithContext({
    logLevel: 'silent',
    jwtSecret: TEST_JWT_SECRET,
    jwtExpiresIn: '1h',
    bcryptRounds: 4,
    userStore,
    matchStore: store.matchStore,
    deliveryEvents,
    simulatorService,
    authRateLimit: { windowMs: 60_000, signupMax: 50, loginMax: 50 },
  });

  async function signupFan(email: string, name: string) {
    const res = await request(ctx.app).post('/api/auth/signup').send({
      email,
      password: 'Password123',
      name,
    });
    expect(res.status).toBe(201);
    return { token: res.body.token as string, userId: res.body.user.id as string };
  }

  return { ...ctx, store, deliveryEvents, signupFan };
}

describe('Prediction scoring & ranking (pure rules)', () => {
  it('classifies run buckets and awards 10, 3, or 0 points accurately', () => {
    expect(classifyRunsBucket(0)).toBe('0-5');
    expect(classifyRunsBucket(5)).toBe('0-5');
    expect(classifyRunsBucket(6)).toBe('6-10');
    expect(classifyRunsBucket(10)).toBe('6-10');
    expect(classifyRunsBucket(11)).toBe('11+');
    expect(classifyRunsBucket(24)).toBe('11+');

    expect(scorePredictionBucket('0-5', 4)).toEqual({
      actualRuns: 4,
      actualBucket: '0-5',
      points: 10,
      status: 'CORRECT',
    });
    expect(scorePredictionBucket('6-10', 4)).toEqual({
      actualRuns: 4,
      actualBucket: '0-5',
      points: 3,
      status: 'ADJACENT',
    });
    expect(scorePredictionBucket('11+', 4)).toEqual({
      actualRuns: 4,
      actualBucket: '0-5',
      points: 0,
      status: 'INCORRECT',
    });
    expect(scorePredictionBucket('6-10', 12)).toEqual({
      actualRuns: 12,
      actualBucket: '11+',
      points: 3,
      status: 'ADJACENT',
    });
    expect(scorePredictionBucket('0-5', 11)).toEqual({
      actualRuns: 11,
      actualBucket: '11+',
      points: 0,
      status: 'INCORRECT',
    });
  });

  it('uses deterministic tie-breaking on leaderboard rankings', () => {
    const ranked = rankLeaderboard([
      {
        userId: 'u3',
        name: 'Zara',
        points: 10,
        correctCount: 1,
        adjacentCount: 0,
        settledCount: 1,
      },
      {
        userId: 'u2',
        name: 'Aarav',
        points: 10,
        correctCount: 1,
        adjacentCount: 0,
        settledCount: 1,
      },
      {
        userId: 'u1',
        name: 'Meera',
        points: 13,
        correctCount: 1,
        adjacentCount: 1,
        settledCount: 2,
      },
      {
        userId: 'u4',
        name: 'Kabir',
        points: 10,
        correctCount: 0,
        adjacentCount: 3,
        settledCount: 3,
      },
    ]);

    expect(ranked.map((r) => [r.rank, r.name, r.points])).toEqual([
      [1, 'Meera', 13],
      [2, 'Aarav', 10],
      [3, 'Zara', 10],
      [4, 'Kabir', 10],
    ]);
  });
});

describe('Predictions & Leaderboard API', () => {
  const closeTasks: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closeTasks.length > 0) {
      await closeTasks.pop()!();
    }
  });

  it('accepts valid predictions and rejects unauthorized, invalid bucket, and duplicate requests', async () => {
    const env = await setupPredictionTestEnv();
    const fan = await env.signupFan('fan1@example.com', 'Aarav');

    const unauth = await request(env.app)
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(unauth.status).toBe(401);

    const invalidBucket = await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '12-20' });
    expect(invalidBucket.status).toBe(400);

    const valid = await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(valid.status).toBe(201);
    expect(valid.body.prediction).toMatchObject({
      innings: 1,
      over: 1,
      bucket: '6-10',
      status: 'pending',
      points: 0,
      actualRuns: null,
    });

    const duplicate = await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '11+' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('PREDICTION_EXISTS');
  });

  it('locks predictions immediately after the first delivery (even a wide) of the over', async () => {
    const env = await setupPredictionTestEnv({
      outcomes: [{ kind: 'wide', extraRuns: 1 }],
    });
    const fan = await env.signupFan('late@example.com', 'Priya');

    // Bowled a wide on over 1 ball 1 (0 legal balls, yet over 1 has started!).
    await env.simulatorService.simulateNextBall('demo');

    const lateOver1 = await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(lateOver1.status).toBe(409);
    expect(lateOver1.body.error.code).toBe('OVER_LOCKED');

    // Over 2 has not started yet, so it remains open.
    const openOver2 = await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });
    expect(openOver2.status).toBe(201);
  });

  it('handles simultaneous duplicate prediction submissions safely (only one succeeds)', async () => {
    const env = await setupPredictionTestEnv();
    const fan = await env.signupFan('race@example.com', 'Rohan');

    const responses = await Promise.all(
      Array.from({ length: 6 }, () =>
        request(env.app)
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${fan.token}`)
          .send({ innings: 1, over: 1, bucket: '6-10' }),
      ),
    );

    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409, 409]);
  });

  it('includes extras in over totals, settles idempotently, and broadcasts leaderboard updates via WS', async () => {
    // Over 1: 1 (wd) + 4 (nb+4=5) + 0 + 1 + 1 + 1 + 1 + 0 = 10 -> bucket "6-10".
    const outcomes: DeliveryOutcome[] = [
      { kind: 'wide', extraRuns: 1 },
      { kind: 'no_ball', runsOffBat: 4 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 1 },
      { kind: 'runs', runs: 1 },
      { kind: 'runs', runs: 1 },
      { kind: 'runs', runs: 1 },
      { kind: 'runs', runs: 0 },
    ];
    const env = await setupPredictionTestEnv({ oversPerInnings: 2, outcomes });

    const server = http.createServer(env.app);
    const wsServer = createMatchSocketServer({
      server,
      matchStore: env.store.matchStore,
      deliveryEvents: env.deliveryEvents,
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    closeTasks.push(async () => {
      await wsServer.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    const fanExact = await env.signupFan('exact@example.com', 'Exact Fan');
    const fanAdj = await env.signupFan('adj@example.com', 'Adjacent Fan');

    await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanExact.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanAdj.token}`)
      .send({ innings: 1, over: 1, bucket: '11+' });

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    const wsLeaderboardMessages: LeaderboardBroadcastMessage[] = [];
    const wsBallSeqs: number[] = [];
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
      if (msg.type === 'ball' && typeof msg.seq === 'number') wsBallSeqs.push(msg.seq);
      if (msg.type === 'leaderboard') {
        wsLeaderboardMessages.push(msg as LeaderboardBroadcastMessage);
      }
    });
    closeTasks.push(
      () =>
        new Promise<void>((resolve) => {
          ws.once('close', () => resolve());
          ws.close();
        }),
    );

    // 8 deliveries = 6 legal balls + 1 wide + 1 no-ball.
    for (let i = 0; i < 8; i += 1) {
      await env.simulatorService.simulateNextBall('demo');
    }

    await new Promise((resolve) => setTimeout(resolve, 60));

    // Ball sequence messages remain strictly intact and monotonic.
    expect(wsBallSeqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // Exactly one leaderboard update broadcast when over 1 settled.
    expect(wsLeaderboardMessages).toHaveLength(1);
    expect(wsLeaderboardMessages[0]!.leaderboard.map((e) => [e.name, e.points])).toEqual([
      ['Exact Fan', 10],
      ['Adjacent Fan', 3],
    ]);

    // Calling settleCompletedOver again must be a no-op (no double scoring).
    const activeCycleId = env.store.cycles[0]!.id;
    const repeatSettle = await env.predictionService.settleCompletedOver(
      'demo',
      activeCycleId,
      1,
      1,
    );
    expect(repeatSettle.settledCount).toBe(0);

    const board = await request(env.app).get('/api/matches/demo/leaderboard');
    expect(board.status).toBe(200);
    expect(
      board.body.leaderboard.map((e: { name: string; points: number }) => [e.name, e.points]),
    ).toEqual([
      ['Exact Fan', 10],
      ['Adjacent Fan', 3],
    ]);

    const exactPreds = await request(env.app)
      .get('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanExact.token}`);
    expect(exactPreds.body.predictions[0]).toMatchObject({
      actualRuns: 10,
      actualBucket: '6-10',
      points: 10,
      status: 'correct',
    });
  });

  it('cancels partial and unplayed over predictions when an innings ends early and accumulates rankings across cycles', async () => {
    const env = await setupPredictionTestEnv({
      oversPerInnings: 2,
      outcomes: [{ kind: 'wicket', wicketType: 'BOWLED' }],
    });
    const fanA = await env.signupFan('a@example.com', 'Fan A');
    const fanB = await env.signupFan('b@example.com', 'Fan B');

    // Over 1 ends all-out on ball 10 (wait: in over 2, ball 4 -> partial over!).
    await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanA.token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanB.token}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });
    // Over 1 in innings 2 ends all-out? Actually target is 1, innings 2 all-out on ball 10 -> over 2 partial.
    await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanA.token}`)
      .send({ innings: 2, over: 1, bucket: '0-5' });

    // Cycle 1: 10 wickets in innings 1 (over 1 complete, over 2 partial at 4 balls),
    // then 10 wickets in innings 2 (over 1 complete, over 2 partial).
    for (let i = 0; i < 20; i += 1) {
      await env.simulatorService.simulateNextBall('demo');
    }

    const fanAPredsC1 = await request(env.app)
      .get('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanA.token}`);
    const fanBPredsC1 = await request(env.app)
      .get('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanB.token}`);

    // Fan A got 10 pts for I1.O1 and 10 pts for I2.O1 = 20 pts.
    expect(
      fanAPredsC1.body.predictions.every((p: { status: string }) => p.status === 'correct'),
    ).toBe(true);
    // Fan B predicted I1.O2 which ended mid-over (4 legal balls) -> cancelled with 0 pts.
    expect(fanBPredsC1.body.predictions[0]).toMatchObject({
      innings: 1,
      over: 2,
      status: 'cancelled',
      points: 0,
      actualRuns: 0,
    });

    // Cycle 2 begins automatically on next delivery -> points accumulate across cycles.
    await env.simulatorService.simulateNextBall('demo');
    const c2Pred = await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanB.token}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });
    expect(c2Pred.status).toBe(201);
    expect(c2Pred.body.prediction.cycleNumber).toBe(2);

    const board = await request(env.app).get('/api/matches/demo/leaderboard');
    expect(board.body.leaderboard).toEqual([
      {
        rank: 1,
        userId: fanA.userId,
        name: 'Fan A',
        points: 20,
        correctCount: 2,
        adjacentCount: 0,
        settledCount: 2,
      },
    ]);
  });
});
