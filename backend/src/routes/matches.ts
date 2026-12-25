import { Router } from 'express';
import { z } from 'zod';
import { createRequireAuth, requireRole } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AskService } from '../services/askService.js';
import type { AuthService } from '../services/authService.js';
import type { ChatService } from '../services/chatService.js';
import { serializeInningsSummary } from '../services/inningsSummaryWorker.js';
import type { MatchStore } from '../services/matchStore.js';
import type { PredictionService } from '../services/predictionService.js';
import type { SimulatorService } from '../services/simulatorService.js';

const matchIdParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

const ballsSinceQuerySchema = z.object({
  since: z.preprocess(
    (value) => (value === undefined || value === '' ? '0' : value),
    z
      .string()
      .regex(/^\d+$/, 'since must be a non-negative integer')
      .transform((value) => Number.parseInt(value, 10)),
  ),
});

const chatLimitQuerySchema = z.object({
  limit: z.preprocess(
    (value) => (value === undefined || value === '' ? '50' : value),
    z
      .string()
      .regex(/^\d+$/, 'limit must be a positive integer')
      .transform((value) => Number.parseInt(value, 10))
      .refine((value) => value >= 1 && value <= 100, 'limit must be between 1 and 100'),
  ),
});

export interface MatchesRouterOptions {
  authService: AuthService;
  simulatorService: SimulatorService;
  predictionService: PredictionService;
  chatService: ChatService;
  askService: AskService;
  matchStore: MatchStore;
}

export function createMatchesRouter(options: MatchesRouterOptions): Router {
  const router = Router();
  const { authService, simulatorService, predictionService, chatService, askService, matchStore } =
    options;
  const requireAuth = createRequireAuth(authService);

  router.get('/', async (_req, res) => {
    const matches = await simulatorService.listMatches();
    res.status(200).json({ matches });
  });

  router.get('/:id/balls', async (req, res) => {
    const { id } = matchIdParamSchema.parse(req.params);
    const { since } = ballsSinceQuerySchema.parse(req.query);
    const balls = await simulatorService.getBallsSince(id, since);
    res.status(200).json({ balls });
  });

  router.post('/:id/simulate', requireAuth, requireRole('admin'), async (req, res) => {
    const { id } = matchIdParamSchema.parse(req.params);
    const result = await simulatorService.simulateNextBall(id);
    res.status(201).json(result);
  });

  router.post('/:id/predictions', requireAuth, async (req, res) => {
    const { id } = matchIdParamSchema.parse(req.params);
    const result = await predictionService.submitPrediction(id, req.user!.id, req.body);
    res.status(201).json(result);
  });

  router.get('/:id/predictions', requireAuth, async (req, res) => {
    const { id } = matchIdParamSchema.parse(req.params);
    const result = await predictionService.getUserPredictions(id, req.user!.id);
    res.status(200).json(result);
  });

  router.get('/:id/leaderboard', async (req, res) => {
    const { id } = matchIdParamSchema.parse(req.params);
    const result = await predictionService.getLeaderboard(id);
    res.status(200).json(result);
  });

  router.get('/:id/chat', async (req, res) => {
    const { id } = matchIdParamSchema.parse(req.params);
    const { limit } = chatLimitQuerySchema.parse(req.query);
    const result = await chatService.getRecentMessages(id, limit);
    res.status(200).json(result);
  });

  router.post('/:id/chat', requireAuth, async (req, res) => {
    const { id } = matchIdParamSchema.parse(req.params);
    const result = await chatService.sendMessage(id, req.user!, req.body);
    res.status(201).json(result);
  });

  router.post('/:id/ask', async (req, res) => {
    const { id } = matchIdParamSchema.parse(req.params);
    const limiterKey = req.ip || req.socket.remoteAddress || 'unknown';
    const result = await askService.answerQuestion(id, limiterKey, req.body);
    res.status(200).json(result);
  });

  router.get('/:id/summaries', async (req, res) => {
    const { id } = matchIdParamSchema.parse(req.params);
    const exists = await matchStore.matchExists(id);
    if (!exists) {
      throw new AppError(404, `Match not found: ${id}`, 'MATCH_NOT_FOUND');
    }
    const rows = await matchStore.getInningsSummaries(id, 10);
    res.status(200).json({ matchId: id, summaries: rows.map(serializeInningsSummary) });
  });

  return router;
}
