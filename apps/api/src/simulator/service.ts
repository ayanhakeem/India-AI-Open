import crypto from 'node:crypto';
import {
  computeScorecard,
  type BallEvent,
  type WsBallMessage,
  type WsInningsSummaryMessage,
  type WsLeaderboardMessage,
  type WsPredictionLockMessage,
} from '@krikbuzz/shared';
import type { DataStore } from '../lib/store.js';
import { matchChannel, type RealtimeBus } from '../lib/redis.js';
import type { CommentaryQueue } from '../ai/commentary.js';
import type { LlmProvider } from '../ai/provider.js';
import { generateInningsSummary } from '../ai/summary.js';
import { generateNextDelivery } from './engine.js';
import type { PushService } from '../lib/push.js';
import { logger } from '../lib/logger.js';

export interface SimulatorOptions {
  matchId: string;
  instanceId: string;
  intervalMs: number;
  lockTtlMs: number;
  lockRenewMs: number;
  llmTimeoutMs: number;
}

export class SimulatorService {
  private readonly ownerToken: string;
  private readonly lockKey: string;
  private isLeader = false;
  private running = false;
  private tickTimer: NodeJS.Timeout | null = null;
  private lockTimer: NodeJS.Timeout | null = null;
  private stepping = false;

  constructor(
    private readonly store: DataStore,
    private readonly bus: RealtimeBus,
    private readonly commentaryQueue: CommentaryQueue,
    private readonly llm: LlmProvider,
    private readonly pushService: PushService,
    private readonly opts: SimulatorOptions
  ) {
    this.ownerToken = `${opts.instanceId}-${crypto.randomUUID()}`;
    this.lockKey = `sim:lock:${opts.matchId}`;
  }

  getIsLeader(): boolean {
    return this.isLeader;
  }

  getIsRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    logger.info('Simulator service starting', {
      matchId: this.opts.matchId,
      instanceId: this.opts.instanceId,
      intervalMs: this.opts.intervalMs,
    });

    // Immediately try to acquire leadership
    void this.tryAcquireOrRenew();

    this.lockTimer = setInterval(() => {
      void this.tryAcquireOrRenew();
    }, this.opts.lockRenewMs);
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.lockTimer) {
      clearInterval(this.lockTimer);
      this.lockTimer = null;
    }
    if (this.isLeader) {
      this.isLeader = false;
      try {
        await this.bus.releaseLock(this.lockKey, this.ownerToken);
      } catch {
        // ignore release errors during shutdown
      }
      logger.info('Simulator leadership released', {
        matchId: this.opts.matchId,
        instanceId: this.opts.instanceId,
      });
    }
  }

  private async tryAcquireOrRenew(): Promise<void> {
    if (!this.running) return;
    try {
      if (this.isLeader) {
        const renewed = await this.bus.renewLock(this.lockKey, this.ownerToken, this.opts.lockTtlMs);
        if (!renewed) {
          this.isLeader = false;
          if (this.tickTimer) {
            clearInterval(this.tickTimer);
            this.tickTimer = null;
          }
          logger.warn('Lost simulator leadership', {
            matchId: this.opts.matchId,
            instanceId: this.opts.instanceId,
          });
        }
      } else {
        const acquired = await this.bus.acquireLock(
          this.lockKey,
          this.ownerToken,
          this.opts.lockTtlMs
        );
        if (acquired) {
          this.isLeader = true;
          logger.info('Acquired simulator leadership', {
            matchId: this.opts.matchId,
            instanceId: this.opts.instanceId,
          });
          this.startTickLoop();
        }
      }
    } catch (err) {
      logger.error('Simulator lock check failed', {
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private startTickLoop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    // Emit first ball promptly on takeover to avoid gaps > 3s
    void this.stepOnce();
    this.tickTimer = setInterval(() => {
      if (this.isLeader && this.running) {
        void this.stepOnce();
      }
    }, this.opts.intervalMs);
  }

  async restartCycle(): Promise<void> {
    const match = await this.store.getMatchWithMeta(this.opts.matchId);
    if (!match) return;
    await this.store.updateMatchState(this.opts.matchId, {
      status: 'live',
      currentCycle: match.currentCycle + 1,
      currentInnings: 1,
      target: null,
    });
  }

  /**
   * Emits a single delivery following the strict realtime ordering:
   * 1. Save to DB in a transaction
   * 2. Publish serialized ball message to Redis (never waiting for LLM!)
   * 3. Enqueue async AI commentary, prediction lock/scoring, innings summary, and push alerts
   */
  async stepOnce(): Promise<BallEvent | null> {
    if (this.stepping) return null;
    this.stepping = true;

    try {
      const match = await this.store.getMatchWithMeta(this.opts.matchId);
      if (!match) {
        logger.warn('Simulator match not found', { matchId: this.opts.matchId });
        return null;
      }

      const players = await this.store.getPlayersByMatch(this.opts.matchId);
      if (players.length < 4) {
        logger.warn('Simulator match lacks sufficient players', { matchId: this.opts.matchId });
        return null;
      }

      const cycleBalls = await this.store.getBallsForCycle(this.opts.matchId, match.currentCycle);
      const step = generateNextDelivery(match, players, cycleBalls);

      // 1. Persist ball + match cursor atomically in DB transaction
      const { ball } = await this.store.appendBallAtomic(step.ballInput);
      ball.matchState = {
        inningsComplete: step.inningsCompleted,
        matchComplete: step.matchCompleted,
        target: step.target,
        resultText: step.resultText,
      };

      // 2. Publish immediately to Redis (single serialization, never waits for LLM)
      const channel = matchChannel(this.opts.matchId);
      const ballMsg: WsBallMessage = { type: 'ball', ...ball };
      await this.bus.publish(channel, JSON.stringify(ballMsg));

      // 3. Fan out side-effects asynchronously so delivery latency stays minimal
      const rosterNames = players.map((p) => p.name);
      this.commentaryQueue.enqueue(ball, rosterNames);

      void this.handlePostBallTasks(channel, match, players, [...cycleBalls, ball], step);

      return ball;
    } catch (err) {
      logger.error('Simulator step error', {
        matchId: this.opts.matchId,
        err: err instanceof Error ? err.message : String(err),
      });
      return null;
    } finally {
      this.stepping = false;
    }
  }

  private async handlePostBallTasks(
    channel: string,
    match: { id: string; teamA: string; teamB: string; oversLimit: number; firstInningsBattingTeam: string },
    players: Awaited<ReturnType<DataStore['getPlayersByMatch']>>,
    updatedCycleBalls: BallEvent[],
    step: ReturnType<typeof generateNextDelivery>
  ): Promise<void> {
    const ball = updatedCycleBalls[updatedCycleBalls.length - 1];

    // Emit prediction_lock when an over begins
    if (step.overStarted) {
      const nextPredictableOver =
        step.ballInput.over + 1 < match.oversLimit ? step.ballInput.over + 1 : null;
      const lockMsg: WsPredictionLockMessage = {
        type: 'prediction_lock',
        matchId: match.id,
        cycle: ball.cycle,
        innings: ball.innings,
        lockedOver: ball.over,
        nextPredictableOver,
        timestamp: new Date().toISOString(),
      };
      await this.bus.publish(channel, JSON.stringify(lockMsg)).catch(() => {});
    }

    // Score predictions idempotently when an over completes (or innings cuts over short)
    if (step.overCompleted) {
      try {
        const { scoredCount, leaderboard } = await this.store.scoreOverPredictionsIdempotent(
          match.id,
          ball.cycle,
          ball.innings,
          step.completedOverNumber,
          step.completedOverRuns
        );
        if (scoredCount > 0) {
          const lbMsg: WsLeaderboardMessage = {
            type: 'leaderboard',
            matchId: match.id,
            cycle: ball.cycle,
            leaderboard,
            timestamp: new Date().toISOString(),
          };
          await this.bus.publish(channel, JSON.stringify(lbMsg));
        }
      } catch (err) {
        logger.error('Failed to score over predictions', {
          err: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // Generate & broadcast AI innings summary when an innings ends
    if (step.inningsCompleted) {
      try {
        const fullScorecard = computeScorecard(updatedCycleBalls, {
          matchId: match.id,
          cycle: ball.cycle,
          teamA: match.teamA,
          teamB: match.teamB,
          players,
          oversLimit: match.oversLimit,
          firstInningsBattingTeam: match.firstInningsBattingTeam,
        });
        const innScore = fullScorecard.innings.find((i) => i.innings === ball.innings);
        if (innScore) {
          const generated = await generateInningsSummary({
            matchId: match.id,
            cycle: ball.cycle,
            scorecard: innScore,
            rosterNames: players.map((p) => p.name),
            llm: this.llm,
            timeoutMs: this.opts.llmTimeoutMs,
          });
          const saved = await this.store.upsertInningsSummary(generated);
          const summaryMsg: WsInningsSummaryMessage = {
            type: 'innings_summary',
            summary: saved,
          };
          await this.bus.publish(channel, JSON.stringify(summaryMsg));
        }
      } catch (err) {
        logger.error('Failed to generate innings summary', {
          err: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // Send Web Push notification on wickets (bonus feature)
    if (ball.wicketType !== 'none') {
      void this.pushService.sendWicketAlert({
        matchId: match.id,
        title: `WICKET! ${ball.playerOutName ?? ball.strikerName} out`,
        body: `${ball.bowlerName} strikes (${ball.wicketType}) at ${ball.over}.${ball.ballInOver}`,
      });
    }
  }
}
