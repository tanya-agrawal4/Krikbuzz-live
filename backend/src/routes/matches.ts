import { Router } from 'express';
import { z } from 'zod';
import { createRequireAuth, requireRole } from '../middleware/auth.js';
import type { AuthService } from '../services/authService.js';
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

export interface MatchesRouterOptions {
  authService: AuthService;
  simulatorService: SimulatorService;
}

export function createMatchesRouter(options: MatchesRouterOptions): Router {
  const router = Router();
  const { authService, simulatorService } = options;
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

  return router;
}
