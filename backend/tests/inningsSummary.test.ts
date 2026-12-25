import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createAppWithContext } from '../src/app.js';
import type { AiClient } from '../src/services/aiClient.js';
import { createDeliveryEventBus } from '../src/services/deliveryEvents.js';
import { createInningsSummaryWorker } from '../src/services/inningsSummaryWorker.js';
import { createSimulatorService } from '../src/services/simulatorService.js';
import type { UserStore } from '../src/services/userStore.js';
import {
  createMatchSocketServer,
  type InningsSummaryBroadcastMessage,
} from '../src/ws/matchSocketServer.js';
import { createInMemoryMatchStore } from './helpers/inMemoryMatchStore.js';

const TEST_JWT_SECRET = 'test-only-jwt-secret-that-is-longer-than-32-chars';

const noopUserStore: UserStore = {
  async findByEmail() {
    return null;
  },
  async findById() {
    return null;
  },
  async create() {
    throw new Error('Not used');
  },
};

function createFakeAiClient(handler: () => Promise<unknown>, isConfigured = true): AiClient {
  return {
    provider: 'gemini',
    isConfigured,
    generateJson: vi.fn(handler),
  };
}

describe('Phase 9 Feature 1 — AI Innings Summary', () => {
  const closeTasks: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closeTasks.length > 0) {
      await closeTasks.pop()!();
    }
  });

  it('generates and broadcasts an AI innings summary with exactly 3 highlights asynchronously once innings ends', async () => {
    let releaseAi!: () => void;
    const aiGate = new Promise<void>((resolve) => {
      releaseAi = resolve;
    });

    const aiClient = createFakeAiClient(async () => {
      await aiGate;
      return {
        summary: 'India posted 14/1 in 1.0 overs with a run rate of 14.00.',
        highlights: [
          'Aarav Mehta scored 14 runs off 6 balls.',
          'Ryan Kelly took 1 wicket for 14 runs.',
          'India struck 2 fours and 1 six.',
        ],
      };
    });

    const store = createInMemoryMatchStore({ oversPerInnings: 1 });
    const deliveryEvents = createDeliveryEventBus();
    const outcomes = [
      { kind: 'runs' as const, runs: 4 as const },
      { kind: 'runs' as const, runs: 6 as const },
      { kind: 'runs' as const, runs: 4 as const },
      { kind: 'runs' as const, runs: 0 as const },
      { kind: 'runs' as const, runs: 0 as const },
      { kind: 'wicket' as const, wicketType: 'BOWLED' as const },
    ];
    let idx = 0;
    const simulator = createSimulatorService({
      matchStore: store.matchStore,
      deliveryEvents,
      nextOutcome: () => outcomes[idx++ % outcomes.length]!,
    });
    await simulator.ensureDemoMatch();

    const worker = createInningsSummaryWorker({
      aiClient,
      matchStore: store.matchStore,
      deliveryEvents,
      maxRetries: 0,
    });
    worker.start();
    closeTasks.push(async () => worker.stop());

    const { app } = createAppWithContext({
      logLevel: 'silent',
      jwtSecret: TEST_JWT_SECRET,
      userStore: noopUserStore,
      matchStore: store.matchStore,
      deliveryEvents,
      simulatorService: simulator,
      aiClient,
    });

    const server = http.createServer(app);
    const wsServer = createMatchSocketServer({
      server,
      matchStore: store.matchStore,
      deliveryEvents,
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    closeTasks.push(async () => {
      await wsServer.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    const summaryMsgs: InningsSummaryBroadcastMessage[] = [];
    const ballSeqs: number[] = [];
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
      if (msg.type === 'ball' && typeof msg.seq === 'number') ballSeqs.push(msg.seq);
      if (msg.type === 'innings_summary') summaryMsgs.push(msg as InningsSummaryBroadcastMessage);
    });
    closeTasks.push(
      () =>
        new Promise<void>((resolve) => {
          if (ws.readyState === WebSocket.CLOSED) return resolve();
          ws.once('close', () => resolve());
          ws.close();
        }),
    );

    const start = Date.now();
    for (let i = 0; i < 6; i += 1) {
      await simulator.simulateNextBall('demo');
    }
    expect(Date.now() - start).toBeLessThan(300);

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(ballSeqs).toEqual([1, 2, 3, 4, 5, 6]);
    expect(summaryMsgs).toHaveLength(0);

    // Release AI and verify summary persists and broadcasts.
    releaseAi();
    await worker.flush();
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(summaryMsgs).toHaveLength(1);
    expect(summaryMsgs[0]!.inningsSummary).toMatchObject({
      innings: 1,
      cycleNumber: 1,
      source: 'ai',
    });
    expect(summaryMsgs[0]!.inningsSummary.highlights).toHaveLength(3);

    // Triggering innings 2 ball 1 must NOT re-generate innings 1 summary.
    await simulator.simulateNextBall('demo');
    await worker.flush();
    expect(aiClient.generateJson).toHaveBeenCalledTimes(1);

    const res = await request(app).get('/api/matches/demo/summaries');
    expect(res.status).toBe(200);
    expect(res.body.summaries).toHaveLength(1);
    expect(res.body.summaries[0].source).toBe('ai');
    expect(res.body.summaries[0].highlights).toHaveLength(3);
  });

  it('falls back to deterministic summary with 3 factual highlights when AI hallucinates numbers', async () => {
    const badAi = createFakeAiClient(async () => ({
      summary: 'India scored 999 runs in 1.0 overs!',
      highlights: ['Fact one 1.', 'Fact two 2.', 'Fact three 3.'],
    }));

    const store = createInMemoryMatchStore({ oversPerInnings: 1 });
    const deliveryEvents = createDeliveryEventBus();
    const simulator = createSimulatorService({
      matchStore: store.matchStore,
      deliveryEvents,
      nextOutcome: () => ({ kind: 'runs', runs: 2 }),
    });
    await simulator.ensureDemoMatch();

    const worker = createInningsSummaryWorker({
      aiClient: badAi,
      matchStore: store.matchStore,
      deliveryEvents,
      maxRetries: 0,
    });
    worker.start();
    closeTasks.push(async () => worker.stop());

    for (let i = 0; i < 6; i += 1) {
      await simulator.simulateNextBall('demo');
    }
    await worker.flush();

    expect(store.inningsSummaries).toHaveLength(1);
    expect(store.inningsSummaries[0]!.source).toBe('fallback');
    expect(store.inningsSummaries[0]!.summary).toContain('12/0');
    expect(store.inningsSummaries[0]!.summary).not.toContain('999');
    expect(store.inningsSummaries[0]!.highlights).toHaveLength(3);
    void crypto.randomUUID;
  });
});
