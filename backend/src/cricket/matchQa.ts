import type { BallRecord, BatterStats, BowlerStats, MatchInfo, MatchScorecard } from './types.js';

export type MatchQuestionIntent =
  | 'top_scorer'
  | 'current_run_rate'
  | 'balls_remaining'
  | 'most_wickets'
  | 'runs_required'
  | 'boundaries'
  | 'score_status'
  | 'unsupported';

export interface VerifiedMatchFacts {
  matchTitle: string;
  cycleNumber: number;
  currentInnings: 1 | 2;
  battingTeam: string;
  score: string;
  runs: number;
  wickets: number;
  overs: string;
  currentRunRate: number;
  requiredRunRate: number | null;
  target: number | null;
  runsRemaining: number | null;
  ballsRemaining: number;
  fours: number;
  sixes: number;
  totalBoundaries: number;
  topScorer: { names: string[]; runs: number; balls: number } | null;
  topWicketTaker: { names: string[]; wickets: number; runsConceded: number } | null;
  isMatchComplete: boolean;
  resultSummary: string | null;
  allowedNumbers: Set<string>;
}

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/i,
  /system\s+prompt/i,
  /reveal\s+(the\s+)?(secret|password|token|api[_\s]?key|env)/i,
  /\b(select|drop|delete|insert|update)\s+.+\s+from\b/i,
  /password|jwt[_\s]?secret|api[_\s]?key|database[_\s]?url|access\s+token/i,
  /act\s+as\s+/i,
  /developer\s+mode/i,
];

export const UNSUPPORTED_QUESTION_REFUSAL =
  'I cannot answer that question from the available simulated match data. Try asking about the top scorer, current run rate, balls remaining, most wickets, runs required to win, or boundaries scored.';

export function isPromptInjectionAttempt(question: string): boolean {
  return PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(question));
}

export function classifyQuestionIntent(question: string): MatchQuestionIntent {
  if (isPromptInjectionAttempt(question)) {
    return 'unsupported';
  }

  const q = question.toLowerCase();

  if (/(top\s+scorer|highest\s+scorer|most\s+runs|leading\s+run)/.test(q)) {
    return 'top_scorer';
  }
  if (/(current\s+run\s+rate|\bcrr\b|run\s+rate)/.test(q)) {
    return 'current_run_rate';
  }
  if (/(balls?\s+remaining|balls?\s+left|how\s+many\s+balls)/.test(q)) {
    return 'balls_remaining';
  }
  if (/(most\s+wickets|top\s+wicket|leading\s+wicket|best\s+bowler)/.test(q)) {
    return 'most_wickets';
  }
  if (
    /(runs?\s+required|runs?\s+needed|need\s+to\s+win|target|chase|how\s+many\s+runs.*win)/.test(q)
  ) {
    return 'runs_required';
  }
  if (/(boundar|fours?|sixes?|4s|6s)/.test(q)) {
    return 'boundaries';
  }
  if (
    /(current\s+score|what\s+is\s+the\s+score|match\s+score|who\s+is\s+winning|who\s+won|result)/.test(
      q,
    )
  ) {
    return 'score_status';
  }

  return 'unsupported';
}

export function buildVerifiedMatchFacts(
  match: MatchInfo,
  scorecard: MatchScorecard,
  cycleBalls: BallRecord[],
): VerifiedMatchFacts {
  let fours = 0;
  let sixes = 0;
  for (const ball of cycleBalls) {
    if (ball.runsOffBat === 4) fours += 1;
    if (ball.runsOffBat === 6) sixes += 1;
  }

  const allBatters: BatterStats[] = scorecard.inningsSummaries.flatMap(
    (inn) => inn.battingScorecard,
  );
  const scoredBatters = allBatters.filter((b) => b.runs > 0);
  let topScorer: VerifiedMatchFacts['topScorer'] = null;
  if (scoredBatters.length > 0) {
    const maxRuns = Math.max(...scoredBatters.map((b) => b.runs));
    const leaders = scoredBatters.filter((b) => b.runs === maxRuns);
    topScorer = {
      names: leaders.map((b) => b.name),
      runs: maxRuns,
      balls: leaders[0]!.balls,
    };
  }

  const allBowlers: BowlerStats[] = scorecard.inningsSummaries.flatMap(
    (inn) => inn.bowlingScorecard,
  );
  const wicketBowlers = allBowlers.filter((b) => b.wickets > 0);
  let topWicketTaker: VerifiedMatchFacts['topWicketTaker'] = null;
  if (wicketBowlers.length > 0) {
    const maxWickets = Math.max(...wicketBowlers.map((b) => b.wickets));
    const leaders = wicketBowlers.filter((b) => b.wickets === maxWickets);
    topWicketTaker = {
      names: leaders.map((b) => b.name),
      wickets: maxWickets,
      runsConceded: leaders[0]!.runsConceded,
    };
  }

  const allowedNumbers = new Set<string>([
    String(scorecard.cycleNumber),
    String(scorecard.currentInnings),
    String(scorecard.runs),
    String(scorecard.wickets),
    scorecard.overs,
    String(scorecard.currentRunRate),
    scorecard.currentRunRate.toFixed(2),
    String(scorecard.ballsRemaining),
    String(fours),
    String(sixes),
    String(fours + sixes),
    '4',
    '6',
  ]);

  if (scorecard.requiredRunRate !== null) {
    allowedNumbers.add(String(scorecard.requiredRunRate));
    allowedNumbers.add(scorecard.requiredRunRate.toFixed(2));
  }
  if (scorecard.target !== null) {
    allowedNumbers.add(String(scorecard.target));
  }
  if (scorecard.runsRemaining !== null) {
    allowedNumbers.add(String(scorecard.runsRemaining));
  }
  if (topScorer) {
    allowedNumbers.add(String(topScorer.runs));
    allowedNumbers.add(String(topScorer.balls));
  }
  if (topWicketTaker) {
    allowedNumbers.add(String(topWicketTaker.wickets));
    allowedNumbers.add(String(topWicketTaker.runsConceded));
  }

  return {
    matchTitle: `${match.teamA} vs ${match.teamB}`,
    cycleNumber: scorecard.cycleNumber,
    currentInnings: scorecard.currentInnings,
    battingTeam: scorecard.battingTeam,
    score: `${scorecard.battingTeamShort} ${scorecard.runs}/${scorecard.wickets} (${scorecard.overs})`,
    runs: scorecard.runs,
    wickets: scorecard.wickets,
    overs: scorecard.overs,
    currentRunRate: scorecard.currentRunRate,
    requiredRunRate: scorecard.requiredRunRate,
    target: scorecard.target,
    runsRemaining: scorecard.runsRemaining,
    ballsRemaining: scorecard.ballsRemaining,
    fours,
    sixes,
    totalBoundaries: fours + sixes,
    topScorer,
    topWicketTaker,
    isMatchComplete: scorecard.isMatchComplete,
    resultSummary: scorecard.result?.resultSummary ?? null,
    allowedNumbers,
  };
}

export function buildDeterministicAnswer(
  intent: MatchQuestionIntent,
  facts: VerifiedMatchFacts,
): string {
  switch (intent) {
    case 'top_scorer': {
      if (!facts.topScorer) {
        return 'No runs have been scored yet in the current match cycle.';
      }
      if (facts.topScorer.names.length > 1) {
        return `There is a tie for top scorer with ${facts.topScorer.runs} runs: ${facts.topScorer.names.join(', ')}.`;
      }
      return `${facts.topScorer.names[0]} is the current top scorer with ${facts.topScorer.runs} runs off ${facts.topScorer.balls} balls.`;
    }
    case 'current_run_rate':
      return `The current run rate for ${facts.battingTeam} is ${facts.currentRunRate.toFixed(2)} runs per over (${facts.score}).`;
    case 'balls_remaining':
      if (facts.isMatchComplete) {
        return `The match cycle is complete (${facts.resultSummary ?? 'final'}). 0 balls remain.`;
      }
      return `There are ${facts.ballsRemaining} legal balls remaining in innings ${facts.currentInnings}.`;
    case 'most_wickets': {
      if (!facts.topWicketTaker) {
        return 'No bowler wickets have been taken yet in the current match cycle.';
      }
      if (facts.topWicketTaker.names.length > 1) {
        return `Bowlers tied for most wickets with ${facts.topWicketTaker.wickets}: ${facts.topWicketTaker.names.join(', ')}.`;
      }
      return `${facts.topWicketTaker.names[0]} has taken the most wickets with ${facts.topWicketTaker.wickets} wicket${facts.topWicketTaker.wickets === 1 ? '' : 's'} for ${facts.topWicketTaker.runsConceded} runs.`;
    }
    case 'runs_required': {
      if (facts.isMatchComplete) {
        return `The match cycle is complete: ${facts.resultSummary ?? 'match finished'}.`;
      }
      if (facts.target === null || facts.runsRemaining === null) {
        return `The match is still in innings 1 (${facts.score}), so no chase target has been set yet.`;
      }
      const rrrText =
        facts.requiredRunRate !== null
          ? ` (required run rate ${facts.requiredRunRate.toFixed(2)})`
          : '';
      return `${facts.battingTeam} need ${facts.runsRemaining} runs from ${facts.ballsRemaining} balls to reach the target of ${facts.target}${rrrText}.`;
    }
    case 'boundaries':
      return `${facts.totalBoundaries} boundaries have been scored in this cycle (${facts.fours} fours and ${facts.sixes} sixes).`;
    case 'score_status':
      if (facts.isMatchComplete && facts.resultSummary) {
        return `Match cycle #${facts.cycleNumber} is complete: ${facts.resultSummary}. Final innings score: ${facts.score}.`;
      }
      return `Current score is ${facts.score} in innings ${facts.currentInnings} (CRR ${facts.currentRunRate.toFixed(2)}).`;
    default:
      return UNSUPPORTED_QUESTION_REFUSAL;
  }
}

export function validateGroundedNumbers(answer: string, allowedNumbers: Set<string>): boolean {
  const matches = answer.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const token of matches) {
    if (allowedNumbers.has(token)) {
      continue;
    }
    // Accept trailing decimal normalization such as 12.0 vs 12.
    const num = Number(token);
    if (Number.isFinite(num) && allowedNumbers.has(String(num))) {
      continue;
    }
    return false;
  }
  return true;
}
