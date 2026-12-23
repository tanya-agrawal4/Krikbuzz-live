import type { PredictionStatus } from '@prisma/client';
import {
  computeOverRuns,
  computeTargetOver,
  hasOverStarted,
  isPredictionBucket,
  mapPredictionStatusToApi,
  PREDICTION_BUCKETS,
  rankLeaderboard,
  scorePredictionBucket,
  type LeaderboardEntry,
  type LeaderboardRowInput,
  type PredictionBucket,
  type SerializedPrediction,
  type TargetOverInfo,
} from '../cricket/predictions.js';
import { computeCycleState } from '../cricket/engine.js';
import { AppError } from '../middleware/errorHandler.js';
import { isUniqueConstraintError } from './userStore.js';
import { z } from 'zod';
import type { MatchStore } from './matchStore.js';

export const createPredictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(50),
  bucket: z.enum(PREDICTION_BUCKETS, {
    errorMap: () => ({ message: 'bucket must be one of "0-5", "6-10", "11+"' }),
  }),
});

export interface PredictionRecord {
  id: string;
  userId: string;
  matchId: string;
  cycleId: string;
  cycleNumber: number;
  innings: number;
  overNumber: number;
  predictedBucket: string;
  actualRuns: number | null;
  actualBucket: string | null;
  points: number;
  status: PredictionStatus;
  createdAt: Date;
  resolvedAt: Date | null;
}

export function serializePrediction(record: PredictionRecord): SerializedPrediction {
  const bucket: PredictionBucket = isPredictionBucket(record.predictedBucket)
    ? record.predictedBucket
    : '0-5';
  const actualBucket: PredictionBucket | null =
    record.actualBucket && isPredictionBucket(record.actualBucket) ? record.actualBucket : null;

  return {
    id: record.id,
    matchId: record.matchId,
    cycleId: record.cycleId,
    cycleNumber: record.cycleNumber,
    innings: record.innings,
    over: record.overNumber,
    bucket,
    actualRuns: record.actualRuns,
    actualBucket,
    points: record.points,
    status: mapPredictionStatusToApi(record.status),
    createdAt: record.createdAt.toISOString(),
    resolvedAt: record.resolvedAt ? record.resolvedAt.toISOString() : null,
  };
}

export interface SettleOverResult {
  settledCount: number;
  cancelledCount: number;
  actualRuns: number;
  actualBucket: PredictionBucket;
}

export interface PredictionService {
  submitPrediction(
    matchId: string,
    userId: string,
    rawInput: unknown,
  ): Promise<{ prediction: SerializedPrediction; targetOver: TargetOverInfo | null }>;
  getUserPredictions(
    matchId: string,
    userId: string,
  ): Promise<{
    matchId: string;
    predictions: SerializedPrediction[];
    targetOver: TargetOverInfo | null;
  }>;
  getLeaderboard(matchId: string): Promise<{
    matchId: string;
    leaderboard: LeaderboardEntry[];
    targetOver: TargetOverInfo | null;
  }>;
  settleCompletedOver(
    matchId: string,
    cycleId: string,
    innings: 1 | 2,
    overNumber: number,
  ): Promise<SettleOverResult>;
  computeLeaderboardFromRows(rows: LeaderboardRowInput[]): LeaderboardEntry[];
}

export function createPredictionService(matchStore: MatchStore): PredictionService {
  return {
    async submitPrediction(matchId, userId, rawInput) {
      const parsed = createPredictionSchema.parse(rawInput);
      const innings = parsed.innings as 1 | 2;
      const over = parsed.over;

      return matchStore.withMatchLock(matchId, async (tx) => {
        const snapshot = await tx.getMatchSnapshot(matchId);
        if (!snapshot) {
          throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
        }

        const { match, players, activeCycle, cycleBalls } = snapshot;
        if (over > match.oversPerInnings) {
          throw new AppError(
            400,
            `Over must be between 1 and ${match.oversPerInnings}`,
            'INVALID_OVER',
          );
        }

        const { scorecard } = computeCycleState(match, activeCycle, players, cycleBalls);
        if (activeCycle.status === 'COMPLETED' || scorecard.isMatchComplete) {
          throw new AppError(
            409,
            'Current match cycle is complete. Wait for the next cycle to predict.',
            'MATCH_COMPLETE',
          );
        }

        if (hasOverStarted(cycleBalls, scorecard, innings, over)) {
          throw new AppError(
            409,
            `Predictions for innings ${innings}, over ${over} are locked because play has already started.`,
            'OVER_LOCKED',
          );
        }

        const existing = await tx.findPrediction(userId, activeCycle.id, innings, over);
        if (existing) {
          throw new AppError(
            409,
            `You already submitted a prediction for innings ${innings}, over ${over} in cycle #${activeCycle.cycleNumber}.`,
            'PREDICTION_EXISTS',
          );
        }

        let created: PredictionRecord;
        try {
          created = await tx.createPrediction({
            userId,
            matchId: match.id,
            cycleId: activeCycle.id,
            innings,
            overNumber: over,
            predictedBucket: parsed.bucket,
          });
        } catch (err) {
          if (isUniqueConstraintError(err)) {
            throw new AppError(
              409,
              `You already submitted a prediction for innings ${innings}, over ${over} in cycle #${activeCycle.cycleNumber}.`,
              'PREDICTION_EXISTS',
            );
          }
          throw err;
        }

        return {
          prediction: serializePrediction(created),
          targetOver: computeTargetOver(match, scorecard, cycleBalls),
        };
      });
    },

    async getUserPredictions(matchId, userId) {
      const exists = await matchStore.matchExists(matchId);
      if (!exists) {
        throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
      }

      const [records, snapshot] = await Promise.all([
        matchStore.getUserPredictions(matchId, userId),
        matchStore.getMatchSnapshot(matchId),
      ]);

      const targetOver = snapshot
        ? computeTargetOver(
            snapshot.match,
            computeCycleState(
              snapshot.match,
              snapshot.activeCycle,
              snapshot.players,
              snapshot.cycleBalls,
            ).scorecard,
            snapshot.cycleBalls,
          )
        : null;

      return {
        matchId,
        predictions: records.map(serializePrediction),
        targetOver,
      };
    },

    async getLeaderboard(matchId) {
      const exists = await matchStore.matchExists(matchId);
      if (!exists) {
        throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
      }

      const [rows, snapshot] = await Promise.all([
        matchStore.getLeaderboardRows(matchId),
        matchStore.getMatchSnapshot(matchId),
      ]);

      const targetOver = snapshot
        ? computeTargetOver(
            snapshot.match,
            computeCycleState(
              snapshot.match,
              snapshot.activeCycle,
              snapshot.players,
              snapshot.cycleBalls,
            ).scorecard,
            snapshot.cycleBalls,
          )
        : null;

      return {
        matchId,
        leaderboard: rankLeaderboard(rows),
        targetOver,
      };
    },

    async settleCompletedOver(matchId, cycleId, innings, overNumber) {
      return matchStore.withMatchLock(matchId, async (tx) => {
        const snapshot = await tx.getMatchSnapshot(matchId);
        if (!snapshot) {
          throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
        }

        const cycleBalls = snapshot.cycleBalls.filter((ball) => ball.cycleId === cycleId);
        const overSummary = computeOverRuns(cycleBalls, innings, overNumber);
        if (!overSummary.isComplete) {
          throw new AppError(
            409,
            `Over ${overNumber} in innings ${innings} is not complete yet.`,
            'OVER_NOT_COMPLETE',
          );
        }

        const pending = await tx.listPendingPredictionsForOver(cycleId, innings, overNumber);
        const now = new Date();
        let settledCount = 0;

        for (const prediction of pending) {
          if (!isPredictionBucket(prediction.predictedBucket)) {
            continue;
          }
          const score = scorePredictionBucket(prediction.predictedBucket, overSummary.totalRuns);
          const updated = await tx.settlePredictionIfPending(prediction.id, {
            actualRuns: score.actualRuns,
            actualBucket: score.actualBucket,
            points: score.points,
            status: score.status,
            resolvedAt: now,
          });
          if (updated) {
            settledCount += 1;
          }
        }

        const sample = scorePredictionBucket('0-5', overSummary.totalRuns);
        return {
          settledCount,
          cancelledCount: 0,
          actualRuns: sample.actualRuns,
          actualBucket: sample.actualBucket,
        };
      });
    },

    computeLeaderboardFromRows: rankLeaderboard,
  };
}
