import type {
  BallExtraType,
  CommentarySource,
  CycleStatus,
  MatchStatus,
  PlayerRole,
  TeamSide,
  WicketType,
} from '@prisma/client';

export interface MatchInfo {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  teamAShort: string;
  teamBShort: string;
  venue: string;
  format: string;
  oversPerInnings: number;
  status: MatchStatus;
  isDemo: boolean;
  currentCycleNumber: number;
  lastSequence: number;
}

export interface CycleInfo {
  id: string;
  matchId: string;
  cycleNumber: number;
  status: CycleStatus;
  winnerTeam: string | null;
  resultSummary: string | null;
  startedAt: Date;
  endedAt: Date | null;
}

export interface PlayerInfo {
  id: string;
  matchId: string;
  name: string;
  shortName: string;
  teamSide: TeamSide;
  role: PlayerRole;
  battingOrder: number;
}

export interface BallRecord {
  id: string;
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
  commentarySource?: CommentarySource;
  createdAt: Date;
}

export interface SerializedBall {
  id: string;
  matchId: string;
  cycleId: string;
  sequence: number;
  innings: number;
  overNumber: number;
  ballInOver: number;
  isLegalDelivery: boolean;
  batterId: string;
  batterName: string;
  nonStrikerId: string;
  bowlerId: string;
  bowlerName: string;
  runsOffBat: number;
  extraRuns: number;
  totalRuns: number;
  extraType: BallExtraType;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedPlayerId: string | null;
  commentary: string;
  commentarySource: 'deterministic' | 'ai' | 'fallback';
  createdAt: string;
}

export type DeliveryOutcome =
  | { kind: 'runs'; runs: 0 | 1 | 2 | 3 | 4 | 6 }
  | {
      kind: 'wicket';
      wicketType: WicketType;
      runsOffBat?: 0 | 1 | 2;
      dismissed?: 'striker' | 'non_striker';
    }
  | { kind: 'wide'; extraRuns?: number }
  | { kind: 'no_ball'; runsOffBat?: 0 | 1 | 2 | 3 | 4 | 6 };

export interface BatterStats {
  playerId: string;
  name: string;
  shortName: string;
  battingOrder: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string | null;
  isOnStrike: boolean;
  isAtCrease: boolean;
}

export interface BowlerStats {
  playerId: string;
  name: string;
  shortName: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
}

export interface InningsSummary {
  innings: 1 | 2;
  battingTeam: string;
  battingTeamShort: string;
  bowlingTeam: string;
  bowlingTeamShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  currentRunRate: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
  };
  isComplete: boolean;
  battingScorecard: BatterStats[];
  bowlingScorecard: BowlerStats[];
}

export interface MatchResult {
  winnerTeam: string | null;
  winnerTeamShort: string | null;
  resultSummary: string;
}

export interface MatchScorecard {
  cycleId: string;
  cycleNumber: number;
  currentInnings: 1 | 2;
  battingTeam: string;
  battingTeamShort: string;
  bowlingTeam: string;
  bowlingTeamShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  target: number | null;
  runsRemaining: number | null;
  ballsRemaining: number;
  currentRunRate: number;
  requiredRunRate: number | null;
  striker: BatterStats | null;
  nonStriker: BatterStats | null;
  currentBowler: BowlerStats | null;
  inningsSummaries: InningsSummary[];
  recentDeliveries: SerializedBall[];
  isMatchComplete: boolean;
  result: MatchResult | null;
}

export interface NextBallContext {
  innings: 1 | 2;
  overNumber: number;
  ballInOver: number;
  batterId: string;
  nonStrikerId: string;
  bowlerId: string;
}

export interface DraftBallInput {
  innings: 1 | 2;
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
  completesMatch: boolean;
  result: MatchResult | null;
}

export interface MatchSummary {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  teamAShort: string;
  teamBShort: string;
  venue: string;
  format: string;
  oversPerInnings: number;
  status: MatchStatus;
  isDemo: boolean;
  currentCycleNumber: number;
  lastSequence: number;
  scorecard: MatchScorecard;
}

export interface DeliveryCommittedEvent {
  matchId: string;
  cycleId: string;
  cycleNumber: number;
  cycleStarted: boolean;
  ball: SerializedBall;
  scorecard: MatchScorecard;
}
