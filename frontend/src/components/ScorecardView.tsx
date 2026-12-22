import { useEffect, useState } from 'react';
import { formatRate } from '../lib/format';
import type { MatchSummary } from '../types/cricket';

interface ScorecardViewProps {
  match: MatchSummary;
}

export function ScorecardView({ match }: ScorecardViewProps) {
  const { scorecard } = match;
  const availableInnings = scorecard.inningsSummaries;
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(scorecard.currentInnings);

  useEffect(() => {
    if (!availableInnings.some((inn) => inn.innings === selectedInnings)) {
      setSelectedInnings(scorecard.currentInnings);
    }
  }, [availableInnings, selectedInnings, scorecard.currentInnings]);

  const active =
    availableInnings.find((inn) => inn.innings === selectedInnings) ?? availableInnings[0];

  if (!active) {
    return (
      <section className="rounded-lg border border-[#24324d] bg-[#111b2e] px-5 py-10 text-center">
        <p className="text-sm text-slate-300">Scorecard data is not available yet.</p>
      </section>
    );
  }

  const battersWhoPlayed = active.battingScorecard.filter(
    (batter) => batter.balls > 0 || batter.isOut || batter.isAtCrease,
  );
  const yetToBat = active.battingScorecard.filter(
    (batter) => batter.balls === 0 && !batter.isOut && !batter.isAtCrease,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Select innings"
          className="inline-flex rounded-md border border-[#24324d] bg-[#111b2e] p-1"
        >
          {availableInnings.map((inn) => {
            const isActive = inn.innings === active.innings;
            return (
              <button
                key={inn.innings}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSelectedInnings(inn.innings)}
                className={`min-h-[36px] rounded px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                  isActive
                    ? 'bg-emerald-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {inn.battingTeamShort}{' '}
                <span className="tabular-nums">
                  {inn.runs}/{inn.wickets}
                </span>
              </button>
            );
          })}
        </div>

        <p className="tabular-nums text-xs text-slate-400 sm:text-sm">
          {active.battingTeam} · {active.overs} ov · CRR {formatRate(active.currentRunRate)}
        </p>
      </div>

      <section
        aria-label={`${active.battingTeam} batting scorecard`}
        className="overflow-hidden rounded-lg border border-[#24324d] bg-[#111b2e]"
      >
        <div className="flex items-center justify-between border-b border-[#24324d] px-4 py-3 sm:px-5">
          <h2 className="text-sm font-semibold text-slate-100">{active.battingTeam} Batting</h2>
          <span className="tabular-nums text-xs font-medium text-slate-300">
            {active.runs}/{active.wickets} ({active.overs})
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#1e2c45] text-[11px] uppercase tracking-wider text-slate-400">
                <th scope="col" className="px-4 py-2.5 font-medium sm:px-5">
                  Batter
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  R
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  B
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  4s
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  6s
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium sm:px-5">
                  SR
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e2c45]">
              {battersWhoPlayed.map((batter) => (
                <tr key={batter.playerId} className={batter.isAtCrease ? 'bg-[#142036]' : ''}>
                  <td className="px-4 py-2.5 sm:px-5">
                    <div className="font-medium text-slate-100">
                      {batter.name}
                      {batter.isOnStrike && (
                        <span className="ml-1 text-emerald-400" title="On strike">
                          *
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-xs ${batter.isOut ? 'text-red-300/90' : 'text-slate-400'}`}
                    >
                      {batter.isOut
                        ? (batter.dismissal ?? 'out')
                        : batter.isAtCrease
                          ? 'not out'
                          : ''}
                    </div>
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right font-semibold text-white">
                    {batter.runs}
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right text-slate-300">
                    {batter.balls}
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right text-slate-300">
                    {batter.fours}
                  </td>
                  <td className="tabular-nums px-3 py-2.5 text-right text-slate-300">
                    {batter.sixes}
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-slate-300 sm:px-5">
                    {batter.strikeRate.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-[#24324d] bg-[#0d1626] text-xs">
              <tr>
                <td colSpan={6} className="px-4 py-2.5 text-slate-300 sm:px-5">
                  Extras: <strong className="tabular-nums text-white">{active.extras.total}</strong>{' '}
                  (wd {active.extras.wides}, nb {active.extras.noBalls})
                  <span className="mx-3 text-[#2f4060]">|</span>
                  Total:{' '}
                  <strong className="tabular-nums text-white">
                    {active.runs}/{active.wickets}
                  </strong>{' '}
                  in <span className="tabular-nums">{active.overs}</span> overs
                </td>
              </tr>
              {yetToBat.length > 0 && (
                <tr className="border-t border-[#1e2c45]">
                  <td colSpan={6} className="px-4 py-2.5 text-slate-400 sm:px-5">
                    Yet to bat:{' '}
                    <span className="text-slate-300">
                      {yetToBat.map((player) => player.shortName).join(', ')}
                    </span>
                  </td>
                </tr>
              )}
            </tfoot>
          </table>
        </div>
      </section>

      <section
        aria-label={`${active.bowlingTeam} bowling scorecard`}
        className="overflow-hidden rounded-lg border border-[#24324d] bg-[#111b2e]"
      >
        <div className="border-b border-[#24324d] px-4 py-3 sm:px-5">
          <h2 className="text-sm font-semibold text-slate-100">{active.bowlingTeam} Bowling</h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#1e2c45] text-[11px] uppercase tracking-wider text-slate-400">
                <th scope="col" className="px-4 py-2.5 font-medium sm:px-5">
                  Bowler
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  O
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  R
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  W
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Wd
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  Nb
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium sm:px-5">
                  Econ
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e2c45]">
              {active.bowlingScorecard.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-6 text-center text-xs text-slate-400">
                    No deliveries bowled yet in this innings.
                  </td>
                </tr>
              ) : (
                active.bowlingScorecard.map((bowler) => (
                  <tr key={bowler.playerId}>
                    <td className="px-4 py-2.5 font-medium text-slate-100 sm:px-5">
                      {bowler.name}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-slate-300">
                      {bowler.overs}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-slate-200">
                      {bowler.runsConceded}
                    </td>
                    <td
                      className={`tabular-nums px-3 py-2.5 text-right font-semibold ${bowler.wickets > 0 ? 'text-red-300' : 'text-slate-200'}`}
                    >
                      {bowler.wickets}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-slate-400">
                      {bowler.wides}
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right text-slate-400">
                      {bowler.noBalls}
                    </td>
                    <td className="tabular-nums px-4 py-2.5 text-right text-slate-300 sm:px-5">
                      {bowler.economy.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
