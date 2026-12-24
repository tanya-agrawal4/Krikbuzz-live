import type { BallExtraType, TeamSide, WicketType } from '@prisma/client';
import type {
  BallRecord,
  BatterStats,
  BowlerStats,
  CycleInfo,
  DeliveryOutcome,
  DraftBallInput,
  InningsSummary,
  MatchInfo,
  MatchResult,
  MatchScorecard,
  NextBallContext,
  PlayerInfo,
  SerializedBall,
} from './types.js';

const MAX_WICKETS = 10;
const BALLS_PER_OVER = 6;
const RECENT_DELIVERIES_LIMIT = 12;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / BALLS_PER_OVER);
  const ballsInCurrentOver = legalBalls % BALLS_PER_OVER;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  return round2((runs * BALLS_PER_OVER) / legalBalls);
}

function mapCommentarySource(
  source: BallRecord['commentarySource'],
): SerializedBall['commentarySource'] {
  switch (source) {
    case 'AI':
      return 'ai';
    case 'FALLBACK':
      return 'fallback';
    default:
      return 'deterministic';
  }
}

export function serializeBall(
  ball: BallRecord,
  playerMap: Map<string, PlayerInfo>,
): SerializedBall {
  return {
    id: ball.id,
    matchId: ball.matchId,
    cycleId: ball.cycleId,
    sequence: ball.sequence,
    innings: ball.innings,
    overNumber: ball.overNumber,
    ballInOver: ball.ballInOver,
    isLegalDelivery: ball.isLegalDelivery,
    batterId: ball.batterId,
    batterName: playerMap.get(ball.batterId)?.shortName ?? 'Unknown',
    nonStrikerId: ball.nonStrikerId,
    bowlerId: ball.bowlerId,
    bowlerName: playerMap.get(ball.bowlerId)?.shortName ?? 'Unknown',
    runsOffBat: ball.runsOffBat,
    extraRuns: ball.extraRuns,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedPlayerId: ball.dismissedPlayerId,
    commentary: ball.commentary,
    commentarySource: mapCommentarySource(ball.commentarySource),
    createdAt: ball.createdAt.toISOString(),
  };
}

function getTeamPlayers(players: PlayerInfo[], side: TeamSide): PlayerInfo[] {
  return players
    .filter((player) => player.teamSide === side)
    .sort((a, b) => a.battingOrder - b.battingOrder);
}

function getBowlingAttack(players: PlayerInfo[], side: TeamSide): PlayerInfo[] {
  const team = getTeamPlayers(players, side);
  const bowlersAndAllRounders = team.filter(
    (player) => player.role === 'BOWLER' || player.role === 'ALL_ROUNDER',
  );
  const candidates = bowlersAndAllRounders.length >= 2 ? bowlersAndAllRounders : team;
  return [...candidates].sort((a, b) => b.battingOrder - a.battingOrder);
}

function formatWicketLabel(wicketType: WicketType | null, bowlerShortName: string): string {
  switch (wicketType) {
    case 'BOWLED':
      return `b ${bowlerShortName}`;
    case 'CAUGHT':
      return `c field b ${bowlerShortName}`;
    case 'LBW':
      return `lbw b ${bowlerShortName}`;
    case 'STUMPED':
      return `st wk b ${bowlerShortName}`;
    case 'HIT_WICKET':
      return `hit wicket b ${bowlerShortName}`;
    case 'RUN_OUT':
      return 'run out';
    default:
      return 'out';
  }
}

export function formatDeliveryCommentary(input: {
  bowler: PlayerInfo;
  batter: PlayerInfo;
  runsOffBat: number;
  extraRuns: number;
  extraType: BallExtraType;
  isWicket: boolean;
  wicketType: WicketType | null;
}): string {
  const prefix = `${input.bowler.shortName} to ${input.batter.shortName}`;

  if (input.isWicket) {
    const label =
      input.wicketType === 'RUN_OUT'
        ? 'OUT! Run out!'
        : `OUT! ${input.wicketType?.replace('_', ' ') ?? 'WICKET'}!`;
    return `${prefix}, ${label}`;
  }

  if (input.extraType === 'WIDE') {
    const extraSuffix = input.extraRuns > 1 ? ` (${input.extraRuns} wides)` : '';
    return `${prefix}, wide ball${extraSuffix}.`;
  }

  if (input.extraType === 'NO_BALL') {
    if (input.runsOffBat === 0) {
      return `${prefix}, no-ball! Free hit coming up.`;
    }
    if (input.runsOffBat === 4) {
      return `${prefix}, no-ball and FOUR! Free hit coming up.`;
    }
    if (input.runsOffBat === 6) {
      return `${prefix}, no-ball and SIX! Free hit coming up.`;
    }
    return `${prefix}, no-ball and ${input.runsOffBat} run${input.runsOffBat === 1 ? '' : 's'}! Free hit coming up.`;
  }

  switch (input.runsOffBat) {
    case 0:
      return `${prefix}, no run.`;
    case 1:
      return `${prefix}, 1 run.`;
    case 2:
      return `${prefix}, 2 runs.`;
    case 3:
      return `${prefix}, 3 runs, good running.`;
    case 4:
      return `${prefix}, FOUR! Punched cleanly to the boundary.`;
    case 6:
      return `${prefix}, SIX! Launched high over the ropes.`;
    default:
      return `${prefix}, ${input.runsOffBat} runs.`;
  }
}

export function computeMatchResult(
  match: MatchInfo,
  innings1Runs: number,
  innings2Runs: number,
  innings2Wickets: number,
): MatchResult {
  const target = innings1Runs + 1;

  if (innings2Runs >= target) {
    const wicketsLeft = MAX_WICKETS - innings2Wickets;
    const unit = wicketsLeft === 1 ? 'wicket' : 'wickets';
    return {
      winnerTeam: match.teamB,
      winnerTeamShort: match.teamBShort,
      resultSummary: `${match.teamB} won by ${wicketsLeft} ${unit}`,
    };
  }

  if (innings2Runs === innings1Runs) {
    return {
      winnerTeam: null,
      winnerTeamShort: null,
      resultSummary: 'Match tied',
    };
  }

  const runMargin = innings1Runs - innings2Runs;
  const unit = runMargin === 1 ? 'run' : 'runs';
  return {
    winnerTeam: match.teamA,
    winnerTeamShort: match.teamAShort,
    resultSummary: `${match.teamA} won by ${runMargin} ${unit}`,
  };
}

interface InternalInningsState {
  innings: 1 | 2;
  battingSide: TeamSide;
  bowlingSide: TeamSide;
  battingOrder: PlayerInfo[];
  bowlingAttack: PlayerInfo[];
  runs: number;
  wickets: number;
  legalBalls: number;
  wides: number;
  noBalls: number;
  strikerId: string;
  nonStrikerId: string;
  nextBatterIndex: number;
  isComplete: boolean;
  batterMap: Map<string, BatterStats>;
  bowlerMap: Map<string, BowlerStats>;
}

function initInningsState(innings: 1 | 2, players: PlayerInfo[]): InternalInningsState {
  const battingSide: TeamSide = innings === 1 ? 'HOME' : 'AWAY';
  const bowlingSide: TeamSide = innings === 1 ? 'AWAY' : 'HOME';
  const battingOrder = getTeamPlayers(players, battingSide);
  const bowlingAttack = getBowlingAttack(players, bowlingSide);

  if (battingOrder.length < 2 || bowlingAttack.length < 1) {
    throw new Error(`Match requires at least 2 batters and 1 bowler for innings ${innings}`);
  }

  const batterMap = new Map<string, BatterStats>();
  for (const player of battingOrder) {
    batterMap.set(player.id, {
      playerId: player.id,
      name: player.name,
      shortName: player.shortName,
      battingOrder: player.battingOrder,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      isOut: false,
      dismissal: null,
      isOnStrike: false,
      isAtCrease: false,
    });
  }

  const bowlerMap = new Map<string, BowlerStats>();
  for (const bowler of bowlingAttack) {
    bowlerMap.set(bowler.id, {
      playerId: bowler.id,
      name: bowler.name,
      shortName: bowler.shortName,
      legalBalls: 0,
      overs: '0.0',
      runsConceded: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      economy: 0,
    });
  }

  return {
    innings,
    battingSide,
    bowlingSide,
    battingOrder,
    bowlingAttack,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    wides: 0,
    noBalls: 0,
    strikerId: battingOrder[0]!.id,
    nonStrikerId: battingOrder[1]!.id,
    nextBatterIndex: 2,
    isComplete: false,
    batterMap,
    bowlerMap,
  };
}

function getBowlerForOver(state: InternalInningsState, overNumber: number): PlayerInfo {
  const index = (overNumber - 1) % state.bowlingAttack.length;
  return state.bowlingAttack[index]!;
}

function applyBallToInnings(
  state: InternalInningsState,
  ball: Pick<
    BallRecord,
    | 'batterId'
    | 'nonStrikerId'
    | 'bowlerId'
    | 'isLegalDelivery'
    | 'runsOffBat'
    | 'extraRuns'
    | 'totalRuns'
    | 'extraType'
    | 'isWicket'
    | 'wicketType'
    | 'dismissedPlayerId'
  >,
  maxLegalBalls: number,
  target: number | null,
  playerMap: Map<string, PlayerInfo>,
): void {
  state.runs += ball.totalRuns;

  if (ball.isLegalDelivery) {
    state.legalBalls += 1;
  }
  if (ball.extraType === 'WIDE') {
    state.wides += ball.extraRuns;
  }
  if (ball.extraType === 'NO_BALL') {
    state.noBalls += 1;
  }

  const batter = state.batterMap.get(ball.batterId);
  if (batter) {
    if (ball.extraType !== 'WIDE') {
      batter.balls += 1;
    }
    batter.runs += ball.runsOffBat;
    if (ball.runsOffBat === 4) {
      batter.fours += 1;
    }
    if (ball.runsOffBat === 6) {
      batter.sixes += 1;
    }
    batter.strikeRate = batter.balls > 0 ? round2((batter.runs * 100) / batter.balls) : 0;
  }

  let bowler = state.bowlerMap.get(ball.bowlerId);
  if (!bowler) {
    const bowlerInfo = playerMap.get(ball.bowlerId);
    if (bowlerInfo) {
      bowler = {
        playerId: bowlerInfo.id,
        name: bowlerInfo.name,
        shortName: bowlerInfo.shortName,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        economy: 0,
      };
      state.bowlerMap.set(bowler.playerId, bowler);
    }
  }
  if (bowler) {
    bowler.runsConceded += ball.totalRuns;
    if (ball.isLegalDelivery) {
      bowler.legalBalls += 1;
      bowler.overs = formatOvers(bowler.legalBalls);
    }
    if (ball.extraType === 'WIDE') {
      bowler.wides += ball.extraRuns;
    }
    if (ball.extraType === 'NO_BALL') {
      bowler.noBalls += 1;
    }
    if (ball.isWicket && ball.wicketType !== 'RUN_OUT') {
      bowler.wickets += 1;
    }
    bowler.economy = calculateRunRate(bowler.runsConceded, bowler.legalBalls);
  }

  // Rotate strike for odd runs actually run between the wickets.
  const ranRuns = ball.extraType === 'WIDE' ? Math.max(0, ball.extraRuns - 1) : ball.runsOffBat;
  if (ranRuns % 2 === 1) {
    const prevStriker = state.strikerId;
    state.strikerId = state.nonStrikerId;
    state.nonStrikerId = prevStriker;
  }

  // Handle wicket and bring in next batter.
  if (ball.isWicket) {
    state.wickets += 1;
    const dismissedId = ball.dismissedPlayerId ?? ball.batterId;
    const dismissedBatter = state.batterMap.get(dismissedId);
    if (dismissedBatter) {
      dismissedBatter.isOut = true;
      dismissedBatter.dismissal = formatWicketLabel(
        ball.wicketType,
        playerMap.get(ball.bowlerId)?.shortName ?? 'bowler',
      );
    }

    const nextBatter = state.battingOrder[state.nextBatterIndex];
    if (nextBatter && state.wickets < MAX_WICKETS) {
      if (dismissedId === state.strikerId) {
        state.strikerId = nextBatter.id;
      } else {
        state.nonStrikerId = nextBatter.id;
      }
      state.nextBatterIndex += 1;
    }
  }

  const targetReached = target !== null && state.runs >= target;
  const allOut = state.wickets >= MAX_WICKETS;
  const oversFinished = state.legalBalls >= maxLegalBalls;

  if (targetReached || allOut || oversFinished) {
    state.isComplete = true;
    return;
  }

  // End-of-over strike rotation only after a legal delivery completes the over.
  if (ball.isLegalDelivery && state.legalBalls > 0 && state.legalBalls % BALLS_PER_OVER === 0) {
    const prevStriker = state.strikerId;
    state.strikerId = state.nonStrikerId;
    state.nonStrikerId = prevStriker;
  }
}

function finalizeInningsSummary(match: MatchInfo, state: InternalInningsState): InningsSummary {
  const battingTeam = state.battingSide === 'HOME' ? match.teamA : match.teamB;
  const battingTeamShort = state.battingSide === 'HOME' ? match.teamAShort : match.teamBShort;
  const bowlingTeam = state.bowlingSide === 'HOME' ? match.teamA : match.teamB;
  const bowlingTeamShort = state.bowlingSide === 'HOME' ? match.teamAShort : match.teamBShort;

  const battingScorecard = [...state.batterMap.values()].map((batter) => {
    const isAtCrease =
      !state.isComplete &&
      !batter.isOut &&
      (batter.playerId === state.strikerId || batter.playerId === state.nonStrikerId);
    return {
      ...batter,
      isAtCrease,
      isOnStrike: isAtCrease && batter.playerId === state.strikerId,
    };
  });

  const bowlingScorecard = [...state.bowlerMap.values()].filter(
    (bowler) =>
      bowler.legalBalls > 0 || bowler.runsConceded > 0 || bowler.wides > 0 || bowler.noBalls > 0,
  );

  return {
    innings: state.innings,
    battingTeam,
    battingTeamShort,
    bowlingTeam,
    bowlingTeamShort,
    runs: state.runs,
    wickets: state.wickets,
    legalBalls: state.legalBalls,
    overs: formatOvers(state.legalBalls),
    currentRunRate: calculateRunRate(state.runs, state.legalBalls),
    extras: {
      total: state.wides + state.noBalls,
      wides: state.wides,
      noBalls: state.noBalls,
    },
    isComplete: state.isComplete,
    battingScorecard,
    bowlingScorecard,
  };
}

export interface ComputedCycleState {
  scorecard: MatchScorecard;
  nextBall: NextBallContext | null;
}

export function computeCycleState(
  match: MatchInfo,
  cycle: Pick<CycleInfo, 'id' | 'cycleNumber'>,
  players: PlayerInfo[],
  cycleBalls: BallRecord[],
): ComputedCycleState {
  const maxLegalBalls = match.oversPerInnings * BALLS_PER_OVER;
  const playerMap = new Map(players.map((player) => [player.id, player]));

  const orderedBalls = [...cycleBalls].sort((a, b) => a.sequence - b.sequence);
  const innings1 = initInningsState(1, players);
  const innings2 = initInningsState(2, players);
  let hasInnings2Ball = false;

  for (const ball of orderedBalls) {
    if (ball.innings === 1) {
      applyBallToInnings(innings1, ball, maxLegalBalls, null, playerMap);
    } else if (ball.innings === 2) {
      hasInnings2Ball = true;
      applyBallToInnings(innings2, ball, maxLegalBalls, innings1.runs + 1, playerMap);
    }
  }

  const innings1Summary = finalizeInningsSummary(match, innings1);
  const innings2Summary = finalizeInningsSummary(match, innings2);

  const isInnings2Active = innings1.isComplete || hasInnings2Ball;
  const activeState = isInnings2Active ? innings2 : innings1;
  const activeSummary = isInnings2Active ? innings2Summary : innings1Summary;
  const target = innings1.isComplete ? innings1.runs + 1 : null;
  const isMatchComplete = innings1.isComplete && innings2.isComplete;

  const result = isMatchComplete
    ? computeMatchResult(match, innings1.runs, innings2.runs, innings2.wickets)
    : null;

  const runsRemaining =
    isInnings2Active && target !== null ? Math.max(0, target - innings2.runs) : null;
  const ballsRemaining = Math.max(0, maxLegalBalls - activeState.legalBalls);
  const requiredRunRate =
    isInnings2Active && target !== null && !isMatchComplete && ballsRemaining > 0
      ? calculateRunRate(runsRemaining ?? 0, ballsRemaining)
      : isInnings2Active && target !== null && (runsRemaining ?? 0) === 0
        ? 0
        : null;

  const nextOverNumber = Math.floor(activeState.legalBalls / BALLS_PER_OVER) + 1;
  const nextBallInOver = (activeState.legalBalls % BALLS_PER_OVER) + 1;
  const currentBowlerInfo = isMatchComplete ? null : getBowlerForOver(activeState, nextOverNumber);

  const striker = activeSummary.battingScorecard.find((b) => b.isOnStrike) ?? null;
  const nonStriker =
    activeSummary.battingScorecard.find((b) => b.isAtCrease && !b.isOnStrike) ?? null;
  const currentBowler = currentBowlerInfo
    ? (activeState.bowlerMap.get(currentBowlerInfo.id) ?? null)
    : null;

  const recentDeliveries = orderedBalls
    .slice(-RECENT_DELIVERIES_LIMIT)
    .reverse()
    .map((ball) => serializeBall(ball, playerMap));

  const inningsSummaries = isInnings2Active
    ? [innings1Summary, innings2Summary]
    : [innings1Summary];

  const scorecard: MatchScorecard = {
    cycleId: cycle.id,
    cycleNumber: cycle.cycleNumber,
    currentInnings: activeSummary.innings,
    battingTeam: activeSummary.battingTeam,
    battingTeamShort: activeSummary.battingTeamShort,
    bowlingTeam: activeSummary.bowlingTeam,
    bowlingTeamShort: activeSummary.bowlingTeamShort,
    runs: activeSummary.runs,
    wickets: activeSummary.wickets,
    legalBalls: activeSummary.legalBalls,
    overs: activeSummary.overs,
    target,
    runsRemaining,
    ballsRemaining,
    currentRunRate: activeSummary.currentRunRate,
    requiredRunRate,
    striker,
    nonStriker,
    currentBowler,
    inningsSummaries,
    recentDeliveries,
    isMatchComplete,
    result,
  };

  const nextBall: NextBallContext | null =
    isMatchComplete || !currentBowlerInfo
      ? null
      : {
          innings: activeState.innings,
          overNumber: nextOverNumber,
          ballInOver: nextBallInOver,
          batterId: activeState.strikerId,
          nonStrikerId: activeState.nonStrikerId,
          bowlerId: currentBowlerInfo.id,
        };

  return { scorecard, nextBall };
}

export function buildDraftBall(
  match: MatchInfo,
  cycle: Pick<CycleInfo, 'id' | 'cycleNumber'>,
  players: PlayerInfo[],
  cycleBalls: BallRecord[],
  outcome: DeliveryOutcome,
): DraftBallInput {
  const { scorecard, nextBall } = computeCycleState(match, cycle, players, cycleBalls);

  if (!nextBall) {
    throw new Error('Cannot generate a delivery for a completed match cycle');
  }

  const playerMap = new Map(players.map((player) => [player.id, player]));
  const batter = playerMap.get(nextBall.batterId);
  const bowler = playerMap.get(nextBall.bowlerId);

  if (!batter || !bowler) {
    throw new Error('Active batter or bowler not found in match roster');
  }

  let isLegalDelivery = true;
  let runsOffBat = 0;
  let extraRuns = 0;
  let extraType: BallExtraType = 'NONE';
  let isWicket = false;
  let wicketType: WicketType | null = null;
  let dismissedPlayerId: string | null = null;

  switch (outcome.kind) {
    case 'runs':
      runsOffBat = outcome.runs;
      break;
    case 'wide':
      isLegalDelivery = false;
      extraType = 'WIDE';
      extraRuns = Math.max(1, outcome.extraRuns ?? 1);
      break;
    case 'no_ball':
      isLegalDelivery = false;
      extraType = 'NO_BALL';
      extraRuns = 1;
      runsOffBat = outcome.runsOffBat ?? 0;
      break;
    case 'wicket':
      isLegalDelivery = true;
      isWicket = true;
      wicketType = outcome.wicketType;
      runsOffBat = outcome.wicketType === 'RUN_OUT' ? (outcome.runsOffBat ?? 0) : 0;
      dismissedPlayerId =
        outcome.dismissed === 'non_striker' ? nextBall.nonStrikerId : nextBall.batterId;
      break;
  }

  const totalRuns = runsOffBat + extraRuns;
  const commentary = formatDeliveryCommentary({
    bowler,
    batter,
    runsOffBat,
    extraRuns,
    extraType,
    isWicket,
    wicketType,
  });

  // Preview post-ball state purely to know whether this delivery finishes the match.
  const previewBall: BallRecord = {
    id: '__preview__',
    matchId: match.id,
    cycleId: cycle.id,
    sequence: cycleBalls.length > 0 ? Math.max(...cycleBalls.map((ball) => ball.sequence)) + 1 : 1,
    innings: nextBall.innings,
    overNumber: nextBall.overNumber,
    ballInOver: nextBall.ballInOver,
    isLegalDelivery,
    batterId: nextBall.batterId,
    nonStrikerId: nextBall.nonStrikerId,
    bowlerId: nextBall.bowlerId,
    runsOffBat,
    extraRuns,
    totalRuns,
    extraType,
    isWicket,
    wicketType,
    dismissedPlayerId,
    commentary,
    createdAt: new Date(0),
  };

  const afterState = computeCycleState(match, cycle, players, [...cycleBalls, previewBall]);

  // Guard against impossible states if an innings was somehow completed before this call.
  if (scorecard.isMatchComplete) {
    throw new Error('Cannot apply delivery to a completed match');
  }

  return {
    innings: nextBall.innings,
    overNumber: nextBall.overNumber,
    ballInOver: nextBall.ballInOver,
    isLegalDelivery,
    batterId: nextBall.batterId,
    nonStrikerId: nextBall.nonStrikerId,
    bowlerId: nextBall.bowlerId,
    runsOffBat,
    extraRuns,
    totalRuns,
    extraType,
    isWicket,
    wicketType,
    dismissedPlayerId,
    commentary,
    completesMatch: afterState.scorecard.isMatchComplete,
    result: afterState.scorecard.result,
  };
}

const WICKET_TYPES: WicketType[] = ['BOWLED', 'CAUGHT', 'LBW', 'RUN_OUT', 'STUMPED'];

export function createOutcomeGenerator(rng: () => number = Math.random): () => DeliveryOutcome {
  return () => {
    const roll = rng();
    if (roll < 0.3) return { kind: 'runs', runs: 0 };
    if (roll < 0.62) return { kind: 'runs', runs: 1 };
    if (roll < 0.72) return { kind: 'runs', runs: 2 };
    if (roll < 0.74) return { kind: 'runs', runs: 3 };
    if (roll < 0.85) return { kind: 'runs', runs: 4 };
    if (roll < 0.9) return { kind: 'runs', runs: 6 };
    if (roll < 0.935) return { kind: 'wide', extraRuns: 1 };
    if (roll < 0.955) return { kind: 'no_ball', runsOffBat: rng() < 0.4 ? 1 : 0 };
    const wicketIndex = Math.min(WICKET_TYPES.length - 1, Math.floor(rng() * WICKET_TYPES.length));
    return { kind: 'wicket', wicketType: WICKET_TYPES[wicketIndex]! };
  };
}
