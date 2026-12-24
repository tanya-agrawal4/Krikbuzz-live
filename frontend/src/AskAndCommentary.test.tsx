import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { AuthProvider } from './hooks/useAuth';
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
    runsOffBat: 4,
    extraRuns: 0,
    totalRuns: 4,
    extraType: 'NONE',
    isWicket: false,
    wicketType: null,
    dismissedPlayerId: null,
    commentary: 'R. Kelly to A. Mehta, FOUR!',
    commentarySource: 'deterministic',
    createdAt: '2026-12-24T12:00:00.000Z',
    ...overrides,
  };
}

function makeMatch(): MatchSummary {
  const ball1 = makeBall({ sequence: 1 });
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

describe('Phase 8 — AI Commentary & Ask the Match UI', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('updates ball commentary live via WebSocket with AI badge and answers Ask the Match questions', async () => {
    const match = makeMatch();
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/balls')) {
          return Promise.resolve(
            new Response(JSON.stringify({ balls: [match.scorecard.recentDeliveries[0]] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        if (url.includes('/ask') && init?.method === 'POST') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                answer: 'The current run rate for India is 24.00 runs per over (IND 4/0 (0.1)).',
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
    fireEvent.click(screen.getAllByRole('button', { name: 'Ball-by-Ball' })[0]!);
    const feed = await screen.findByRole('region', { name: 'Full ball-by-ball commentary feed' });
    expect(within(feed).getByText('R. Kelly to A. Mehta, FOUR!')).toBeInTheDocument();

    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.open();
      ws.receive({
        type: 'commentary',
        matchId: 'demo',
        cycleId: 'cycle-1',
        seq: 1,
        commentary: 'A. Mehta hits 4 runs off R. Kelly, India now 4/0.',
        source: 'ai',
        sentAt: Date.now(),
      });
    });

    expect(
      await within(feed).findByText('A. Mehta hits 4 runs off R. Kelly, India now 4/0.'),
    ).toBeInTheDocument();
    expect(within(feed).getByText('AI')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Ask AI' })[0]!);
    const askSection = await screen.findByRole('region', { name: 'Ask the Match' });
    expect(within(askSection).getByText(/simulated match data/i)).toBeInTheDocument();

    fireEvent.click(
      within(askSection).getByRole('button', { name: 'What is the current run rate?' }),
    );
    expect(await within(askSection).findByText(/24\.00 runs per over/i)).toBeInTheDocument();
  });
});
