import { Router } from 'express';
import {
  askQuestionSchema,
  createChatSchema,
  createPredictionSchema,
  pushSubscribeSchema,
  simulateActionSchema,
  type WsChatMessage,
} from '@krikbuzz/shared';
import type { DataStore } from '../lib/store.js';
import { matchChannel, type RealtimeBus } from '../lib/redis.js';
import type { AppConfig } from '../config/env.js';
import type { createAuthMiddleware } from '../middleware/auth.js';
import type { LlmProvider } from '../ai/provider.js';
import { moderateChatMessage } from '../ai/moderation.js';
import { answerMatchQuestion } from '../ai/ask.js';
import type { SimulatorService } from '../simulator/service.js';
import type { PushService } from '../lib/push.js';
import { AppError } from '../lib/errors.js';

export interface ActionRouteDeps {
  store: DataStore;
  bus: RealtimeBus;
  config: AppConfig;
  auth: ReturnType<typeof createAuthMiddleware>;
  llm: LlmProvider;
  simulator?: SimulatorService;
  pushService: PushService;
}

export function createMatchActionsRouter(deps: ActionRouteDeps): Router {
  const { store, bus, config, auth, llm, simulator } = deps;
  const router = Router();

  // POST /api/matches/:id/predictions (auth required, atomic lock check + insert)
  router.post('/:id/predictions', auth.requireAuth, async (req, res, next) => {
    try {
      const body = createPredictionSchema.parse(req.body);
      const prediction = await store.createPredictionAtomic({
        userId: req.user!.id,
        matchId: String(req.params.id),
        innings: body.innings,
        over: body.over,
        bucket: body.bucket,
      });

      res.status(201).json({ prediction });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/matches/:id/chat (auth required, sliding window 5/10s, EN/HI/Hinglish moderation)
  router.post('/:id/chat', auth.requireAuth, async (req, res, next) => {
    try {
      const match = await store.getMatchById(String(req.params.id));
      if (!match) throw AppError.notFound('Match not found');

      const body = createChatSchema.parse(req.body);

      // Sliding window rate limit in Redis (5 messages per 10 seconds per user)
      const rl = await bus.checkSlidingWindowRateLimit(
        `rl:chat:${req.user!.id}`,
        config.CHAT_RATE_LIMIT_MAX,
        config.CHAT_RATE_LIMIT_WINDOW_MS
      );
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil(rl.retryAfterMs / 1000))));
        throw AppError.tooManyRequests(
          'Too many messages. Please wait a few seconds before sending again.',
          rl.retryAfterMs
        );
      }

      // Moderation: fast local filter + optional LLM classifier with short timeout
      const mod = await moderateChatMessage(body.text, llm, config.LLM_MODERATION_TIMEOUT_MS);
      if (!mod.allowed) {
        throw AppError.unprocessable(
          mod.reason ?? 'Message blocked by community guidelines.',
          'MODERATION_BLOCKED',
          { layer: mod.layer }
        );
      }

      // Persist message & publish via Redis pub/sub so all instances fan out cleanly
      const saved = await store.createChatMessage({
        matchId: match.id,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
        text: body.text,
      });

      const wsMsg: WsChatMessage = { type: 'chat', ...saved };
      await bus.publish(matchChannel(match.id), JSON.stringify(wsMsg));

      res.status(201).json({ message: saved });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/matches/:id/ask (auth required, rate limited, strictly grounded intents)
  router.post('/:id/ask', auth.requireAuth, async (req, res, next) => {
    try {
      const match = await store.getMatchWithMeta(String(req.params.id));
      if (!match) throw AppError.notFound('Match not found');

      const body = askQuestionSchema.parse(req.body);

      const rl = await bus.checkSlidingWindowRateLimit(
        `rl:ask:${req.user!.id}`,
        config.ASK_RATE_LIMIT_MAX,
        config.ASK_RATE_LIMIT_WINDOW_MS
      );
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil(rl.retryAfterMs / 1000))));
        throw AppError.tooManyRequests(
          'Too many questions asked. Please wait a moment.',
          rl.retryAfterMs
        );
      }

      const [players, cycleBalls] = await Promise.all([
        store.getPlayersByMatch(match.id),
        store.getBallsForCycle(match.id, match.currentCycle),
      ]);

      const result = await answerMatchQuestion({
        question: body.question,
        match,
        players,
        cycleBalls,
        llm,
        timeoutMs: config.LLM_TIMEOUT_MS,
      });

      res.status(200).json({
        answer: result.answer,
        intent: result.intent,
        grounded: result.grounded,
        source: result.source,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/matches/:id/simulate (admin only)
  router.post('/:id/simulate', auth.requireAuth, auth.requireAdmin, async (req, res, next) => {
    try {
      const match = await store.getMatchById(String(req.params.id));
      if (!match) throw AppError.notFound('Match not found');

      const body = simulateActionSchema.parse(req.body ?? {});
      if (!simulator) {
        throw AppError.badRequest('Simulator is not attached on this server instance');
      }

      if (body.action === 'start') {
        simulator.start();
        return res.json({ status: 'started', isLeader: simulator.getIsLeader() });
      }
      if (body.action === 'stop') {
        await simulator.stop();
        return res.json({ status: 'stopped' });
      }
      if (body.action === 'restart') {
        await simulator.restartCycle();
        const ball = await simulator.stepOnce();
        return res.json({ status: 'restarted', ball });
      }

      const ball = await simulator.stepOnce();
      return res.json({ status: 'stepped', ball });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createPushRouter(deps: {
  store: DataStore;
  config: AppConfig;
  auth: ReturnType<typeof createAuthMiddleware>;
  pushService: PushService;
}): Router {
  const router = Router();

  router.get('/vapid-key', (_req, res) => {
    res.json({
      enabled: deps.pushService.isEnabled(),
      publicKey: deps.config.VAPID_PUBLIC_KEY || null,
    });
  });

  router.post('/subscribe', deps.auth.optionalAuth, async (req, res, next) => {
    try {
      const body = pushSubscribeSchema.parse(req.body);
      const record = await deps.store.savePushSubscription({
        userId: req.user?.id ?? null,
        endpoint: body.endpoint,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
      });
      res.status(201).json({ subscribed: true, id: record.id });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
