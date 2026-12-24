import crypto from 'node:crypto';
import {
  scorePrediction,
  type BallEvent,
  type ChatMessageDTO,
  type InningsSummaryDTO,
  type LeaderboardEntry,
  type MatchDTO,
  type MatchStatus,
  type PlayerDTO,
  type PredictionBucket,
  type PredictionDTO,
  type UserRole,
} from '@krikbuzz/shared';
import type {
  CreateBallInput,
  CreatePredictionInput,
  DataStore,
  PushSubscriptionRecord,
  StoredUser,
} from '../../src/lib/store.js';
import type { MessageHandler, RateLimitResult, RealtimeBus } from '../../src/lib/redis.js';
import { AppError } from '../../src/lib/errors.js';
import { buildDemoPlayers, DEMO_TEAM_A, DEMO_TEAM_B } from '../../src/lib/seedData.js';
import { hashPassword } from '../../src/lib/auth.js';

export class MemoryDataStore implements DataStore {
  private users = new Map<string, StoredUser>();
  private matches = new Map<string, MatchDTO & { firstInningsBattingTeam: string }>();
  private players = new Map<string, PlayerDTO[]>();
  private balls: BallEvent[] = [];
  private predictions: PredictionDTO[] = [];
  private chats: ChatMessageDTO[] = [];
  private summaries: InningsSummaryDTO[] = [];
  private pushSubs = new Map<string, PushSubscriptionRecord>();
  private matchLockChain = Promise.resolve();

  async seedDefaults(adminEmail = 'admin@krikbuzz.live', adminPassword = 'ChangeMeAdmin!2025') {
    const hash = await hashPassword(adminPassword);
    await this.createUser({
      email: adminEmail,
      passwordHash: hash,
      name: 'Krikbuzz Admin',
      role: 'admin',
    });

    const now = new Date().toISOString();
    this.matches.set('demo', {
      id: 'demo',
      title: 'Mumbai Mavericks vs Bengaluru Challengers',
      shortTitle: 'MM vs BC',
      venue: 'Wankhede Stadium, Mumbai',
      format: 'T20',
      oversLimit: 20,
      teamA: DEMO_TEAM_A,
      teamAShort: 'MM',
      teamB: DEMO_TEAM_B,
      teamBShort: 'BC',
      status: 'live',
      currentCycle: 1,
      currentInnings: 1,
      firstInningsBattingTeam: DEMO_TEAM_A,
      battingTeam: DEMO_TEAM_A,
      tossSummary: 'Mumbai Mavericks won the toss and elected to bat first',
      target: null,
      lastSeq: 0,
      createdAt: now,
      updatedAt: now,
    });
    this.players.set('demo', buildDemoPlayers('demo'));
  }

  private withMatchLock<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.matchLockChain.then(fn, fn);
    this.matchLockChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const lower = email.toLowerCase();
    for (const u of this.users.values()) {
      if (u.email === lower) return u;
    }
    return null;
  }

  async findUserById(id: string): Promise<StoredUser | null> {
    return this.users.get(id) ?? null;
  }

  async createUser(input: {
    email: string;
    passwordHash: string;
    name: string;
    role: UserRole;
  }): Promise<StoredUser> {
    const existing = await this.findUserByEmail(input.email);
    if (existing) throw AppError.conflict('An account with this email already exists');
    const user: StoredUser = {
      id: crypto.randomUUID(),
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      name: input.name,
      role: input.role,
      createdAt: new Date().toISOString(),
    };
    this.users.set(user.id, user);
    return user;
  }

  async listMatches(): Promise<MatchDTO[]> {
    return [...this.matches.values()].map(({ firstInningsBattingTeam: _f, ...dto }) => ({ ...dto }));
  }

  async getMatchById(id: string): Promise<MatchDTO | null> {
    const m = this.matches.get(id);
    if (!m) return null;
    const { firstInningsBattingTeam: _f, ...dto } = m;
    return { ...dto };
  }

  async getMatchWithMeta(id: string): Promise<(MatchDTO & { firstInningsBattingTeam: string }) | null> {
    const m = this.matches.get(id);
    return m ? { ...m } : null;
  }

  async getPlayersByMatch(matchId: string): Promise<PlayerDTO[]> {
    return [...(this.players.get(matchId) ?? [])];
  }

  async updateMatchState(
    matchId: string,
    patch: { status?: MatchStatus; currentCycle?: number; currentInnings?: number; target?: number | null }
  ): Promise<MatchDTO> {
    const m = this.matches.get(matchId);
    if (!m) throw AppError.notFound('Match not found');
    Object.assign(m, patch, { updatedAt: new Date().toISOString() });
    m.battingTeam =
      m.currentInnings === 1
        ? m.firstInningsBattingTeam
        : m.firstInningsBattingTeam === m.teamA
          ? m.teamB
          : m.teamA;
    const { firstInningsBattingTeam: _f, ...dto } = m;
    return { ...dto };
  }

  async getBallsSince(matchId: string, sinceSeq: number, limit?: number): Promise<BallEvent[]> {
    const filtered = this.balls
      .filter((b) => b.matchId === matchId && b.seq > sinceSeq)
      .sort((a, b) => a.seq - b.seq);
    return limit ? filtered.slice(0, limit) : filtered;
  }

  async getBallsForCycle(matchId: string, cycle: number): Promise<BallEvent[]> {
    return this.balls
      .filter((b) => b.matchId === matchId && b.cycle === cycle)
      .sort((a, b) => a.seq - b.seq);
  }

  async getLastBall(matchId: string): Promise<BallEvent | null> {
    const filtered = this.balls.filter((b) => b.matchId === matchId).sort((a, b) => b.seq - a.seq);
    return filtered[0] ?? null;
  }

  async appendBallAtomic(input: CreateBallInput): Promise<{ ball: BallEvent; match: MatchDTO }> {
    return this.withMatchLock(async () => {
      const m = this.matches.get(input.matchId);
      if (!m) throw AppError.notFound('Match not found');

      const nextSeq = m.lastSeq + 1;
      const ball: BallEvent = {
        id: crypto.randomUUID(),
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
        timestamp: new Date().toISOString(),
      };
      this.balls.push(ball);
      m.lastSeq = nextSeq;
      m.currentCycle = input.nextCycle ?? input.cycle;
      m.currentInnings = input.nextInnings ?? input.innings;
      if (input.nextTarget !== undefined) m.target = input.nextTarget;
      m.updatedAt = new Date().toISOString();
      const { firstInningsBattingTeam: _f, ...dto } = m;
      return { ball: { ...ball }, match: { ...dto } };
    });
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: 'llm' | 'template'
  ): Promise<void> {
    const ball = this.balls.find((b) => b.matchId === matchId && b.seq === seq);
    if (ball) {
      ball.commentary = commentary;
      ball.commentarySource = source;
    }
  }

  async createPredictionAtomic(input: CreatePredictionInput): Promise<PredictionDTO> {
    return this.withMatchLock(async () => {
      const m = this.matches.get(input.matchId);
      if (!m) throw AppError.notFound('Match not found');
      if (input.over < 0 || input.over >= m.oversLimit) {
        throw AppError.unprocessable(`Over must be between 0 and ${m.oversLimit - 1}`, 'INVALID_OVER');
      }
      if (input.innings < m.currentInnings) {
        throw AppError.unprocessable('That innings has already ended', 'OVER_LOCKED');
      }
      const cycle = m.currentCycle;
      const started = this.balls.some(
        (b) => b.matchId === input.matchId && b.cycle === cycle && b.innings === input.innings && b.over === input.over
      );
      if (started) {
        throw AppError.unprocessable(
          `Over ${input.over + 1} has already started and is locked`,
          'OVER_LOCKED'
        );
      }
      if (input.innings > m.currentInnings) {
        throw AppError.unprocessable(
          `Predictions are only open for innings ${m.currentInnings}`,
          'INVALID_INNINGS'
        );
      }
      const innBalls = this.balls
        .filter((b) => b.matchId === input.matchId && b.cycle === cycle && b.innings === input.innings)
        .sort((a, b) => b.seq - a.seq);
      const expectedNextOver = innBalls.length > 0 ? innBalls[0].over + 1 : 0;
      if (input.over !== expectedNextOver) {
        throw AppError.unprocessable(
          `You can only predict the next over (Over ${expectedNextOver + 1})`,
          'NOT_NEXT_OVER',
          { nextOver: expectedNextOver }
        );
      }
      const dup = this.predictions.some(
        (p) =>
          p.userId === input.userId &&
          p.matchId === input.matchId &&
          p.cycle === cycle &&
          p.innings === input.innings &&
          p.over === input.over
      );
      if (dup) {
        throw AppError.conflict('You have already submitted a prediction for this over');
      }
      const user = this.users.get(input.userId);
      const pred: PredictionDTO = {
        id: crypto.randomUUID(),
        userId: input.userId,
        userName: user?.name,
        matchId: input.matchId,
        cycle,
        innings: input.innings,
        over: input.over,
        bucket: input.bucket,
        actualRuns: null,
        points: null,
        scored: false,
        createdAt: new Date().toISOString(),
      };
      this.predictions.push(pred);
      return { ...pred };
    });
  }

  async getUserPredictions(matchId: string, cycle: number, userId: string): Promise<PredictionDTO[]> {
    return this.predictions
      .filter((p) => p.matchId === matchId && p.cycle === cycle && p.userId === userId)
      .sort((a, b) => b.innings - a.innings || b.over - a.over);
  }

  async scoreOverPredictionsIdempotent(
    matchId: string,
    cycle: number,
    innings: number,
    over: number,
    actualRuns: number
  ): Promise<{ scoredCount: number; leaderboard: LeaderboardEntry[] }> {
    let scoredCount = 0;
    for (const p of this.predictions) {
      if (
        p.matchId === matchId &&
        p.cycle === cycle &&
        p.innings === innings &&
        p.over === over &&
        !p.scored
      ) {
        p.actualRuns = actualRuns;
        p.points = scorePrediction(p.bucket as PredictionBucket, actualRuns);
        p.scored = true;
        scoredCount += 1;
      }
    }
    const leaderboard = await this.getLeaderboard(matchId, cycle);
    return { scoredCount, leaderboard };
  }

  async getLeaderboard(matchId: string, cycle: number): Promise<LeaderboardEntry[]> {
    const agg = new Map<string, { name: string; points: number; predictions: number; exactHits: number }>();
    for (const p of this.predictions) {
      if (p.matchId !== matchId || p.cycle !== cycle || !p.scored) continue;
      const user = this.users.get(p.userId);
      const entry = agg.get(p.userId) ?? {
        name: user?.name ?? 'Fan',
        points: 0,
        predictions: 0,
        exactHits: 0,
      };
      entry.points += p.points ?? 0;
      entry.predictions += 1;
      if (p.points === 10) entry.exactHits += 1;
      agg.set(p.userId, entry);
    }
    const sorted = [...agg.entries()]
      .map(([userId, v]) => ({ userId, ...v }))
      .sort((a, b) => b.points - a.points || b.exactHits - a.exactHits || a.name.localeCompare(b.name));

    let rank = 0;
    let lastPts = -1;
    return sorted.map((e, i) => {
      if (e.points !== lastPts) {
        rank = i + 1;
        lastPts = e.points;
      }
      return { rank, ...e };
    });
  }

  async createChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    userRole: UserRole;
    text: string;
  }): Promise<ChatMessageDTO> {
    const msg: ChatMessageDTO = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.chats.push(msg);
    return msg;
  }

  async getRecentChatMessages(matchId: string, limit = 50): Promise<ChatMessageDTO[]> {
    return this.chats.filter((c) => c.matchId === matchId).slice(-limit);
  }

  async upsertInningsSummary(
    input: Omit<InningsSummaryDTO, 'id' | 'createdAt'>
  ): Promise<InningsSummaryDTO> {
    const idx = this.summaries.findIndex(
      (s) => s.matchId === input.matchId && s.cycle === input.cycle && s.innings === input.innings
    );
    const saved: InningsSummaryDTO = {
      id: idx >= 0 ? this.summaries[idx].id : crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    if (idx >= 0) {
      this.summaries[idx] = saved;
    } else {
      this.summaries.push(saved);
    }
    return saved;
  }

  async getInningsSummaries(matchId: string, cycle: number): Promise<InningsSummaryDTO[]> {
    return this.summaries
      .filter((s) => s.matchId === matchId && s.cycle === cycle)
      .sort((a, b) => a.innings - b.innings);
  }

  async savePushSubscription(input: {
    userId: string | null;
    endpoint: string;
    p256dh: string;
    auth: string;
  }): Promise<PushSubscriptionRecord> {
    const rec: PushSubscriptionRecord = {
      id: this.pushSubs.get(input.endpoint)?.id ?? crypto.randomUUID(),
      ...input,
    };
    this.pushSubs.set(input.endpoint, rec);
    return rec;
  }

  async listPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
    return [...this.pushSubs.values()];
  }

  async deletePushSubscription(endpoint: string): Promise<void> {
    this.pushSubs.delete(endpoint);
  }
}

export class MemoryRealtimeBus implements RealtimeBus {
  private handlers = new Map<string, Set<MessageHandler>>();
  private windows = new Map<string, number[]>();
  private locks = new Map<string, { owner: string; expiresAt: number }>();

  async publish(channel: string, rawMessage: string): Promise<void> {
    const set = this.handlers.get(channel);
    if (!set) return;
    for (const h of set) {
      h(channel, rawMessage);
    }
  }

  async subscribe(channel: string, handler: MessageHandler): Promise<() => void> {
    let set = this.handlers.get(channel);
    if (!set) {
      set = new Set();
      this.handlers.set(channel, set);
    }
    set.add(handler);
    return () => {
      const current = this.handlers.get(channel);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) this.handlers.delete(channel);
    };
  }

  async checkSlidingWindowRateLimit(
    key: string,
    maxRequests: number,
    windowMs: number
  ): Promise<RateLimitResult> {
    const now = Date.now();
    const list = (this.windows.get(key) ?? []).filter((ts) => ts > now - windowMs);
    if (list.length >= maxRequests) {
      const oldest = list[0];
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(0, oldest + windowMs - now),
      };
    }
    list.push(now);
    this.windows.set(key, list);
    return {
      allowed: true,
      remaining: maxRequests - list.length,
      retryAfterMs: 0,
    };
  }

  async acquireLock(key: string, ownerToken: string, ttlMs: number): Promise<boolean> {
    const now = Date.now();
    const cur = this.locks.get(key);
    if (!cur || cur.expiresAt <= now) {
      this.locks.set(key, { owner: ownerToken, expiresAt: now + ttlMs });
      return true;
    }
    return false;
  }

  async renewLock(key: string, ownerToken: string, ttlMs: number): Promise<boolean> {
    const cur = this.locks.get(key);
    if (cur && cur.owner === ownerToken && cur.expiresAt > Date.now()) {
      cur.expiresAt = Date.now() + ttlMs;
      return true;
    }
    return false;
  }

  async releaseLock(key: string, ownerToken: string): Promise<void> {
    const cur = this.locks.get(key);
    if (cur && cur.owner === ownerToken) {
      this.locks.delete(key);
    }
  }

  async close(): Promise<void> {
    this.handlers.clear();
    this.windows.clear();
    this.locks.clear();
  }
}
