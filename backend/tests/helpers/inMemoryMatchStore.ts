import crypto from 'node:crypto';
import { DEMO_MATCH, DEMO_MATCH_ID, DEMO_PLAYERS } from '../../src/cricket/demoMatch.js';
import type { BallRecord, CycleInfo, MatchInfo, PlayerInfo } from '../../src/cricket/types.js';
import type {
  MatchSnapshot,
  MatchStore,
  MatchTransaction,
  ReplayBundle,
} from '../../src/services/matchStore.js';

export interface InMemoryMatchStoreOptions {
  oversPerInnings?: number;
  beforeReplayReturn?: (matchId: string, sinceSequence: number) => Promise<void>;
  failCreateBallWhen?: (sequence: number) => boolean;
}

export interface InMemoryMatchStoreHandle {
  matchStore: MatchStore;
  cycles: CycleInfo[];
  balls: BallRecord[];
  seedMatch(match: Omit<MatchInfo, 'lastSequence' | 'currentCycleNumber'>): void;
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

      // Take a consistent point-in-time snapshot before any optional async delay.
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

    async withMatchLock<T>(matchId: string, fn: (tx: MatchTransaction) => Promise<T>): Promise<T> {
      const prev = locks.get(matchId) ?? Promise.resolve();
      const next = prev
        .catch(() => undefined)
        .then(async () => {
          const matchBackup = matches.get(matchId) ? { ...matches.get(matchId)! } : null;
          const ballCountBefore = balls.length;
          const cyclesBackup = cycles.map((c) => ({ ...c }));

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
          };

          try {
            return await fn(tx);
          } catch (err) {
            // Roll back in-memory mutations just like a PostgreSQL transaction rollback.
            if (matchBackup) {
              matches.set(matchId, matchBackup);
            }
            balls.length = ballCountBefore;
            cycles.splice(0, cycles.length, ...cyclesBackup);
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

  return { matchStore, cycles, balls, seedMatch };
}
