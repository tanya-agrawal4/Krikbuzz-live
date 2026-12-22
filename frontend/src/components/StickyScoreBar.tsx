import type { MatchSocketStatus } from '../hooks/useMatchSocket';
import type { MatchSummary } from '../types/cricket';
import { formatRate } from '../lib/format';

interface StickyScoreBarProps {
  match: MatchSummary;
  socketStatus: MatchSocketStatus;
}

export function StickyScoreBar({ match, socketStatus }: StickyScoreBarProps) {
  const { scorecard } = match;
  const dotClass =
    socketStatus === 'connected'
      ? 'bg-emerald-400 kb-pulse'
      : socketStatus === 'reconnecting' || socketStatus === 'connecting'
        ? 'bg-amber-400'
        : 'bg-slate-500';

  return (
    <div className="flex items-center justify-between gap-2 border-b border-[#24324d] bg-[#111b2e] px-4 py-2 md:hidden">
      <div className="flex min-w-0 items-center gap-2">
        <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
        <span className="truncate text-xs font-semibold text-slate-100">
          {scorecard.battingTeamShort}{' '}
          <span className="tabular-nums text-emerald-300">
            {scorecard.runs}/{scorecard.wickets}
          </span>
        </span>
        <span className="tabular-nums text-xs text-slate-400">({scorecard.overs})</span>
      </div>
      <div className="shrink-0 tabular-nums text-xs text-slate-300">
        {scorecard.target !== null && scorecard.requiredRunRate !== null
          ? `RRR ${formatRate(scorecard.requiredRunRate)}`
          : `CRR ${formatRate(scorecard.currentRunRate)}`}
      </div>
    </div>
  );
}
