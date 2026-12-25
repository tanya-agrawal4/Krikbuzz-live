import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { DEMO_MATCH, DEMO_MATCH_ID, DEMO_PLAYERS } from '../../src/cricket/demoMatch.js';
import type { LeaderboardRowInput } from '../../src/cricket/predictions.js';
import type { BallRecord, CycleInfo, MatchInfo, PlayerInfo } from '../../src/cricket/types.js';
import type {
  MatchSnapshot,
  MatchStore,
  MatchTransaction,
  ReplayBundle,
} from '../../src/services/matchStore.js';
import type { ChatMessageRecord } from '../../src/services/chatService.js';
import type { PersistedInningsSummary } from '../../src/services/inningsSummaryWorker.js';
import type { PredictionRecord } from '../../src/services/predictionService.js';

export interface InMemoryMatchStoreOptions {
  oversPerInnings?: number;
  beforeReplayReturn?: (matchId: string, sinceSequence: number) => Promise<void>;
  failCreateBallWhen?: (sequence: number) => boolean;
  userNameLookup?: (userId: string) => string | undefined;
}

export interface InMemoryMatchStoreHandle {
  matchStore: MatchStore;
  cycles: CycleInfo[];
  balls: BallRecord[];
  predictions: PredictionRecord[];
  chatMessages: ChatMessageRecord[];
  inningsSummaries: PersistedInningsSummary[];
  seedMatch(match: Omit<MatchInfo, 'lastSequence' | 'currentCycleNumber'>): void;
  registerUserName(userId: string, name: string): void;
}

export function createInMemoryMatchStore(
  options: InMemoryMatchStoreOptions | number = 1,
): InMemoryMatchStoreHandle {
  const normalized: InMemoryMatchStoreOptions =
    typeof options === 'number' ? { oversPerInnings: options } : options;
  const oversPerInnings = normalized.oversPerInnings ?? 1;

  const matches = new Map<string, MatchInfo>();
  const playersByMatch = new Map<string, PlayerInfo[]>();
  const cycles: CycleInfo[] = [];
  const balls: BallRecord[] = [];
  const predictions: PredictionRecord[] = [];
  const chatMessages: ChatMessageRecord[] = [];
  const inningsSummaries: PersistedInningsSummary[] = [];
  const userNames = new Map<string, string>();
  const locks = new Map<string, Promise<unknown>>();

  function snapshotOf(matchId: string): MatchSnapshot | null {
    const match = matches.get(matchId);
    if (!match) return null;
    const players = playersByMatch.get(matchId) ?? [];
    let activeCycle = cycles.find(
      (c) => c.matchId === matchId && c.cycleNumber === match.currentCycleNumber,
    );
    if (!activeCycle) {
      activeCycle = {
        id: crypto.randomUUID(),
        matchId,
        cycleNumber: match.currentCycleNumber,
        status: 'IN_PROGRESS',
        winnerTeam: null,
        resultSummary: null,
        startedAt: new Date(),
        endedAt: null,
      };
      cycles.push(activeCycle);
    }
    const cycleBalls = balls
      .filter((b) => b.matchId === matchId && b.cycleId === activeCycle!.id)
      .sort((a, b) => a.sequence - b.sequence);
    return {
      match: { ...match },
      players: players.map((p) => ({ ...p })),
      activeCycle: { ...activeCycle },
      cycleBalls: cycleBalls.map((b) => ({ ...b })),
    };
  }

  function computeLeaderboardRows(matchId: string): LeaderboardRowInput[] {
    const byUser = new Map<string, LeaderboardRowInput>();
    for (const row of predictions) {
      if (row.matchId !== matchId) continue;
      if (row.status !== 'CORRECT' && row.status !== 'ADJACENT' && row.status !== 'INCORRECT') {
        continue;
      }
      let entry = byUser.get(row.userId);
      if (!entry) {
        entry = {
          userId: row.userId,
          name: normalized.userNameLookup?.(row.userId) ?? userNames.get(row.userId) ?? row.userId,
          points: 0,
          correctCount: 0,
          adjacentCount: 0,
          settledCount: 0,
        };
        byUser.set(row.userId, entry);
      }
      entry.points += row.points;
      entry.settledCount += 1;
      if (row.status === 'CORRECT') entry.correctCount += 1;
      if (row.status === 'ADJACENT') entry.adjacentCount += 1;
    }
    return [...byUser.values()];
  }

  function seedMatch(match: Omit<MatchInfo, 'lastSequence' | 'currentCycleNumber'>): void {
    if (matches.has(match.id)) {
      return;
    }
    matches.set(match.id, {
      ...match,
      currentCycleNumber: 1,
      lastSequence: 0,
    });
    playersByMatch.set(
      match.id,
      DEMO_PLAYERS.map((player, index) => ({
        id: `${match.id}-p-${index + 1}`,
        matchId: match.id,
        ...player,
      })),
    );
    snapshotOf(match.id);
  }

  const matchStore: MatchStore = {
    async ensureDemoMatch() {
      seedMatch({
        ...DEMO_MATCH,
        oversPerInnings,
        status: 'LIVE',
      });
      return snapshotOf(DEMO_MATCH_ID)!;
    },

    async matchExists(matchId) {
      return matches.has(matchId);
    },

    async getMatchSnapshot(matchId) {
      return snapshotOf(matchId);
    },

    async listMatchSnapshots() {
      return [...matches.keys()].map((id) => snapshotOf(id)!);
    },

    async getBallsSince(matchId, sinceSequence) {
      if (!matches.has(matchId)) {
        return { matchExists: false, players: [], balls: [] };
      }
      return {
        matchExists: true,
        players: [...(playersByMatch.get(matchId) ?? [])],
        balls: balls
          .filter((b) => b.matchId === matchId && b.sequence > sinceSequence)
          .sort((a, b) => a.sequence - b.sequence)
          .map((b) => ({ ...b })),
      };
    },

    async getReplayBundle(matchId, sinceSequence): Promise<ReplayBundle | null> {
      const match = matches.get(matchId);
      if (!match) {
        return null;
      }

      const matchCopy = { ...match };
      const playersCopy = (playersByMatch.get(matchId) ?? []).map((p) => ({ ...p }));
      const missedBallsCopy = balls
        .filter((b) => b.matchId === matchId && b.sequence > sinceSequence)
        .sort((a, b) => a.sequence - b.sequence)
        .map((b) => ({ ...b }));

      const cycleIds = new Set(missedBallsCopy.map((b) => b.cycleId));
      const cyclesCopy = cycles
        .filter((c) => cycleIds.has(c.id))
        .sort((a, b) => a.cycleNumber - b.cycleNumber)
        .map((c) => ({ ...c }));
      const contextBallsCopy = balls
        .filter((b) => b.matchId === matchId && cycleIds.has(b.cycleId))
        .sort((a, b) => a.sequence - b.sequence)
        .map((b) => ({ ...b }));

      if (normalized.beforeReplayReturn) {
        await normalized.beforeReplayReturn(matchId, sinceSequence);
      }

      return {
        match: matchCopy,
        players: playersCopy,
        cycles: cyclesCopy,
        cycleContextBalls: contextBallsCopy,
        missedBalls: missedBallsCopy,
      };
    },

    async getUserPredictions(matchId, userId) {
      return predictions
        .filter((p) => p.matchId === matchId && p.userId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((p) => ({ ...p }));
    },

    async getLeaderboardRows(matchId) {
      return computeLeaderboardRows(matchId);
    },

    async createChatMessage(data) {
      const created: ChatMessageRecord = {
        id: crypto.randomUUID(),
        matchId: data.matchId,
        userId: data.userId,
        userName: normalized.userNameLookup?.(data.userId) ?? userNames.get(data.userId) ?? 'Fan',
        content: data.content,
        createdAt: new Date(),
      };
      chatMessages.push(created);
      return { ...created };
    },

    async getRecentChatMessages(matchId, limit) {
      return chatMessages
        .filter((m) => m.matchId === matchId)
        .slice(-limit)
        .map((m) => ({ ...m }));
    },

    async updateBallCommentary(matchId, sequence, commentary, source) {
      const target = balls.find((b) => b.matchId === matchId && b.sequence === sequence);
      if (target) {
        target.commentary = commentary;
        target.commentarySource = source;
      }
    },

    async saveInningsSummary(data) {
      const cycle = cycles.find((c) => c.id === data.cycleId);
      const existing = inningsSummaries.find(
        (s) => s.cycleId === data.cycleId && s.innings === data.innings,
      );
      if (existing) {
        existing.summary = data.summary;
        existing.highlights = data.highlights;
        existing.source = data.source === 'AI' ? 'ai' : 'fallback';
        return { ...existing };
      }
      const created: PersistedInningsSummary = {
        id: crypto.randomUUID(),
        matchId: data.matchId,
        cycleId: data.cycleId,
        cycleNumber: cycle?.cycleNumber ?? 1,
        innings: data.innings,
        summary: data.summary,
        highlights: data.highlights,
        source: data.source === 'AI' ? 'ai' : 'fallback',
        createdAt: new Date(),
      };
      inningsSummaries.push(created);
      return { ...created };
    },

    async getInningsSummaries(matchId, limit = 10) {
      return inningsSummaries
        .filter((s) => s.matchId === matchId)
        .slice(-limit)
        .reverse()
        .map((s) => ({ ...s }));
    },

    async withMatchLock<T>(matchId: string, fn: (tx: MatchTransaction) => Promise<T>): Promise<T> {
      const prev = locks.get(matchId) ?? Promise.resolve();
      const next = prev.then(async () => {
        const matchBackup = matches.get(matchId) ? { ...matches.get(matchId)! } : null;
        const ballCountBefore = balls.length;
        const cyclesBackup = cycles.map((c) => ({ ...c }));
        const predictionsBackup = predictions.map((p) => ({ ...p }));

        const tx: MatchTransaction = {
          async getMatchSnapshot(id) {
            await Promise.resolve();
            return snapshotOf(id);
          },
          async startNextCycle(id, previousCycleId, nextCycleNumber) {
            const prevCycle = cycles.find((c) => c.id === previousCycleId);
            if (prevCycle && prevCycle.status === 'IN_PROGRESS') {
              prevCycle.status = 'COMPLETED';
              prevCycle.endedAt = new Date();
            }
            const match = matches.get(id)!;
            match.currentCycleNumber = nextCycleNumber;
            match.status = 'LIVE';
            const created: CycleInfo = {
              id: crypto.randomUUID(),
              matchId: id,
              cycleNumber: nextCycleNumber,
              status: 'IN_PROGRESS',
              winnerTeam: null,
              resultSummary: null,
              startedAt: new Date(),
              endedAt: null,
            };
            cycles.push(created);
            return { ...created };
          },
          async completeCycle(cycleId, result) {
            const cycle = cycles.find((c) => c.id === cycleId)!;
            cycle.status = 'COMPLETED';
            cycle.winnerTeam = result.winnerTeam;
            cycle.resultSummary = result.resultSummary;
            cycle.endedAt = new Date();
            return { ...cycle };
          },
          async incrementSequenceAndSetStatus(id, status) {
            await Promise.resolve();
            const match = matches.get(id)!;
            match.lastSequence += 1;
            match.status = status;
            return match.lastSequence;
          },
          async createBall(data) {
            if (normalized.failCreateBallWhen?.(data.sequence)) {
              throw new Error(`Simulated DB write failure at sequence ${data.sequence}`);
            }
            if (balls.some((b) => b.matchId === data.matchId && b.sequence === data.sequence)) {
              throw new Error(`Duplicate sequence ${data.sequence}`);
            }
            const created: BallRecord = {
              id: crypto.randomUUID(),
              ...data,
              createdAt: new Date(),
            };
            balls.push(created);
            return { ...created };
          },
          async findPrediction(userId, cycleId, innings, overNumber) {
            const found = predictions.find(
              (p) =>
                p.userId === userId &&
                p.cycleId === cycleId &&
                p.innings === innings &&
                p.overNumber === overNumber,
            );
            return found ? { ...found } : null;
          },
          async createPrediction(data) {
            const duplicate = predictions.some(
              (p) =>
                p.userId === data.userId &&
                p.cycleId === data.cycleId &&
                p.innings === data.innings &&
                p.overNumber === data.overNumber,
            );
            if (duplicate) {
              throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
                code: 'P2002',
                clientVersion: 'test',
              });
            }
            const cycle = cycles.find((c) => c.id === data.cycleId);
            const created: PredictionRecord = {
              id: crypto.randomUUID(),
              userId: data.userId,
              matchId: data.matchId,
              cycleId: data.cycleId,
              cycleNumber: cycle?.cycleNumber ?? 1,
              innings: data.innings,
              overNumber: data.overNumber,
              predictedBucket: data.predictedBucket,
              actualRuns: null,
              actualBucket: null,
              points: 0,
              status: 'PENDING',
              createdAt: new Date(),
              resolvedAt: null,
            };
            predictions.push(created);
            return { ...created };
          },
          async listPendingPredictionsForOver(cycleId, innings, overNumber) {
            return predictions
              .filter(
                (p) =>
                  p.cycleId === cycleId &&
                  p.innings === innings &&
                  p.overNumber === overNumber &&
                  p.status === 'PENDING',
              )
              .map((p) => ({ ...p }));
          },
          async settlePredictionIfPending(id, update) {
            const row = predictions.find((p) => p.id === id);
            if (!row || row.status !== 'PENDING') {
              return false;
            }
            row.actualRuns = update.actualRuns;
            row.actualBucket = update.actualBucket;
            row.points = update.points;
            row.status = update.status;
            row.resolvedAt = update.resolvedAt;
            return true;
          },
          async cancelPendingPredictionsForInnings(
            cycleId,
            innings,
            partialOver,
            resolvedAt = new Date(),
          ) {
            let count = 0;
            for (const row of predictions) {
              if (row.cycleId !== cycleId || row.innings !== innings || row.status !== 'PENDING') {
                continue;
              }
              row.status = 'CANCELLED';
              row.points = 0;
              row.actualBucket = null;
              row.actualRuns =
                partialOver && row.overNumber === partialOver.overNumber
                  ? partialOver.actualRuns
                  : null;
              row.resolvedAt = resolvedAt;
              count += 1;
            }
            return count;
          },
          async cancelAllPendingPredictionsForCycle(cycleId, resolvedAt = new Date()) {
            let count = 0;
            for (const row of predictions) {
              if (row.cycleId !== cycleId || row.status !== 'PENDING') {
                continue;
              }
              row.status = 'CANCELLED';
              row.points = 0;
              row.actualBucket = null;
              row.actualRuns = null;
              row.resolvedAt = resolvedAt;
              count += 1;
            }
            return count;
          },
          async getLeaderboardRows(id) {
            return computeLeaderboardRows(id);
          },
        };

        try {
          return await fn(tx);
        } catch (err) {
          if (matchBackup) {
            matches.set(matchId, matchBackup);
          }
          balls.length = ballCountBefore;
          cycles.splice(0, cycles.length, ...cyclesBackup);
          predictions.splice(0, predictions.length, ...predictionsBackup);
          throw err;
        }
      });

      const nextTail = next.then(
        () => undefined,
        () => undefined,
      );
      locks.set(matchId, nextTail);
      void nextTail.then(() => {
        if (locks.get(matchId) === nextTail) {
          locks.delete(matchId);
        }
      });
      return next;
    },
  };

  return {
    matchStore,
    cycles,
    balls,
    predictions,
    chatMessages,
    inningsSummaries,
    seedMatch,
    registerUserName(userId, name) {
      userNames.set(userId, name);
    },
  };
}
