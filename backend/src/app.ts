import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { parseCorsOrigins } from './config/env.js';
import { getPrismaClient } from './db/prisma.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createAuthRateLimiter } from './middleware/rateLimit.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { createApiRouter } from './routes/index.js';
import { createAiClient, type AiClient } from './services/aiClient.js';
import { createAiModerator, type AiModerator } from './services/aiModerator.js';
import { createAskService, type AskService } from './services/askService.js';
import { createAuthService, type AuthService } from './services/authService.js';
import { createChatRateLimiter, type ChatRateLimiter } from './services/chatRateLimiter.js';
import { createChatService, type ChatService } from './services/chatService.js';
import { createDeliveryEventBus, type DeliveryEventBus } from './services/deliveryEvents.js';
import { createPrismaMatchStore, type MatchStore } from './services/matchStore.js';
import { createPredictionService, type PredictionService } from './services/predictionService.js';
import { createSimulatorService, type SimulatorService } from './services/simulatorService.js';
import { createPrismaUserStore, type UserStore } from './services/userStore.js';

export interface AppRateLimitConfig {
  windowMs?: number;
  signupMax?: number;
  loginMax?: number;
}

export interface ChatConfig {
  windowMs?: number;
  maxMessages?: number;
  rateLimiter?: ChatRateLimiter;
  moderator?: AiModerator;
}

export interface AskConfig {
  windowMs?: number;
  maxQuestions?: number;
  rateLimiter?: ChatRateLimiter;
  aiClient?: AiClient;
}

export interface AppOptions {
  corsOrigin?: string;
  logLevel?: string;
  jwtSecret?: string;
  jwtExpiresIn?: string;
  bcryptRounds?: number;
  userStore?: UserStore;
  authService?: AuthService;
  matchStore?: MatchStore;
  deliveryEvents?: DeliveryEventBus;
  simulatorService?: SimulatorService;
  predictionService?: PredictionService;
  chatService?: ChatService;
  askService?: AskService;
  aiClient?: AiClient;
  chatConfig?: ChatConfig;
  askConfig?: AskConfig;
  authRateLimit?: AppRateLimitConfig;
}

export interface AppContext {
  app: Express;
  authService: AuthService;
  deliveryEvents: DeliveryEventBus;
  simulatorService: SimulatorService;
  predictionService: PredictionService;
  chatService: ChatService;
  askService: AskService;
  aiClient: AiClient;
}

export function createAppWithContext(options: AppOptions = {}): AppContext {
  const app = express();
  const allowedOrigins = parseCorsOrigins(options.corsOrigin ?? 'http://localhost:5173');
  const logLevel = options.logLevel ?? 'info';

  const userStore = options.userStore ?? createPrismaUserStore(getPrismaClient());
  const authService =
    options.authService ??
    createAuthService({
      userStore,
      jwtSecret: options.jwtSecret ?? process.env.JWT_SECRET ?? '',
      jwtExpiresIn: options.jwtExpiresIn ?? '1d',
      bcryptRounds: options.bcryptRounds ?? 12,
    });

  const deliveryEvents = options.deliveryEvents ?? createDeliveryEventBus();
  const matchStore = options.matchStore ?? createPrismaMatchStore(getPrismaClient());
  const simulatorService =
    options.simulatorService ??
    createSimulatorService({
      matchStore,
      deliveryEvents,
    });
  const predictionService = options.predictionService ?? createPredictionService(matchStore);

  const aiClient =
    options.aiClient ??
    createAiClient({
      provider: process.env.AI_PROVIDER === 'groq' ? 'groq' : 'gemini',
      geminiApiKey: process.env.GEMINI_API_KEY,
      geminiModel: process.env.GEMINI_MODEL,
      groqApiKey: process.env.GROQ_API_KEY,
      groqModel: process.env.GROQ_MODEL,
      timeoutMs: process.env.AI_TIMEOUT_MS ? Number(process.env.AI_TIMEOUT_MS) : 5000,
    });

  const chatModerator =
    options.chatConfig?.moderator ??
    createAiModerator({ provider: aiClient.provider, client: aiClient });

  const chatRateLimiter =
    options.chatConfig?.rateLimiter ??
    createChatRateLimiter({
      windowMs: options.chatConfig?.windowMs ?? 10_000,
      maxMessages: options.chatConfig?.maxMessages ?? 5,
    });

  const chatService =
    options.chatService ??
    createChatService({
      matchStore,
      deliveryEvents,
      moderator: chatModerator,
      rateLimiter: chatRateLimiter,
    });

  const askRateLimiter =
    options.askConfig?.rateLimiter ??
    createChatRateLimiter({
      windowMs: options.askConfig?.windowMs ?? 60_000,
      maxMessages: options.askConfig?.maxQuestions ?? 10,
    });

  const askService =
    options.askService ??
    createAskService({
      matchStore,
      aiClient: options.askConfig?.aiClient ?? aiClient,
      rateLimiter: askRateLimiter,
    });

  const windowMs = options.authRateLimit?.windowMs ?? 15 * 60 * 1000;
  const signupLimiter = createAuthRateLimiter({
    windowMs,
    max: options.authRateLimit?.signupMax ?? 10,
    message: 'Too many signup attempts. Please try again later.',
  });
  const loginLimiter = createAuthRateLimiter({
    windowMs,
    max: options.authRateLimit?.loginMax ?? 20,
    message: 'Too many login attempts. Please try again later.',
  });

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(createRequestLogger(logLevel));

  app.use(
    '/api',
    createApiRouter({
      authService,
      simulatorService,
      predictionService,
      chatService,
      askService,
      matchStore,
      signupLimiter,
      loginLimiter,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return {
    app,
    authService,
    deliveryEvents,
    simulatorService,
    predictionService,
    chatService,
    askService,
    aiClient,
  };
}

export function createApp(options: AppOptions = {}): Express {
  return createAppWithContext(options).app;
}
