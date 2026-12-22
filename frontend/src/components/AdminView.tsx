import { useState } from 'react';
import type { MatchSocketStatus } from '../hooks/useMatchSocket';
import { ApiError, simulateNextBall } from '../lib/api';
import { ballToneClasses, formatBallToken, formatOverBallLabel, getBallTone } from '../lib/format';
import type { MatchSummary, PublicUser, SimulateBallResponse } from '../types/cricket';
import { ConnectionIndicator } from './ConnectionIndicator';

interface AdminViewProps {
  match: MatchSummary | null;
  user: PublicUser | null;
  token: string | null;
  socketStatus: MatchSocketStatus;
  onSimulated: (result: SimulateBallResponse) => void;
  onAuthExpired: (message: string) => void;
  onNavigateSignIn: () => void;
}

interface TriggerLogEntry {
  seq: number;
  label: string;
  commentary: string;
  cycleNumber: number;
  cycleStarted: boolean;
}

export function AdminView({
  match,
  user,
  token,
  socketStatus,
  onSimulated,
  onAuthExpired,
  onNavigateSignIn,
}: AdminViewProps) {
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<TriggerLogEntry[]>([]);

  if (!user || !token) {
    return (
      <section className="mx-auto max-w-lg rounded-lg border border-[#24324d] bg-[#111b2e] p-6 text-center sm:p-8">
        <h1 className="text-lg font-semibold text-white">Admin Sign-In Required</h1>
        <p className="mt-2 text-sm text-slate-400">
          Manual delivery simulation is restricted to authenticated admin accounts.
        </p>
        <button
          type="button"
          onClick={onNavigateSignIn}
          className="mt-5 min-h-[42px] rounded-md bg-emerald-500 px-5 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
        >
          Sign in
        </button>
      </section>
    );
  }

  if (user.role !== 'admin') {
    return (
      <section className="mx-auto max-w-lg rounded-lg border border-red-500/35 bg-[#111b2e] p-6 text-center sm:p-8">
        <h1 className="text-lg font-semibold text-white">Admin Access Only</h1>
        <p className="mt-2 text-sm text-slate-300">
          You are signed in as <strong className="text-white">{user.email}</strong> with the{' '}
          <span className="font-mono text-xs uppercase text-slate-200">{user.role}</span> role. Only
          admin accounts can trigger match simulations.
        </p>
      </section>
    );
  }

  async function handleSimulate() {
    if (!match || !token) return;
    setError(null);
    setSimulating(true);
    try {
      const result = await simulateNextBall(match.id, token);
      onSimulated(result);
      setHistory((prev) => [
        {
          seq: result.ball.sequence,
          label: formatBallToken(result.ball),
          commentary: result.ball.commentary,
          cycleNumber: result.match.currentCycleNumber,
          cycleStarted: result.cycleStarted,
        },
        ...prev.slice(0, 14),
      ]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthExpired('Your session expired while triggering simulation. Please sign in again.');
        return;
      }
      setError(err instanceof Error ? err.message : 'Simulation request failed.');
    } finally {
      setSimulating(false);
    }
  }

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="admin-heading"
        className="rounded-lg border border-[#24324d] bg-[#111b2e] p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-emerald-400">
              Admin Controls
            </p>
            <h1 id="admin-heading" className="mt-1 text-xl font-semibold text-white">
              Match Simulation Panel
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Trigger a server-validated delivery via{' '}
              <code className="font-mono text-xs text-slate-300">
                POST /api/matches/{match?.id ?? 'demo'}/simulate
              </code>
              .
            </p>
          </div>
          <ConnectionIndicator status={socketStatus} />
        </div>

        {match ? (
          <>
            <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-md border border-[#24324d] bg-[#0b1220] px-3 py-2.5">
                <dt className="text-[11px] uppercase tracking-wider text-slate-400">Match ID</dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold text-white">{match.id}</dd>
              </div>
              <div className="rounded-md border border-[#24324d] bg-[#0b1220] px-3 py-2.5">
                <dt className="text-[11px] uppercase tracking-wider text-slate-400">Cycle</dt>
                <dd className="tabular-nums mt-0.5 text-sm font-semibold text-white">
                  #{match.currentCycleNumber}
                </dd>
              </div>
              <div className="rounded-md border border-[#24324d] bg-[#0b1220] px-3 py-2.5">
                <dt className="text-[11px] uppercase tracking-wider text-slate-400">Last Seq</dt>
                <dd className="tabular-nums mt-0.5 font-mono text-sm font-semibold text-white">
                  #{match.lastSequence}
                </dd>
              </div>
              <div className="rounded-md border border-[#24324d] bg-[#0b1220] px-3 py-2.5">
                <dt className="text-[11px] uppercase tracking-wider text-slate-400">Score</dt>
                <dd className="tabular-nums mt-0.5 text-sm font-semibold text-emerald-300">
                  {match.scorecard.battingTeamShort} {match.scorecard.runs}/
                  {match.scorecard.wickets} ({match.scorecard.overs})
                </dd>
              </div>
            </dl>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-md border border-red-500/40 bg-red-500/12 px-3.5 py-2.5 text-xs text-red-200"
              >
                {error}
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleSimulate}
                disabled={simulating}
                className="min-h-[44px] rounded-md bg-emerald-500 px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {simulating ? 'Simulating…' : 'Simulate Next Delivery'}
              </button>
              <span className="text-xs text-slate-400">
                Committed deliveries broadcast immediately to all subscribed WebSocket clients.
              </span>
            </div>
          </>
        ) : (
          <p className="mt-4 text-sm text-slate-400">No active match loaded.</p>
        )}
      </section>

      <section
        aria-label="Recent admin-triggered deliveries"
        className="rounded-lg border border-[#24324d] bg-[#111b2e]"
      >
        <div className="border-b border-[#24324d] px-4 py-3 sm:px-5">
          <h2 className="text-sm font-semibold text-slate-100">Session Action Log</h2>
        </div>

        {history.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-400">
            No manual deliveries triggered in this browser session yet.
          </p>
        ) : (
          <ul className="divide-y divide-[#1e2c45]">
            {history.map((entry) => (
              <li
                key={entry.seq}
                className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0">
                  <p className="text-sm text-slate-100">{entry.commentary}</p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Seq #{entry.seq} · Cycle #{entry.cycleNumber}
                    {entry.cycleStarted ? ' (new cycle started)' : ''}
                  </p>
                </div>
                <span className="shrink-0 rounded border border-[#2f4060] bg-[#162238] px-2 py-0.5 font-mono text-xs font-medium text-slate-200">
                  {entry.label}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {match && match.scorecard.recentDeliveries.length > 0 && (
        <section
          aria-label="Latest persisted deliveries"
          className="rounded-lg border border-[#24324d] bg-[#111b2e]"
        >
          <div className="border-b border-[#24324d] px-4 py-3 sm:px-5">
            <h2 className="text-sm font-semibold text-slate-100">Latest Deliveries (Live Feed)</h2>
          </div>
          <ul className="divide-y divide-[#1e2c45]">
            {match.scorecard.recentDeliveries.slice(0, 5).map((ball) => (
              <li key={ball.id} className="flex items-center gap-3 px-4 py-2.5 text-xs sm:px-5">
                <span className="tabular-nums font-mono text-slate-400">
                  {formatOverBallLabel(ball)}
                </span>
                <span
                  className={`inline-flex h-6 min-w-[26px] items-center justify-center rounded border px-1 font-mono text-[11px] ${ballToneClasses(getBallTone(ball))}`}
                >
                  {formatBallToken(ball)}
                </span>
                <span className="truncate text-slate-200">{ball.commentary}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
