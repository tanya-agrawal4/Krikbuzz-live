import { rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';

export interface AuthRateLimitOptions {
  windowMs: number;
  max: number;
  message: string;
}

export function createAuthRateLimiter(options: AuthRateLimitOptions): RateLimitRequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    max: options.max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: options.message,
        },
      });
    },
  });
}
