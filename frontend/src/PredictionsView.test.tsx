import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { AuthProvider } from './hooks/useAuth';
import { AUTH_STORAGE_KEY } from './lib/auth';
import type { MatchSummary, SerializedBall } from './types/cricket';

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  public readonly url: string;
  public readyState = MockWebSocket.CONNECTING;
  private listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  addEventListener(type: string, handler: (event: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(handler);
  }

  open(): void {
    this.readyState = MockWebSocket.OPEN;
    for (const handler of this.listeners.get('open') ?? []) handler({});
  }

  receive(payload: unknown): void {
    for (const handler of this.listeners.get('message') ?? []) {
      handler({ data: JSON.stringify(payload) });
    }
  }

  close(code = 1000, reason = ''): void {
    this.readyState = MockWebSocket.CLOSED;
    for (const handler of this.listeners.get('close') ?? []) handler({ code, reason });
  }
}

function makeBall(overrides: Partial<SerializedBall> & { sequence: number }): SerializedBall {
  return {
    id: `ball-${overrides.sequence}`,
    matchId: 'demo',
    cycleId: 'cycle-1',
    innings: 1,
    overNumber: 1,
    ballInOver: overrides.sequence,
    isLegalDelivery: true,
    batterId: 'p1',
    batterName: 'A. Mehta',
    nonStrikerId: 'p2',
    bowlerId: 'p12',
    bowlerName: 'R. Kelly',
    runsOffBat: 1,
    extraRuns: 0,
    totalRuns: 1,
    extraType: 'NONE',
    isWicket: false,
    wicketType: null,
    dismissedPlayerId: null,
    commentary: 'R. Kelly to A. Mehta, 1 run.',
    createdAt: '2026-12-22T12:00:00.000Z',
    ...overrides,
  };
}

function makeMatch(): MatchSummary {
  const ball1 = makeBall({ sequence: 1, runsOffBat: 4, totalRuns: 4 });
  return {
    id: 'demo',
    title: 'India vs Australia — Live T20',
    teamA: 'India',
    teamB: 'Australia',
    teamAShort: 'IND',
    teamBShort: 'AUS',
    venue: 'Wankhede Stadium, Mumbai',
    format: 'T20',
    oversPerInnings: 20,
    status: 'LIVE',
    isDemo: true,
    currentCycleNumber: 1,
    lastSequence: 1,
    scorecard: {
      cycleId: 'cycle-1',
      cycleNumber: 1,
      currentInnings: 1,
      battingTeam: 'India',
      battingTeamShort: 'IND',
      bowlingTeam: 'Australia',
      bowlingTeamShort: 'AUS',
      runs: 4,
      wickets: 0,
      legalBalls: 1,
      overs: '0.1',
      target: null,
      runsRemaining: null,
      ballsRemaining: 119,
      currentRunRate: 24,
      requiredRunRate: null,
      striker: null,
      nonStriker: null,
      currentBowler: null,
      inningsSummaries: [],
      recentDeliveries: [ball1],
      isMatchComplete: false,
      result: null,
    },
  };
}

function makeFakeJwt(expOffsetSeconds = 3600): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + expOffsetSeconds }));
  return `${header}.${payload}.signature`;
}

describe('PredictionsView & Live Leaderboard', () => {
  beforeEach(() => {
    window.localStorage.clear();
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('submits a bucket prediction, highlights current user, and updates live leaderboard over WS', async () => {
    const match = makeMatch();
    const token = makeFakeJwt(3600);
    window.localStorage.setItem(
      AUTH_STORAGE_KEY,
      JSON.stringify({
        token,
        user: {
          id: 'u-fan',
          email: 'fan@example.com',
          name: 'Priya',
          role: 'fan',
          createdAt: '2026-12-23T00:00:00.000Z',
        },
      }),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/leaderboard')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                matchId: 'demo',
                leaderboard: [
                  {
                    rank: 1,
                    userId: 'u-other',
                    name: 'Rohan',
                    points: 10,
                    correctCount: 1,
                    adjacentCount: 0,
                    settledCount: 1,
                  },
                ],
                targetOver: {
                  cycleId: 'cycle-1',
                  cycleNumber: 1,
                  innings: 1,
                  over: 2,
                  isOpen: true,
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('/predictions') && init?.method === 'POST') {
          expect(JSON.parse(String(init.body))).toEqual({
            innings: 1,
            over: 2,
            bucket: '6-10',
          });
          return Promise.resolve(
            new Response(
              JSON.stringify({
                prediction: {
                  id: 'pred-1',
                  matchId: 'demo',
                  cycleId: 'cycle-1',
                  cycleNumber: 1,
                  innings: 1,
                  over: 2,
                  bucket: '6-10',
                  actualRuns: null,
                  actualBucket: null,
                  points: 0,
                  status: 'pending',
                  createdAt: '2026-12-23T00:00:00.000Z',
                  resolvedAt: null,
                },
                targetOver: {
                  cycleId: 'cycle-1',
                  cycleNumber: 1,
                  innings: 1,
                  over: 2,
                  isOpen: true,
                },
              }),
              { status: 201, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('/predictions')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                matchId: 'demo',
                predictions: [],
                targetOver: {
                  cycleId: 'cycle-1',
                  cycleNumber: 1,
                  innings: 1,
                  over: 2,
                  isOpen: true,
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ matches: [match] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }),
    );

    render(
      <AuthProvider>
        <App />
      </AuthProvider>,
    );

    await screen.findByTestId('live-score');
    fireEvent.click(screen.getAllByRole('button', { name: 'Predictions' })[0]!);

    expect(await screen.findByRole('heading', { name: 'Innings 1 · Over 2' })).toBeInTheDocument();
    expect(screen.getByText('Rohan')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /6–10 runs/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit Prediction' }));

    await waitFor(() => {
      expect(screen.getByText(/You picked/i)).toBeInTheDocument();
    });
    expect(screen.getByText('C1 · I1.2')).toBeInTheDocument();

    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.open();
      ws.receive({
        type: 'leaderboard',
        matchId: 'demo',
        sentAt: Date.now(),
        leaderboard: [
          {
            rank: 1,
            userId: 'u-fan',
            name: 'Priya',
            points: 13,
            correctCount: 1,
            adjacentCount: 1,
            settledCount: 2,
          },
          {
            rank: 2,
            userId: 'u-other',
            name: 'Rohan',
            points: 10,
            correctCount: 1,
            adjacentCount: 0,
            settledCount: 1,
          },
        ],
      });
    });

    const board = screen.getByRole('region', { name: 'Live leaderboard' });
    expect(await within(board).findByText('(You)')).toBeInTheDocument();
    expect(within(board).getByText('13')).toBeInTheDocument();
  });
});
