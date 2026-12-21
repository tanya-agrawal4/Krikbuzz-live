import { Router } from 'express';
import type { RateLimitRequestHandler } from 'express-rate-limit';
import type { AuthService } from '../services/authService.js';

export interface AuthRouterOptions {
  authService: AuthService;
  signupLimiter: RateLimitRequestHandler;
  loginLimiter: RateLimitRequestHandler;
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();
  const { authService, signupLimiter, loginLimiter } = options;

  router.post('/signup', signupLimiter, async (req, res) => {
    const result = await authService.signup(req.body);
    res.status(201).json(result);
  });

  router.post('/login', loginLimiter, async (req, res) => {
    const result = await authService.login(req.body);
    res.status(200).json(result);
  });

  return router;
}
