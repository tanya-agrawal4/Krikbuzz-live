import type { NextFunction, Request, Response } from 'express';

export function createRequestLogger(logLevel: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (logLevel === 'silent') {
      next();
      return;
    }

    const startTime = Date.now();
    res.on('finish', () => {
      const durationMs = Date.now() - startTime;
      console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs}ms`);
    });

    next();
  };
}
