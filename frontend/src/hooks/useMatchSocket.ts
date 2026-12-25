import { useCallback, useEffect, useRef, useState } from 'react';
import { clientEnv } from '../lib/env';

export type MatchSocketStatus =
  'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error';

export interface BallSocketMessage {
  type: 'ball';
  seq: number;
  matchId: string;
  cycleId: string;
  cycleNumber: number;
  cycleStarted: boolean;
  sentAt: number;
  ball: {
    id: string;
    sequence: number;
    innings: number;
    overNumber: number;
    ballInOver: number;
    isLegalDelivery: boolean;
    batterName: string;
    bowlerName: string;
    runsOffBat: number;
    extraRuns: number;
    totalRuns: number;
    extraType: string;
    isWicket: boolean;
    wicketType: string | null;
    commentary: string;
    createdAt: string;
  };
  scorecard: Record<string, unknown>;
}

export interface LeaderboardSocketMessage {
  type: 'leaderboard';
  matchId: string;
  sentAt: number;
  leaderboard: Array<{
    rank: number;
    userId: string;
    name: string;
    points: number;
    correctCount: number;
    adjacentCount: number;
    settledCount: number;
  }>;
  settledOver?: {
    cycleId: string;
    cycleNumber: number;
    innings: 1 | 2;
    over: number;
    actualRuns: number;
    actualBucket: '0-5' | '6-10' | '11+';
    settledCount: number;
    cancelledCount: number;
  };
}

export interface ChatSocketMessage {
  type: 'chat';
  matchId: string;
  sentAt: number;
  message: {
    id: string;
    matchId: string;
    userId: string;
    userName: string;
    text: string;
    createdAt: string;
  };
}

export interface CommentarySocketMessage {
  type: 'commentary';
  matchId: string;
  cycleId: string;
  seq: number;
  commentary: string;
  source: 'ai' | 'fallback';
  sentAt: number;
}

export interface InningsSummarySocketMessage {
  type: 'innings_summary';
  matchId: string;
  sentAt: number;
  inningsSummary: {
    id: string;
    matchId: string;
    cycleId: string;
    cycleNumber: number;
    innings: 1 | 2;
    summary: string;
    highlights: [string, string, string];
    source: 'ai' | 'fallback';
    createdAt: string;
  };
}

export interface UseMatchSocketOptions {
  matchId: string | null;
  initialSince?: number;
  enabled?: boolean;
  baseUrl?: string;
  baseRetryDelayMs?: number;
  maxRetryDelayMs?: number;
  onBall?: (message: BallSocketMessage) => void;
  onLeaderboard?: (message: LeaderboardSocketMessage) => void;
  onChat?: (message: ChatSocketMessage) => void;
  onCommentary?: (message: CommentarySocketMessage) => void;
  onInningsSummary?: (message: InningsSummarySocketMessage) => void;
}

export interface UseMatchSocketResult {
  status: MatchSocketStatus;
  lastSeq: number;
  lastBall: BallSocketMessage | null;
  reconnectAttempt: number;
  error: string | null;
  reconnect: () => void;
}

export function buildMatchSocketUrl(
  matchId: string,
  since: number,
  configuredBaseUrl?: string,
): string {
  const base = (configuredBaseUrl ?? clientEnv.apiBaseUrl).trim();
  const params = new URLSearchParams({ matchId, since: String(since) });

  if (base) {
    const wsBase = base.replace(/^http/i, 'ws').replace(/\/$/, '');
    return `${wsBase}/ws?${params.toString()}`;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?${params.toString()}`;
}

export function calculateBackoffDelayMs(
  attempt: number,
  baseDelayMs = 500,
  maxDelayMs = 15_000,
): number {
  const exp = Math.min(attempt, 10);
  return Math.min(maxDelayMs, baseDelayMs * 2 ** exp);
}

function isBallMessage(value: unknown): value is BallSocketMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<BallSocketMessage>;
  return (
    candidate.type === 'ball' &&
    typeof candidate.seq === 'number' &&
    Number.isInteger(candidate.seq) &&
    candidate.seq >= 1 &&
    typeof candidate.matchId === 'string' &&
    candidate.ball !== undefined &&
    candidate.scorecard !== undefined
  );
}

function isLeaderboardMessage(value: unknown): value is LeaderboardSocketMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<LeaderboardSocketMessage>;
  return (
    candidate.type === 'leaderboard' &&
    typeof candidate.matchId === 'string' &&
    Array.isArray(candidate.leaderboard)
  );
}

function isChatMessage(value: unknown): value is ChatSocketMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<ChatSocketMessage>;
  return (
    candidate.type === 'chat' &&
    typeof candidate.matchId === 'string' &&
    Boolean(candidate.message) &&
    typeof candidate.message?.id === 'string' &&
    typeof candidate.message?.text === 'string'
  );
}

function isCommentaryMessage(value: unknown): value is CommentarySocketMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<CommentarySocketMessage>;
  return (
    candidate.type === 'commentary' &&
    typeof candidate.matchId === 'string' &&
    typeof candidate.seq === 'number' &&
    typeof candidate.commentary === 'string' &&
    (candidate.source === 'ai' || candidate.source === 'fallback')
  );
}

function isInningsSummaryMessage(value: unknown): value is InningsSummarySocketMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<InningsSummarySocketMessage>;
  return (
    candidate.type === 'innings_summary' &&
    typeof candidate.matchId === 'string' &&
    Boolean(candidate.inningsSummary) &&
    typeof candidate.inningsSummary?.summary === 'string' &&
    Array.isArray(candidate.inningsSummary?.highlights)
  );
}

export function useMatchSocket(options: UseMatchSocketOptions): UseMatchSocketResult {
  const {
    matchId,
    initialSince = 0,
    enabled = true,
    baseUrl,
    baseRetryDelayMs = 500,
    maxRetryDelayMs = 15_000,
    onBall,
    onLeaderboard,
    onChat,
    onCommentary,
    onInningsSummary,
  } = options;

  const [status, setStatus] = useState<MatchSocketStatus>('idle');
  const [lastSeq, setLastSeq] = useState<number>(initialSince);
  const [lastBall, setLastBall] = useState<BallSocketMessage | null>(null);
  const [reconnectAttempt, setReconnectAttempt] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [reconnectNonce, setReconnectNonce] = useState<number>(0);

  const lastSeqRef = useRef<number>(initialSince);
  const onBallRef = useRef(onBall);
  onBallRef.current = onBall;
  const onLeaderboardRef = useRef(onLeaderboard);
  onLeaderboardRef.current = onLeaderboard;
  const onChatRef = useRef(onChat);
  onChatRef.current = onChat;
  const onCommentaryRef = useRef(onCommentary);
  onCommentaryRef.current = onCommentary;
  const onInningsSummaryRef = useRef(onInningsSummary);
  onInningsSummaryRef.current = onInningsSummary;

  useEffect(() => {
    lastSeqRef.current = initialSince;
    setLastSeq(initialSince);
    setLastBall(null);
    setReconnectAttempt(0);
    setError(null);
  }, [matchId, initialSince]);

  const reconnect = useCallback(() => {
    setReconnectNonce((count) => count + 1);
  }, []);

  useEffect(() => {
    if (!enabled || !matchId) {
      setStatus('idle');
      return;
    }

    let disposed = false;
    let activeSocket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const clearRetryTimer = (): void => {
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const scheduleReconnect = (reason?: string): void => {
      if (disposed || retryTimer !== null) {
        return;
      }
      const delay = calculateBackoffDelayMs(attempt, baseRetryDelayMs, maxRetryDelayMs);
      attempt += 1;
      setReconnectAttempt(attempt);
      setStatus('reconnecting');
      if (reason) {
        setError(reason);
      }

      retryTimer = setTimeout(() => {
        retryTimer = null;
        connect();
      }, delay);
    };

    const connect = (): void => {
      if (disposed) {
        return;
      }

      const url = buildMatchSocketUrl(matchId, lastSeqRef.current, baseUrl);
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch (err) {
        scheduleReconnect(err instanceof Error ? err.message : 'Unable to open WebSocket');
        return;
      }

      activeSocket = ws;

      ws.addEventListener('open', () => {
        if (disposed || activeSocket !== ws) {
          ws.close(1000, 'Stale connection');
          return;
        }
        attempt = 0;
        setReconnectAttempt(0);
        setError(null);
        setStatus('connected');
      });

      ws.addEventListener('message', (event) => {
        if (disposed || activeSocket !== ws) {
          return;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (isLeaderboardMessage(parsed) && parsed.matchId === matchId) {
          onLeaderboardRef.current?.(parsed);
          return;
        }

        if (isChatMessage(parsed) && parsed.matchId === matchId) {
          onChatRef.current?.(parsed);
          return;
        }

        if (isCommentaryMessage(parsed) && parsed.matchId === matchId) {
          onCommentaryRef.current?.(parsed);
          return;
        }

        if (isInningsSummaryMessage(parsed) && parsed.matchId === matchId) {
          onInningsSummaryRef.current?.(parsed);
          return;
        }

        if (!isBallMessage(parsed) || parsed.matchId !== matchId) {
          return;
        }

        // Deduplicate already-seen sequences.
        if (parsed.seq <= lastSeqRef.current) {
          return;
        }

        // Detect sequence gaps and recover by reconnecting from last contiguous sequence.
        if (parsed.seq > lastSeqRef.current + 1) {
          setError(`Detected sequence gap (${lastSeqRef.current} -> ${parsed.seq}); recovering`);
          ws.close(4000, 'Sequence gap recovery');
          return;
        }

        lastSeqRef.current = parsed.seq;
        setLastSeq(parsed.seq);
        setLastBall(parsed);
        onBallRef.current?.(parsed);
      });

      ws.addEventListener('error', () => {
        if (disposed || activeSocket !== ws) {
          return;
        }
        setStatus('error');
        setError('WebSocket connection error');
      });

      ws.addEventListener('close', (event) => {
        if (disposed || activeSocket !== ws) {
          return;
        }
        activeSocket = null;

        if (event.code === 1000 && event.reason === 'Component unmount') {
          setStatus('disconnected');
          return;
        }

        scheduleReconnect(event.reason || 'Connection closed');
      });
    };

    connect();

    return () => {
      disposed = true;
      clearRetryTimer();
      if (activeSocket) {
        const socketToClose = activeSocket;
        activeSocket = null;
        if (
          socketToClose.readyState === WebSocket.OPEN ||
          socketToClose.readyState === WebSocket.CONNECTING
        ) {
          socketToClose.close(1000, 'Component unmount');
        }
      }
    };
  }, [matchId, enabled, baseUrl, baseRetryDelayMs, maxRetryDelayMs, reconnectNonce]);

  return {
    status,
    lastSeq,
    lastBall,
    reconnectAttempt,
    error,
    reconnect,
  };
}
