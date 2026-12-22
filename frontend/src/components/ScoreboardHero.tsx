import { ballToneClasses, formatBallToken, formatRate, getBallTone } from '../lib/format';
import type { MatchSummary } from '../types/cricket';

interface ScoreboardHeroProps {
  match: MatchSummary;
}

export function ScoreboardHero({ match }: ScoreboardHeroProps) {
  const { scorecard } = match;
  const innings1 = scorecard.inningsSummaries.find((inn) => inn.innings === 1);
  const isChasing = scorecard.currentInnings === 2 && scorecard.target !== null;
  const latestBall = scorecard.recentDeliveries[0];

  const liveAnnouncement = latestBall
    ? `${scorecard.battingTeam} ${scorecard.runs} for ${scorecard.wickets} after ${scorecard.overs} overs. Latest: ${latestBall.commentary}`
    : `${scorecard.battingTeam} ${scorecard.runs} for ${scorecard.wickets} after ${scorecard.overs} overs.`;

  return (
    <section
      aria-label="Live match scoreboard"
      className="rounded-lg border border-[#24324d] bg-[#111b2e]"
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24324d] px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-400">
            {match.format} · {match.oversPerInnings} Overs · Cycle #{scorecard.cycleNumber}
          </p>
          <h1 className="mt-0.5 truncate text-base font-semibold text-slate-100 sm:text-lg">
            {match.teamA} vs {match.teamB}
          </h1>
        </div>
        <p className="text-xs text-slate-400">{match.venue}</p>
      </div>

      {scorecard.result && (
        <div
          role="status"
          className="border-b border-emerald-500/35 bg-emerald-500/12 px-4 py-2.5 text-sm font-semibold text-emerald-300 sm:px-6"
        >
          Match Complete — {scorecard.result.resultSummary}
        </div>
      )}

      <div className="grid gap-6 px-4 py-5 sm:px-6 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-sm font-semibold uppercase tracking-wide text-slate-300">
              {scorecard.battingTeam}
            </span>
            <span className="text-xs text-slate-400">
              Innings {scorecard.currentInnings} · vs {scorecard.bowlingTeamShort}
            </span>
          </div>

          <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span
              data-testid="live-score"
              className="tabular-nums text-4xl font-bold tracking-tight text-white sm:text-5xl"
            >
              {scorecard.runs}/{scorecard.wickets}
            </span>
            <span className="tabular-nums text-lg font-medium text-slate-300">
              {scorecard.overs}
              <span className="text-sm text-slate-400"> / {match.oversPerInnings}.0 ov</span>
            </span>
          </div>

          {isChasing && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-300">
              {innings1 && (
                <span>
                  {innings1.battingTeamShort}:{' '}
                  <strong className="tabular-nums font-semibold text-slate-100">
                    {innings1.runs}/{innings1.wickets}
                  </strong>{' '}
                  <span className="tabular-nums text-slate-400">({innings1.overs})</span>
                </span>
              )}
              {!scorecard.isMatchComplete && scorecard.runsRemaining !== null && (
                <span className="text-emerald-300">
                  Need{' '}
                  <strong className="tabular-nums font-semibold">{scorecard.runsRemaining}</strong>{' '}
                  off{' '}
                  <strong className="tabular-nums font-semibold">{scorecard.ballsRemaining}</strong>{' '}
                  balls
                </span>
              )}
            </div>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:min-w-[340px]">
          <div className="rounded-md border border-[#24324d] bg-[#0b1220] px-3 py-2">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">CRR</dt>
            <dd className="tabular-nums mt-0.5 text-base font-semibold text-slate-100">
              {formatRate(scorecard.currentRunRate)}
            </dd>
          </div>
          <div className="rounded-md border border-[#24324d] bg-[#0b1220] px-3 py-2">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">RRR</dt>
            <dd className="tabular-nums mt-0.5 text-base font-semibold text-slate-100">
              {formatRate(scorecard.requiredRunRate)}
            </dd>
          </div>
          <div className="rounded-md border border-[#24324d] bg-[#0b1220] px-3 py-2">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Target
            </dt>
            <dd className="tabular-nums mt-0.5 text-base font-semibold text-slate-100">
              {scorecard.target ?? '—'}
            </dd>
          </div>
          <div className="rounded-md border border-[#24324d] bg-[#0b1220] px-3 py-2">
            <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Seq</dt>
            <dd className="tabular-nums mt-0.5 font-mono text-base font-semibold text-slate-200">
              #{match.lastSequence}
            </dd>
          </div>
        </dl>
      </div>

      <div className="border-t border-[#24324d] bg-[#0d1626] px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-medium uppercase tracking-wider text-slate-400">
            Recent
          </span>
          {scorecard.recentDeliveries.length === 0 ? (
            <span className="text-xs text-slate-400">Waiting for first delivery…</span>
          ) : (
            <ol aria-label="Recent deliveries" className="flex flex-wrap items-center gap-1.5">
              {[...scorecard.recentDeliveries]
                .slice(0, 12)
                .reverse()
                .map((ball) => {
                  const tone = getBallTone(ball);
                  return (
                    <li
                      key={ball.id}
                      title={`Seq #${ball.sequence}: ${ball.commentary}`}
                      className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded border px-1.5 font-mono text-xs tabular-nums ${ballToneClasses(tone)}`}
                    >
                      {formatBallToken(ball)}
                    </li>
                  );
                })}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
