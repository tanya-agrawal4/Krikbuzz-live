import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  nodeEnv?: string;
  corsOrigin?: string;
  renderExternalUrl?: string;
  trustProxy?: boolean | number;
  staticDir?: string;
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

const DEFAULT_STATIC_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../frontend/dist',
);

export function createAppWithContext(options: AppOptions = {}): AppContext {
  const app = express();
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const isProduction = nodeEnv === 'production';

  const configuredOrigins = parseCorsOrigins(
    options.corsOrigin ?? (isProduction ? '' : 'http://localhost:5173'),
  );
  const renderOrigin = options.renderExternalUrl?.trim() || process.env.RENDER_EXTERNAL_URL?.trim();
  const allowedOrigins = Array.from(
    new Set([...configuredOrigins, ...(renderOrigin ? [renderOrigin] : [])]),
  );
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
  if (options.trustProxy !== undefined) {
    app.set('trust proxy', options.trustProxy);
  } else if (isProduction) {
    // Behind Render's HTTPS reverse proxy, trust the first hop for req.ip and rate limiting.
    app.set('trust proxy', 1);
  }
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", 'ws:', 'wss:', ...allowedOrigins],
          manifestSrc: ["'self'"],
          workerSrc: ["'self'"],
          // Relative URLs + wss:// work automatically over HTTPS on Render without breaking local HTTP prod tests.
          upgradeInsecureRequests: null,
        },
      },
    }),
  );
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

  // Unknown API routes must always return JSON 404 rather than the SPA shell.
  app.use('/api', notFoundHandler);

  const staticDir = options.staticDir ?? DEFAULT_STATIC_DIR;
  const indexHtmlPath = path.join(staticDir, 'index.html');
  const hasFrontendBuild = fs.existsSync(indexHtmlPath);

  if (hasFrontendBuild) {
    app.use(
      express.static(staticDir, {
        index: false,
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (base === 'index.html' || base === 'sw.js' || base === 'manifest.webmanifest') {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );

    // Express 5-safe SPA fallback (avoids '*' wildcard incompatibility in path-to-regexp v8).
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (req.path === '/ws' || req.path.startsWith('/ws/')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtmlPath, (err) => {
        if (err) {
          next(err);
        }
      });
    });
  }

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
