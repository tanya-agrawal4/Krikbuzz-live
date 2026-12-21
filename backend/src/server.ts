import http from 'node:http';
import { createApp } from './app.js';
import { getEnv } from './config/env.js';
import { disconnectPrisma } from './db/prisma.js';

function startServer(): void {
  const env = getEnv();
  const app = createApp({
    corsOrigin: env.CORS_ORIGIN,
    logLevel: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
    jwtSecret: env.JWT_SECRET,
    jwtExpiresIn: env.JWT_EXPIRES_IN,
    bcryptRounds: env.BCRYPT_ROUNDS,
    authRateLimit: {
      windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
      signupMax: env.AUTH_SIGNUP_RATE_LIMIT_MAX,
      loginMax: env.AUTH_LOGIN_RATE_LIMIT_MAX,
    },
  });

  const server = http.createServer(app);

  server.listen(env.PORT, () => {
    console.log(
      `Krikbuzz Live backend listening on http://localhost:${env.PORT} (${env.NODE_ENV})`,
    );
  });

  const shutdown = (signal: string): void => {
    console.log(`${signal} received, shutting down gracefully...`);
    server.close(async (err) => {
      if (err) {
        console.error('Error closing HTTP server:', err);
        process.exitCode = 1;
      }
      await disconnectPrisma();
      process.exit();
    });

    setTimeout(() => {
      console.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer();
