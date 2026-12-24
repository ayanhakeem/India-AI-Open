import { Prisma, PrismaClient } from '@prisma/client';
import {
  scorePrediction,
  type BallEvent,
  type ChatMessageDTO,
  type ExtraType,
  type InningsSummaryDTO,
  type LeaderboardEntry,
  type MatchDTO,
  type MatchStatus,
  type PlayerDTO,
  type PredictionBucket,
  type PredictionDTO,
  type UserDTO,
  type UserRole,
  type WicketType,
} from '@krikbuzz/shared';
import { AppError } from './errors.js';

export interface StoredUser extends UserDTO {
  passwordHash: string;
}

export interface CreateBallInput {
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  ballInOver: number;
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
  nextCycle?: number;
  nextInnings?: number;
  nextTarget?: number | null;
}

export interface CreatePredictionInput {
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
}

export interface PushSubscriptionRecord {
  id: string;
  userId: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface DataStore {
  // Users
  findUserByEmail(email: string): Promise<StoredUser | null>;
  findUserById(id: string): Promise<StoredUser | null>;
  createUser(input: {
    email: string;
    passwordHash: string;
    name: string;
    role: UserRole;
  }): Promise<StoredUser>;

  // Matches & players
  listMatches(): Promise<MatchDTO[]>;
  getMatchById(id: string): Promise<MatchDTO | null>;
  getMatchWithMeta(id: string): Promise<(MatchDTO & { firstInningsBattingTeam: string }) | null>;
  getPlayersByMatch(matchId: string): Promise<PlayerDTO[]>;
  updateMatchState(
    matchId: string,
    patch: {
      status?: MatchStatus;
      currentCycle?: number;
      currentInnings?: number;
      target?: number | null;
    }
  ): Promise<MatchDTO>;

  // Balls
  getBallsSince(matchId: string, sinceSeq: number, limit?: number): Promise<BallEvent[]>;
  getBallsForCycle(matchId: string, cycle: number): Promise<BallEvent[]>;
  getLastBall(matchId: string): Promise<BallEvent | null>;
  appendBallAtomic(input: CreateBallInput): Promise<{ ball: BallEvent; match: MatchDTO }>;
  updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: 'llm' | 'template'
  ): Promise<void>;

  // Predictions & leaderboard
  createPredictionAtomic(input: CreatePredictionInput): Promise<PredictionDTO>;
  getUserPredictions(matchId: string, cycle: number, userId: string): Promise<PredictionDTO[]>;
  scoreOverPredictionsIdempotent(
    matchId: string,
    cycle: number,
    innings: number,
    over: number,
    actualRuns: number
  ): Promise<{ scoredCount: number; leaderboard: LeaderboardEntry[] }>;
  getLeaderboard(matchId: string, cycle: number): Promise<LeaderboardEntry[]>;

  // Chat
  createChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    userRole: UserRole;
    text: string;
  }): Promise<ChatMessageDTO>;
  getRecentChatMessages(matchId: string, limit?: number): Promise<ChatMessageDTO[]>;

  // Innings summaries
  upsertInningsSummary(input: Omit<InningsSummaryDTO, 'id' | 'createdAt'>): Promise<InningsSummaryDTO>;
  getInningsSummaries(matchId: string, cycle: number): Promise<InningsSummaryDTO[]>;

  // Push subscriptions
  savePushSubscription(input: {
    userId: string | null;
    endpoint: string;
    p256dh: string;
    auth: string;
  }): Promise<PushSubscriptionRecord>;
  listPushSubscriptions(): Promise<PushSubscriptionRecord[]>;
  deletePushSubscription(endpoint: string): Promise<void>;
}

function mapMatch(row: {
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
  status: string;
  currentCycle: number;
  currentInnings: number;
  firstInningsBattingTeam: string;
  tossSummary: string;
  target: number | null;
  lastSeq: number;
  createdAt: Date;
  updatedAt: Date;
}): MatchDTO & { firstInningsBattingTeam: string } {
  const battingTeam =
    row.currentInnings === 1
      ? row.firstInningsBattingTeam
      : row.firstInningsBattingTeam === row.teamA
        ? row.teamB
        : row.teamA;
  return {
    id: row.id,
    title: row.title,
    shortTitle: row.shortTitle,
    venue: row.venue,
    format: row.format,
    oversLimit: row.oversLimit,
    teamA: row.teamA,
    teamAShort: row.teamAShort,
    teamB: row.teamB,
    teamBShort: row.teamBShort,
    status: row.status as MatchStatus,
    currentCycle: row.currentCycle,
    currentInnings: row.currentInnings,
    firstInningsBattingTeam: row.firstInningsBattingTeam,
    battingTeam,
    tossSummary: row.tossSummary,
    target: row.target,
    lastSeq: row.lastSeq,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapBall(row: {
  id: string;
  matchId: string;
  cycle: number;
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  strikerId: string;
  strikerName: string;
  nonStrikerId: string;
  nonStrikerName: string;
  bowlerId: string;
  bowlerName: string;
  batRuns: number;
  extraType: string;
  extraRuns: number;
  totalRuns: number;
  wicketType: string;
  playerOutId: string | null;
  playerOutName: string | null;
  commentary: string;
  commentarySource: string;
  timestamp: Date;
}): BallEvent {
  return {
    id: row.id,
    matchId: row.matchId,
    cycle: row.cycle,
    seq: row.seq,
    innings: row.innings,
    over: row.over,
    ballInOver: row.ballInOver,
    isLegal: row.isLegal,
    strikerId: row.strikerId,
    strikerName: row.strikerName,
    nonStrikerId: row.nonStrikerId,
    nonStrikerName: row.nonStrikerName,
    bowlerId: row.bowlerId,
    bowlerName: row.bowlerName,
    batRuns: row.batRuns,
    extraType: row.extraType as ExtraType,
    extraRuns: row.extraRuns,
    totalRuns: row.totalRuns,
    wicketType: row.wicketType as WicketType,
    playerOutId: row.playerOutId,
    playerOutName: row.playerOutName,
    commentary: row.commentary,
    commentarySource: row.commentarySource as 'pending' | 'template' | 'llm',
    timestamp: row.timestamp.toISOString(),
  };
}

export class PrismaDataStore implements DataStore {
  constructor(private readonly prisma: PrismaClient) {}

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const u = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!u) return null;
    return {
      id: u.id,
      email: u.email,
      passwordHash: u.passwordHash,
      name: u.name,
      role: u.role as UserRole,
      createdAt: u.createdAt.toISOString(),
    };
  }

  async findUserById(id: string): Promise<StoredUser | null> {
    const u = await this.prisma.user.findUnique({ where: { id } });
    if (!u) return null;
    return {
      id: u.id,
      email: u.email,
      passwordHash: u.passwordHash,
      name: u.name,
      role: u.role as UserRole,
      createdAt: u.createdAt.toISOString(),
    };
  }

  async createUser(input: {
    email: string;
    passwordHash: string;
    name: string;
    role: UserRole;
  }): Promise<StoredUser> {
    try {
      const u = await this.prisma.user.create({
        data: {
          email: input.email.toLowerCase(),
          passwordHash: input.passwordHash,
          name: input.name,
          role: input.role,
        },
      });
      return {
        id: u.id,
        email: u.email,
        passwordHash: u.passwordHash,
        name: u.name,
        role: u.role as UserRole,
        createdAt: u.createdAt.toISOString(),
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw AppError.conflict('An account with this email already exists');
      }
      throw err;
    }
  }

  async listMatches(): Promise<MatchDTO[]> {
    const rows = await this.prisma.match.findMany({ orderBy: { createdAt: 'asc' } });
    return rows.map((r) => {
      const { firstInningsBattingTeam: _f, ...dto } = mapMatch(r);
      return dto;
    });
  }

  async getMatchById(id: string): Promise<MatchDTO | null> {
    const row = await this.prisma.match.findUnique({ where: { id } });
    if (!row) return null;
    const { firstInningsBattingTeam: _f, ...dto } = mapMatch(row);
    return dto;
  }

  async getMatchWithMeta(id: string): Promise<(MatchDTO & { firstInningsBattingTeam: string }) | null> {
    const row = await this.prisma.match.findUnique({ where: { id } });
    return row ? mapMatch(row) : null;
  }

  async getPlayersByMatch(matchId: string): Promise<PlayerDTO[]> {
    const rows = await this.prisma.player.findMany({
      where: { matchId },
      orderBy: [{ team: 'asc' }, { battingOrder: 'asc' }],
    });
    return rows.map((p) => ({
      id: p.id,
      matchId: p.matchId,
      team: p.team,
      name: p.name,
      shortName: p.shortName,
      role: p.role as PlayerDTO['role'],
      battingOrder: p.battingOrder,
    }));
  }

  async updateMatchState(
    matchId: string,
    patch: {
      status?: MatchStatus;
      currentCycle?: number;
      currentInnings?: number;
      target?: number | null;
    }
  ): Promise<MatchDTO> {
    const updated = await this.prisma.match.update({
      where: { id: matchId },
      data: patch,
    });
    const { firstInningsBattingTeam: _f, ...dto } = mapMatch(updated);
    return dto;
  }

  async getBallsSince(matchId: string, sinceSeq: number, limit?: number): Promise<BallEvent[]> {
    const rows = await this.prisma.ball.findMany({
      where: { matchId, seq: { gt: sinceSeq } },
      orderBy: { seq: 'asc' },
      ...(limit ? { take: limit } : {}),
    });
    return rows.map(mapBall);
  }

  async getBallsForCycle(matchId: string, cycle: number): Promise<BallEvent[]> {
    const rows = await this.prisma.ball.findMany({
      where: { matchId, cycle },
      orderBy: { seq: 'asc' },
    });
    return rows.map(mapBall);
  }

  async getLastBall(matchId: string): Promise<BallEvent | null> {
    const row = await this.prisma.ball.findFirst({
      where: { matchId },
      orderBy: { seq: 'desc' },
    });
    return row ? mapBall(row) : null;
  }

  async appendBallAtomic(input: CreateBallInput): Promise<{ ball: BallEvent; match: MatchDTO }> {
    return this.prisma.$transaction(async (tx) => {
      // Lock match row so seq assignment is strictly serialized across concurrent writers
      await tx.$queryRaw`SELECT id FROM matches WHERE id = ${input.matchId} FOR UPDATE`;

      const matchRow = await tx.match.findUnique({ where: { id: input.matchId } });
      if (!matchRow) throw AppError.notFound('Match not found');

      const nextSeq = matchRow.lastSeq + 1;

      const ballRow = await tx.ball.create({
        data: {
          matchId: input.matchId,
          cycle: input.cycle,
          seq: nextSeq,
          innings: input.innings,
          over: input.over,
          ballInOver: input.ballInOver,
          isLegal: input.isLegal,
          strikerId: input.strikerId,
          strikerName: input.strikerName,
          nonStrikerId: input.nonStrikerId,
          nonStrikerName: input.nonStrikerName,
          bowlerId: input.bowlerId,
          bowlerName: input.bowlerName,
          batRuns: input.batRuns,
          extraType: input.extraType,
          extraRuns: input.extraRuns,
          totalRuns: input.totalRuns,
          wicketType: input.wicketType,
          playerOutId: input.playerOutId,
          playerOutName: input.playerOutName,
          commentary: input.commentary,
          commentarySource: input.commentarySource,
        },
      });

      const updatedMatch = await tx.match.update({
        where: { id: input.matchId },
        data: {
          lastSeq: nextSeq,
          currentCycle: input.nextCycle ?? input.cycle,
          currentInnings: input.nextInnings ?? input.innings,
          ...(input.nextTarget !== undefined ? { target: input.nextTarget } : {}),
        },
      });

      const { firstInningsBattingTeam: _f, ...dto } = mapMatch(updatedMatch);
      return { ball: mapBall(ballRow), match: dto };
    });
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: 'llm' | 'template'
  ): Promise<void> {
    await this.prisma.ball.update({
      where: { matchId_seq: { matchId, seq } },
      data: { commentary, commentarySource: source },
    });
  }

  async createPredictionAtomic(input: CreatePredictionInput): Promise<PredictionDTO> {
    return this.prisma.$transaction(async (tx) => {
      // Lock the match row so an over starting concurrently cannot race with this check
      await tx.$queryRaw`SELECT id FROM matches WHERE id = ${input.matchId} FOR UPDATE`;

      const matchRow = await tx.match.findUnique({ where: { id: input.matchId } });
      if (!matchRow) throw AppError.notFound('Match not found');

      if (input.over < 0 || input.over >= matchRow.oversLimit) {
        throw AppError.unprocessable(`Over must be between 0 and ${matchRow.oversLimit - 1}`, 'INVALID_OVER');
      }

      if (input.innings < matchRow.currentInnings) {
        throw AppError.unprocessable('That innings has already ended', 'OVER_LOCKED');
      }

      const cycle = matchRow.currentCycle;

      // Determine latest ball in the target innings for this cycle
      const latestBall = await tx.ball.findFirst({
        where: { matchId: input.matchId, cycle, innings: input.innings },
        orderBy: { seq: 'desc' },
      });

      // Has the requested over already started?
      const existingBallInOver = await tx.ball.findFirst({
        where: { matchId: input.matchId, cycle, innings: input.innings, over: input.over },
      });
      if (existingBallInOver) {
        throw AppError.unprocessable(
          `Over ${input.over + 1} has already started and is locked`,
          'OVER_LOCKED'
        );
      }

      // Compute the exact next predictable over
      let expectedNextOver = 0;
      if (latestBall) {
        expectedNextOver = latestBall.over + 1;
      }

      if (input.innings > matchRow.currentInnings) {
        // Allow predicting Over 1 of the next innings only if current innings is near end?
        // Enforce strict rule: fans predict the NEXT over of the live innings.
        throw AppError.unprocessable(
          `Predictions are only open for innings ${matchRow.currentInnings}`,
          'INVALID_INNINGS'
        );
      }

      if (input.over !== expectedNextOver) {
        throw AppError.unprocessable(
          `You can only predict the next over (Over ${expectedNextOver + 1})`,
          'NOT_NEXT_OVER',
          { nextOver: expectedNextOver }
        );
      }

      try {
        const row = await tx.prediction.create({
          data: {
            userId: input.userId,
            matchId: input.matchId,
            cycle,
            innings: input.innings,
            over: input.over,
            bucket: input.bucket,
          },
          include: { user: { select: { name: true } } },
        });
        return {
          id: row.id,
          userId: row.userId,
          userName: row.user.name,
          matchId: row.matchId,
          cycle: row.cycle,
          innings: row.innings,
          over: row.over,
          bucket: row.bucket as PredictionBucket,
          actualRuns: row.actualRuns,
          points: row.points,
          scored: row.scored,
          createdAt: row.createdAt.toISOString(),
        };
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw AppError.conflict('You have already submitted a prediction for this over');
        }
        throw err;
      }
    });
  }

  async getUserPredictions(matchId: string, cycle: number, userId: string): Promise<PredictionDTO[]> {
    const rows = await this.prisma.prediction.findMany({
      where: { matchId, cycle, userId },
      orderBy: [{ innings: 'desc' }, { over: 'desc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      matchId: row.matchId,
      cycle: row.cycle,
      innings: row.innings,
      over: row.over,
      bucket: row.bucket as PredictionBucket,
      actualRuns: row.actualRuns,
      points: row.points,
      scored: row.scored,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async scoreOverPredictionsIdempotent(
    matchId: string,
    cycle: number,
    innings: number,
    over: number,
    actualRuns: number
  ): Promise<{ scoredCount: number; leaderboard: LeaderboardEntry[] }> {
    const scoredCount = await this.prisma.$transaction(async (tx) => {
      const unscored = await tx.prediction.findMany({
        where: { matchId, cycle, innings, over, scored: false },
      });
      if (unscored.length === 0) return 0;

      for (const pred of unscored) {
        const pts = scorePrediction(pred.bucket as PredictionBucket, actualRuns);
        // Conditional update guarantees idempotency even under concurrent calls
        await tx.prediction.updateMany({
          where: { id: pred.id, scored: false },
          data: { actualRuns, points: pts, scored: true },
        });
      }
      return unscored.length;
    });

    const leaderboard = await this.getLeaderboard(matchId, cycle);
    return { scoredCount, leaderboard };
  }

  async getLeaderboard(matchId: string, cycle: number): Promise<LeaderboardEntry[]> {
    const rows = await this.prisma.prediction.findMany({
      where: { matchId, cycle, scored: true },
      include: { user: { select: { name: true } } },
    });

    const agg = new Map<string, { name: string; points: number; predictions: number; exactHits: number }>();
    for (const r of rows) {
      const entry = agg.get(r.userId) ?? {
        name: r.user.name,
        points: 0,
        predictions: 0,
        exactHits: 0,
      };
      entry.points += r.points ?? 0;
      entry.predictions += 1;
      if (r.points === 10) entry.exactHits += 1;
      agg.set(r.userId, entry);
    }

    const sorted = [...agg.entries()]
      .map(([userId, v]) => ({ userId, ...v }))
      .sort((a, b) => b.points - a.points || b.exactHits - a.exactHits || a.name.localeCompare(b.name));

    let currentRank = 0;
    let lastPoints = -1;
    return sorted.map((entry, idx) => {
      if (entry.points !== lastPoints) {
        currentRank = idx + 1;
        lastPoints = entry.points;
      }
      return {
        rank: currentRank,
        userId: entry.userId,
        name: entry.name,
        points: entry.points,
        predictions: entry.predictions,
        exactHits: entry.exactHits,
      };
    });
  }

  async createChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    userRole: UserRole;
    text: string;
  }): Promise<ChatMessageDTO> {
    const row = await this.prisma.chatMessage.create({
      data: {
        matchId: input.matchId,
        userId: input.userId,
        userName: input.userName,
        userRole: input.userRole,
        text: input.text,
      },
    });
    return {
      id: row.id,
      matchId: row.matchId,
      userId: row.userId,
      userName: row.userName,
      userRole: row.userRole as UserRole,
      text: row.text,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async getRecentChatMessages(matchId: string, limit = 50): Promise<ChatMessageDTO[]> {
    const rows = await this.prisma.chatMessage.findMany({
      where: { matchId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.reverse().map((row) => ({
      id: row.id,
      matchId: row.matchId,
      userId: row.userId,
      userName: row.userName,
      userRole: row.userRole as UserRole,
      text: row.text,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async upsertInningsSummary(
    input: Omit<InningsSummaryDTO, 'id' | 'createdAt'>
  ): Promise<InningsSummaryDTO> {
    const row = await this.prisma.inningsSummary.upsert({
      where: {
        matchId_cycle_innings: {
          matchId: input.matchId,
          cycle: input.cycle,
          innings: input.innings,
        },
      },
      update: {
        runs: input.runs,
        wickets: input.wickets,
        overs: input.overs,
        runRate: input.runRate,
        summary: input.summary,
        highlights: input.highlights,
        source: input.source,
      },
      create: {
        matchId: input.matchId,
        cycle: input.cycle,
        innings: input.innings,
        battingTeam: input.battingTeam,
        runs: input.runs,
        wickets: input.wickets,
        overs: input.overs,
        runRate: input.runRate,
        summary: input.summary,
        highlights: input.highlights,
        source: input.source,
      },
    });
    return {
      id: row.id,
      matchId: row.matchId,
      cycle: row.cycle,
      innings: row.innings,
      battingTeam: row.battingTeam,
      runs: row.runs,
      wickets: row.wickets,
      overs: row.overs,
      runRate: row.runRate,
      summary: row.summary,
      highlights: row.highlights,
      source: row.source as 'llm' | 'template',
      createdAt: row.createdAt.toISOString(),
    };
  }

  async getInningsSummaries(matchId: string, cycle: number): Promise<InningsSummaryDTO[]> {
    const rows = await this.prisma.inningsSummary.findMany({
      where: { matchId, cycle },
      orderBy: { innings: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      matchId: row.matchId,
      cycle: row.cycle,
      innings: row.innings,
      battingTeam: row.battingTeam,
      runs: row.runs,
      wickets: row.wickets,
      overs: row.overs,
      runRate: row.runRate,
      summary: row.summary,
      highlights: row.highlights,
      source: row.source as 'llm' | 'template',
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async savePushSubscription(input: {
    userId: string | null;
    endpoint: string;
    p256dh: string;
    auth: string;
  }): Promise<PushSubscriptionRecord> {
    const row = await this.prisma.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      update: { userId: input.userId, p256dh: input.p256dh, auth: input.auth },
      create: input,
    });
    return {
      id: row.id,
      userId: row.userId,
      endpoint: row.endpoint,
      p256dh: row.p256dh,
      auth: row.auth,
    };
  }

  async listPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
    const rows = await this.prisma.pushSubscription.findMany();
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      endpoint: r.endpoint,
      p256dh: r.p256dh,
      auth: r.auth,
    }));
  }

  async deletePushSubscription(endpoint: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint } });
  }
}
