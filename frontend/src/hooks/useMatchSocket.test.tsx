import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMatchSocketUrl,
  calculateBackoffDelayMs,
  useMatchSocket,
  type BallSocketMessage,
} from './useMatchSocket';

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  public readonly url: string;
  public readyState = FakeWebSocket.CONNECTING;
  public closeCalls: Array<{ code?: number; reason?: string }> = [];
  private listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, handler: (event: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(handler);
  }

  removeEventListener(type: string, handler: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(handler);
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.dispatch('open', {});
  }

  receive(payload: unknown): void {
    this.dispatch('message', { data: JSON.stringify(payload) });
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
    if (this.readyState === FakeWebSocket.CLOSED) {
      return;
    }
    this.readyState = FakeWebSocket.CLOSED;
    this.dispatch('close', { code: code ?? 1000, reason: reason ?? '' });
  }

  private dispatch(type: string, event: unknown): void {
    for (const handler of [...(this.listeners.get(type) ?? [])]) {
      handler(event);
    }
  }
}

function makeBall(seq: number, matchId = 'demo'): BallSocketMessage {
  return {
    type: 'ball',
    seq,
    matchId,
    cycleId: 'cycle-1',
    cycleNumber: 1,
    cycleStarted: false,
    sentAt: Date.now(),
    ball: {
      id: `ball-${seq}`,
      sequence: seq,
      innings: 1,
      overNumber: 1,
      ballInOver: ((seq - 1) % 6) + 1,
      isLegalDelivery: true,
      batterName: 'A. Mehta',
      bowlerName: 'R. Kelly',
      runsOffBat: 1,
      extraRuns: 0,
      totalRuns: 1,
      extraType: 'NONE',
      isWicket: false,
      wicketType: null,
      commentary: `Ball ${seq}`,
      createdAt: new Date().toISOString(),
    },
    scorecard: { runs: seq },
  };
}

describe('useMatchSocket', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeWebSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('builds /ws?matchId=<id>&since=<seq> URLs and bounded exponential backoff delays', () => {
    expect(buildMatchSocketUrl('demo', 42, 'http://localhost:4000')).toBe(
      'ws://localhost:4000/ws?matchId=demo&since=42',
    );
    expect(buildMatchSocketUrl('demo', 7, 'https://api.example.com/')).toBe(
      'wss://api.example.com/ws?matchId=demo&since=7',
    );

    expect(calculateBackoffDelayMs(0, 500, 4000)).toBe(500);
    expect(calculateBackoffDelayMs(1, 500, 4000)).toBe(1000);
    expect(calculateBackoffDelayMs(2, 500, 4000)).toBe(2000);
    expect(calculateBackoffDelayMs(5, 500, 4000)).toBe(4000);
  });

  it('tracks status, deduplicates repeated sequences, and updates lastSeq', () => {
    const received: number[] = [];
    const { result } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        initialSince: 0,
        baseUrl: 'http://localhost:4000',
        onBall: (msg) => received.push(msg.seq),
      }),
    );

    expect(result.current.status).toBe('connecting');
    const ws = FakeWebSocket.instances[0]!;
    expect(ws.url).toBe('ws://localhost:4000/ws?matchId=demo&since=0');

    act(() => {
      ws.open();
    });
    expect(result.current.status).toBe('connected');

    act(() => {
      ws.receive(makeBall(1));
      ws.receive(makeBall(1)); // duplicate
      ws.receive(makeBall(2));
      ws.receive(makeBall(1)); // stale
    });

    expect(result.current.lastSeq).toBe(2);
    expect(received).toEqual([1, 2]);
  });

  it('detects sequence gaps, closes, and reconnects from last contiguous sequence with backoff', () => {
    const received: number[] = [];
    const { result } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        initialSince: 0,
        baseUrl: 'http://localhost:4000',
        baseRetryDelayMs: 250,
        maxRetryDelayMs: 1000,
        onBall: (msg) => received.push(msg.seq),
      }),
    );

    const first = FakeWebSocket.instances[0]!;
    act(() => {
      first.open();
      first.receive(makeBall(1));
      first.receive(makeBall(3)); // gap: missing seq 2
    });

    expect(result.current.lastSeq).toBe(1);
    expect(result.current.status).toBe('reconnecting');
    expect(first.closeCalls).toContainEqual({ code: 4000, reason: 'Sequence gap recovery' });

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(FakeWebSocket.instances).toHaveLength(2);
    const second = FakeWebSocket.instances[1]!;
    expect(second.url).toBe('ws://localhost:4000/ws?matchId=demo&since=1');

    act(() => {
      second.open();
      second.receive(makeBall(2));
      second.receive(makeBall(3));
    });

    expect(result.current.status).toBe('connected');
    expect(result.current.lastSeq).toBe(3);
    expect(received).toEqual([1, 2, 3]);
  });

  it('cleans up socket and stops reconnecting when unmounted', () => {
    const { unmount } = renderHook(() =>
      useMatchSocket({
        matchId: 'demo',
        baseUrl: 'http://localhost:4000',
        baseRetryDelayMs: 200,
      }),
    );

    const ws = FakeWebSocket.instances[0]!;
    act(() => {
      ws.open();
    });

    unmount();

    expect(ws.closeCalls).toContainEqual({ code: 1000, reason: 'Component unmount' });

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});
