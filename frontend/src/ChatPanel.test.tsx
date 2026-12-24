import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { AuthProvider } from './hooks/useAuth';
import { AUTH_STORAGE_KEY } from './lib/auth';
import type { MatchSummary } from './types/cricket';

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

function makeMatch(): MatchSummary {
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
      recentDeliveries: [],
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

describe('ChatPanel (Phase 7)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders chat history safely as plain text, shows moderation/rate-limit errors, and receives live WS messages', async () => {
    const match = makeMatch();
    const token = makeFakeJwt(3600);
    window.localStorage.setItem(
      AUTH_STORAGE_KEY,
      JSON.stringify({
        token,
        user: {
          id: 'u-me',
          email: 'me@example.com',
          name: 'Priya',
          role: 'fan',
          createdAt: '2026-12-24T00:00:00.000Z',
        },
      }),
    );

    let postCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/chat') && init?.method === 'POST') {
          postCount += 1;
          if (postCount === 1) {
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  error: {
                    code: 'MESSAGE_REJECTED',
                    message: 'Message blocked by moderation policy.',
                  },
                }),
                { status: 422, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }
          if (postCount === 2) {
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  error: {
                    code: 'RATE_LIMITED',
                    message: 'Rate limit exceeded. Maximum 5 messages per 10 seconds.',
                  },
                }),
                { status: 429, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }
          return Promise.resolve(
            new Response(
              JSON.stringify({
                message: {
                  id: 'm-sent',
                  matchId: 'demo',
                  userId: 'u-me',
                  userName: 'Priya',
                  text: 'What a shot!',
                  createdAt: '2026-12-24T10:01:00.000Z',
                },
              }),
              { status: 201, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('/chat')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                matchId: 'demo',
                messages: [
                  {
                    id: 'm-1',
                    matchId: 'demo',
                    userId: 'u-other',
                    userName: 'Rohan',
                    text: '<script>alert("xss")</script>',
                    createdAt: '2026-12-24T10:00:00.000Z',
                  },
                ],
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
    fireEvent.click(screen.getAllByRole('button', { name: 'Chat' })[0]!);

    const chatSection = await screen.findByRole('region', { name: 'Live match chat' });
    // Plain-text rendering prevents XSS injection.
    expect(
      await within(chatSection).findByText('<script>alert("xss")</script>'),
    ).toBeInTheDocument();
    expect(chatSection.querySelector('script')).toBeNull();

    const input = within(chatSection).getByLabelText('Chat message');
    fireEvent.change(input, { target: { value: 'bad msg' } });
    fireEvent.click(within(chatSection).getByRole('button', { name: 'Send' }));
    expect(await within(chatSection).findByRole('alert')).toHaveTextContent(
      /blocked by moderation policy/i,
    );

    fireEvent.change(input, { target: { value: 'spam msg' } });
    fireEvent.click(within(chatSection).getByRole('button', { name: 'Send' }));
    expect(await within(chatSection).findByRole('alert')).toHaveTextContent(/Rate limit exceeded/i);

    fireEvent.change(input, { target: { value: 'What a shot!' } });
    fireEvent.click(within(chatSection).getByRole('button', { name: 'Send' }));
    await waitFor(() => {
      expect(within(chatSection).getByText('What a shot!')).toBeInTheDocument();
    });
    expect(within(chatSection).getByText('(You)')).toBeInTheDocument();

    // Incoming WebSocket chat message appears live.
    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.open();
      ws.receive({
        type: 'chat',
        matchId: 'demo',
        sentAt: Date.now(),
        message: {
          id: 'm-ws',
          matchId: 'demo',
          userId: 'u-other',
          userName: 'Aarav',
          text: 'Huge six incoming!',
          createdAt: '2026-12-24T10:02:00.000Z',
        },
      });
    });

    expect(await within(chatSection).findByText('Huge six incoming!')).toBeInTheDocument();
  });
});
