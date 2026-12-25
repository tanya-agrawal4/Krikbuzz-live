export type UserRole = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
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
  extraType: 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayerId: string | null;
  commentary: string;
  commentarySource?: 'deterministic' | 'ai' | 'fallback';
  createdAt: string;
}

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
  status: 'UPCOMING' | 'LIVE' | 'PAUSED' | 'COMPLETED';
  isDemo: boolean;
  currentCycleNumber: number;
  lastSequence: number;
  scorecard: MatchScorecard;
}

export interface SimulateBallResponse {
  ball: SerializedBall;
  match: Omit<MatchSummary, 'scorecard'>;
  scorecard: MatchScorecard;
  cycleStarted: boolean;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface TargetOverInfo {
  cycleId: string;
  cycleNumber: number;
  innings: 1 | 2;
  over: number;
  isOpen: boolean;
}

export interface PredictionItem {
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

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  correctCount: number;
  adjacentCount: number;
  settledCount: number;
}

export interface LeaderboardResponse {
  matchId: string;
  leaderboard: LeaderboardEntry[];
  targetOver: TargetOverInfo | null;
}

export interface UserPredictionsResponse {
  matchId: string;
  predictions: PredictionItem[];
  targetOver: TargetOverInfo | null;
}

export interface SubmitPredictionResponse {
  prediction: PredictionItem;
  targetOver: TargetOverInfo | null;
}

export interface ChatMessageItem {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface ChatHistoryResponse {
  matchId: string;
  messages: ChatMessageItem[];
}

export interface SendChatResponse {
  message: ChatMessageItem;
}

export interface AskMatchResponse {
  answer: string;
}

export interface InningsSummaryItem {
  id: string;
  matchId: string;
  cycleId: string;
  cycleNumber: number;
  innings: 1 | 2;
  summary: string;
  highlights: [string, string, string];
  source: 'ai' | 'fallback';
  createdAt: string;
}

export interface InningsSummariesResponse {
  matchId: string;
  summaries: InningsSummaryItem[];
}

export type AppView =
  'live' | 'scorecard' | 'feed' | 'predictions' | 'chat' | 'ask' | 'admin' | 'signin' | 'signup';
