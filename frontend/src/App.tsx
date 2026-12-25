import { useCallback, useEffect, useState } from 'react';
import { AdminView } from './components/AdminView';
import { AskMatchView } from './components/AskMatchView';
import { AuthView } from './components/AuthView';
import { BallFeedView } from './components/BallFeedView';
import { ChatPanel } from './components/ChatPanel';
import { Header } from './components/Header';
import { LiveMatchView } from './components/LiveMatchView';
import { PredictionsView } from './components/PredictionsView';
import { ScoreboardHero } from './components/ScoreboardHero';
import { ScorecardView } from './components/ScorecardView';
import { StickyScoreBar } from './components/StickyScoreBar';
import { useAuth } from './hooks/useAuth';
import {
  useMatchSocket,
  type BallSocketMessage,
  type ChatSocketMessage,
  type CommentarySocketMessage,
  type InningsSummarySocketMessage,
  type LeaderboardSocketMessage,
} from './hooks/useMatchSocket';
import {
  fetchChatHistory,
  fetchInningsSummaries,
  fetchLeaderboard,
  fetchMatchBalls,
  fetchMatches,
  fetchUserPredictions,
} from './lib/api';
import { formatBallTime } from './lib/format';
import { loadPublicMatchCache, savePublicMatchCache } from './lib/pwa';
import type {
  AppView,
  AuthResponse,
  ChatMessageItem,
  InningsSummaryItem,
  LeaderboardEntry,
  MatchScorecard,
  MatchSummary,
  PredictionItem,
  SerializedBall,
  SimulateBallResponse,
  TargetOverInfo,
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

function mergeChatMessages(
  existing: ChatMessageItem[],
  incoming: ChatMessageItem[],
): ChatMessageItem[] {
  const byId = new Map<string, ChatMessageItem>();
  for (const msg of existing) {
    byId.set(msg.id, msg);
  }
  for (const msg of incoming) {
    byId.set(msg.id, msg);
  }
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function upsertPrediction(list: PredictionItem[], item: PredictionItem): PredictionItem[] {
  const filtered = list.filter((existing) => existing.id !== item.id);
  return [item, ...filtered];
}

function upsertSummary(list: InningsSummaryItem[], item: InningsSummaryItem): InningsSummaryItem[] {
  const filtered = list.filter(
    (existing) => !(existing.cycleId === item.cycleId && existing.innings === item.innings),
  );
  return [item, ...filtered];
}

export function App() {
  const { user, token, sessionExpiredNotice, setSession, logout, expireSession, clearNotice } =
    useAuth();

  const [activeView, setActiveView] = useState<AppView>('live');
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [initialSeq, setInitialSeq] = useState<number>(0);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [isStaleOffline, setIsStaleOffline] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [loadingMatch, setLoadingMatch] = useState<boolean>(true);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [balls, setBalls] = useState<SerializedBall[]>([]);
  const [loadingBalls, setLoadingBalls] = useState<boolean>(false);
  const [ballsError, setBallsError] = useState<string | null>(null);
  const [inningsSummaries, setInningsSummaries] = useState<InningsSummaryItem[]>([]);

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [predictions, setPredictions] = useState<PredictionItem[]>([]);
  const [targetOver, setTargetOver] = useState<TargetOverInfo | null>(null);
  const [loadingPredictions, setLoadingPredictions] = useState<boolean>(false);
  const [predictionsError, setPredictionsError] = useState<string | null>(null);

  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [loadingChat, setLoadingChat] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const loadInitialMatch = useCallback(async (signal?: AbortSignal) => {
    setLoadingMatch(true);
    setMatchError(null);
    try {
      const data = await fetchMatches(signal);
      if (signal?.aborted) return;

      const selected = data.matches.find((item) => item.id === 'demo') ?? data.matches[0] ?? null;
      setMatch(selected);
      setIsStaleOffline(false);
      if (selected) {
        const nowIso = new Date().toISOString();
        setLastUpdatedAt(nowIso);
        setInitialSeq(selected.lastSequence);
        setBalls((prev) => mergeBalls(prev, selected.scorecard.recentDeliveries));
        savePublicMatchCache(selected);
        void fetchInningsSummaries(selected.id, signal)
          .then((res) => {
            if (!signal?.aborted) setInningsSummaries(res.summaries);
          })
          .catch(() => {
            // Optional summary load failure should not break the live match screen.
          });
      }
    } catch (err) {
      if (signal?.aborted) return;
      const cached = loadPublicMatchCache();
      if (cached) {
        setMatch(cached.match);
        setInitialSeq(cached.match.lastSequence);
        setLastUpdatedAt(cached.updatedAt);
        setIsStaleOffline(true);
        setBalls((prev) => mergeBalls(prev, cached.match.scorecard.recentDeliveries));
        setMatchError(null);
      } else {
        setMatchError(err instanceof Error ? err.message : 'Unable to load match data');
      }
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

  const loadPredictionsAndLeaderboard = useCallback(
    async (matchId: string, authToken: string | null, signal?: AbortSignal) => {
      setLoadingPredictions(true);
      setPredictionsError(null);
      try {
        const boardPromise = fetchLeaderboard(matchId, signal);
        const predsPromise = authToken
          ? fetchUserPredictions(matchId, authToken, signal).catch(() => null)
          : Promise.resolve(null);

        const [boardData, predsData] = await Promise.all([boardPromise, predsPromise]);
        if (signal?.aborted) return;

        setLeaderboard(boardData.leaderboard);
        setTargetOver(predsData?.targetOver ?? boardData.targetOver);
        if (predsData) {
          setPredictions(predsData.predictions);
        } else if (!authToken) {
          setPredictions([]);
        }
      } catch (err) {
        if (signal?.aborted) return;
        setPredictionsError(err instanceof Error ? err.message : 'Unable to load leaderboard');
      } finally {
        if (!signal?.aborted) {
          setLoadingPredictions(false);
        }
      }
    },
    [],
  );

  const loadChatHistory = useCallback(async (matchId: string, signal?: AbortSignal) => {
    setLoadingChat(true);
    setChatError(null);
    try {
      const data = await fetchChatHistory(matchId, 50, signal);
      if (signal?.aborted) return;
      setChatMessages((prev) => mergeChatMessages(data.messages, prev));
    } catch (err) {
      if (signal?.aborted) return;
      setChatError(err instanceof Error ? err.message : 'Unable to load chat history');
    } finally {
      if (!signal?.aborted) {
        setLoadingChat(false);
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

  useEffect(() => {
    if (activeView !== 'predictions' || !match?.id) {
      return;
    }
    const controller = new AbortController();
    void loadPredictionsAndLeaderboard(match.id, token, controller.signal);
    return () => controller.abort();
  }, [activeView, match?.id, token, loadPredictionsAndLeaderboard]);

  useEffect(() => {
    if (activeView !== 'chat' || !match?.id) {
      return;
    }
    const controller = new AbortController();
    void loadChatHistory(match.id, controller.signal);
    return () => controller.abort();
  }, [activeView, match?.id, loadChatHistory]);

  const handleBallMessage = useCallback(
    (message: BallSocketMessage) => {
      const incomingBall = message.ball as SerializedBall;
      const incomingScorecard = message.scorecard as unknown as MatchScorecard;

      setMatch((prev) => {
        if (!prev || prev.id !== message.matchId) {
          return prev;
        }
        if (message.seq <= prev.lastSequence) {
          return prev;
        }
        const next: MatchSummary = {
          ...prev,
          status: 'LIVE',
          currentCycleNumber: message.cycleNumber,
          lastSequence: message.seq,
          scorecard: incomingScorecard,
        };
        savePublicMatchCache(next);
        return next;
      });
      setLastUpdatedAt(new Date().toISOString());
      setIsStaleOffline(false);

      setBalls((prev) => mergeBalls(prev, [incomingBall]));

      setTargetOver((prev) => {
        if (!prev) {
          return prev;
        }
        if (
          prev.cycleId === message.cycleId &&
          prev.innings === incomingBall.innings &&
          prev.over === incomingBall.overNumber
        ) {
          return { ...prev, isOpen: false };
        }
        return prev;
      });

      if (activeView === 'predictions' && message.cycleStarted) {
        void loadPredictionsAndLeaderboard(message.matchId, token);
      }
    },
    [activeView, loadPredictionsAndLeaderboard, token],
  );

  const handleLeaderboardMessage = useCallback(
    (message: LeaderboardSocketMessage) => {
      setLeaderboard(message.leaderboard);
      if (match?.id && token && activeView === 'predictions') {
        void fetchUserPredictions(match.id, token)
          .then((predsData) => {
            setPredictions(predsData.predictions);
            if (predsData.targetOver) {
              setTargetOver(predsData.targetOver);
            }
          })
          .catch(() => {
            // Keep existing prediction rows visible on transient refresh failures.
          });
      }
    },
    [match?.id, token, activeView],
  );

  const handleChatSocketMessage = useCallback((event: ChatSocketMessage) => {
    setChatMessages((prev) => mergeChatMessages(prev, [event.message]));
  }, []);

  const handleCommentaryMessage = useCallback((event: CommentarySocketMessage) => {
    setBalls((prev) =>
      prev.map((ball) =>
        ball.sequence === event.seq
          ? { ...ball, commentary: event.commentary, commentarySource: event.source }
          : ball,
      ),
    );
    setMatch((prev) => {
      if (!prev || prev.id !== event.matchId) {
        return prev;
      }
      return {
        ...prev,
        scorecard: {
          ...prev.scorecard,
          recentDeliveries: prev.scorecard.recentDeliveries.map((ball) =>
            ball.sequence === event.seq
              ? { ...ball, commentary: event.commentary, commentarySource: event.source }
              : ball,
          ),
        },
      };
    });
  }, []);

  const handleInningsSummaryMessage = useCallback((event: InningsSummarySocketMessage) => {
    setInningsSummaries((prev) => upsertSummary(prev, event.inningsSummary));
  }, []);

  const socket = useMatchSocket({
    matchId: match?.id ?? null,
    initialSince: initialSeq,
    enabled: Boolean(match) && isOnline,
    onBall: handleBallMessage,
    onLeaderboard: handleLeaderboardMessage,
    onChat: handleChatSocketMessage,
    onCommentary: handleCommentaryMessage,
    onInningsSummary: handleInningsSummaryMessage,
  });

  // Track browser online/offline transitions and recover missed deliveries on reconnect.
  useEffect(() => {
    const onOffline = () => {
      setIsOnline(false);
      setIsStaleOffline(true);
    };
    const onOnline = () => {
      setIsOnline(true);
      setIsStaleOffline(false);
      if (match?.id) {
        void fetchMatchBalls(match.id, socket.lastSeq)
          .then((res) => {
            if (res.balls.length > 0) {
              setBalls((prev) => mergeBalls(prev, res.balls));
            }
          })
          .catch(() => {
            // WebSocket replay will also recover missed deliveries.
          });
        void loadInitialMatch();
        socket.reconnect();
      }
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [match?.id, socket, loadInitialMatch]);

  const handleSimulated = useCallback((result: SimulateBallResponse) => {
    setMatch((prev) => {
      if (!prev || prev.id !== result.match.id) {
        return prev;
      }
      if (result.ball.sequence <= prev.lastSequence) {
        return prev;
      }
      const next: MatchSummary = {
        ...prev,
        ...result.match,
        scorecard: result.scorecard,
      };
      savePublicMatchCache(next);
      return next;
    });
    setLastUpdatedAt(new Date().toISOString());
    setBalls((prev) => mergeBalls(prev, [result.ball]));
  }, []);

  const handlePredictionSubmitted = useCallback(
    (prediction: PredictionItem, nextTarget: TargetOverInfo | null) => {
      setPredictions((prev) => upsertPrediction(prev, prediction));
      if (nextTarget) {
        setTargetOver(nextTarget);
      }
    },
    [],
  );

  const handleChatMessageSent = useCallback((message: ChatMessageItem) => {
    setChatMessages((prev) => mergeChatMessages(prev, [message]));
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
    setPredictions([]);
    if (activeView === 'admin') {
      setActiveView('live');
    }
  }, [logout, activeView]);

  const handleAuthExpired = useCallback(
    (message: string) => {
      expireSession(message);
      setPredictions([]);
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
    activeView === 'live' ||
    activeView === 'scorecard' ||
    activeView === 'feed' ||
    activeView === 'predictions' ||
    activeView === 'chat' ||
    activeView === 'ask';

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
          socketStatus={isOnline ? socket.status : 'disconnected'}
          reconnectAttempt={socket.reconnectAttempt}
          user={user}
          onLogout={handleLogout}
        />

        {match && showMatchContent && (
          <StickyScoreBar match={match} socketStatus={isOnline ? socket.status : 'disconnected'} />
        )}
      </div>

      <main id="main-content" className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {(isStaleOffline || !isOnline) && showMatchContent && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/12 px-4 py-2 text-xs text-amber-200"
          >
            <span>
              Offline / stale public scorecard
              {lastUpdatedAt ? ` · Last updated ${formatBallTime(lastUpdatedAt)}` : ''}. Private
              auth tokens, chat, and predictions are never cached offline.
            </span>
          </div>
        )}

        {isOnline && socket.status === 'reconnecting' && showMatchContent && (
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
                  <LiveMatchView
                    match={match}
                    inningsSummaries={inningsSummaries}
                    onNavigate={handleNavigate}
                  />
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

                {activeView === 'predictions' && (
                  <PredictionsView
                    match={match}
                    user={user}
                    token={token}
                    targetOver={targetOver}
                    predictions={predictions}
                    leaderboard={leaderboard}
                    loading={loadingPredictions}
                    error={predictionsError}
                    onRetry={() => void loadPredictionsAndLeaderboard(match.id, token)}
                    onSubmitted={handlePredictionSubmitted}
                    onAuthExpired={handleAuthExpired}
                    onNavigateSignIn={() => setActiveView('signin')}
                  />
                )}

                {activeView === 'chat' && (
                  <ChatPanel
                    match={match}
                    user={user}
                    token={token}
                    socketStatus={isOnline ? socket.status : 'disconnected'}
                    messages={chatMessages}
                    loading={loadingChat}
                    error={chatError}
                    onRetry={() => void loadChatHistory(match.id)}
                    onMessageSent={handleChatMessageSent}
                    onAuthExpired={handleAuthExpired}
                    onNavigateSignIn={() => setActiveView('signin')}
                  />
                )}

                {activeView === 'ask' && <AskMatchView match={match} />}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
