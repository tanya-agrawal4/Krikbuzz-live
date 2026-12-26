import type {
  BallExtraType,
  CommentarySource,
  CycleStatus,
  MatchStatus,
  PredictionStatus,
  PrismaClient,
  WicketType,
} from '@prisma/client';
import { DEMO_MATCH, DEMO_MATCH_ID, DEMO_PLAYERS } from '../cricket/demoMatch.js';
import type { LeaderboardRowInput } from '../cricket/predictions.js';
import type { BallRecord, CycleInfo, MatchInfo, PlayerInfo } from '../cricket/types.js';
import type { ChatMessageRecord } from './chatService.js';
import type { PersistedInningsSummary } from './inningsSummaryWorker.js';
import type { PredictionRecord } from './predictionService.js';

export interface MatchSnapshot {
  match: MatchInfo;
  players: PlayerInfo[];
  activeCycle: CycleInfo;
  cycleBalls: BallRecord[];
}

export interface AppendBallData {
  matchId: string;
  cycleId: string;
  sequence: number;
  innings: number;
  overNumber: number;
  ballInOver: number;
  isLegalDelivery: boolean;
  batterId: string;
  nonStrikerId: string;
  bowlerId: string;
  runsOffBat: number;
  extraRuns: number;
  totalRuns: number;
  extraType: BallExtraType;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedPlayerId: string | null;
  commentary: string;
}

export interface CreatePredictionData {
  userId: string;
  matchId: string;
  cycleId: string;
  innings: number;
  overNumber: number;
  predictedBucket: string;
}

export interface SettlePredictionUpdate {
  actualRuns: number;
  actualBucket: string;
  points: number;
  status: Extract<PredictionStatus, 'CORRECT' | 'ADJACENT' | 'INCORRECT'>;
  resolvedAt: Date;
}

export interface MatchTransaction {
  getMatchSnapshot(matchId: string): Promise<MatchSnapshot | null>;
  startNextCycle(
    matchId: string,
    previousCycleId: string,
    nextCycleNumber: number,
  ): Promise<CycleInfo>;
  completeCycle(
    cycleId: string,
    result: { winnerTeam: string | null; resultSummary: string },
  ): Promise<CycleInfo>;
  incrementSequenceAndSetStatus(matchId: string, status: MatchStatus): Promise<number>;
  createBall(data: AppendBallData): Promise<BallRecord>;
  findPrediction(
    userId: string,
    cycleId: string,
    innings: number,
    overNumber: number,
  ): Promise<PredictionRecord | null>;
  createPrediction(data: CreatePredictionData): Promise<PredictionRecord>;
  listPendingPredictionsForOver(
    cycleId: string,
    innings: number,
    overNumber: number,
  ): Promise<PredictionRecord[]>;
  settlePredictionIfPending(id: string, update: SettlePredictionUpdate): Promise<boolean>;
  cancelPendingPredictionsForInnings(
    cycleId: string,
    innings: number,
    partialOver?: { overNumber: number; actualRuns: number },
    resolvedAt?: Date,
  ): Promise<number>;
  cancelAllPendingPredictionsForCycle(cycleId: string, resolvedAt?: Date): Promise<number>;
  getLeaderboardRows(matchId: string): Promise<LeaderboardRowInput[]>;
}

export interface ReplayBundle {
  match: MatchInfo;
  players: PlayerInfo[];
  cycles: CycleInfo[];
  /** All balls for cycles that contain at least one ball with sequence > sinceSequence, ordered ascending. */
  cycleContextBalls: BallRecord[];
  /** The exact balls with sequence > sinceSequence to replay, ordered ascending. */
  missedBalls: BallRecord[];
}

export interface CreateChatMessageData {
  matchId: string;
  userId: string;
  content: string;
}

export interface MatchStore {
  ensureDemoMatch(): Promise<MatchSnapshot>;
  matchExists(matchId: string): Promise<boolean>;
  getMatchSnapshot(matchId: string): Promise<MatchSnapshot | null>;
  listMatchSnapshots(): Promise<MatchSnapshot[]>;
  getBallsSince(
    matchId: string,
    sinceSequence: number,
  ): Promise<{ matchExists: boolean; players: PlayerInfo[]; balls: BallRecord[] }>;
  getReplayBundle(matchId: string, sinceSequence: number): Promise<ReplayBundle | null>;
  getUserPredictions(matchId: string, userId: string): Promise<PredictionRecord[]>;
  getLeaderboardRows(matchId: string): Promise<LeaderboardRowInput[]>;
  createChatMessage(data: CreateChatMessageData): Promise<ChatMessageRecord>;
  getRecentChatMessages(matchId: string, limit: number): Promise<ChatMessageRecord[]>;
  updateBallCommentary(
    matchId: string,
    sequence: number,
    commentary: string,
    source: CommentarySource,
  ): Promise<void>;
  saveInningsSummary(data: {
    matchId: string;
    cycleId: string;
    innings: 1 | 2;
    summary: string;
    highlights: [string, string, string];
    source: CommentarySource;
  }): Promise<PersistedInningsSummary>;
  getInningsSummaries(matchId: string, limit?: number): Promise<PersistedInningsSummary[]>;
  withMatchLock<T>(matchId: string, fn: (tx: MatchTransaction) => Promise<T>): Promise<T>;
}

type PrismaLike = Pick<
  PrismaClient,
  'match' | 'matchCycle' | 'player' | 'ball' | 'prediction' | '$queryRaw'
>;

async function loadSnapshot(db: PrismaLike, matchId: string): Promise<MatchSnapshot | null> {
  const match = await db.match.findUnique({ where: { id: matchId } });
  if (!match) {
    return null;
  }

  const players = await db.player.findMany({
    where: { matchId },
    orderBy: [{ teamSide: 'asc' }, { battingOrder: 'asc' }],
  });

  let activeCycle = await db.matchCycle.findFirst({
    where: { matchId, cycleNumber: match.currentCycleNumber },
  });

  if (!activeCycle) {
    activeCycle = await db.matchCycle.create({
      data: {
        matchId,
        cycleNumber: match.currentCycleNumber,
        status: 'IN_PROGRESS',
      },
    });
  }

  const cycleBalls = await db.ball.findMany({
    where: { matchId, cycleId: activeCycle.id },
    orderBy: { sequence: 'asc' },
  });

  return { match, players, activeCycle, cycleBalls };
}

function toPredictionRecord(row: {
  id: string;
  userId: string;
  matchId: string;
  cycleId: string;
  innings: number;
  overNumber: number;
  predictedBucket: string;
  actualRuns: number | null;
  actualBucket: string | null;
  points: number;
  status: PredictionStatus;
  createdAt: Date;
  resolvedAt: Date | null;
  cycle: { cycleNumber: number };
}): PredictionRecord {
  return {
    id: row.id,
    userId: row.userId,
    matchId: row.matchId,
    cycleId: row.cycleId,
    cycleNumber: row.cycle.cycleNumber,
    innings: row.innings,
    overNumber: row.overNumber,
    predictedBucket: row.predictedBucket,
    actualRuns: row.actualRuns,
    actualBucket: row.actualBucket,
    points: row.points,
    status: row.status,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
  };
}

async function queryLeaderboardRows(
  db: PrismaLike,
  matchId: string,
): Promise<LeaderboardRowInput[]> {
  const settled = await db.prediction.findMany({
    where: {
      matchId,
      status: { in: ['CORRECT', 'ADJACENT', 'INCORRECT'] },
    },
    select: {
      userId: true,
      points: true,
      status: true,
      user: { select: { name: true } },
    },
  });

  const byUser = new Map<string, LeaderboardRowInput>();
  for (const row of settled) {
    let entry = byUser.get(row.userId);
    if (!entry) {
      entry = {
        userId: row.userId,
        name: row.user.name,
        points: 0,
        correctCount: 0,
        adjacentCount: 0,
        settledCount: 0,
      };
      byUser.set(row.userId, entry);
    }
    entry.points += row.points;
    entry.settledCount += 1;
    if (row.status === 'CORRECT') {
      entry.correctCount += 1;
    } else if (row.status === 'ADJACENT') {
      entry.adjacentCount += 1;
    }
  }

  return [...byUser.values()];
}

function createPrismaTransactionAdapter(tx: PrismaLike): MatchTransaction {
  return {
    getMatchSnapshot(matchId) {
      return loadSnapshot(tx, matchId);
    },

    async startNextCycle(matchId, previousCycleId, nextCycleNumber) {
      await tx.matchCycle.updateMany({
        where: { id: previousCycleId, status: 'IN_PROGRESS' as CycleStatus },
        data: { status: 'COMPLETED', endedAt: new Date() },
      });

      await tx.match.update({
        where: { id: matchId },
        data: { currentCycleNumber: nextCycleNumber, status: 'LIVE' },
      });

      return tx.matchCycle.create({
        data: {
          matchId,
          cycleNumber: nextCycleNumber,
          status: 'IN_PROGRESS',
        },
      });
    },

    completeCycle(cycleId, result) {
      return tx.matchCycle.update({
        where: { id: cycleId },
        data: {
          status: 'COMPLETED',
          winnerTeam: result.winnerTeam,
          resultSummary: result.resultSummary,
          endedAt: new Date(),
        },
      });
    },

    async incrementSequenceAndSetStatus(matchId, status) {
      const updated = await tx.match.update({
        where: { id: matchId },
        data: {
          lastSequence: { increment: 1 },
          status,
        },
        select: { lastSequence: true },
      });
      return updated.lastSequence;
    },

    createBall(data) {
      return tx.ball.create({ data });
    },

    async findPrediction(userId, cycleId, innings, overNumber) {
      const row = await tx.prediction.findUnique({
        where: {
          userId_cycleId_innings_overNumber: {
            userId,
            cycleId,
            innings,
            overNumber,
          },
        },
        include: { cycle: { select: { cycleNumber: true } } },
      });
      return row ? toPredictionRecord(row) : null;
    },

    async createPrediction(data) {
      const row = await tx.prediction.create({
        data: {
          userId: data.userId,
          matchId: data.matchId,
          cycleId: data.cycleId,
          innings: data.innings,
          overNumber: data.overNumber,
          predictedBucket: data.predictedBucket,
          status: 'PENDING',
          points: 0,
        },
        include: { cycle: { select: { cycleNumber: true } } },
      });
      return toPredictionRecord(row);
    },

    async listPendingPredictionsForOver(cycleId, innings, overNumber) {
      const rows = await tx.prediction.findMany({
        where: {
          cycleId,
          innings,
          overNumber,
          status: 'PENDING',
        },
        include: { cycle: { select: { cycleNumber: true } } },
      });
      return rows.map(toPredictionRecord);
    },

    async settlePredictionIfPending(id, update) {
      const result = await tx.prediction.updateMany({
        where: { id, status: 'PENDING' },
        data: {
          actualRuns: update.actualRuns,
          actualBucket: update.actualBucket,
          points: update.points,
          status: update.status,
          resolvedAt: update.resolvedAt,
        },
      });
      return result.count > 0;
    },

    async cancelPendingPredictionsForInnings(
      cycleId,
      innings,
      partialOver,
      resolvedAt = new Date(),
    ) {
      let count = 0;
      if (partialOver) {
        const partial = await tx.prediction.updateMany({
          where: {
            cycleId,
            innings,
            overNumber: partialOver.overNumber,
            status: 'PENDING',
          },
          data: {
            status: 'CANCELLED',
            actualRuns: partialOver.actualRuns,
            actualBucket: null,
            points: 0,
            resolvedAt,
          },
        });
        count += partial.count;
      }

      const rest = await tx.prediction.updateMany({
        where: {
          cycleId,
          innings,
          status: 'PENDING',
        },
        data: {
          status: 'CANCELLED',
          actualRuns: null,
          actualBucket: null,
          points: 0,
          resolvedAt,
        },
      });
      return count + rest.count;
    },

    async cancelAllPendingPredictionsForCycle(cycleId, resolvedAt = new Date()) {
      const result = await tx.prediction.updateMany({
        where: { cycleId, status: 'PENDING' },
        data: {
          status: 'CANCELLED',
          actualRuns: null,
          actualBucket: null,
          points: 0,
          resolvedAt,
        },
      });
      return result.count;
    },

    getLeaderboardRows(matchId) {
      return queryLeaderboardRows(tx, matchId);
    },
  };
}

export function createPrismaMatchStore(prisma: PrismaClient): MatchStore {
  return {
    async ensureDemoMatch() {
      return prisma.$transaction(
        async (tx) => {
          await tx.match.upsert({
            where: { id: DEMO_MATCH_ID },
            update: {},
            create: {
              ...DEMO_MATCH,
              status: 'LIVE',
              currentCycleNumber: 1,
              lastSequence: 0,
            },
          });

          // Batch insert keeps demo roster initialization idempotent in one round trip
          // instead of 22 sequential upserts over remote database connections.
          await tx.player.createMany({
            data: DEMO_PLAYERS.map((player) => ({
              matchId: DEMO_MATCH_ID,
              ...player,
            })),
            skipDuplicates: true,
          });

          const snapshot = await loadSnapshot(tx, DEMO_MATCH_ID);
          if (!snapshot) {
            throw new Error('Failed to initialize demo match');
          }
          return snapshot;
        },
        {
          // Scoped strictly to demo initialization for remote/cold-start DB resilience.
          timeout: 30_000,
        },
      );
    },

    async matchExists(matchId) {
      const found = await prisma.match.findUnique({
        where: { id: matchId },
        select: { id: true },
      });
      return found !== null;
    },

    getMatchSnapshot(matchId) {
      return loadSnapshot(prisma, matchId);
    },

    async getUserPredictions(matchId, userId) {
      const rows = await prisma.prediction.findMany({
        where: { matchId, userId },
        include: { cycle: { select: { cycleNumber: true } } },
        orderBy: [{ createdAt: 'desc' }],
        take: 100,
      });
      return rows.map(toPredictionRecord);
    },

    getLeaderboardRows(matchId) {
      return queryLeaderboardRows(prisma, matchId);
    },

    async createChatMessage(data) {
      const row = await prisma.chatMessage.create({
        data: {
          matchId: data.matchId,
          userId: data.userId,
          content: data.content,
        },
        include: {
          user: { select: { name: true } },
        },
      });
      return {
        id: row.id,
        matchId: row.matchId,
        userId: row.userId,
        userName: row.user.name,
        content: row.content,
        createdAt: row.createdAt,
      };
    },

    async getRecentChatMessages(matchId, limit) {
      const rows = await prisma.chatMessage.findMany({
        where: { matchId },
        include: {
          user: { select: { name: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
      });
      return rows.reverse().map((row) => ({
        id: row.id,
        matchId: row.matchId,
        userId: row.userId,
        userName: row.user.name,
        content: row.content,
        createdAt: row.createdAt,
      }));
    },

    async updateBallCommentary(matchId, sequence, commentary, source) {
      await prisma.ball.updateMany({
        where: { matchId, sequence },
        data: { commentary, commentarySource: source },
      });
    },

    async saveInningsSummary(data) {
      const row = await prisma.inningsSummaryRecord.upsert({
        where: {
          cycleId_innings: {
            cycleId: data.cycleId,
            innings: data.innings,
          },
        },
        update: {
          summary: data.summary,
          highlights: data.highlights,
          source: data.source,
        },
        create: {
          matchId: data.matchId,
          cycleId: data.cycleId,
          innings: data.innings,
          summary: data.summary,
          highlights: data.highlights,
          source: data.source,
        },
        include: { cycle: { select: { cycleNumber: true } } },
      });
      return {
        id: row.id,
        matchId: row.matchId,
        cycleId: row.cycleId,
        cycleNumber: row.cycle.cycleNumber,
        innings: (row.innings === 2 ? 2 : 1) as 1 | 2,
        summary: row.summary,
        highlights: [row.highlights[0] ?? '', row.highlights[1] ?? '', row.highlights[2] ?? ''] as [
          string,
          string,
          string,
        ],
        source: row.source === 'AI' ? 'ai' : 'fallback',
        createdAt: row.createdAt,
      };
    },

    async getInningsSummaries(matchId, limit = 10) {
      const rows = await prisma.inningsSummaryRecord.findMany({
        where: { matchId },
        include: { cycle: { select: { cycleNumber: true } } },
        orderBy: [{ createdAt: 'desc' }],
        take: Math.min(Math.max(1, limit), 50),
      });
      return rows.map((row) => ({
        id: row.id,
        matchId: row.matchId,
        cycleId: row.cycleId,
        cycleNumber: row.cycle.cycleNumber,
        innings: (row.innings === 2 ? 2 : 1) as 1 | 2,
        summary: row.summary,
        highlights: [row.highlights[0] ?? '', row.highlights[1] ?? '', row.highlights[2] ?? ''] as [
          string,
          string,
          string,
        ],
        source: row.source === 'AI' ? 'ai' : 'fallback',
        createdAt: row.createdAt,
      }));
    },

    async listMatchSnapshots() {
      const matches = await prisma.match.findMany({
        orderBy: [{ isDemo: 'desc' }, { createdAt: 'asc' }],
        select: { id: true },
      });

      const snapshots: MatchSnapshot[] = [];
      for (const { id } of matches) {
        const snapshot = await loadSnapshot(prisma, id);
        if (snapshot) {
          snapshots.push(snapshot);
        }
      }
      return snapshots;
    },

    async getBallsSince(matchId, sinceSequence) {
      const match = await prisma.match.findUnique({
        where: { id: matchId },
        select: { id: true },
      });
      if (!match) {
        return { matchExists: false, players: [], balls: [] };
      }

      const [players, balls] = await Promise.all([
        prisma.player.findMany({
          where: { matchId },
          orderBy: [{ teamSide: 'asc' }, { battingOrder: 'asc' }],
        }),
        prisma.ball.findMany({
          where: { matchId, sequence: { gt: sinceSequence } },
          orderBy: { sequence: 'asc' },
        }),
      ]);

      return { matchExists: true, players, balls };
    },

    async getReplayBundle(matchId, sinceSequence) {
      return prisma.$transaction(async (tx) => {
        const match = await tx.match.findUnique({ where: { id: matchId } });
        if (!match) {
          return null;
        }

        const [players, missedBalls] = await Promise.all([
          tx.player.findMany({
            where: { matchId },
            orderBy: [{ teamSide: 'asc' }, { battingOrder: 'asc' }],
          }),
          tx.ball.findMany({
            where: { matchId, sequence: { gt: sinceSequence } },
            orderBy: { sequence: 'asc' },
          }),
        ]);

        if (missedBalls.length === 0) {
          return {
            match,
            players,
            cycles: [],
            cycleContextBalls: [],
            missedBalls: [],
          };
        }

        const cycleIds = [...new Set(missedBalls.map((ball) => ball.cycleId))];
        const [cycles, cycleContextBalls] = await Promise.all([
          tx.matchCycle.findMany({
            where: { id: { in: cycleIds } },
            orderBy: { cycleNumber: 'asc' },
          }),
          tx.ball.findMany({
            where: { matchId, cycleId: { in: cycleIds } },
            orderBy: { sequence: 'asc' },
          }),
        ]);

        return { match, players, cycles, cycleContextBalls, missedBalls };
      });
    },

    async withMatchLock<T>(matchId: string, fn: (tx: MatchTransaction) => Promise<T>): Promise<T> {
      return prisma.$transaction(async (tx) => {
        // Row-level lock guarantees a single writer per match across concurrent requests and instances.
        await tx.$queryRaw`SELECT id FROM matches WHERE id = ${matchId} FOR UPDATE`;
        return fn(createPrismaTransactionAdapter(tx));
      });
    },
  };
}
