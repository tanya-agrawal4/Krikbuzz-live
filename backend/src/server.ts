import http from 'node:http';
import { createAppWithContext } from './app.js';
import { getEnv } from './config/env.js';
import { DEMO_MATCH_ID } from './cricket/demoMatch.js';
import { disconnectPrisma, getPrismaClient } from './db/prisma.js';
import { createAiClient } from './services/aiClient.js';
import { createAiModerator } from './services/aiModerator.js';
import { createChatRateLimiter } from './services/chatRateLimiter.js';
import { createCommentaryWorker } from './services/commentaryWorker.js';
import { createInningsSummaryWorker } from './services/inningsSummaryWorker.js';
import { createPrismaMatchStore } from './services/matchStore.js';
import { createMatchSocketServer } from './ws/matchSocketServer.js';

async function bootstrapSimulator(
  enabled: boolean,
  intervalMs: number,
  simulatorService: ReturnType<typeof createAppWithContext>['simulatorService'],
): Promise<void> {
  if (!enabled) {
    return;
  }

  try {
    await simulatorService.ensureDemoMatch();
    simulatorService.startAutoSimulation(DEMO_MATCH_ID, intervalMs);
    console.log(`Demo match simulator started for "${DEMO_MATCH_ID}" (${intervalMs}ms interval)`);
  } catch (err) {
    console.error(
      'Unable to initialize demo match simulator on startup (check PostgreSQL connectivity):',
      err instanceof Error ? err.message : err,
    );
  }
}

function startServer(): void {
  const env = getEnv();
  const matchStore = createPrismaMatchStore(getPrismaClient());
  const aiClient = createAiClient({
    provider: env.AI_PROVIDER,
    geminiApiKey: env.GEMINI_API_KEY,
    geminiModel: env.GEMINI_MODEL,
    groqApiKey: env.GROQ_API_KEY,
    groqModel: env.GROQ_MODEL,
    timeoutMs: env.AI_TIMEOUT_MS,
  });
  const chatModerator = createAiModerator({ provider: aiClient.provider, client: aiClient });
  const chatRateLimiter = createChatRateLimiter({
    windowMs: env.CHAT_RATE_LIMIT_WINDOW_MS,
    maxMessages: env.CHAT_RATE_LIMIT_MAX,
  });
  const askRateLimiter = createChatRateLimiter({
    windowMs: env.ASK_RATE_LIMIT_WINDOW_MS,
    maxMessages: env.ASK_RATE_LIMIT_MAX,
  });

  const { app, simulatorService, deliveryEvents } = createAppWithContext({
    corsOrigin: env.CORS_ORIGIN,
    logLevel: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
    jwtSecret: env.JWT_SECRET,
    jwtExpiresIn: env.JWT_EXPIRES_IN,
    bcryptRounds: env.BCRYPT_ROUNDS,
    matchStore,
    aiClient,
    chatConfig: {
      moderator: chatModerator,
      rateLimiter: chatRateLimiter,
    },
    askConfig: {
      aiClient,
      rateLimiter: askRateLimiter,
    },
    authRateLimit: {
      windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
      signupMax: env.AUTH_SIGNUP_RATE_LIMIT_MAX,
      loginMax: env.AUTH_LOGIN_RATE_LIMIT_MAX,
    },
  });

  const commentaryWorker = createCommentaryWorker({
    aiClient,
    matchStore,
    deliveryEvents,
    maxQueueSize: env.AI_COMMENTARY_MAX_QUEUE,
  });
  commentaryWorker.start();

  const inningsSummaryWorker = createInningsSummaryWorker({
    aiClient,
    matchStore,
    deliveryEvents,
  });
  inningsSummaryWorker.start();

  const server = http.createServer(app);
  const wsServer = createMatchSocketServer({
    server,
    matchStore,
    deliveryEvents,
    heartbeatIntervalMs: env.WS_HEARTBEAT_INTERVAL_MS,
    maxBufferedBytes: env.WS_MAX_BUFFERED_BYTES,
  });

  const simulatorEnabled = env.SIMULATOR_ENABLED ?? env.NODE_ENV !== 'test';

  server.listen(env.PORT, () => {
    console.log(
      `Krikbuzz Live backend listening on http://localhost:${env.PORT} (${env.NODE_ENV})`,
    );
    void bootstrapSimulator(simulatorEnabled, env.SIMULATOR_INTERVAL_MS, simulatorService);
  });

  const shutdown = (signal: string): void => {
    console.log(`${signal} received, shutting down gracefully...`);
    simulatorService.stopAll();
    commentaryWorker.stop();
    inningsSummaryWorker.stop();
    void wsServer.close().finally(() => {
      server.close(async (err) => {
        if (err) {
          console.error('Error closing HTTP server:', err);
          process.exitCode = 1;
        }
        await disconnectPrisma();
        process.exit();
      });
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
