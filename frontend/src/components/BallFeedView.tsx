import { useMemo, useState } from 'react';
import {
  ballToneClasses,
  formatBallTime,
  formatBallToken,
  formatOverBallLabel,
  getBallTone,
} from '../lib/format';
import type { SerializedBall } from '../types/cricket';

type BallFilter = 'all' | 'wickets' | 'boundaries' | 'extras';

interface BallFeedViewProps {
  balls: SerializedBall[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

const FILTERS: Array<{ id: BallFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'wickets', label: 'Wickets' },
  { id: 'boundaries', label: 'Boundaries' },
  { id: 'extras', label: 'Extras' },
];

function matchesFilter(ball: SerializedBall, filter: BallFilter): boolean {
  switch (filter) {
    case 'wickets':
      return ball.isWicket;
    case 'boundaries':
      return ball.runsOffBat === 4 || ball.runsOffBat === 6;
    case 'extras':
      return ball.extraType === 'WIDE' || ball.extraType === 'NO_BALL';
    default:
      return true;
  }
}

export function BallFeedView({ balls, loading, error, onRetry }: BallFeedViewProps) {
  const [filter, setFilter] = useState<BallFilter>('all');

  const orderedFiltered = useMemo(() => {
    return [...balls]
      .filter((ball) => matchesFilter(ball, filter))
      .sort((a, b) => b.sequence - a.sequence);
  }, [balls, filter]);

  return (
    <section
      aria-label="Full ball-by-ball commentary feed"
      className="overflow-hidden rounded-lg border border-[#24324d] bg-[#111b2e]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#24324d] px-4 py-3 sm:px-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Ball-by-Ball Feed</h2>
          <p className="mt-0.5 tabular-nums text-xs text-slate-400">
            Showing {orderedFiltered.length} of {balls.length} recorded deliveries
          </p>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filter deliveries"
        >
          {FILTERS.map((item) => {
            const isActive = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => setFilter(item.id)}
                className={`min-h-[34px] rounded-md border px-2.5 text-xs font-medium transition-colors ${
                  isActive
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                    : 'border-[#24324d] bg-[#0b1220] text-slate-300 hover:border-[#324466] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading && balls.length === 0 ? (
        <div className="px-5 py-12 text-center text-sm text-slate-300">
          Loading delivery history…
        </div>
      ) : error ? (
        <div className="px-5 py-10 text-center">
          <p className="text-sm text-red-300">Unable to load ball history: {error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 min-h-[36px] rounded-md border border-[#2f4060] bg-[#162238] px-3 py-1.5 text-xs font-medium text-slate-100 hover:border-[#3d537c]"
          >
            Retry
          </button>
        </div>
      ) : orderedFiltered.length === 0 ? (
        <div className="px-5 py-12 text-center text-sm text-slate-400">
          {balls.length === 0
            ? 'No deliveries recorded yet.'
            : `No ${filter} deliveries found in the recorded history.`}
        </div>
      ) : (
        <ul className="divide-y divide-[#1e2c45]">
          {orderedFiltered.map((ball, index) => {
            const tone = getBallTone(ball);
            return (
              <li
                key={ball.id}
                className={`flex items-start gap-3 px-4 py-3.5 sm:px-5 ${index === 0 ? 'bg-[#142036]' : ''}`}
              >
                <div className="flex w-16 shrink-0 flex-col items-center gap-1 pt-0.5">
                  <span className="tabular-nums font-mono text-xs text-slate-400">
                    I{ball.innings} · {formatOverBallLabel(ball)}
                  </span>
                  <span
                    className={`inline-flex h-6 min-w-[28px] items-center justify-center rounded border px-1.5 font-mono text-[11px] tabular-nums ${ballToneClasses(tone)}`}
                  >
                    {formatBallToken(ball)}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug text-slate-100">{ball.commentary}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                    <span className="tabular-nums font-mono text-slate-500">#{ball.sequence}</span>
                    {ball.commentarySource === 'ai' && (
                      <span className="rounded border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-300">
                        AI
                      </span>
                    )}
                    {ball.commentarySource === 'fallback' && (
                      <span className="rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-300">
                        Fallback
                      </span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      {ball.batterName} vs {ball.bowlerName}
                    </span>
                    {ball.createdAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatBallTime(ball.createdAt)}</span>
                      </>
                    )}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
