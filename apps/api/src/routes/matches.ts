import { Router } from 'express';
import { ballsQuerySchema } from '@krikbuzz/shared';
import type { DataStore } from '../lib/store.js';
import { AppError } from '../lib/errors.js';
import type { createAuthMiddleware } from '../middleware/auth.js';

export function createMatchesRouter(
  store: DataStore,
  auth: ReturnType<typeof createAuthMiddleware>
): Router {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      const matches = await store.listMatches();
      res.json({ matches });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const match = await store.getMatchById(req.params.id);
      if (!match) throw AppError.notFound('Match not found');
      const players = await store.getPlayersByMatch(match.id);
      res.json({ match, players });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/balls', async (req, res, next) => {
    try {
      const match = await store.getMatchById(req.params.id);
      if (!match) throw AppError.notFound('Match not found');

      const query = ballsQuerySchema.parse(req.query);
      const balls = await store.getBallsSince(match.id, query.since, query.limit);
      res.json({ balls });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/leaderboard', async (req, res, next) => {
    try {
      const match = await store.getMatchById(req.params.id);
      if (!match) throw AppError.notFound('Match not found');

      const leaderboard = await store.getLeaderboard(match.id, match.currentCycle);
      res.json({
        matchId: match.id,
        cycle: match.currentCycle,
        leaderboard,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/predictions/me', auth.requireAuth, async (req, res, next) => {
    try {
      const match = await store.getMatchById(String(req.params.id));
      if (!match) throw AppError.notFound('Match not found');

      const predictions = await store.getUserPredictions(
        match.id,
        match.currentCycle,
        req.user!.id
      );
      res.json({ matchId: match.id, cycle: match.currentCycle, predictions });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/chat', async (req, res, next) => {
    try {
      const match = await store.getMatchById(req.params.id);
      if (!match) throw AppError.notFound('Match not found');

      const messages = await store.getRecentChatMessages(match.id, 60);
      res.json({ messages });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/summaries', async (req, res, next) => {
    try {
      const match = await store.getMatchById(req.params.id);
      if (!match) throw AppError.notFound('Match not found');

      const summaries = await store.getInningsSummaries(match.id, match.currentCycle);
      res.json({ matchId: match.id, cycle: match.currentCycle, summaries });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
