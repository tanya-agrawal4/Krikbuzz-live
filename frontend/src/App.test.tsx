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
  const ball1 = makeBall({
    sequence: 1,
    runsOffBat: 4,
    totalRuns: 4,
    commentary: 'R. Kelly to A. Mehta, FOUR! Punched cleanly to the boundary.',
  });
  const ball2 = makeBall({
    sequence: 2,
    isWicket: true,
    runsOffBat: 0,
    totalRuns: 0,
    wicketType: 'BOWLED',
    dismissedPlayerId: 'p1',
    commentary: 'R. Kelly to A. Mehta, OUT! BOWLED!',
  });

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
    lastSequence: 2,
    scorecard: {
      cycleId: 'cycle-1',
      cycleNumber: 1,
      currentInnings: 1,
      battingTeam: 'India',
      battingTeamShort: 'IND',
      bowlingTeam: 'Australia',
      bowlingTeamShort: 'AUS',
      runs: 4,
      wickets: 1,
      legalBalls: 2,
      overs: '0.2',
      target: null,
      runsRemaining: null,
      ballsRemaining: 118,
      currentRunRate: 12,
      requiredRunRate: null,
      striker: {
        playerId: 'p3',
        name: 'Vikram Iyer',
        shortName: 'V. Iyer',
        battingOrder: 3,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: null,
        isOnStrike: true,
        isAtCrease: true,
      },
      nonStriker: {
        playerId: 'p2',
        name: 'Rohan Kulkarni',
        shortName: 'R. Kulkarni',
        battingOrder: 2,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: null,
        isOnStrike: false,
        isAtCrease: true,
      },
      currentBowler: {
        playerId: 'p12',
        name: 'Ryan Kelly',
        shortName: 'R. Kelly',
        legalBalls: 2,
        overs: '0.2',
        runsConceded: 4,
        wickets: 1,
        wides: 0,
        noBalls: 0,
        economy: 12,
      },
      inningsSummaries: [
        {
          innings: 1,
          battingTeam: 'India',
          battingTeamShort: 'IND',
          bowlingTeam: 'Australia',
          bowlingTeamShort: 'AUS',
          runs: 4,
          wickets: 1,
          legalBalls: 2,
          overs: '0.2',
          currentRunRate: 12,
          extras: { total: 0, wides: 0, noBalls: 0 },
          isComplete: false,
          battingScorecard: [
            {
              playerId: 'p1',
              name: 'Aarav Mehta',
              shortName: 'A. Mehta',
              battingOrder: 1,
              runs: 4,
              balls: 2,
              fours: 1,
              sixes: 0,
              strikeRate: 200,
              isOut: true,
              dismissal: 'b R. Kelly',
              isOnStrike: false,
              isAtCrease: false,
            },
            {
              playerId: 'p2',
              name: 'Rohan Kulkarni',
              shortName: 'R. Kulkarni',
              battingOrder: 2,
              runs: 0,
              balls: 0,
              fours: 0,
              sixes: 0,
              strikeRate: 0,
              isOut: false,
              dismissal: null,
              isOnStrike: false,
              isAtCrease: true,
            },
            {
              playerId: 'p3',
              name: 'Vikram Iyer',
              shortName: 'V. Iyer',
              battingOrder: 3,
              runs: 0,
              balls: 0,
              fours: 0,
              sixes: 0,
              strikeRate: 0,
              isOut: false,
              dismissal: null,
              isOnStrike: true,
              isAtCrease: true,
            },
          ],
          bowlingScorecard: [
            {
              playerId: 'p12',
              name: 'Ryan Kelly',
              shortName: 'R. Kelly',
              legalBalls: 2,
              overs: '0.2',
              runsConceded: 4,
              wickets: 1,
              wides: 0,
              noBalls: 0,
              economy: 12,
            },
          ],
        },
      ],
      recentDeliveries: [ball2, ball1],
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

function renderApp() {
  return render(
    <AuthProvider>
      <App />
    </AuthProvider>,
  );
}

describe('Krikbuzz Live App (Phase 5)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders live scoreboard and updates without page refresh on WebSocket ball events', async () => {
    const match = makeMatch();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ matches: [match] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    renderApp();

    expect(await screen.findByTestId('live-score')).toHaveTextContent('4/1');
    expect(screen.getByRole('heading', { name: 'India vs Australia' })).toBeInTheDocument();

    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.open();
    });
    expect(screen.getAllByText('Live').length).toBeGreaterThan(0);

    const ball3 = makeBall({
      sequence: 3,
      ballInOver: 3,
      runsOffBat: 6,
      totalRuns: 6,
      batterName: 'V. Iyer',
      commentary: 'R. Kelly to V. Iyer, SIX! Launched high over the ropes.',
    });
    act(() => {
      ws.receive({
        type: 'ball',
        seq: 3,
        matchId: 'demo',
        cycleId: 'cycle-1',
        cycleNumber: 1,
        cycleStarted: false,
        sentAt: Date.now(),
        ball: ball3,
        scorecard: {
          ...match.scorecard,
          runs: 10,
          legalBalls: 3,
          overs: '0.3',
          currentRunRate: 20,
          recentDeliveries: [ball3, ...match.scorecard.recentDeliveries],
        },
      });
    });

    expect(screen.getByTestId('live-score')).toHaveTextContent('10/1');
    const commentary = screen.getByRole('region', { name: 'Latest commentary' });
    expect(within(commentary).getByText(/SIX! Launched high over the ropes/)).toBeInTheDocument();
  });

  it('supports Scorecard tab and Ball-by-Ball filters', async () => {
    const match = makeMatch();
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/balls')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ balls: [...match.scorecard.recentDeliveries].reverse() }),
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

    renderApp();
    await screen.findByTestId('live-score');

    fireEvent.click(screen.getAllByRole('button', { name: 'Scorecard' })[0]!);
    expect(screen.getByRole('heading', { name: 'India Batting' })).toBeInTheDocument();
    expect(screen.getByText('Aarav Mehta')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Australia Bowling' })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Ball-by-Ball' })[0]!);
    expect(await screen.findByRole('heading', { name: 'Ball-by-Ball Feed' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Wickets' }));
    const feed = screen.getByRole('region', { name: 'Full ball-by-ball commentary feed' });
    expect(within(feed).getByText(/Showing 1 of 2 recorded deliveries/)).toBeInTheDocument();
    expect(within(feed).getByText(/OUT! BOWLED!/)).toBeInTheDocument();
  });

  it('handles admin sign-in, simulation trigger, and expired session redirect', async () => {
    const match = makeMatch();
    const adminToken = makeFakeJwt(3600);
    let simulateCallCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/auth/login')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                token: adminToken,
                user: {
                  id: 'u-admin',
                  email: 'admin@krikbuzz.local',
                  name: 'Demo Admin',
                  role: 'admin',
                  createdAt: '2026-12-22T00:00:00.000Z',
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('/simulate')) {
          simulateCallCount += 1;
          expect(init?.headers).toMatchObject({ Authorization: `Bearer ${adminToken}` });
          if (simulateCallCount === 1) {
            const ball3 = makeBall({ sequence: 3, ballInOver: 3, runsOffBat: 2, totalRuns: 2 });
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  ball: ball3,
                  match: { ...match, lastSequence: 3 },
                  scorecard: {
                    ...match.scorecard,
                    runs: 6,
                    legalBalls: 3,
                    overs: '0.3',
                    recentDeliveries: [ball3, ...match.scorecard.recentDeliveries],
                  },
                  cycleStarted: false,
                }),
                { status: 201, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }
          return Promise.resolve(
            new Response(
              JSON.stringify({ error: { code: 'INVALID_TOKEN', message: 'Token expired' } }),
              { status: 401, headers: { 'Content-Type': 'application/json' } },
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

    renderApp();
    await screen.findByTestId('live-score');

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const authSection = screen.getByRole('region', { name: 'Sign in to Krikbuzz Live' });
    fireEvent.change(within(authSection).getByLabelText('Email address'), {
      target: { value: 'admin@krikbuzz.local' },
    });
    fireEvent.change(within(authSection).getByLabelText('Password'), {
      target: { value: 'AdminPass123' },
    });
    fireEvent.click(within(authSection).getByRole('button', { name: 'Sign in' }));

    expect(
      await screen.findByRole('heading', { name: 'Match Simulation Panel' }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEY)).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Simulate Next Delivery' }));
    expect(await screen.findByText(/Seq #3/)).toBeInTheDocument();

    // Second simulate call returns 401 -> clears session and redirects to Sign in with alert.
    fireEvent.click(screen.getByRole('button', { name: 'Simulate Next Delivery' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sign in to Krikbuzz Live' })).toBeInTheDocument();
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/session expired/i);
    expect(window.localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });

  it('shows an error state when /api/matches fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network down')));

    renderApp();

    expect(await screen.findByText(/Unable to reach match API: Network down/)).toBeInTheDocument();
  });
});
