import {
  buildCommentaryTemplate,
  validateBallCommentary,
  type BallEvent,
  type WsCommentaryMessage,
} from '@krikbuzz/shared';
import type { LlmProvider } from './provider.js';
import type { DataStore } from '../lib/store.js';
import { matchChannel, type RealtimeBus } from '../lib/redis.js';
import { logger } from '../lib/logger.js';

interface CommentaryJob {
  ball: BallEvent;
  rosterNames: string[];
}

export class CommentaryQueue {
  private readonly queue: CommentaryJob[] = [];
  private processing = false;
  private readonly maxQueueSize = 50;

  constructor(
    private readonly llm: LlmProvider,
    private readonly store: DataStore,
    private readonly bus: RealtimeBus,
    private readonly timeoutMs: number
  ) {}

  enqueue(ball: BallEvent, rosterNames: string[]): void {
    if (this.queue.length >= this.maxQueueSize) {
      // Drop oldest pending LLM upgrade and immediately fall back to template for this ball
      const dropped = this.queue.shift();
      if (dropped) {
        void this.emitFallback(dropped.ball);
      }
    }
    this.queue.push({ ball, rosterNames });
    if (!this.processing) {
      void this.drain();
    }
  }

  private async drain(): Promise<void> {
    this.processing = true;
    while (this.queue.length > 0) {
      const job = this.queue.shift()!;
      try {
        await this.processOne(job.ball, job.rosterNames);
      } catch (err) {
        logger.warn('Commentary job failed, using template', {
          seq: job.ball.seq,
          err: err instanceof Error ? err.message : String(err),
        });
        await this.emitFallback(job.ball);
      }
    }
    this.processing = false;
  }

  private async processOne(ball: BallEvent, rosterNames: string[]): Promise<void> {
    let commentary: string | null = null;
    let source: 'llm' | 'template' = 'template';

    if (this.llm.isEnabled) {
      const payload = {
        over: `${ball.over}.${ball.ballInOver}`,
        innings: ball.innings,
        striker: ball.strikerName,
        nonStriker: ball.nonStrikerName,
        bowler: ball.bowlerName,
        batRuns: ball.batRuns,
        extraType: ball.extraType,
        extraRuns: ball.extraRuns,
        totalRuns: ball.totalRuns,
        wicketType: ball.wicketType,
        playerOut: ball.playerOutName,
      };

      const raw = await this.llm.generate({
        systemPrompt:
          'You are a concise cricket broadcast commentator. Write ONE exciting commentary line (max 160 chars) strictly from the provided JSON delivery data. Do NOT invent any scores, overs, milestones, player names, or numbers not present in the JSON. Output plain text only.',
        userPrompt: JSON.stringify(payload),
        timeoutMs: this.timeoutMs,
        temperature: 0.4,
        maxTokens: 80,
      });

      if (raw) {
        const cleaned = raw.replace(/^["']|["']$/g, '').replace(/\s+/g, ' ').trim();
        const check = validateBallCommentary(cleaned, ball, rosterNames);
        if (check.valid) {
          commentary = cleaned;
          source = 'llm';
        } else {
          logger.warn('Rejected LLM commentary due to validator', {
            seq: ball.seq,
            reason: check.reason,
          });
        }
      }
    }

    if (!commentary) {
      commentary = buildCommentaryTemplate(ball);
      source = 'template';
    }

    await this.store.updateBallCommentary(ball.matchId, ball.seq, commentary, source);

    const msg: WsCommentaryMessage = {
      type: 'commentary',
      matchId: ball.matchId,
      cycle: ball.cycle,
      seq: ball.seq,
      commentary,
      source,
      timestamp: new Date().toISOString(),
    };
    await this.bus.publish(matchChannel(ball.matchId), JSON.stringify(msg));
  }

  private async emitFallback(ball: BallEvent): Promise<void> {
    const commentary = buildCommentaryTemplate(ball);
    try {
      await this.store.updateBallCommentary(ball.matchId, ball.seq, commentary, 'template');
      const msg: WsCommentaryMessage = {
        type: 'commentary',
        matchId: ball.matchId,
        cycle: ball.cycle,
        seq: ball.seq,
        commentary,
        source: 'template',
        timestamp: new Date().toISOString(),
      };
      await this.bus.publish(matchChannel(ball.matchId), JSON.stringify(msg));
    } catch {
      // ignore fallback publish errors
    }
  }
}
