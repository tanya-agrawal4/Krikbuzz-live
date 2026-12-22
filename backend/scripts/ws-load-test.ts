import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createDeliveryEventBus } from '../src/services/deliveryEvents.js';
import { createSimulatorService } from '../src/services/simulatorService.js';
import { createMatchSocketServer, type BallBroadcastMessage } from '../src/ws/matchSocketServer.js';
import { createInMemoryMatchStore } from '../tests/helpers/inMemoryMatchStore.js';

interface LoadTestConfig {
  clients: number;
  deliveries: number;
  intervalMs: number;
  matchId: string;
  targetUrl?: string;
}

function parseArgs(argv: string[]): LoadTestConfig {
  const get = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };

  return {
    clients: Number.parseInt(get('--clients') ?? '50', 10),
    deliveries: Number.parseInt(get('--deliveries') ?? '20', 10),
    intervalMs: Number.parseInt(get('--intervalMs') ?? '50', 10),
    matchId: get('--matchId') ?? 'demo',
    targetUrl: get('--url'),
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx]!;
}

async function run(): Promise<void> {
  const config = parseArgs(process.argv.slice(2));
  let cleanup: (() => Promise<void>) | undefined;
  let simulateBall: (() => Promise<number>) | undefined;
  let wsBaseUrl = config.targetUrl;

  if (!wsBaseUrl) {
    const store = createInMemoryMatchStore({ oversPerInnings: 20 });
    const deliveryEvents = createDeliveryEventBus();
    const simulator = createSimulatorService({
      matchStore: store.matchStore,
      deliveryEvents,
    });
    await simulator.ensureDemoMatch();

    const server = http.createServer((_req, res) => {
      res.writeHead(404).end();
    });
    const wsServer = createMatchSocketServer({
      server,
      matchStore: store.matchStore,
      deliveryEvents,
      heartbeatIntervalMs: 30_000,
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    wsBaseUrl = `ws://127.0.0.1:${port}`;
    simulateBall = async () => (await simulator.simulateNextBall(config.matchId)).ball.sequence;
    cleanup = async () => {
      simulator.stopAll();
      await wsServer.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    };
  }

  interface ClientStats {
    seen: Set<number>;
    lastSeq: number;
    duplicates: number;
    outOfOrder: number;
    scoreHashes: Map<number, string>;
    latencies: number[];
    done: Promise<void>;
  }

  const clientStats: ClientStats[] = [];
  const sockets: WebSocket[] = [];
  const expectedSeqs: number[] = [];
  const publishTimes = new Map<number, number>();
  const startWaiters: Array<() => void> = [];

  try {
    const connectedPromises = Array.from({ length: config.clients }, () => {
      const ws = new WebSocket(
        `${wsBaseUrl}/ws?matchId=${encodeURIComponent(config.matchId)}&since=0`,
      );
      sockets.push(ws);

      let resolveDone!: () => void;
      const done = new Promise<void>((resolve) => {
        resolveDone = resolve;
      });
      startWaiters.push(resolveDone);

      const stats: ClientStats = {
        seen: new Set(),
        lastSeq: 0,
        duplicates: 0,
        outOfOrder: 0,
        scoreHashes: new Map(),
        latencies: [],
        done,
      };
      clientStats.push(stats);

      ws.on('message', (raw) => {
        const receivedAt = Date.now();
        const message = JSON.parse(raw.toString()) as BallBroadcastMessage;
        if (message.type !== 'ball') return;

        if (stats.seen.has(message.seq)) {
          stats.duplicates += 1;
        } else {
          stats.seen.add(message.seq);
        }

        if (message.seq <= stats.lastSeq) {
          stats.outOfOrder += 1;
        } else {
          stats.lastSeq = message.seq;
        }

        stats.scoreHashes.set(message.seq, JSON.stringify(message.scorecard));

        const publishedAt = publishTimes.get(message.seq) ?? message.sentAt;
        if (typeof publishedAt === 'number') {
          stats.latencies.push(Math.max(0, receivedAt - publishedAt));
        }

        if (stats.seen.size >= config.deliveries) {
          resolveDone();
        }
      });

      return new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
      });
    });

    await Promise.all(connectedPromises);
    console.log(
      `Connected ${config.clients} local WebSocket clients to ${wsBaseUrl}/ws?matchId=${config.matchId}&since=0`,
    );

    if (simulateBall) {
      for (let i = 0; i < config.deliveries; i += 1) {
        const before = Date.now();
        const seq = await simulateBall();
        publishTimes.set(seq, before);
        expectedSeqs.push(seq);
        if (config.intervalMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, config.intervalMs));
        }
      }
    } else {
      console.log(
        `Waiting for ${config.deliveries} deliveries from external server (timeout 120s)...`,
      );
    }

    const timeoutMs = simulateBall ? 5000 : 120_000;
    await Promise.race([
      Promise.all(clientStats.map((c) => c.done)),
      new Promise<void>((_resolve, reject) => {
        setTimeout(
          () => reject(new Error('Load test timed out waiting for deliveries')),
          timeoutMs,
        );
      }),
    ]);

    const allLatencies = clientStats.flatMap((c) => c.latencies).sort((a, b) => a - b);
    let totalMissing = 0;
    let totalDuplicates = 0;
    let totalOutOfOrder = 0;
    let scorecardMismatches = 0;

    for (const stats of clientStats) {
      totalDuplicates += stats.duplicates;
      totalOutOfOrder += stats.outOfOrder;
      for (const seq of expectedSeqs) {
        if (!stats.seen.has(seq)) {
          totalMissing += 1;
        }
      }
    }

    if (expectedSeqs.length > 0) {
      for (const seq of expectedSeqs) {
        const baseline = clientStats[0]!.scoreHashes.get(seq);
        for (let i = 1; i < clientStats.length; i += 1) {
          if (clientStats[i]!.scoreHashes.get(seq) !== baseline) {
            scorecardMismatches += 1;
          }
        }
      }
    }

    const p50 = percentile(allLatencies, 50);
    const p95 = percentile(allLatencies, 95);
    const p99 = percentile(allLatencies, 99);
    const max = allLatencies.length > 0 ? allLatencies[allLatencies.length - 1]! : 0;

    console.log('\n=== WebSocket Load Test Results (Local Benchmark Only) ===');
    console.log(`Clients:              ${config.clients}`);
    console.log(`Deliveries per client:${config.deliveries}`);
    console.log(`Total messages seen:  ${clientStats.reduce((sum, c) => sum + c.seen.size, 0)}`);
    console.log(`Missing events:       ${totalMissing}`);
    console.log(`Duplicate events:     ${totalDuplicates}`);
    console.log(`Out-of-order events:  ${totalOutOfOrder}`);
    console.log(`Scorecard mismatches: ${scorecardMismatches}`);
    console.log(`Latency p50 (ms):     ${p50}`);
    console.log(`Latency p95 (ms):     ${p95}`);
    console.log(`Latency p99 (ms):     ${p99}`);
    console.log(`Latency max (ms):     ${max}`);

    const passed =
      totalMissing === 0 &&
      totalDuplicates === 0 &&
      totalOutOfOrder === 0 &&
      scorecardMismatches === 0 &&
      max < 1000;

    if (!passed) {
      process.exitCode = 1;
    }
  } finally {
    for (const resolve of startWaiters) {
      resolve();
    }
    await Promise.all(
      sockets.map(
        (ws) =>
          new Promise<void>((resolve) => {
            if (ws.readyState === WebSocket.CLOSED) {
              resolve();
              return;
            }
            ws.once('close', () => resolve());
            ws.terminate();
          }),
      ),
    );
    if (cleanup) {
      await cleanup();
    }
  }
}

run().catch((err: unknown) => {
  console.error('Load test failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
