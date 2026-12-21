import { Router } from 'express';
import type { RateLimitRequestHandler } from 'express-rate-limit';
import type { AuthService } from '../services/authService.js';
import { createAuthRouter } from './auth.js';
import { healthRouter } from './health.js';

export interface ApiRouterOptions {
  authService: AuthService;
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

  return apiRouter;
}
