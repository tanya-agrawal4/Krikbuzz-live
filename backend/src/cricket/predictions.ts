import type { PredictionStatus } from '@prisma/client';
import type { BallRecord, MatchInfo, MatchScorecard } from './types.js';

export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'] as const;
export type PredictionBucket = (typeof PREDICTION_BUCKETS)[number];

export const EXACT_BUCKET_POINTS = 10;
export const ADJACENT_BUCKET_POINTS = 3;
export const INCORRECT_BUCKET_POINTS = 0;

export interface PredictionScoreOutcome {
  actualRuns: number;
  actualBucket: PredictionBucket;
  points: number;
  status: Extract<PredictionStatus, 'CORRECT' | 'ADJACENT' | 'INCORRECT'>;
}

export interface TargetOverInfo {
  cycleId: string;
  cycleNumber: number;
  innings: 1 | 2;
  over: number;
  isOpen: boolean;
}

export interface LeaderboardRowInput {
  userId: string;
  name: string;
  points: number;
  correctCount: number;
  adjacentCount: number;
  settledCount: number;
}

export interface LeaderboardEntry extends LeaderboardRowInput {
  rank: number;
}

export interface SerializedPrediction {
  id: string;
  matchId: string;
  cycleId: string;
  cycleNumber: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number;
  status: 'pending' | 'correct' | 'adjacent' | 'incorrect' | 'cancelled';
  createdAt: string;
  resolvedAt: string | null;
}

export interface LeaderboardUpdatedEvent {
  matchId: string;
  leaderboard: LeaderboardEntry[];
  settledOver?: {
    cycleId: string;
    cycleNumber: number;
    innings: 1 | 2;
    over: number;
    actualRuns: number;
    actualBucket: PredictionBucket;
    settledCount: number;
    cancelledCount: number;
  };
}

export function isPredictionBucket(value: string): value is PredictionBucket {
  return (PREDICTION_BUCKETS as readonly string[]).includes(value);
}

export function classifyRunsBucket(totalRuns: number): PredictionBucket {
  if (totalRuns <= 5) {
    return '0-5';
  }
  if (totalRuns <= 10) {
    return '6-10';
  }
  return '11+';
}

export function scorePredictionBucket(
  predictedBucket: PredictionBucket,
  actualRuns: number,
): PredictionScoreOutcome {
  const actualBucket = classifyRunsBucket(actualRuns);
  const predictedIndex = PREDICTION_BUCKETS.indexOf(predictedBucket);
  const actualIndex = PREDICTION_BUCKETS.indexOf(actualBucket);
  const distance = Math.abs(predictedIndex - actualIndex);

  if (distance === 0) {
    return {
      actualRuns,
      actualBucket,
      points: EXACT_BUCKET_POINTS,
      status: 'CORRECT',
    };
  }

  if (distance === 1) {
    return {
      actualRuns,
      actualBucket,
      points: ADJACENT_BUCKET_POINTS,
      status: 'ADJACENT',
    };
  }

  return {
    actualRuns,
    actualBucket,
    points: INCORRECT_BUCKET_POINTS,
    status: 'INCORRECT',
  };
}

export function computeOverRuns(
  cycleBalls: BallRecord[],
  innings: number,
  overNumber: number,
): {
  ballCount: number;
  legalBalls: number;
  totalRuns: number;
  isComplete: boolean;
} {
  let ballCount = 0;
  let legalBalls = 0;
  let totalRuns = 0;

  for (const ball of cycleBalls) {
    if (ball.innings !== innings || ball.overNumber !== overNumber) {
      continue;
    }
    ballCount += 1;
    if (ball.isLegalDelivery) {
      legalBalls += 1;
    }
    // Includes runs off bat plus all extras (wides, no-balls, byes, leg-byes).
    totalRuns += ball.totalRuns;
  }

  return {
    ballCount,
    legalBalls,
    totalRuns,
    isComplete: legalBalls >= 6,
  };
}

export function hasOverStarted(
  cycleBalls: BallRecord[],
  scorecard: MatchScorecard,
  innings: 1 | 2,
  overNumber: number,
): boolean {
  if (scorecard.isMatchComplete) {
    return true;
  }

  // Once innings 1 is finished, every innings 1 over is permanently locked.
  if (innings === 1 && scorecard.currentInnings === 2) {
    return true;
  }

  if (innings < scorecard.currentInnings) {
    return true;
  }

  // Any delivery (including a wide or no-ball) immediately locks that over.
  return cycleBalls.some((ball) => ball.innings === innings && ball.overNumber === overNumber);
}

/**
 * Determines the recommended "next over" target from trusted server match state.
 * Never depends on the frontend clock.
 */
export function computeTargetOver(
  match: MatchInfo,
  scorecard: MatchScorecard,
  cycleBalls: BallRecord[],
): TargetOverInfo | null {
  if (scorecard.isMatchComplete) {
    return null;
  }

  const maxOvers = match.oversPerInnings;
  const currentInnings = scorecard.currentInnings;
  const activeOver = Math.floor(scorecard.legalBalls / 6) + 1;

  // If the current over has no deliveries yet (including wides/no-balls), it is still open.
  if (
    activeOver <= maxOvers &&
    !hasOverStarted(cycleBalls, scorecard, currentInnings, activeOver)
  ) {
    return {
      cycleId: scorecard.cycleId,
      cycleNumber: scorecard.cycleNumber,
      innings: currentInnings,
      over: activeOver,
      isOpen: true,
    };
  }

  // Otherwise point to the next unstarted over in the current innings.
  const nextOver = activeOver + 1;
  if (nextOver <= maxOvers) {
    return {
      cycleId: scorecard.cycleId,
      cycleNumber: scorecard.cycleNumber,
      innings: currentInnings,
      over: nextOver,
      isOpen: true,
    };
  }

  // Last over of innings 1 is already underway -> next open target is innings 2, over 1.
  if (currentInnings === 1) {
    return {
      cycleId: scorecard.cycleId,
      cycleNumber: scorecard.cycleNumber,
      innings: 2,
      over: 1,
      isOpen: true,
    };
  }

  // Final over of innings 2 is already in progress -> no further over to predict in this cycle.
  return {
    cycleId: scorecard.cycleId,
    cycleNumber: scorecard.cycleNumber,
    innings: currentInnings,
    over: activeOver,
    isOpen: false,
  };
}

export function rankLeaderboard(rows: LeaderboardRowInput[]): LeaderboardEntry[] {
  const sorted = [...rows].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    if (b.adjacentCount !== a.adjacentCount) return b.adjacentCount - a.adjacentCount;
    const nameCompare = a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    if (nameCompare !== 0) return nameCompare;
    return a.userId.localeCompare(b.userId);
  });

  return sorted.map((row, index) => ({
    rank: index + 1,
    ...row,
  }));
}

export function mapPredictionStatusToApi(status: PredictionStatus): SerializedPrediction['status'] {
  switch (status) {
    case 'CORRECT':
      return 'correct';
    case 'ADJACENT':
      return 'adjacent';
    case 'INCORRECT':
      return 'incorrect';
    case 'CANCELLED':
      return 'cancelled';
    default:
      return 'pending';
  }
}
