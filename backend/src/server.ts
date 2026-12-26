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

const SIMULATOR_INIT_MAX_ATTEMPTS = 5;
const SIMULATOR_INIT_BASE_DELAY_MS = 2_000;
const SIMULATOR_INIT_MAX_DELAY_MS = 15_000;

const TRANSIENT_DB_ERROR_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2028']);
const TRANSIENT_NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
]);

function isTransientDatabaseError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const code = 'code' in err && typeof err.code === 'string' ? err.code : '';
  if (TRANSIENT_DB_ERROR_CODES.has(code) || TRANSIENT_NETWORK_CODES.has(code)) {
    return true;
  }
  const name = 'name' in err && typeof err.name === 'string' ? err.name : '';
  if (name === 'PrismaClientInitializationError') {
    return true;
  }
  const message = err instanceof Error ? err.message : '';
  return /Can't reach database server|Connection terminated|Transaction already closed|timed out/i.test(
    message,
  );
}

function createDelay(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    timer.unref();
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function bootstrapSimulator(
  enabled: boolean,
  intervalMs: number,
  simulatorService: ReturnType<typeof createAppWithContext>['simulatorService'],
  signal: AbortSignal,
): Promise<void> {
  if (!enabled) {
    return;
  }

  for (let attempt = 1; attempt <= SIMULATOR_INIT_MAX_ATTEMPTS; attempt += 1) {
    if (signal.aborted) {
      return;
    }

    try {
      await simulatorService.ensureDemoMatch();
      if (signal.aborted) {
        return;
      }
      simulatorService.startAutoSimulation(DEMO_MATCH_ID, intervalMs);
      console.log(`Demo match simulator started for "${DEMO_MATCH_ID}" (${intervalMs}ms interval)`);
      return;
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const canRetry = attempt < SIMULATOR_INIT_MAX_ATTEMPTS && isTransientDatabaseError(err);

      if (!canRetry) {
        console.error(
          `Unable to initialize demo match simulator after ${attempt} attempt(s) (check PostgreSQL connectivity):`,
          detail,
        );
        return;
      }

      const delayMs = Math.min(
        SIMULATOR_INIT_MAX_DELAY_MS,
        SIMULATOR_INIT_BASE_DELAY_MS * 2 ** (attempt - 1),
      );
      console.warn(
        `Demo match initialization attempt ${attempt}/${SIMULATOR_INIT_MAX_ATTEMPTS} failed transiently; retrying in ${delayMs}ms: ${detail}`,
      );

      const shouldContinue = await createDelay(delayMs, signal);
      if (!shouldContinue) {
        return;
      }
    }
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
    nodeEnv: env.NODE_ENV,
    corsOrigin: env.CORS_ORIGIN,
    renderExternalUrl: env.RENDER_EXTERNAL_URL,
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
  const bootstrapAbort = new AbortController();

  server.listen(env.PORT, env.HOST, () => {
    console.log(
      `Krikbuzz Live server listening on http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`,
    );
    void bootstrapSimulator(
      simulatorEnabled,
      env.SIMULATOR_INTERVAL_MS,
      simulatorService,
      bootstrapAbort.signal,
    );
  });

  const shutdown = (signal: string): void => {
    console.log(`${signal} received, shutting down gracefully...`);
    bootstrapAbort.abort();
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
