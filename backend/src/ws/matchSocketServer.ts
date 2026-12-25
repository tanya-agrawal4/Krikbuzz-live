import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { computeCycleState, serializeBall } from '../cricket/engine.js';
import type { LeaderboardEntry, LeaderboardUpdatedEvent } from '../cricket/predictions.js';
import type {
  BallRecord,
  DeliveryCommittedEvent,
  MatchScorecard,
  SerializedBall,
} from '../cricket/types.js';
import type { SerializedChatMessage } from '../services/chatService.js';
import type { DeliveryEventBus } from '../services/deliveryEvents.js';
import type { SerializedInningsSummary } from '../services/inningsSummaryWorker.js';
import type { MatchStore, ReplayBundle } from '../services/matchStore.js';

export interface BallBroadcastMessage {
  type: 'ball';
  seq: number;
  matchId: string;
  cycleId: string;
  cycleNumber: number;
  cycleStarted: boolean;
  sentAt: number;
  ball: SerializedBall;
  scorecard: MatchScorecard;
}

export interface LeaderboardBroadcastMessage {
  type: 'leaderboard';
  matchId: string;
  sentAt: number;
  leaderboard: LeaderboardEntry[];
  settledOver?: LeaderboardUpdatedEvent['settledOver'];
}

export interface ChatBroadcastMessage {
  type: 'chat';
  matchId: string;
  sentAt: number;
  message: SerializedChatMessage;
}

export interface CommentaryBroadcastMessage {
  type: 'commentary';
  matchId: string;
  cycleId: string;
  seq: number;
  commentary: string;
  source: 'ai' | 'fallback';
  sentAt: number;
}

export interface InningsSummaryBroadcastMessage {
  type: 'innings_summary';
  matchId: string;
  sentAt: number;
  inningsSummary: SerializedInningsSummary;
}

export interface MatchSocketServerOptions {
  server: http.Server;
  matchStore: MatchStore;
  deliveryEvents: DeliveryEventBus;
  heartbeatIntervalMs?: number;
  maxBufferedBytes?: number;
  maxReplayBuffer?: number;
}

export interface MatchSocketServer {
  getClientCount(matchId?: string): number;
  close(): Promise<void>;
}

interface ClientConnection {
  ws: WebSocket;
  matchId: string;
  isAlive: boolean;
  isReplaying: boolean;
  lastSentSeq: number;
  buffer: BallBroadcastMessage[];
  closed: boolean;
}

const MATCH_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const SINCE_PATTERN = /^\d+$/;

function rejectUpgrade(socket: Duplex, statusCode: number, reason: string, message: string): void {
  if (socket.destroyed) {
    return;
  }
  const body = JSON.stringify({
    error: {
      code: statusCode === 404 ? 'NOT_FOUND' : 'VALIDATION_ERROR',
      message,
    },
  });
  socket.write(
    `HTTP/1.1 ${statusCode} ${reason}\r\n` +
      `Content-Type: application/json\r\n` +
      `Content-Length: ${Buffer.byteLength(body)}\r\n` +
      `Connection: close\r\n\r\n` +
      body,
  );
  socket.destroy();
}

export function parseWsParams(
  rawUrl: string | undefined,
): { ok: true; matchId: string; since: number } | { ok: false; status: number; message: string } {
  if (!rawUrl) {
    return { ok: false, status: 400, message: 'Missing WebSocket request URL' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl, 'http://localhost');
  } catch {
    return { ok: false, status: 400, message: 'Invalid WebSocket request URL' };
  }

  if (parsed.pathname !== '/ws') {
    return { ok: false, status: 404, message: `Unknown WebSocket endpoint: ${parsed.pathname}` };
  }

  const matchId = parsed.searchParams.get('matchId')?.trim() ?? '';
  if (!MATCH_ID_PATTERN.test(matchId)) {
    return {
      ok: false,
      status: 400,
      message: 'Query parameter "matchId" is required and must be alphanumeric, "-", or "_"',
    };
  }

  const rawSince = parsed.searchParams.get('since');
  if (rawSince === null || rawSince.trim() === '') {
    return { ok: true, matchId, since: 0 };
  }

  const trimmedSince = rawSince.trim();
  if (!SINCE_PATTERN.test(trimmedSince)) {
    return {
      ok: false,
      status: 400,
      message: 'Query parameter "since" must be a non-negative integer',
    };
  }

  const since = Number.parseInt(trimmedSince, 10);
  if (!Number.isSafeInteger(since) || since < 0) {
    return {
      ok: false,
      status: 400,
      message: 'Query parameter "since" must be a safe non-negative integer',
    };
  }

  return { ok: true, matchId, since };
}

function buildReplayMessages(bundle: ReplayBundle): BallBroadcastMessage[] {
  if (bundle.missedBalls.length === 0) {
    return [];
  }

  const playerMap = new Map(bundle.players.map((player) => [player.id, player]));
  const contextByCycle = new Map<string, BallRecord[]>();
  const messages: BallBroadcastMessage[] = [];
  const sentAt = Date.now();

  for (const ball of bundle.cycleContextBalls) {
    let list = contextByCycle.get(ball.cycleId);
    if (!list) {
      list = [];
      contextByCycle.set(ball.cycleId, list);
    }
    list.push(ball);
  }

  const replaySet = new Set(bundle.missedBalls.map((ball) => ball.sequence));

  for (const cycle of bundle.cycles) {
    const cycleBalls = contextByCycle.get(cycle.id) ?? [];
    const accumulated: BallRecord[] = [];

    for (let index = 0; index < cycleBalls.length; index += 1) {
      const ball = cycleBalls[index]!;
      accumulated.push(ball);

      if (!replaySet.has(ball.sequence)) {
        continue;
      }

      const { scorecard } = computeCycleState(bundle.match, cycle, bundle.players, accumulated);
      const serializedBall = serializeBall(ball, playerMap);
      const isFirstBallOfNewCycle = cycle.cycleNumber > 1 && accumulated.length === 1;

      messages.push({
        type: 'ball',
        seq: ball.sequence,
        matchId: bundle.match.id,
        cycleId: cycle.id,
        cycleNumber: cycle.cycleNumber,
        cycleStarted: isFirstBallOfNewCycle,
        sentAt,
        ball: serializedBall,
        scorecard,
      });
    }
  }

  // Keep ordered strictly by sequence if cycles were ever returned out of order.
  if (messages.length > 1) {
    messages.sort((a, b) => a.seq - b.seq);
  }

  return messages;
}

function toBroadcastMessage(event: DeliveryCommittedEvent): BallBroadcastMessage {
  return {
    type: 'ball',
    seq: event.ball.sequence,
    matchId: event.matchId,
    cycleId: event.cycleId,
    cycleNumber: event.cycleNumber,
    cycleStarted: event.cycleStarted,
    sentAt: Date.now(),
    ball: event.ball,
    scorecard: event.scorecard,
  };
}

export function createMatchSocketServer(options: MatchSocketServerOptions): MatchSocketServer {
  const {
    server,
    matchStore,
    deliveryEvents,
    heartbeatIntervalMs = 30_000,
    maxBufferedBytes = 1024 * 1024,
    maxReplayBuffer = 500,
  } = options;

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const clientsByMatch = new Map<string, Set<ClientConnection>>();
  const allClients = new Set<ClientConnection>();
  let isClosing = false;

  function removeClient(client: ClientConnection): void {
    if (client.closed) {
      return;
    }
    client.closed = true;
    client.buffer.length = 0;
    allClients.delete(client);

    const matchClients = clientsByMatch.get(client.matchId);
    if (matchClients) {
      matchClients.delete(client);
      if (matchClients.size === 0) {
        clientsByMatch.delete(client.matchId);
      }
    }
  }

  function terminateClient(client: ClientConnection, code?: number, reason?: string): void {
    removeClient(client);
    if (client.ws.readyState === WebSocket.OPEN || client.ws.readyState === WebSocket.CONNECTING) {
      if (code !== undefined) {
        client.ws.close(code, reason);
        // Ensure sockets that fail to complete close handshake are dropped.
        setTimeout(() => {
          if (client.ws.readyState !== WebSocket.CLOSED) {
            client.ws.terminate();
          }
        }, 1000).unref();
      } else {
        client.ws.terminate();
      }
    }
  }

  function sendJson(client: ClientConnection, payload: string, seq: number): boolean {
    if (client.closed || client.ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    if (client.ws.bufferedAmount > maxBufferedBytes) {
      terminateClient(client);
      return false;
    }

    try {
      client.ws.send(payload, (err) => {
        if (err) {
          terminateClient(client);
        }
      });
      client.lastSentSeq = seq;
      return true;
    } catch {
      terminateClient(client);
      return false;
    }
  }

  function deliverLiveMessage(
    client: ClientConnection,
    message: BallBroadcastMessage,
    serialized: string,
  ): void {
    if (client.closed) {
      return;
    }

    if (client.isReplaying) {
      if (client.buffer.length >= maxReplayBuffer) {
        terminateClient(client, 1013, 'Slow client replay buffer overflow');
        return;
      }
      client.buffer.push(message);
      return;
    }

    if (message.seq <= client.lastSentSeq) {
      return;
    }

    sendJson(client, serialized, message.seq);
  }

  async function runReplay(client: ClientConnection, sinceSeq: number): Promise<void> {
    try {
      const bundle = await matchStore.getReplayBundle(client.matchId, sinceSeq);
      if (client.closed) {
        return;
      }

      if (!bundle) {
        terminateClient(client, 1008, 'Match not found');
        return;
      }

      const replayMessages = buildReplayMessages(bundle);

      for (const message of replayMessages) {
        if (client.closed) {
          return;
        }
        if (message.seq <= client.lastSentSeq) {
          continue;
        }
        if (!sendJson(client, JSON.stringify(message), message.seq)) {
          return;
        }
      }

      // Synchronously flush buffered live events and flip isReplaying = false in one turn
      // so no live event can interleave or arrive out of order.
      if (client.buffer.length > 0) {
        client.buffer.sort((a, b) => a.seq - b.seq);
        for (const buffered of client.buffer) {
          if (buffered.seq <= client.lastSentSeq) {
            continue;
          }
          if (!sendJson(client, JSON.stringify(buffered), buffered.seq)) {
            return;
          }
        }
        client.buffer.length = 0;
      }

      client.isReplaying = false;
    } catch (err) {
      console.error(`WebSocket replay failed for match "${client.matchId}":`, err);
      terminateClient(client, 1011, 'Unable to replay missed deliveries');
    }
  }

  function registerClient(ws: WebSocket, matchId: string, sinceSeq: number): void {
    const client: ClientConnection = {
      ws,
      matchId,
      isAlive: true,
      isReplaying: true,
      lastSentSeq: sinceSeq,
      buffer: [],
      closed: false,
    };

    let matchClients = clientsByMatch.get(matchId);
    if (!matchClients) {
      matchClients = new Set();
      clientsByMatch.set(matchId, matchClients);
    }
    matchClients.add(client);
    allClients.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      removeClient(client);
    });

    ws.on('error', () => {
      removeClient(client);
    });

    // Registering before awaiting replay ensures concurrent live events are buffered, never lost.
    void runReplay(client, sinceSeq);
  }

  const handleUpgrade = (req: http.IncomingMessage, socket: Duplex, head: Buffer): void => {
    if (isClosing) {
      rejectUpgrade(socket, 503, 'Service Unavailable', 'Server is shutting down');
      return;
    }

    const parsed = parseWsParams(req.url);
    if (!parsed.ok) {
      const reason = parsed.status === 404 ? 'Not Found' : 'Bad Request';
      rejectUpgrade(socket, parsed.status, reason, parsed.message);
      return;
    }

    void matchStore
      .matchExists(parsed.matchId)
      .then((exists) => {
        if (socket.destroyed || isClosing) {
          return;
        }
        if (!exists) {
          rejectUpgrade(socket, 404, 'Not Found', `Match not found: ${parsed.matchId}`);
          return;
        }

        wss.handleUpgrade(req, socket, head, (ws) => {
          registerClient(ws, parsed.matchId, parsed.since);
        });
      })
      .catch(() => {
        rejectUpgrade(socket, 500, 'Internal Server Error', 'Unable to validate match');
      });
  };

  server.on('upgrade', handleUpgrade);

  const unsubscribe = deliveryEvents.onCommitted((event) => {
    const matchClients = clientsByMatch.get(event.matchId);
    if (!matchClients || matchClients.size === 0) {
      return;
    }

    const message = toBroadcastMessage(event);
    const serialized = JSON.stringify(message);

    // Snapshot array so terminating a dead/slow client during iteration is safe.
    for (const client of [...matchClients]) {
      deliverLiveMessage(client, message, serialized);
    }
  });

  const unsubscribeLeaderboard = deliveryEvents.onLeaderboardUpdated((event) => {
    const matchClients = clientsByMatch.get(event.matchId);
    if (!matchClients || matchClients.size === 0) {
      return;
    }

    const message: LeaderboardBroadcastMessage = {
      type: 'leaderboard',
      matchId: event.matchId,
      sentAt: Date.now(),
      leaderboard: event.leaderboard,
      settledOver: event.settledOver,
    };
    const serialized = JSON.stringify(message);

    for (const client of [...matchClients]) {
      if (client.closed || client.ws.readyState !== WebSocket.OPEN) {
        continue;
      }
      if (client.ws.bufferedAmount > maxBufferedBytes) {
        terminateClient(client);
        continue;
      }
      try {
        // Leaderboard messages do not carry or alter ball sequence numbers.
        client.ws.send(serialized, (err) => {
          if (err) {
            terminateClient(client);
          }
        });
      } catch {
        terminateClient(client);
      }
    }
  });

  const unsubscribeChat = deliveryEvents.onChatMessage((event) => {
    const matchClients = clientsByMatch.get(event.matchId);
    if (!matchClients || matchClients.size === 0) {
      return;
    }

    const message: ChatBroadcastMessage = {
      type: 'chat',
      matchId: event.matchId,
      sentAt: Date.now(),
      message: event.message,
    };
    const serialized = JSON.stringify(message);

    // Chat messages are isolated to clients subscribed to event.matchId and never alter ball seq.
    for (const client of [...matchClients]) {
      if (client.closed || client.ws.readyState !== WebSocket.OPEN) {
        continue;
      }
      if (client.ws.bufferedAmount > maxBufferedBytes) {
        terminateClient(client);
        continue;
      }
      try {
        client.ws.send(serialized, (err) => {
          if (err) {
            terminateClient(client);
          }
        });
      } catch {
        terminateClient(client);
      }
    }
  });

  const unsubscribeCommentary = deliveryEvents.onCommentaryUpdated((event) => {
    const matchClients = clientsByMatch.get(event.matchId);
    if (!matchClients || matchClients.size === 0) {
      return;
    }

    const message: CommentaryBroadcastMessage = {
      type: 'commentary',
      matchId: event.matchId,
      cycleId: event.cycleId,
      seq: event.seq,
      commentary: event.commentary,
      source: event.source,
      sentAt: Date.now(),
    };
    const serialized = JSON.stringify(message);

    // Commentary updates are linked by seq and never modify ball delivery order or seq counters.
    for (const client of [...matchClients]) {
      if (client.closed || client.ws.readyState !== WebSocket.OPEN) {
        continue;
      }
      if (client.ws.bufferedAmount > maxBufferedBytes) {
        terminateClient(client);
        continue;
      }
      try {
        client.ws.send(serialized, (err) => {
          if (err) {
            terminateClient(client);
          }
        });
      } catch {
        terminateClient(client);
      }
    }
  });

  const unsubscribeInningsSummary = deliveryEvents.onInningsSummary((inningsSummary) => {
    const matchClients = clientsByMatch.get(inningsSummary.matchId);
    if (!matchClients || matchClients.size === 0) {
      return;
    }

    const message: InningsSummaryBroadcastMessage = {
      type: 'innings_summary',
      matchId: inningsSummary.matchId,
      sentAt: Date.now(),
      inningsSummary,
    };
    const serialized = JSON.stringify(message);

    for (const client of [...matchClients]) {
      if (client.closed || client.ws.readyState !== WebSocket.OPEN) {
        continue;
      }
      if (client.ws.bufferedAmount > maxBufferedBytes) {
        terminateClient(client);
        continue;
      }
      try {
        client.ws.send(serialized, (err) => {
          if (err) {
            terminateClient(client);
          }
        });
      } catch {
        terminateClient(client);
      }
    }
  });

  const heartbeatTimer = setInterval(() => {
    for (const client of [...allClients]) {
      if (!client.isAlive) {
        terminateClient(client);
        continue;
      }
      client.isAlive = false;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.ping();
      } else {
        terminateClient(client);
      }
    }
  }, heartbeatIntervalMs);
  heartbeatTimer.unref();

  return {
    getClientCount(matchId?: string): number {
      if (matchId !== undefined) {
        return clientsByMatch.get(matchId)?.size ?? 0;
      }
      return allClients.size;
    },

    async close(): Promise<void> {
      isClosing = true;
      clearInterval(heartbeatTimer);
      unsubscribe();
      unsubscribeLeaderboard();
      unsubscribeChat();
      unsubscribeCommentary();
      unsubscribeInningsSummary();
      server.off('upgrade', handleUpgrade);

      for (const client of [...allClients]) {
        removeClient(client);
        client.ws.terminate();
      }
      clientsByMatch.clear();

      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });
    },
  };
}
