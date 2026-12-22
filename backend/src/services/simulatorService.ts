import { DEMO_MATCH_ID } from '../cricket/demoMatch.js';
import {
  buildDraftBall,
  computeCycleState,
  createOutcomeGenerator,
  serializeBall,
} from '../cricket/engine.js';
import type {
  DeliveryOutcome,
  MatchInfo,
  MatchScorecard,
  MatchSummary,
  SerializedBall,
} from '../cricket/types.js';
import { AppError } from '../middleware/errorHandler.js';
import type { DeliveryEventBus } from './deliveryEvents.js';
import type { MatchSnapshot, MatchStore } from './matchStore.js';

export interface SimulateBallResult {
  ball: SerializedBall;
  match: MatchInfo;
  scorecard: MatchScorecard;
  cycleStarted: boolean;
}

export interface SimulatorServiceOptions {
  matchStore: MatchStore;
  deliveryEvents: DeliveryEventBus;
  nextOutcome?: () => DeliveryOutcome;
}

export interface SimulatorService {
  ensureDemoMatch(): Promise<MatchSummary>;
  listMatches(): Promise<MatchSummary[]>;
  getBallsSince(matchId: string, sinceSequence: number): Promise<SerializedBall[]>;
  simulateNextBall(matchId: string, outcomeOverride?: DeliveryOutcome): Promise<SimulateBallResult>;
  startAutoSimulation(matchId: string, intervalMs: number): void;
  stopAll(): void;
}

export function toMatchSummary(snapshot: MatchSnapshot): MatchSummary {
  const { scorecard } = computeCycleState(
    snapshot.match,
    snapshot.activeCycle,
    snapshot.players,
    snapshot.cycleBalls,
  );

  return {
    id: snapshot.match.id,
    title: snapshot.match.title,
    teamA: snapshot.match.teamA,
    teamB: snapshot.match.teamB,
    teamAShort: snapshot.match.teamAShort,
    teamBShort: snapshot.match.teamBShort,
    venue: snapshot.match.venue,
    format: snapshot.match.format,
    oversPerInnings: snapshot.match.oversPerInnings,
    status: snapshot.match.status,
    isDemo: snapshot.match.isDemo,
    currentCycleNumber: snapshot.match.currentCycleNumber,
    lastSequence: snapshot.match.lastSequence,
    scorecard,
  };
}

export function createSimulatorService(options: SimulatorServiceOptions): SimulatorService {
  const { matchStore, deliveryEvents } = options;
  const pickOutcome = options.nextOutcome ?? createOutcomeGenerator();

  const matchQueues = new Map<string, Promise<unknown>>();
  const activeTimers = new Map<string, NodeJS.Timeout>();

  function runSerialized<T>(matchId: string, task: () => Promise<T>): Promise<T> {
    const previous = matchQueues.get(matchId) ?? Promise.resolve();
    const current = previous.then(task);
    const nextTail = current.then(
      () => undefined,
      () => undefined,
    );

    matchQueues.set(matchId, nextTail);
    void nextTail.then(() => {
      if (matchQueues.get(matchId) === nextTail) {
        matchQueues.delete(matchId);
      }
    });

    return current;
  }

  async function simulateNextBall(
    matchId: string,
    outcomeOverride?: DeliveryOutcome,
  ): Promise<SimulateBallResult> {
    const committed = await runSerialized(matchId, async () => {
      return matchStore.withMatchLock(matchId, async (tx) => {
        const snapshot = await tx.getMatchSnapshot(matchId);
        if (!snapshot) {
          throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
        }

        let { match, activeCycle, cycleBalls } = snapshot;
        const { players } = snapshot;
        let cycleStarted = false;

        const preState = computeCycleState(match, activeCycle, players, cycleBalls);
        if (activeCycle.status === 'COMPLETED' || preState.scorecard.isMatchComplete) {
          const nextCycleNumber = match.currentCycleNumber + 1;
          activeCycle = await tx.startNextCycle(match.id, activeCycle.id, nextCycleNumber);
          match = { ...match, currentCycleNumber: nextCycleNumber, status: 'LIVE' };
          cycleBalls = [];
          cycleStarted = true;
        }

        const outcome = outcomeOverride ?? pickOutcome();
        const draft = buildDraftBall(match, activeCycle, players, cycleBalls, outcome);

        // Always increment the match's global sequence number; never reset across cycles.
        const nextSequence = await tx.incrementSequenceAndSetStatus(match.id, 'LIVE');
        const createdBall = await tx.createBall({
          matchId: match.id,
          cycleId: activeCycle.id,
          sequence: nextSequence,
          innings: draft.innings,
          overNumber: draft.overNumber,
          ballInOver: draft.ballInOver,
          isLegalDelivery: draft.isLegalDelivery,
          batterId: draft.batterId,
          nonStrikerId: draft.nonStrikerId,
          bowlerId: draft.bowlerId,
          runsOffBat: draft.runsOffBat,
          extraRuns: draft.extraRuns,
          totalRuns: draft.totalRuns,
          extraType: draft.extraType,
          isWicket: draft.isWicket,
          wicketType: draft.wicketType,
          dismissedPlayerId: draft.dismissedPlayerId,
          commentary: draft.commentary,
        });

        if (draft.completesMatch && draft.result) {
          activeCycle = await tx.completeCycle(activeCycle.id, draft.result);
        }

        const updatedMatch: MatchInfo = {
          ...match,
          lastSequence: nextSequence,
          status: 'LIVE',
        };
        const updatedBalls = [...cycleBalls, createdBall];
        const playerMap = new Map(players.map((player) => [player.id, player]));
        const serializedBall = serializeBall(createdBall, playerMap);
        const { scorecard } = computeCycleState(updatedMatch, activeCycle, players, updatedBalls);

        return {
          ball: serializedBall,
          match: updatedMatch,
          scorecard,
          cycleStarted,
          cycleId: activeCycle.id,
          cycleNumber: activeCycle.cycleNumber,
        };
      });
    });

    // Emit only after the database transaction commits.
    deliveryEvents.emitCommitted({
      matchId: committed.match.id,
      cycleId: committed.cycleId,
      cycleNumber: committed.cycleNumber,
      cycleStarted: committed.cycleStarted,
      ball: committed.ball,
      scorecard: committed.scorecard,
    });

    return {
      ball: committed.ball,
      match: committed.match,
      scorecard: committed.scorecard,
      cycleStarted: committed.cycleStarted,
    };
  }

  function startAutoSimulation(matchId: string, intervalMs: number): void {
    // Only one automatic simulator loop may run per match.
    if (activeTimers.has(matchId)) {
      return;
    }

    const timer = setInterval(() => {
      void simulateNextBall(matchId).catch((err: unknown) => {
        console.error(`Auto-simulation tick failed for match "${matchId}":`, err);
      });
    }, intervalMs);

    timer.unref();
    activeTimers.set(matchId, timer);
  }

  function stopAll(): void {
    for (const timer of activeTimers.values()) {
      clearInterval(timer);
    }
    activeTimers.clear();
  }

  return {
    async ensureDemoMatch() {
      const snapshot = await matchStore.ensureDemoMatch();
      return toMatchSummary(snapshot);
    },

    async listMatches() {
      const snapshots = await matchStore.listMatchSnapshots();
      return snapshots.map(toMatchSummary);
    },

    async getBallsSince(matchId, sinceSequence) {
      const result = await matchStore.getBallsSince(matchId, sinceSequence);
      if (!result.matchExists) {
        throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
      }
      const playerMap = new Map(result.players.map((player) => [player.id, player]));
      return result.balls.map((ball) => serializeBall(ball, playerMap));
    },

    simulateNextBall,
    startAutoSimulation,
    stopAll,
  };
}

export { DEMO_MATCH_ID };
