import { useCallback, useEffect, useState } from 'react';
import { AdminView } from './components/AdminView';
import { AuthView } from './components/AuthView';
import { BallFeedView } from './components/BallFeedView';
import { Header } from './components/Header';
import { LiveMatchView } from './components/LiveMatchView';
import { ScoreboardHero } from './components/ScoreboardHero';
import { ScorecardView } from './components/ScorecardView';
import { StickyScoreBar } from './components/StickyScoreBar';
import { useAuth } from './hooks/useAuth';
import { useMatchSocket, type BallSocketMessage } from './hooks/useMatchSocket';
import { fetchMatchBalls, fetchMatches } from './lib/api';
import type {
  AppView,
  AuthResponse,
  MatchScorecard,
  MatchSummary,
  SerializedBall,
  SimulateBallResponse,
} from './types/cricket';

function mergeBalls(existing: SerializedBall[], incoming: SerializedBall[]): SerializedBall[] {
  const bySeq = new Map<number, SerializedBall>();
  for (const ball of existing) {
    bySeq.set(ball.sequence, ball);
  }
  for (const ball of incoming) {
    bySeq.set(ball.sequence, ball);
  }
  return [...bySeq.values()].sort((a, b) => a.sequence - b.sequence);
}

export function App() {
  const { user, token, sessionExpiredNotice, setSession, logout, expireSession, clearNotice } =
    useAuth();

  const [activeView, setActiveView] = useState<AppView>('live');
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [initialSeq, setInitialSeq] = useState<number>(0);
  const [loadingMatch, setLoadingMatch] = useState<boolean>(true);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [balls, setBalls] = useState<SerializedBall[]>([]);
  const [loadingBalls, setLoadingBalls] = useState<boolean>(false);
  const [ballsError, setBallsError] = useState<string | null>(null);

  const loadInitialMatch = useCallback(async (signal?: AbortSignal) => {
    setLoadingMatch(true);
    setMatchError(null);
    try {
      const data = await fetchMatches(signal);
      if (signal?.aborted) return;

      const selected = data.matches.find((item) => item.id === 'demo') ?? data.matches[0] ?? null;
      setMatch(selected);
      if (selected) {
        setInitialSeq(selected.lastSequence);
        setBalls((prev) => mergeBalls(prev, selected.scorecard.recentDeliveries));
      }
    } catch (err) {
      if (signal?.aborted) return;
      setMatchError(err instanceof Error ? err.message : 'Unable to load match data');
    } finally {
      if (!signal?.aborted) {
        setLoadingMatch(false);
      }
    }
  }, []);

  const loadBallHistory = useCallback(async (matchId: string, signal?: AbortSignal) => {
    setLoadingBalls(true);
    setBallsError(null);
    try {
      const data = await fetchMatchBalls(matchId, 0, signal);
      if (signal?.aborted) return;
      setBalls((prev) => mergeBalls(data.balls, prev));
    } catch (err) {
      if (signal?.aborted) return;
      setBallsError(err instanceof Error ? err.message : 'Unable to load deliveries');
    } finally {
      if (!signal?.aborted) {
        setLoadingBalls(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadInitialMatch(controller.signal);
    return () => controller.abort();
  }, [loadInitialMatch]);

  useEffect(() => {
    if (activeView !== 'feed' || !match?.id) {
      return;
    }
    const controller = new AbortController();
    void loadBallHistory(match.id, controller.signal);
    return () => controller.abort();
  }, [activeView, match?.id, loadBallHistory]);

  const handleBallMessage = useCallback((message: BallSocketMessage) => {
    const incomingBall = message.ball as SerializedBall;
    const incomingScorecard = message.scorecard as unknown as MatchScorecard;

    setMatch((prev) => {
      if (!prev || prev.id !== message.matchId) {
        return prev;
      }
      if (message.seq <= prev.lastSequence) {
        return prev;
      }
      return {
        ...prev,
        status: 'LIVE',
        currentCycleNumber: message.cycleNumber,
        lastSequence: message.seq,
        scorecard: incomingScorecard,
      };
    });

    setBalls((prev) => mergeBalls(prev, [incomingBall]));
  }, []);

  const socket = useMatchSocket({
    matchId: match?.id ?? null,
    initialSince: initialSeq,
    enabled: Boolean(match),
    onBall: handleBallMessage,
  });

  const handleSimulated = useCallback((result: SimulateBallResponse) => {
    setMatch((prev) => {
      if (!prev || prev.id !== result.match.id) {
        return prev;
      }
      if (result.ball.sequence <= prev.lastSequence) {
        return prev;
      }
      return {
        ...prev,
        ...result.match,
        scorecard: result.scorecard,
      };
    });
    setBalls((prev) => mergeBalls(prev, [result.ball]));
  }, []);

  const handleAuthSuccess = useCallback(
    (auth: AuthResponse) => {
      setSession(auth);
      setActiveView(auth.user.role === 'admin' ? 'admin' : 'live');
    },
    [setSession],
  );

  const handleLogout = useCallback(() => {
    logout();
    if (activeView === 'admin') {
      setActiveView('live');
    }
  }, [logout, activeView]);

  const handleAuthExpired = useCallback(
    (message: string) => {
      expireSession(message);
      setActiveView('signin');
    },
    [expireSession],
  );

  const handleNavigate = useCallback(
    (view: AppView) => {
      if (view !== 'signin' && view !== 'signup') {
        clearNotice();
      }
      setActiveView(view);
    },
    [clearNotice],
  );

  const showMatchContent =
    activeView === 'live' || activeView === 'scorecard' || activeView === 'feed';

  return (
    <div className="min-h-screen bg-[#0b1220] text-[#f1f5f9]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-emerald-500 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-slate-950"
      >
        Skip to main content
      </a>

      <div className="sticky top-0 z-30">
        <Header
          activeView={activeView}
          onNavigate={handleNavigate}
          socketStatus={socket.status}
          reconnectAttempt={socket.reconnectAttempt}
          user={user}
          onLogout={handleLogout}
        />

        {match && showMatchContent && <StickyScoreBar match={match} socketStatus={socket.status} />}
      </div>

      <main id="main-content" className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {socket.status === 'reconnecting' && showMatchContent && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-4 py-2 text-xs text-amber-200"
          >
            <span>
              Connection interrupted. Reconnecting from sequence #{socket.lastSeq}
              {socket.reconnectAttempt > 0 ? ` (attempt ${socket.reconnectAttempt})` : ''}…
            </span>
            <button
              type="button"
              onClick={socket.reconnect}
              className="font-semibold text-amber-100 underline underline-offset-2 hover:text-white"
            >
              Retry now
            </button>
          </div>
        )}

        {(activeView === 'signin' || activeView === 'signup') && (
          <AuthView
            mode={activeView}
            notice={sessionExpiredNotice}
            onSuccess={handleAuthSuccess}
            onSwitchMode={setActiveView}
            onCancel={() => handleNavigate('live')}
          />
        )}

        {activeView === 'admin' && (
          <AdminView
            match={match}
            user={user}
            token={token}
            socketStatus={socket.status}
            onSimulated={handleSimulated}
            onAuthExpired={handleAuthExpired}
            onNavigateSignIn={() => setActiveView('signin')}
          />
        )}

        {showMatchContent && (
          <>
            {loadingMatch && !match ? (
              <div className="rounded-lg border border-[#24324d] bg-[#111b2e] px-6 py-16 text-center">
                <p className="text-sm text-slate-300">Loading live match centre…</p>
              </div>
            ) : matchError && !match ? (
              <div
                role="alert"
                className="rounded-lg border border-red-500/40 bg-[#111b2e] px-6 py-12 text-center"
              >
                <p className="text-sm font-medium text-red-300">
                  Unable to reach match API: {matchError}
                </p>
                <button
                  type="button"
                  onClick={() => void loadInitialMatch()}
                  className="mt-4 min-h-[40px] rounded-md bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Retry
                </button>
              </div>
            ) : !match ? (
              <div className="rounded-lg border border-[#24324d] bg-[#111b2e] px-6 py-16 text-center">
                <p className="text-sm text-slate-300">No live matches available right now.</p>
              </div>
            ) : (
              <div className="space-y-6">
                <ScoreboardHero match={match} />

                {activeView === 'live' && (
                  <LiveMatchView match={match} onNavigate={handleNavigate} />
                )}

                {activeView === 'scorecard' && <ScorecardView match={match} />}

                {activeView === 'feed' && (
                  <BallFeedView
                    balls={balls}
                    loading={loadingBalls}
                    error={ballsError}
                    onRetry={() => void loadBallHistory(match.id)}
                  />
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
