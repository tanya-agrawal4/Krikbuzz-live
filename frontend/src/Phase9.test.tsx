import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { AuthProvider } from './hooks/useAuth';
import { PUBLIC_SCORECARD_CACHE_KEY, savePublicMatchCache } from './lib/pwa';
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
    lastSequence: 6,
    scorecard: {
      cycleId: 'cycle-1',
      cycleNumber: 1,
      currentInnings: 1,
      battingTeam: 'India',
      battingTeamShort: 'IND',
      bowlingTeam: 'Australia',
      bowlingTeamShort: 'AUS',
      runs: 14,
      wickets: 1,
      legalBalls: 6,
      overs: '1.0',
      target: null,
      runsRemaining: null,
      ballsRemaining: 114,
      currentRunRate: 14,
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

describe('Phase 9 Optional Features', () => {
  beforeEach(() => {
    window.localStorage.clear();
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('displays live innings summary recap with 3 factual highlights on the match screen', async () => {
    const match = makeMatch();
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/summaries')) {
          return Promise.resolve(
            new Response(JSON.stringify({ matchId: 'demo', summaries: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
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
    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.open();
      ws.receive({
        type: 'innings_summary',
        matchId: 'demo',
        sentAt: Date.now(),
        inningsSummary: {
          id: 'sum-1',
          matchId: 'demo',
          cycleId: 'cycle-1',
          cycleNumber: 1,
          innings: 1,
          summary: 'India finished on 14/1 after 1.0 overs.',
          highlights: [
            'Aarav Mehta top scored with 14 runs.',
            'Ryan Kelly picked up 1 wicket.',
            'Two fours and one six were hit.',
          ],
          source: 'ai',
          createdAt: '2026-12-25T05:00:00.000Z',
        },
      });
    });

    const recap = await screen.findByRole('region', { name: 'Innings summary recap' });
    expect(within(recap).getByText('India finished on 14/1 after 1.0 overs.')).toBeInTheDocument();
    expect(within(recap).getAllByRole('listitem')).toHaveLength(3);
    expect(within(recap).getByText('AI')).toBeInTheDocument();
  });

  it('shows cached public scorecard and stale banner when offline, without storing auth tokens', async () => {
    const match = makeMatch();
    savePublicMatchCache(match, new Date('2026-12-25T05:00:00.000Z'));

    expect(window.localStorage.getItem(PUBLIC_SCORECARD_CACHE_KEY)).not.toContain('token');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));

    render(
      <AuthProvider>
        <App />
      </AuthProvider>,
    );

    expect(await screen.findByTestId('live-score')).toHaveTextContent('14/1');
    expect(screen.getByText(/Offline \/ stale public scorecard/i)).toBeInTheDocument();
  });

  it('supports Voice Ask the Match with review/edit before submit and graceful fallback when unsupported', async () => {
    const match = makeMatch();
    let capturedQuestion = '';
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/ask') && init?.method === 'POST') {
          capturedQuestion = (JSON.parse(String(init.body)) as { question: string }).question;
          return Promise.resolve(
            new Response(JSON.stringify({ answer: 'The current run rate is 14.00.' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        if (url.includes('/summaries')) {
          return Promise.resolve(
            new Response(JSON.stringify({ matchId: 'demo', summaries: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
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

    // 1. Unsupported browser shows graceful keyboard fallback.
    const { unmount } = render(
      <AuthProvider>
        <App />
      </AuthProvider>,
    );
    await screen.findByTestId('live-score');
    fireEvent.click(screen.getAllByRole('button', { name: 'Ask AI' })[0]!);
    expect(
      await screen.findByText(/Voice input is unavailable in this browser/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Voice' })).toBeNull();
    unmount();

    // 2. Supported browser only starts mic on click and lets user edit before submitting.
    let started = false;
    class MockSpeechRecognition {
      lang = '';
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((e: { results: Array<Array<{ transcript: string }>> }) => void) | null = null;
      onerror: ((e: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        started = true;
        this.onresult?.({ results: [[{ transcript: 'what is the run rate' }]] });
        this.onend?.();
      }
      stop() {}
      abort() {}
    }

    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = MockSpeechRecognition;

    render(
      <AuthProvider>
        <App />
      </AuthProvider>,
    );
    await screen.findByTestId('live-score');
    fireEvent.click(screen.getAllByRole('button', { name: 'Ask AI' })[0]!);

    expect(started).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Voice' }));
    expect(started).toBe(true);

    const input = screen.getByLabelText('Ask a question about the match') as HTMLInputElement;
    expect(input.value).toBe('what is the run rate');

    // User edits before submitting.
    fireEvent.change(input, { target: { value: 'What is the current run rate?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));

    await waitFor(() => {
      expect(capturedQuestion).toBe('What is the current run rate?');
    });
    expect(screen.getByText('The current run rate is 14.00.')).toBeInTheDocument();

    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
  });
});
