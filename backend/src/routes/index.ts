import { Router } from 'express';
import type { RateLimitRequestHandler } from 'express-rate-limit';
import type { AskService } from '../services/askService.js';
import type { AuthService } from '../services/authService.js';
import type { ChatService } from '../services/chatService.js';
import type { MatchStore } from '../services/matchStore.js';
import type { PredictionService } from '../services/predictionService.js';
import type { SimulatorService } from '../services/simulatorService.js';
import { createAuthRouter } from './auth.js';
import { healthRouter } from './health.js';
import { createMatchesRouter } from './matches.js';

export interface ApiRouterOptions {
  authService: AuthService;
  simulatorService: SimulatorService;
  predictionService: PredictionService;
  chatService: ChatService;
  askService: AskService;
  matchStore: MatchStore;
  signupLimiter: RateLimitRequestHandler;
  loginLimiter: RateLimitRequestHandler;
}

export function createApiRouter(options: ApiRouterOptions): Router {
  const apiRouter = Router();

  apiRouter.use(healthRouter);
  apiRouter.use(
    '/auth',
    createAuthRouter({
      authService: options.authService,
      signupLimiter: options.signupLimiter,
      loginLimiter: options.loginLimiter,
    }),
  );
  apiRouter.use(
    '/matches',
    createMatchesRouter({
      authService: options.authService,
      simulatorService: options.simulatorService,
      predictionService: options.predictionService,
      chatService: options.chatService,
      askService: options.askService,
      matchStore: options.matchStore,
    }),
  );

  return apiRouter;
}
