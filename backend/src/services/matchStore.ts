import type {
  BallExtraType,
  CycleStatus,
  MatchStatus,
  PrismaClient,
  WicketType,
} from '@prisma/client';
import { DEMO_MATCH, DEMO_MATCH_ID, DEMO_PLAYERS } from '../cricket/demoMatch.js';
import type { BallRecord, CycleInfo, MatchInfo, PlayerInfo } from '../cricket/types.js';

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

export interface MatchStore {
  ensureDemoMatch(): Promise<MatchSnapshot>;
  matchExists(matchId: string): Promise<boolean>;
  listMatchSnapshots(): Promise<MatchSnapshot[]>;
  getBallsSince(
    matchId: string,
    sinceSequence: number,
  ): Promise<{ matchExists: boolean; players: PlayerInfo[]; balls: BallRecord[] }>;
  getReplayBundle(matchId: string, sinceSequence: number): Promise<ReplayBundle | null>;
  withMatchLock<T>(matchId: string, fn: (tx: MatchTransaction) => Promise<T>): Promise<T>;
}

type PrismaLike = Pick<PrismaClient, 'match' | 'matchCycle' | 'player' | 'ball' | '$queryRaw'>;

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
  };
}

export function createPrismaMatchStore(prisma: PrismaClient): MatchStore {
  return {
    async ensureDemoMatch() {
      return prisma.$transaction(async (tx) => {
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

        for (const player of DEMO_PLAYERS) {
          await tx.player.upsert({
            where: {
              matchId_teamSide_battingOrder: {
                matchId: DEMO_MATCH_ID,
                teamSide: player.teamSide,
                battingOrder: player.battingOrder,
              },
            },
            update: {},
            create: {
              matchId: DEMO_MATCH_ID,
              ...player,
            },
          });
        }

        const snapshot = await loadSnapshot(tx, DEMO_MATCH_ID);
        if (!snapshot) {
          throw new Error('Failed to initialize demo match');
        }
        return snapshot;
      });
    },

    async matchExists(matchId) {
      const found = await prisma.match.findUnique({
        where: { id: matchId },
        select: { id: true },
      });
      return found !== null;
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
