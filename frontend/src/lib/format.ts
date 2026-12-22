import type { SerializedBall } from '../types/cricket';

export function formatBallToken(ball: SerializedBall): string {
  if (ball.isWicket) {
    return 'W';
  }
  if (ball.extraType === 'WIDE') {
    return ball.extraRuns > 1 ? `${ball.extraRuns}Wd` : 'Wd';
  }
  if (ball.extraType === 'NO_BALL') {
    return ball.runsOffBat > 0 ? `${ball.runsOffBat}Nb` : 'Nb';
  }
  return String(ball.runsOffBat);
}

export function formatOverBallLabel(ball: SerializedBall): string {
  const completedOvers = Math.max(0, ball.overNumber - 1);
  return `${completedOvers}.${ball.ballInOver}`;
}

export function formatRate(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  return value.toFixed(2);
}

export type BallTone = 'neutral' | 'four' | 'six' | 'wicket' | 'extra';

export function getBallTone(ball: SerializedBall): BallTone {
  if (ball.isWicket) return 'wicket';
  if (ball.extraType === 'WIDE' || ball.extraType === 'NO_BALL') return 'extra';
  if (ball.runsOffBat === 6) return 'six';
  if (ball.runsOffBat === 4) return 'four';
  return 'neutral';
}

export function ballToneClasses(tone: BallTone): string {
  switch (tone) {
    case 'wicket':
      return 'border-red-500/50 bg-red-500/18 text-red-300';
    case 'six':
      return 'border-emerald-400 bg-emerald-500 text-slate-950 font-semibold';
    case 'four':
      return 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 font-semibold';
    case 'extra':
      return 'border-amber-400/50 bg-amber-500/15 text-amber-300';
    default:
      return 'border-[#2f4060] bg-[#162238] text-slate-200';
  }
}

export function formatBallTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
