import {
  ballToneClasses,
  formatBallTime,
  formatBallToken,
  formatOverBallLabel,
  getBallTone,
} from '../lib/format';
import type { AppView, InningsSummaryItem, MatchSummary } from '../types/cricket';

interface LiveMatchViewProps {
  match: MatchSummary;
  inningsSummaries?: InningsSummaryItem[];
  onNavigate: (view: AppView) => void;
}

export function LiveMatchView({ match, inningsSummaries = [], onNavigate }: LiveMatchViewProps) {
  const { scorecard } = match;
  const latestSummary = inningsSummaries[0] ?? null;
  const activeInnings = scorecard.inningsSummaries.find(
    (inn) => inn.innings === scorecard.currentInnings,
  );
  const batters = [scorecard.striker, scorecard.nonStriker].filter(
    (player): player is NonNullable<typeof player> => player !== null,
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[1.45fr_1fr]">
      <section
        aria-label="Latest commentary"
        className="rounded-lg border border-[#24324d] bg-[#111b2e]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#24324d] px-4 py-3 sm:px-5">
          <h2 className="text-sm font-semibold text-slate-100">Ball-by-Ball Commentary</h2>
          <button
            type="button"
            onClick={() => onNavigate('feed')}
            className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
          >
            View full feed
          </button>
        </div>

        {scorecard.recentDeliveries.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm text-slate-300">No deliveries recorded in this cycle yet.</p>
            <p className="mt-1 text-xs text-slate-400">
              Live updates appear automatically as soon as the next ball is bowled.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#1e2c45]">
            {scorecard.recentDeliveries.slice(0, 8).map((ball, index) => {
              const tone = getBallTone(ball);
              return (
                <li
                  key={ball.id}
                  className={`flex items-start gap-3 px-4 py-3.5 sm:px-5 ${index === 0 ? 'kb-ball-enter bg-[#142036]' : ''}`}
                >
                  <div className="flex w-14 shrink-0 flex-col items-center gap-1 pt-0.5">
                    <span className="tabular-nums font-mono text-xs font-medium text-slate-400">
                      {formatOverBallLabel(ball)}
                    </span>
                    <span
                      className={`inline-flex h-6 min-w-[26px] items-center justify-center rounded border px-1 font-mono text-[11px] tabular-nums ${ballToneClasses(tone)}`}
                    >
                      {formatBallToken(ball)}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-snug text-slate-100">{ball.commentary}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-400">
                      <span>{ball.batterName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ball.bowlerName}</span>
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

      <div className="flex flex-col gap-6">
        {latestSummary && (
          <section
            aria-label="Innings summary recap"
            className="rounded-lg border border-[#24324d] bg-[#111b2e] px-4 py-4 sm:px-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">
                Innings {latestSummary.innings} Summary · Cycle #{latestSummary.cycleNumber}
              </h2>
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
                  latestSummary.source === 'ai'
                    ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                    : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                }`}
              >
                {latestSummary.source === 'ai' ? 'AI' : 'Fallback'}
              </span>
            </div>
            <p className="mt-2 text-sm leading-snug text-slate-200">{latestSummary.summary}</p>
            <ul className="mt-3 space-y-1.5 border-t border-[#1e2c45] pt-3 text-xs text-slate-300">
              {latestSummary.highlights.map((highlight, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                  <span>{highlight}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section
          aria-label="Current players at the crease"
          className="rounded-lg border border-[#24324d] bg-[#111b2e]"
        >
          <div className="flex items-center justify-between gap-3 border-b border-[#24324d] px-4 py-3 sm:px-5">
            <h2 className="text-sm font-semibold text-slate-100">At the Crease</h2>
            <button
              type="button"
              onClick={() => onNavigate('scorecard')}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              Full scorecard
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1e2c45] text-[11px] uppercase tracking-wider text-slate-400">
                  <th scope="col" className="px-4 py-2 font-medium sm:px-5">
                    Batter
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    R
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    B
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium sm:px-5">
                    SR
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1e2c45]">
                {batters.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-4 text-xs text-slate-400">
                      {scorecard.isMatchComplete ? 'Innings completed.' : 'Waiting for batters.'}
                    </td>
                  </tr>
                ) : (
                  batters.map((batter) => (
                    <tr key={batter.playerId}>
                      <td className="px-4 py-2.5 font-medium text-slate-100 sm:px-5">
                        {batter.shortName}
                        {batter.isOnStrike && (
                          <span className="ml-1 text-emerald-400" title="On strike">
                            *
                          </span>
                        )}
                      </td>
                      <td className="tabular-nums px-2 py-2.5 text-right font-semibold text-white">
                        {batter.runs}
                      </td>
                      <td className="tabular-nums px-2 py-2.5 text-right text-slate-300">
                        {batter.balls}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right text-slate-300 sm:px-5">
                        {batter.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="border-t border-[#24324d] bg-[#0d1626] px-4 py-3 sm:px-5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Current Bowler
            </p>
            {scorecard.currentBowler ? (
              <div className="mt-1.5 flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium text-slate-100">
                  {scorecard.currentBowler.shortName}
                </span>
                <span className="tabular-nums text-sm text-slate-300">
                  <strong className="font-semibold text-white">
                    {scorecard.currentBowler.wickets}-{scorecard.currentBowler.runsConceded}
                  </strong>{' '}
                  <span className="text-xs text-slate-400">
                    ({scorecard.currentBowler.overs} ov · Econ{' '}
                    {scorecard.currentBowler.economy.toFixed(2)})
                  </span>
                </span>
              </div>
            ) : (
              <p className="mt-1 text-xs text-slate-400">No active bowler.</p>
            )}
          </div>
        </section>

        <section
          aria-label="Innings summary"
          className="rounded-lg border border-[#24324d] bg-[#111b2e] px-4 py-4 sm:px-5"
        >
          <h2 className="text-sm font-semibold text-slate-100">Match Information</h2>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between gap-3">
              <dt className="text-slate-400">Match ID</dt>
              <dd className="font-mono text-slate-200">{match.id}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-400">Status</dt>
              <dd className="font-medium text-slate-200">{match.status}</dd>
            </div>
            {activeInnings && (
              <div className="flex justify-between gap-3">
                <dt className="text-slate-400">Extras (current innings)</dt>
                <dd className="tabular-nums text-slate-200">
                  {activeInnings.extras.total} (wd {activeInnings.extras.wides}, nb{' '}
                  {activeInnings.extras.noBalls})
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <dt className="text-slate-400">Legal balls</dt>
              <dd className="tabular-nums text-slate-200">{scorecard.legalBalls}</dd>
            </div>
          </dl>

          <div className="mt-4 border-t border-[#1e2c45] pt-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Match Tools
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('predictions')}
                  className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
                >
                  Predictions
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('chat')}
                  className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
                >
                  Live Chat
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('ask')}
                  className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
                >
                  Ask AI
                </button>
              </div>
            </div>
            <p className="mt-1.5 text-xs text-slate-300">
              Predict next-over runs, join the AI-moderated chat, or query verified match stats.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
