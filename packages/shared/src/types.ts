export type UserRole = 'fan' | 'admin';

export interface UserDTO {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface PlayerDTO {
  id: string;
  matchId: string;
  team: string;
  name: string;
  shortName: string;
  role: 'batter' | 'bowler' | 'allrounder' | 'keeper';
  battingOrder: number;
}

export type MatchStatus = 'scheduled' | 'live' | 'completed';

export interface MatchDTO {
  id: string;
  title: string;
  shortTitle: string;
  venue: string;
  format: string;
  oversLimit: number;
  teamA: string;
  teamAShort: string;
  teamB: string;
  teamBShort: string;
  status: MatchStatus;
  currentCycle: number;
  currentInnings: number;
  tossSummary: string;
  battingTeam?: string;
  target?: number | null;
  lastSeq: number;
  createdAt: string;
  updatedAt: string;
}

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';

export type WicketType =
  | 'none'
  | 'bowled'
  | 'caught'
  | 'lbw'
  | 'runout'
  | 'stumped';

export interface BallEvent {
  id: string;
  matchId: string;
  cycle: number;
  seq: number;
  innings: number;
  over: number; // 0-indexed over number (0..19)
  ballInOver: number; // legal ball index within over (1..6) for legal balls; 0 or current legal count for extras
  isLegal: boolean;
  strikerId: string;
  strikerName: string;
  nonStrikerId: string;
  nonStrikerName: string;
  bowlerId: string;
  bowlerName: string;
  batRuns: number;
  extraType: ExtraType;
  extraRuns: number;
  totalRuns: number;
  wicketType: WicketType;
  playerOutId: string | null;
  playerOutName: string | null;
  commentary: string;
  commentarySource: 'pending' | 'template' | 'llm';
  timestamp: string;
  matchState?: {
    inningsComplete: boolean;
    matchComplete: boolean;
    target: number | null;
    resultText: string | null;
  };
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface PredictionDTO {
  id: string;
  userId: string;
  userName?: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number; // 0-indexed over predicted (displayed as Over {over + 1} to fans)
  bucket: PredictionBucket;
  actualRuns: number | null;
  points: number | null;
  scored: boolean;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictions: number;
  exactHits: number;
}

export interface ChatMessageDTO {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: string;
}

export interface InningsSummaryDTO {
  id: string;
  matchId: string;
  cycle: number;
  innings: number;
  battingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  summary: string;
  highlights: string[];
  source: 'llm' | 'template';
  createdAt: string;
}

export interface BatterStats {
  playerId: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string;
  battingOrder: number;
}

export interface BowlerStats {
  playerId: string;
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
  wides: number;
  noBalls: number;
}

export interface OverSummary {
  over: number; // 0-indexed
  label: string; // e.g. "Over 1"
  runs: number;
  wickets: number;
  bowlerName: string;
  balls: BallEvent[];
  isComplete: boolean;
}

export interface FallOfWicket {
  wicketNumber: number;
  runs: number;
  over: string;
  playerOutId: string;
  playerOutName: string;
  wicketType: WicketType;
  bowlerName: string;
}

export interface InningsScorecard {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  batters: BatterStats[];
  bowlers: BowlerStats[];
  fallOfWickets: FallOfWicket[];
  oversList: OverSummary[];
  currentOver: OverSummary | null;
  strikerId: string | null;
  nonStrikerId: string | null;
  currentBowlerId: string | null;
  partnership: {
    runs: number;
    balls: number;
    batterA: string | null;
    batterB: string | null;
  };
  lastWicket: FallOfWicket | null;
  fours: number;
  sixes: number;
  isComplete: boolean;
}

export interface MatchScorecard {
  matchId: string;
  cycle: number;
  innings: InningsScorecard[];
  currentInnings: number;
  target: number | null;
  requiredRuns: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  resultText: string | null;
  lastSeq: number;
  totalFours: number;
  totalSixes: number;
}

export type AskIntent =
  | 'top_scorer'
  | 'best_bowler'
  | 'score'
  | 'run_rate'
  | 'required_rate'
  | 'player_stats'
  | 'over_runs'
  | 'fours_and_sixes'
  | 'partnership'
  | 'last_wicket'
  | 'out_of_scope';

export interface AskClassification {
  intent: AskIntent;
  playerName?: string | null;
  over?: number | null; // 1-indexed over asked by user
  innings?: number | null; // 1 or 2
}

// WebSocket message union
export interface WsBallMessage extends BallEvent {
  type: 'ball';
}

export interface WsCommentaryMessage {
  type: 'commentary';
  matchId: string;
  cycle: number;
  seq: number;
  commentary: string;
  source: 'llm' | 'template';
  timestamp: string;
}

export interface WsChatMessage extends ChatMessageDTO {
  type: 'chat';
}

export interface WsLeaderboardMessage {
  type: 'leaderboard';
  matchId: string;
  cycle: number;
  leaderboard: LeaderboardEntry[];
  timestamp: string;
}

export interface WsPredictionLockMessage {
  type: 'prediction_lock';
  matchId: string;
  cycle: number;
  innings: number;
  lockedOver: number;
  nextPredictableOver: number | null;
  timestamp: string;
}

export interface WsInningsSummaryMessage {
  type: 'innings_summary';
  summary: InningsSummaryDTO;
}

export interface WsCaughtUpMessage {
  type: 'caught_up';
  matchId: string;
  replayedCount: number;
  lastSeq: number;
}

export interface WsErrorMessage {
  type: 'error';
  code: string;
  message: string;
}

export type WsServerMessage =
  | WsBallMessage
  | WsCommentaryMessage
  | WsChatMessage
  | WsLeaderboardMessage
  | WsPredictionLockMessage
  | WsInningsSummaryMessage
  | WsCaughtUpMessage
  | WsErrorMessage;
