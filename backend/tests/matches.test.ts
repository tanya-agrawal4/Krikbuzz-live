import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createAppWithContext } from '../src/app.js';
import type { DeliveryCommittedEvent, DeliveryOutcome } from '../src/cricket/types.js';
import { createDeliveryEventBus } from '../src/services/deliveryEvents.js';
import { createSimulatorService } from '../src/services/simulatorService.js';
import type { CreateUserInput, StoredUser, UserStore } from '../src/services/userStore.js';
import { createInMemoryMatchStore } from './helpers/inMemoryMatchStore.js';

const TEST_JWT_SECRET = 'test-only-jwt-secret-that-is-longer-than-32-chars';

function createInMemoryUserStore(): UserStore {
  const users = new Map<string, StoredUser>();
  return {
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
}

function sequenceGenerator(outcomes: DeliveryOutcome[]): () => DeliveryOutcome {
  let index = 0;
  return () => {
    const outcome = outcomes[index % outcomes.length]!;
    index += 1;
    return outcome;
  };
}

async function setupTestApp(options?: { oversPerInnings?: number; outcomes?: DeliveryOutcome[] }) {
  const userStore = createInMemoryUserStore();
  const { matchStore, cycles, balls } = createInMemoryMatchStore(options?.oversPerInnings ?? 1);
  const deliveryEvents = createDeliveryEventBus();
  const simulatorService = createSimulatorService({
    matchStore,
    deliveryEvents,
    nextOutcome: sequenceGenerator(
      options?.outcomes ?? [
        { kind: 'runs', runs: 1 },
        { kind: 'runs', runs: 4 },
        { kind: 'runs', runs: 0 },
        { kind: 'runs', runs: 2 },
        { kind: 'runs', runs: 6 },
        { kind: 'runs', runs: 1 },
      ],
    ),
  });

  await simulatorService.ensureDemoMatch();

  const { app } = createAppWithContext({
    logLevel: 'silent',
    jwtSecret: TEST_JWT_SECRET,
    jwtExpiresIn: '1h',
    bcryptRounds: 4,
    userStore,
    matchStore,
    deliveryEvents,
    simulatorService,
    authRateLimit: { windowMs: 60_000, signupMax: 50, loginMax: 50 },
  });

  const adminHash = await bcrypt.hash('AdminPass123', 4);
  await userStore.create({
    email: 'admin@example.com',
    passwordHash: adminHash,
    name: 'Admin',
    role: 'ADMIN',
  });
  const fanHash = await bcrypt.hash('FanPass123', 4);
  await userStore.create({
    email: 'fan@example.com',
    passwordHash: fanHash,
    name: 'Fan',
    role: 'FAN',
  });

  const adminLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@example.com', password: 'AdminPass123' });
  const fanLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'fan@example.com', password: 'FanPass123' });

  return {
    app,
    adminToken: adminLogin.body.token as string,
    fanToken: fanLogin.body.token as string,
    matchStore,
    deliveryEvents,
    simulatorService,
    cycles,
    balls,
  };
}

describe('Matches API & Simulator', () => {
  it('lists the demo India vs Australia match via GET /api/matches', async () => {
    const { app } = await setupTestApp();

    const response = await request(app).get('/api/matches');

    expect(response.status).toBe(200);
    expect(response.body.matches).toHaveLength(1);
    expect(response.body.matches[0]).toMatchObject({
      id: 'demo',
      teamA: 'India',
      teamB: 'Australia',
      teamAShort: 'IND',
      teamBShort: 'AUS',
      isDemo: true,
      currentCycleNumber: 1,
      lastSequence: 0,
    });
    expect(response.body.matches[0].scorecard).toMatchObject({
      currentInnings: 1,
      runs: 0,
      wickets: 0,
      overs: '0.0',
      currentRunRate: 0,
      requiredRunRate: null,
    });
  });

  it('enforces admin-only access on POST /api/matches/:id/simulate', async () => {
    const { app, fanToken, adminToken } = await setupTestApp();

    const unauth = await request(app).post('/api/matches/demo/simulate');
    expect(unauth.status).toBe(401);

    const asFan = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(asFan.status).toBe(403);
    expect(asFan.body.error.code).toBe('FORBIDDEN');

    const asAdmin = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(asAdmin.status).toBe(201);
    expect(asAdmin.body.ball.sequence).toBe(1);
    expect(asAdmin.body.scorecard.runs).toBe(1);
  });

  it('returns balls strictly after ?since=<seq> in ascending order and validates input', async () => {
    const { app, adminToken } = await setupTestApp();

    for (let i = 0; i < 4; i += 1) {
      await request(app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`);
    }

    const allBalls = await request(app).get('/api/matches/demo/balls?since=0');
    expect(allBalls.status).toBe(200);
    expect(allBalls.body.balls.map((b: { sequence: number }) => b.sequence)).toEqual([1, 2, 3, 4]);

    const afterTwo = await request(app).get('/api/matches/demo/balls?since=2');
    expect(afterTwo.status).toBe(200);
    expect(afterTwo.body.balls.map((b: { sequence: number }) => b.sequence)).toEqual([3, 4]);

    const badSince = await request(app).get('/api/matches/demo/balls?since=-1');
    expect(badSince.status).toBe(400);

    const missingMatch = await request(app).get('/api/matches/unknown-match/balls?since=0');
    expect(missingMatch.status).toBe(404);
  });

  it('restarts match cycle automatically without resetting global ball sequence', async () => {
    // 1-over match = 12 legal deliveries per cycle.
    const { app, adminToken, cycles } = await setupTestApp({
      oversPerInnings: 1,
      outcomes: [{ kind: 'runs', runs: 1 }],
    });

    for (let i = 0; i < 12; i += 1) {
      const res = await request(app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(201);
      expect(res.body.ball.sequence).toBe(i + 1);
      expect(res.body.cycleStarted).toBe(false);
    }

    expect(cycles[0]?.status).toBe('COMPLETED');
    expect(cycles[0]?.resultSummary).toBe('Match tied');

    // 13th simulation automatically starts cycle 2 while continuing global sequence at 13.
    const nextCycleBall = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(nextCycleBall.status).toBe(201);
    expect(nextCycleBall.body.cycleStarted).toBe(true);
    expect(nextCycleBall.body.match.currentCycleNumber).toBe(2);
    expect(nextCycleBall.body.ball.sequence).toBe(13);
    expect(nextCycleBall.body.ball.innings).toBe(1);
    expect(nextCycleBall.body.ball.overNumber).toBe(1);
    expect(nextCycleBall.body.ball.ballInOver).toBe(1);

    const replay = await request(app).get('/api/matches/demo/balls?since=11');
    expect(replay.body.balls.map((b: { sequence: number }) => b.sequence)).toEqual([12, 13]);
  });

  it('serializes concurrent simulation requests with strictly unique increasing sequences', async () => {
    const { app, adminToken, simulatorService } = await setupTestApp({ oversPerInnings: 5 });

    const calls = Array.from({ length: 10 }, (_, index) =>
      index % 2 === 0
        ? request(app)
            .post('/api/matches/demo/simulate')
            .set('Authorization', `Bearer ${adminToken}`)
            .then((r) => r.body.ball.sequence as number)
        : simulatorService.simulateNextBall('demo').then((r) => r.ball.sequence),
    );

    const sequences = await Promise.all(calls);
    const sorted = [...sequences].sort((a, b) => a - b);

    expect(sorted).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('emits committed delivery events after persistence and continues cleanly after restart', async () => {
    const { matchStore, deliveryEvents, simulatorService } = await setupTestApp({
      oversPerInnings: 2,
    });

    const received: DeliveryCommittedEvent[] = [];
    const unsubscribe = deliveryEvents.onCommitted((event) => received.push(event));

    await simulatorService.simulateNextBall('demo');
    await simulatorService.simulateNextBall('demo');
    unsubscribe();
    await simulatorService.simulateNextBall('demo');

    expect(received).toHaveLength(2);
    expect(received.map((e) => e.ball.sequence)).toEqual([1, 2]);

    // Simulate backend restart by instantiating a brand new simulator service on the same store.
    const restartedEvents = createDeliveryEventBus();
    const restartedSimulator = createSimulatorService({
      matchStore,
      deliveryEvents: restartedEvents,
      nextOutcome: sequenceGenerator([{ kind: 'runs', runs: 6 }]),
    });

    await restartedSimulator.ensureDemoMatch();
    const nextBall = await restartedSimulator.simulateNextBall('demo');
    expect(nextBall.ball.sequence).toBe(4);
    expect(nextBall.scorecard.legalBalls).toBe(4);
    expect(nextBall.match.lastSequence).toBe(4);
  });
});
