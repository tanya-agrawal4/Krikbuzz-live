import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { DEMO_MATCH } from '../src/cricket/demoMatch.js';
import type { DeliveryOutcome } from '../src/cricket/types.js';
import { createDeliveryEventBus } from '../src/services/deliveryEvents.js';
import { createSimulatorService } from '../src/services/simulatorService.js';
import {
  createMatchSocketServer,
  parseWsParams,
  type BallBroadcastMessage,
  type MatchSocketServer,
} from '../src/ws/matchSocketServer.js';
import {
  createInMemoryMatchStore,
  type InMemoryMatchStoreOptions,
} from './helpers/inMemoryMatchStore.js';

interface TestWsEnv {
  url: string;
  wsServer: MatchSocketServer;
  simulator: ReturnType<typeof createSimulatorService>;
  store: ReturnType<typeof createInMemoryMatchStore>;
  close: () => Promise<void>;
}

const activeEnvs: TestWsEnv[] = [];

async function startTestWsEnv(options?: {
  storeOptions?: InMemoryMatchStoreOptions;
  heartbeatIntervalMs?: number;
  maxBufferedBytes?: number;
  maxReplayBuffer?: number;
  outcomes?: DeliveryOutcome[];
}): Promise<TestWsEnv> {
  const store = createInMemoryMatchStore(options?.storeOptions ?? { oversPerInnings: 5 });
  const deliveryEvents = createDeliveryEventBus();
  let outcomeIndex = 0;
  const outcomes: DeliveryOutcome[] = options?.outcomes ?? [
    { kind: 'runs', runs: 1 },
    { kind: 'runs', runs: 4 },
    { kind: 'runs', runs: 0 },
    { kind: 'runs', runs: 6 },
    { kind: 'runs', runs: 2 },
  ];
  const simulator = createSimulatorService({
    matchStore: store.matchStore,
    deliveryEvents,
    nextOutcome: () => {
      const next = outcomes[outcomeIndex % outcomes.length]!;
      outcomeIndex += 1;
      return next;
    },
  });

  await simulator.ensureDemoMatch();

  const server = http.createServer((_req, res) => {
    res.writeHead(404).end();
  });

  const wsServer = createMatchSocketServer({
    server,
    matchStore: store.matchStore,
    deliveryEvents,
    heartbeatIntervalMs: options?.heartbeatIntervalMs ?? 30_000,
    maxBufferedBytes: options?.maxBufferedBytes,
    maxReplayBuffer: options?.maxReplayBuffer,
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const url = `ws://127.0.0.1:${port}`;

  const env: TestWsEnv = {
    url,
    wsServer,
    simulator,
    store,
    close: async () => {
      simulator.stopAll();
      await wsServer.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
  activeEnvs.push(env);
  return env;
}

function connectClient(wsUrl: string): Promise<{
  ws: WebSocket;
  messages: BallBroadcastMessage[];
  waitForCount: (count: number, timeoutMs?: number) => Promise<BallBroadcastMessage[]>;
  close: () => Promise<void>;
}> {
  const ws = new WebSocket(wsUrl);
  const messages: BallBroadcastMessage[] = [];
  const waiters: Array<{ count: number; resolve: () => void; reject: (err: Error) => void }> = [];

  ws.on('message', (data) => {
    const parsed = JSON.parse(data.toString()) as BallBroadcastMessage;
    messages.push(parsed);
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      const waiter = waiters[i]!;
      if (messages.length >= waiter.count) {
        waiters.splice(i, 1);
        waiter.resolve();
      }
    }
  });

  const opened = new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));
  });

  return opened.then(() => ({
    ws,
    messages,
    waitForCount(count: number, timeoutMs = 3000) {
      if (messages.length >= count) {
        return Promise.resolve([...messages]);
      }
      return new Promise<BallBroadcastMessage[]>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(
            new Error(
              `Timed out waiting for ${count} WS messages (received ${messages.length}: ${messages.map((m) => m.seq).join(',')})`,
            ),
          );
        }, timeoutMs);
        waiters.push({
          count,
          resolve: () => {
            clearTimeout(timer);
            resolve([...messages]);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          },
        });
      });
    },
    close() {
      if (ws.readyState === WebSocket.CLOSED) {
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        ws.once('close', () => resolve());
        ws.close();
      });
    },
  }));
}

function expectUpgradeRejected(wsUrl: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    ws.once('open', () => {
      ws.close();
      reject(new Error(`Expected upgrade rejection for ${wsUrl}, but connection opened`));
    });
    ws.once('unexpected-response', (_req, res) => {
      res.resume();
      ws.terminate();
      resolve(res.statusCode ?? 0);
    });
    ws.once('error', () => {
      // Errors accompany unexpected-response on rejection; ignore duplicate.
    });
  });
}

afterEach(async () => {
  while (activeEnvs.length > 0) {
    const env = activeEnvs.pop()!;
    await env.close();
  }
});

describe('parseWsParams', () => {
  it('accepts valid /ws?matchId=<id>&since=<seq> and defaults missing since to 0', () => {
    expect(parseWsParams('/ws?matchId=demo&since=42')).toEqual({
      ok: true,
      matchId: 'demo',
      since: 42,
    });
    expect(parseWsParams('/ws?matchId=match_1-a')).toEqual({
      ok: true,
      matchId: 'match_1-a',
      since: 0,
    });
  });

  it('rejects wrong path, missing/invalid matchId, and invalid since', () => {
    expect(parseWsParams('/other?matchId=demo&since=0').ok).toBe(false);
    expect(parseWsParams('/ws?since=0').ok).toBe(false);
    expect(parseWsParams('/ws?matchId=bad/id&since=0').ok).toBe(false);
    expect(parseWsParams('/ws?matchId=demo&since=-1').ok).toBe(false);
    expect(parseWsParams('/ws?matchId=demo&since=abc').ok).toBe(false);
    expect(parseWsParams('/ws?matchId=demo&since=1.5').ok).toBe(false);
  });
});

describe('WebSocket server (/ws)', () => {
  it('rejects invalid parameters and unknown matches during HTTP upgrade', async () => {
    const env = await startTestWsEnv();

    expect(await expectUpgradeRejected(`${env.url}/other?matchId=demo&since=0`)).toBe(404);
    expect(await expectUpgradeRejected(`${env.url}/ws?since=0`)).toBe(400);
    expect(await expectUpgradeRejected(`${env.url}/ws?matchId=bad$id&since=0`)).toBe(400);
    expect(await expectUpgradeRejected(`${env.url}/ws?matchId=demo&since=-5`)).toBe(400);
    expect(await expectUpgradeRejected(`${env.url}/ws?matchId=demo&since=nope`)).toBe(400);
    expect(await expectUpgradeRejected(`${env.url}/ws?matchId=missing-match&since=0`)).toBe(404);
    expect(env.wsServer.getClientCount()).toBe(0);
  });

  it('broadcasts committed ball messages with identical score state to multiple clients and isolates matches', async () => {
    const env = await startTestWsEnv();
    env.store.seedMatch({
      ...DEMO_MATCH,
      id: 'other',
      title: 'Other Match',
      isDemo: false,
      oversPerInnings: 5,
      status: 'LIVE',
    });

    const demoA = await connectClient(`${env.url}/ws?matchId=demo&since=0`);
    const demoB = await connectClient(`${env.url}/ws?matchId=demo&since=0`);
    const otherClient = await connectClient(`${env.url}/ws?matchId=other&since=0`);

    await env.simulator.simulateNextBall('demo');
    await env.simulator.simulateNextBall('other');
    await env.simulator.simulateNextBall('demo');

    const [aMsgs, bMsgs, otherMsgs] = await Promise.all([
      demoA.waitForCount(2),
      demoB.waitForCount(2),
      otherClient.waitForCount(1),
    ]);

    expect(aMsgs.map((m) => m.seq)).toEqual([1, 2]);
    expect(bMsgs.map((m) => m.seq)).toEqual([1, 2]);
    expect(otherMsgs.map((m) => m.matchId)).toEqual(['other']);
    expect(otherMsgs.map((m) => m.seq)).toEqual([1]);

    for (let i = 0; i < 2; i += 1) {
      expect(aMsgs[i]!.type).toBe('ball');
      expect(aMsgs[i]!.ball).toEqual(bMsgs[i]!.ball);
      expect(aMsgs[i]!.scorecard).toEqual(bMsgs[i]!.scorecard);
    }

    await Promise.all([demoA.close(), demoB.close(), otherClient.close()]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(env.wsServer.getClientCount()).toBe(0);
  });

  it('replays missed balls 101..104 in order on reconnect before newer live events', async () => {
    const env = await startTestWsEnv({
      storeOptions: { oversPerInnings: 20 },
      outcomes: [{ kind: 'runs', runs: 1 }],
    });

    for (let i = 0; i < 104; i += 1) {
      await env.simulator.simulateNextBall('demo');
    }

    const reconnected = await connectClient(`${env.url}/ws?matchId=demo&since=100`);
    const replayed = await reconnected.waitForCount(4);
    expect(replayed.map((m) => m.seq)).toEqual([101, 102, 103, 104]);
    expect(replayed[0]!.scorecard.runs).toBe(101);
    expect(replayed[3]!.scorecard.runs).toBe(104);

    await env.simulator.simulateNextBall('demo');
    const withLive = await reconnected.waitForCount(5);
    expect(withLive.map((m) => m.seq)).toEqual([101, 102, 103, 104, 105]);
    expect(withLive[4]!.scorecard.runs).toBe(105);

    await reconnected.close();
  });

  it('buffers concurrent deliveries during async replay without duplicates or gaps', async () => {
    let releaseReplay!: () => void;
    let replayStarted!: () => void;
    const replayGate = new Promise<void>((resolve) => {
      releaseReplay = resolve;
    });
    const replayEntered = new Promise<void>((resolve) => {
      replayStarted = resolve;
    });

    const env = await startTestWsEnv({
      storeOptions: {
        oversPerInnings: 5,
        beforeReplayReturn: async (_matchId, sinceSeq) => {
          if (sinceSeq === 2) {
            replayStarted();
            await replayGate;
          }
        },
      },
      outcomes: [{ kind: 'runs', runs: 2 }],
    });

    // Persist balls 1..5 before client reconnects from seq 2.
    for (let i = 0; i < 5; i += 1) {
      await env.simulator.simulateNextBall('demo');
    }

    const client = await connectClient(`${env.url}/ws?matchId=demo&since=2`);
    await replayEntered;

    // Generate balls 6, 7, 8 while replay snapshot (3, 4, 5) is still in flight.
    await env.simulator.simulateNextBall('demo');
    await env.simulator.simulateNextBall('demo');
    await env.simulator.simulateNextBall('demo');

    releaseReplay();

    const received = await client.waitForCount(6);
    expect(received.map((m) => m.seq)).toEqual([3, 4, 5, 6, 7, 8]);
    expect(received.map((m) => m.scorecard.runs)).toEqual([6, 8, 10, 12, 14, 16]);

    // Ensure no trailing duplicates arrive.
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(client.messages).toHaveLength(6);

    await client.close();
  });

  it('never broadcasts when the database transaction fails and rolls back', async () => {
    const env = await startTestWsEnv({
      storeOptions: {
        oversPerInnings: 5,
        failCreateBallWhen: (seq) => seq === 2,
      },
    });

    const client = await connectClient(`${env.url}/ws?matchId=demo&since=0`);

    await env.simulator.simulateNextBall('demo');
    await expect(env.simulator.simulateNextBall('demo')).rejects.toThrow(/Simulated DB write/);

    const messages = await client.waitForCount(1);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(messages.map((m) => m.seq)).toEqual([1]);
    expect(client.messages).toHaveLength(1);
    expect(env.store.balls.map((b) => b.sequence)).toEqual([1]);

    await client.close();
  });

  it('terminates unresponsive dead connections via heartbeat and cleans up tracking maps', async () => {
    const env = await startTestWsEnv({ heartbeatIntervalMs: 100 });

    const ws = new WebSocket(`${env.url}/ws?matchId=demo&since=0`, { autoPong: false });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    expect(env.wsServer.getClientCount('demo')).toBe(1);

    await new Promise<void>((resolve) => {
      ws.once('close', () => resolve());
    });

    expect(env.wsServer.getClientCount('demo')).toBe(0);
    expect(env.wsServer.getClientCount()).toBe(0);
  });
});
