import { describe, expect, it } from 'vitest';
import { DEMO_MATCH, DEMO_PLAYERS } from '../src/cricket/demoMatch.js';
import {
  buildDraftBall,
  calculateRunRate,
  computeCycleState,
  formatOvers,
} from '../src/cricket/engine.js';
import type {
  BallRecord,
  CycleInfo,
  DeliveryOutcome,
  MatchInfo,
  PlayerInfo,
} from '../src/cricket/types.js';

function createFixture(oversPerInnings = 2): {
  match: MatchInfo;
  cycle: CycleInfo;
  players: PlayerInfo[];
} {
  const match: MatchInfo = {
    ...DEMO_MATCH,
    oversPerInnings,
    status: 'LIVE',
    currentCycleNumber: 1,
    lastSequence: 0,
  };
  const cycle: CycleInfo = {
    id: 'cycle-1',
    matchId: match.id,
    cycleNumber: 1,
    status: 'IN_PROGRESS',
    winnerTeam: null,
    resultSummary: null,
    startedAt: new Date('2026-01-01T00:00:00.000Z'),
    endedAt: null,
  };
  const players: PlayerInfo[] = DEMO_PLAYERS.map((player, index) => ({
    id: `p-${index + 1}`,
    matchId: match.id,
    ...player,
  }));
  return { match, cycle, players };
}

function playOutcomes(
  match: MatchInfo,
  cycle: CycleInfo,
  players: PlayerInfo[],
  outcomes: DeliveryOutcome[],
): BallRecord[] {
  const balls: BallRecord[] = [];
  for (const outcome of outcomes) {
    const draft = buildDraftBall(match, cycle, players, balls, outcome);
    balls.push({
      id: `ball-${balls.length + 1}`,
      matchId: match.id,
      cycleId: cycle.id,
      sequence: balls.length + 1,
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
      createdAt: new Date(balls.length * 1000),
    });
  }
  return balls;
}

describe('Cricket engine — pure rules', () => {
  it('formats overs and run rates accurately', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(120)).toBe('20.0');

    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(12, 6)).toBe(12);
    expect(calculateRunRate(10, 4)).toBe(15);
  });

  it('does not count wides and no-balls as legal deliveries and completes over after 6 legal balls', () => {
    const { match, cycle, players } = createFixture(2);
    const balls = playOutcomes(match, cycle, players, [
      { kind: 'wide', extraRuns: 1 },
      { kind: 'runs', runs: 0 },
      { kind: 'no_ball', runsOffBat: 4 },
      { kind: 'runs', runs: 2 },
      { kind: 'runs', runs: 4 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 6 },
      { kind: 'runs', runs: 0 },
    ]);

    const { scorecard, nextBall } = computeCycleState(match, cycle, players, balls);

    expect(balls).toHaveLength(8);
    expect(scorecard.legalBalls).toBe(6);
    expect(scorecard.overs).toBe('1.0');
    // 1 (wd) + 0 + 5 (nb+4) + 2 + 4 + 0 + 6 + 0 = 18
    expect(scorecard.runs).toBe(18);
    expect(scorecard.currentRunRate).toBe(18);
    expect(nextBall?.overNumber).toBe(2);
    expect(nextBall?.ballInOver).toBe(1);
    expect(scorecard.inningsSummaries[0]?.extras).toEqual({ total: 2, wides: 1, noBalls: 1 });
  });

  it('rotates strike on odd runs, odd wide extras, no-ball odd runs, and end of over', () => {
    const { match, cycle, players } = createFixture(2);
    const homeOpener1 = players.find((p) => p.teamSide === 'HOME' && p.battingOrder === 1)!;
    const homeOpener2 = players.find((p) => p.teamSide === 'HOME' && p.battingOrder === 2)!;

    // Ball 1: 1 run -> opener 2 on strike
    let balls = playOutcomes(match, cycle, players, [{ kind: 'runs', runs: 1 }]);
    expect(computeCycleState(match, cycle, players, balls).scorecard.striker?.playerId).toBe(
      homeOpener2.id,
    );

    // Ball 2: wide(2) means 1 run ran -> rotates back to opener 1
    balls = playOutcomes(match, cycle, players, [
      { kind: 'runs', runs: 1 },
      { kind: 'wide', extraRuns: 2 },
    ]);
    expect(computeCycleState(match, cycle, players, balls).scorecard.striker?.playerId).toBe(
      homeOpener1.id,
    );

    // Ball 3: no-ball with 1 run off bat -> rotates to opener 2
    balls = playOutcomes(match, cycle, players, [
      { kind: 'runs', runs: 1 },
      { kind: 'wide', extraRuns: 2 },
      { kind: 'no_ball', runsOffBat: 1 },
    ]);
    expect(computeCycleState(match, cycle, players, balls).scorecard.striker?.playerId).toBe(
      homeOpener2.id,
    );

    // Complete over with 4 dots + a single on ball 6:
    // odd run on ball 6 rotates opener2->opener1, then end-of-over rotates opener1->opener2.
    balls = playOutcomes(match, cycle, players, [
      { kind: 'runs', runs: 1 },
      { kind: 'wide', extraRuns: 2 },
      { kind: 'no_ball', runsOffBat: 1 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 1 },
    ]);
    const endOfOver = computeCycleState(match, cycle, players, balls).scorecard;
    expect(endOfOver.overs).toBe('1.0');
    expect(endOfOver.striker?.playerId).toBe(homeOpener2.id);
    expect(endOfOver.nonStriker?.playerId).toBe(homeOpener1.id);
  });

  it('handles wickets, brings in next batter, and excludes run outs from bowler wickets', () => {
    const { match, cycle, players } = createFixture(2);
    const home1 = players.find((p) => p.teamSide === 'HOME' && p.battingOrder === 1)!;
    const home2 = players.find((p) => p.teamSide === 'HOME' && p.battingOrder === 2)!;
    const home3 = players.find((p) => p.teamSide === 'HOME' && p.battingOrder === 3)!;
    const home4 = players.find((p) => p.teamSide === 'HOME' && p.battingOrder === 4)!;

    const balls = playOutcomes(match, cycle, players, [
      { kind: 'wicket', wicketType: 'BOWLED' },
      { kind: 'wicket', wicketType: 'RUN_OUT', dismissed: 'striker' },
    ]);

    const { scorecard } = computeCycleState(match, cycle, players, balls);
    const batters = scorecard.inningsSummaries[0]!.battingScorecard;
    const bowler = scorecard.inningsSummaries[0]!.bowlingScorecard[0]!;

    expect(scorecard.wickets).toBe(2);
    expect(batters.find((b) => b.playerId === home1.id)?.isOut).toBe(true);
    expect(batters.find((b) => b.playerId === home3.id)?.isOut).toBe(true);
    expect(batters.find((b) => b.playerId === home3.id)?.dismissal).toBe('run out');
    expect(scorecard.striker?.playerId).toBe(home4.id);
    expect(scorecard.nonStriker?.playerId).toBe(home2.id);
    // Only the bowled dismissal counts as a bowler wicket.
    expect(bowler.wickets).toBe(1);
    expect(bowler.legalBalls).toBe(2);
  });

  it('transitions to innings 2 with target and computes required run rate', () => {
    const { match, cycle, players } = createFixture(1);
    const balls = playOutcomes(match, cycle, players, [
      { kind: 'runs', runs: 4 },
      { kind: 'runs', runs: 2 },
      { kind: 'runs', runs: 1 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 6 },
      { kind: 'runs', runs: 1 },
    ]);

    const { scorecard, nextBall } = computeCycleState(match, cycle, players, balls);
    expect(scorecard.currentInnings).toBe(2);
    expect(scorecard.battingTeam).toBe('Australia');
    expect(scorecard.target).toBe(15);
    expect(scorecard.runsRemaining).toBe(15);
    expect(scorecard.requiredRunRate).toBe(15);
    expect(nextBall?.innings).toBe(2);
    expect(nextBall?.overNumber).toBe(1);
    expect(nextBall?.ballInOver).toBe(1);
  });

  it('detects all-out innings completion and match win by wickets when chasing', () => {
    const { match, cycle, players } = createFixture(5);
    const outcomes: DeliveryOutcome[] = [
      { kind: 'runs', runs: 6 },
      ...Array.from({ length: 10 }, (): DeliveryOutcome => ({
        kind: 'wicket',
        wicketType: 'CAUGHT',
      })),
      // Innings 2 target is 7
      { kind: 'runs', runs: 4 },
      { kind: 'runs', runs: 4 },
    ];

    const balls = playOutcomes(match, cycle, players, outcomes);
    const { scorecard, nextBall } = computeCycleState(match, cycle, players, balls);

    expect(scorecard.isMatchComplete).toBe(true);
    expect(nextBall).toBeNull();
    expect(scorecard.result).toEqual({
      winnerTeam: 'Australia',
      winnerTeamShort: 'AUS',
      resultSummary: 'Australia won by 10 wickets',
    });
  });

  it('detects win by runs and tie when innings 2 ends without reaching target', () => {
    const { match, cycle, players } = createFixture(1);
    const winByRunsBalls = playOutcomes(match, cycle, players, [
      { kind: 'runs', runs: 4 },
      { kind: 'runs', runs: 4 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      // Innings 2 scores 5 -> India wins by 3 runs
      { kind: 'runs', runs: 2 },
      { kind: 'runs', runs: 2 },
      { kind: 'runs', runs: 1 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
    ]);
    expect(computeCycleState(match, cycle, players, winByRunsBalls).scorecard.result).toEqual({
      winnerTeam: 'India',
      winnerTeamShort: 'IND',
      resultSummary: 'India won by 3 runs',
    });

    const tieBalls = playOutcomes(match, cycle, players, [
      { kind: 'runs', runs: 1 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      // Innings 2 ties at 1
      { kind: 'runs', runs: 1 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
      { kind: 'runs', runs: 0 },
    ]);
    expect(computeCycleState(match, cycle, players, tieBalls).scorecard.result).toEqual({
      winnerTeam: null,
      winnerTeamShort: null,
      resultSummary: 'Match tied',
    });
  });

  it('keeps batter balls faced and bowler economy accurate across wides and no-balls', () => {
    const { match, cycle, players } = createFixture(2);
    const opener1 = players.find((p) => p.teamSide === 'HOME' && p.battingOrder === 1)!;

    const balls = playOutcomes(match, cycle, players, [
      { kind: 'wide', extraRuns: 1 },
      { kind: 'no_ball', runsOffBat: 4 },
      { kind: 'runs', runs: 6 },
      { kind: 'runs', runs: 2 },
    ]);

    const { scorecard } = computeCycleState(match, cycle, players, balls);
    const openerStats = scorecard.inningsSummaries[0]!.battingScorecard.find(
      (b) => b.playerId === opener1.id,
    )!;
    const bowlerStats = scorecard.inningsSummaries[0]!.bowlingScorecard[0]!;

    // Wide is NOT faced; no-ball + 6 + 2 = 3 balls faced, 12 runs (4+6+2).
    expect(openerStats.balls).toBe(3);
    expect(openerStats.runs).toBe(12);
    expect(openerStats.fours).toBe(1);
    expect(openerStats.sixes).toBe(1);
    expect(openerStats.strikeRate).toBe(400);

    // Bowler: 2 legal balls (0.2), conceded 1 (wd) + 5 (nb+4) + 6 + 2 = 14 runs.
    expect(bowlerStats.legalBalls).toBe(2);
    expect(bowlerStats.overs).toBe('0.2');
    expect(bowlerStats.runsConceded).toBe(14);
    expect(bowlerStats.wides).toBe(1);
    expect(bowlerStats.noBalls).toBe(1);
    expect(bowlerStats.economy).toBe(42);
  });
});
