import { useState } from 'react';
import { ApiError, submitPrediction } from '../lib/api';
import type {
  LeaderboardEntry,
  MatchSummary,
  PredictionBucket,
  PredictionItem,
  PublicUser,
  TargetOverInfo,
} from '../types/cricket';

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5 runs', hint: 'Tight over / wicket' },
  { value: '6-10', label: '6–10 runs', hint: 'Steady scoring' },
  { value: '11+', label: '11+ runs', hint: 'Big over / boundaries' },
];

interface PredictionsViewProps {
  match: MatchSummary;
  user: PublicUser | null;
  token: string | null;
  targetOver: TargetOverInfo | null;
  predictions: PredictionItem[];
  leaderboard: LeaderboardEntry[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSubmitted: (prediction: PredictionItem, nextTarget: TargetOverInfo | null) => void;
  onAuthExpired: (message: string) => void;
  onNavigateSignIn: () => void;
}

function statusBadge(status: PredictionItem['status']): { label: string; className: string } {
  switch (status) {
    case 'correct':
      return {
        label: 'Exact (+10)',
        className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      };
    case 'adjacent':
      return {
        label: 'Adjacent (+3)',
        className: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
      };
    case 'incorrect':
      return {
        label: 'Missed (0)',
        className: 'border-slate-600 bg-slate-800 text-slate-300',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        className: 'border-red-500/35 bg-red-500/12 text-red-300',
      };
    default:
      return {
        label: 'Pending',
        className: 'border-[#2f4060] bg-[#162238] text-slate-200',
      };
  }
}

export function PredictionsView({
  match,
  user,
  token,
  targetOver,
  predictions,
  leaderboard,
  loading,
  error,
  onRetry,
  onSubmitted,
  onAuthExpired,
  onNavigateSignIn,
}: PredictionsViewProps) {
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  const existingForTarget = targetOver
    ? predictions.find(
        (item) =>
          item.cycleId === targetOver.cycleId &&
          item.innings === targetOver.innings &&
          item.over === targetOver.over,
      )
    : undefined;

  const isTargetOpen = Boolean(targetOver?.isOpen) && !existingForTarget;
  const activeBucket = existingForTarget?.bucket ?? selectedBucket;

  async function handleSubmit() {
    if (!user || !token || !targetOver || !selectedBucket || !isTargetOpen) {
      return;
    }

    setSubmitError(null);
    setConfirmation(null);
    setSubmitting(true);

    try {
      const response = await submitPrediction(match.id, token, {
        innings: targetOver.innings,
        over: targetOver.over,
        bucket: selectedBucket,
      });
      onSubmitted(response.prediction, response.targetOver);
      setConfirmation(
        `Prediction saved: ${response.prediction.bucket} runs for Innings ${response.prediction.innings}, Over ${response.prediction.over}.`,
      );
      setSelectedBucket(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthExpired('Your session expired. Please sign in to submit predictions.');
        return;
      }
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit prediction.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
      <div className="space-y-6">
        <section
          aria-labelledby="prediction-heading"
          className="rounded-lg border border-[#24324d] bg-[#111b2e] p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-emerald-400">
                Next-Over Prediction
              </p>
              <h2 id="prediction-heading" className="mt-1 text-lg font-semibold text-white">
                {targetOver
                  ? `Innings ${targetOver.innings} · Over ${targetOver.over}`
                  : 'Waiting for Next Cycle'}
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Exact bucket: <strong className="text-emerald-300">10 pts</strong> · Adjacent:{' '}
                <strong className="text-amber-300">3 pts</strong> · Extras included in over total.
              </p>
            </div>

            <span
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
                targetOver?.isOpen && !existingForTarget
                  ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                  : 'border-[#2f4060] bg-[#162238] text-slate-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  targetOver?.isOpen && !existingForTarget ? 'bg-emerald-400' : 'bg-slate-400'
                }`}
                aria-hidden="true"
              />
              {existingForTarget ? 'Submitted' : targetOver?.isOpen ? 'Open' : 'Locked'}
            </span>
          </div>

          {!user || !token ? (
            <div className="mt-5 rounded-md border border-[#24324d] bg-[#0b1220] p-4 text-sm text-slate-300">
              <p>Sign in with a fan or admin account to lock in next-over predictions.</p>
              <button
                type="button"
                onClick={onNavigateSignIn}
                className="mt-3 min-h-[40px] rounded-md bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                Sign in to predict
              </button>
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              <div
                role="group"
                aria-label="Run prediction buckets"
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
              >
                {BUCKETS.map((bucket) => {
                  const isSelected = activeBucket === bucket.value;
                  return (
                    <button
                      key={bucket.value}
                      type="button"
                      aria-pressed={isSelected}
                      disabled={!isTargetOpen || submitting}
                      onClick={() => {
                        setSelectedBucket(bucket.value);
                        setSubmitError(null);
                      }}
                      className={`min-h-[68px] rounded-md border px-3.5 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-65 ${
                        isSelected
                          ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                          : 'border-[#2f4060] bg-[#0b1220] text-slate-100 hover:border-emerald-500/50'
                      }`}
                    >
                      <span className="block tabular-nums text-sm font-semibold">
                        {bucket.label}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-slate-400">{bucket.hint}</span>
                    </button>
                  );
                })}
              </div>

              {existingForTarget && (
                <p
                  role="status"
                  className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
                >
                  You picked <strong className="font-mono">{existingForTarget.bucket}</strong> runs
                  for Innings {existingForTarget.innings}, Over {existingForTarget.over}. Points
                  settle automatically when the over completes.
                </p>
              )}

              {confirmation && !existingForTarget && (
                <p
                  role="status"
                  className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
                >
                  {confirmation}
                </p>
              )}

              {submitError && (
                <p
                  role="alert"
                  className="rounded-md border border-red-500/40 bg-red-500/12 px-3.5 py-2.5 text-xs text-red-200"
                >
                  {submitError}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!isTargetOpen || !selectedBucket || submitting}
                  onClick={() => void handleSubmit()}
                  className="min-h-[42px] rounded-md bg-emerald-500 px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting
                    ? 'Submitting…'
                    : existingForTarget
                      ? 'Prediction Locked In'
                      : 'Submit Prediction'}
                </button>
                <span className="text-xs text-slate-400">
                  Locks automatically on the first delivery of the over.
                </span>
              </div>
            </div>
          )}
        </section>

        <section
          aria-label="Your previous predictions"
          className="overflow-hidden rounded-lg border border-[#24324d] bg-[#111b2e]"
        >
          <div className="border-b border-[#24324d] px-4 py-3 sm:px-5">
            <h2 className="text-sm font-semibold text-slate-100">Your Predictions</h2>
          </div>

          {!user ? (
            <p className="px-5 py-8 text-center text-xs text-slate-400">
              Sign in to view your prediction history.
            </p>
          ) : loading && predictions.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-400">Loading predictions…</p>
          ) : predictions.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-400">
              No predictions submitted yet for this match.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[460px] text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#1e2c45] text-[11px] uppercase tracking-wider text-slate-400">
                    <th scope="col" className="px-4 py-2.5 font-medium sm:px-5">
                      Over
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Pick
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">
                      Actual
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium sm:px-5">
                      Pts
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e2c45]">
                  {predictions.map((prediction) => {
                    const badge = statusBadge(prediction.status);
                    return (
                      <tr key={prediction.id}>
                        <td className="tabular-nums px-4 py-2.5 font-mono text-slate-200 sm:px-5">
                          C{prediction.cycleNumber} · I{prediction.innings}.{prediction.over}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 font-mono font-medium text-white">
                          {prediction.bucket}
                        </td>
                        <td className="tabular-nums px-3 py-2.5 text-right text-slate-300">
                          {prediction.actualRuns !== null ? `${prediction.actualRuns}` : '—'}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="tabular-nums px-4 py-2.5 text-right font-semibold text-white sm:px-5">
                          {prediction.points}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section
        aria-label="Live leaderboard"
        className="overflow-hidden rounded-lg border border-[#24324d] bg-[#111b2e]"
      >
        <div className="flex items-center justify-between border-b border-[#24324d] px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Live Leaderboard</h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Ranked across all match cycles · server-scored
            </p>
          </div>
          {error && (
            <button
              type="button"
              onClick={onRetry}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              Retry
            </button>
          )}
        </div>

        {error && leaderboard.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-red-300">{error}</p>
        ) : loading && leaderboard.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-400">Loading leaderboard…</p>
        ) : leaderboard.length === 0 ? (
          <p className="px-5 py-10 text-center text-xs text-slate-400">
            No settled predictions yet. Rankings appear once an over completes.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1e2c45] text-[11px] uppercase tracking-wider text-slate-400">
                  <th scope="col" className="px-4 py-2.5 font-medium sm:px-5">
                    #
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Fan
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Hits
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium sm:px-5">
                    Pts
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1e2c45]">
                {leaderboard.map((entry) => {
                  const isCurrentUser = user?.id === entry.userId;
                  return (
                    <tr
                      key={entry.userId}
                      className={isCurrentUser ? 'bg-emerald-500/12 text-emerald-100' : ''}
                    >
                      <td className="tabular-nums px-4 py-2.5 font-mono text-xs text-slate-300 sm:px-5">
                        {entry.rank}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-100">
                        <span>{entry.name}</span>
                        {isCurrentUser && (
                          <span className="ml-2 text-[11px] font-medium text-emerald-300">
                            (You)
                          </span>
                        )}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-right text-xs text-slate-400">
                        {entry.correctCount}/{entry.settledCount}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right font-semibold text-white sm:px-5">
                        {entry.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
