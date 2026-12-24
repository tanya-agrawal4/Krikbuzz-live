import { z } from 'zod';
import type { DeliveryCommittedEvent } from '../cricket/types.js';
import type { AiClient } from './aiClient.js';
import type { DeliveryEventBus } from './deliveryEvents.js';
import type { MatchStore } from './matchStore.js';

export interface CommentaryUpdatedEvent {
  matchId: string;
  cycleId: string;
  seq: number;
  commentary: string;
  source: 'ai' | 'fallback';
}

export interface CommentaryWorkerOptions {
  aiClient: AiClient;
  matchStore: MatchStore;
  deliveryEvents: DeliveryEventBus;
  maxQueueSize?: number;
  maxRetries?: number;
  retryDelayMs?: number;
}

export interface CommentaryWorker {
  start(): () => void;
  enqueue(event: DeliveryCommittedEvent): boolean;
  getPendingCount(): number;
  flush(): Promise<void>;
  stop(): void;
}

const commentaryResponseSchema = z.object({
  commentary: z.string().trim().min(5).max(220),
});

const COMMENTARY_SYSTEM_PROMPT = [
  'You are a concise cricket commentator.',
  'Generate EXACTLY ONE natural sentence of commentary for the delivery described in the JSON facts.',
  'Use ONLY the facts provided. Do NOT invent shot directions, pitch bounce, fielding dives, crowd reactions, or statistics that are absent from the facts.',
  'Respond ONLY with a valid JSON object matching: {"commentary": "string"}.',
].join(' ');

function buildTrustedFactPayload(event: DeliveryCommittedEvent) {
  const { ball, scorecard } = event;
  return {
    sequence: ball.sequence,
    innings: ball.innings,
    over: `${Math.max(0, ball.overNumber - 1)}.${ball.ballInOver}`,
    batter: ball.batterName,
    bowler: ball.bowlerName,
    runsOffBat: ball.runsOffBat,
    extraRuns: ball.extraRuns,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    scoreAfterDelivery: `${scorecard.battingTeamShort} ${scorecard.runs}/${scorecard.wickets} (${scorecard.overs})`,
  };
}

function buildDeterministicFallbackCommentary(event: DeliveryCommittedEvent): string {
  const { ball, scorecard } = event;
  return `[Fallback] ${ball.commentary} Score: ${scorecard.battingTeamShort} ${scorecard.runs}/${scorecard.wickets} (${scorecard.overs}).`;
}

export function validateCommentaryLine(
  rawLine: string,
  event: DeliveryCommittedEvent,
): string | null {
  const cleaned = rawLine
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 5 || cleaned.length > 220) {
    return null;
  }

  // Reject invented control tags or obvious markdown/HTML injection.
  if (/[<>]/.test(cleaned)) {
    return null;
  }

  // Guard against invented numbers not present in the trusted delivery facts.
  const allowedNumbers = new Set<string>([
    String(event.ball.sequence),
    String(event.ball.innings),
    String(event.ball.overNumber),
    String(Math.max(0, event.ball.overNumber - 1)),
    String(event.ball.ballInOver),
    String(event.ball.runsOffBat),
    String(event.ball.extraRuns),
    String(event.ball.totalRuns),
    String(event.scorecard.runs),
    String(event.scorecard.wickets),
    event.scorecard.overs,
    `${Math.max(0, event.ball.overNumber - 1)}.${event.ball.ballInOver}`,
  ]);

  if (event.scorecard.target !== null) {
    allowedNumbers.add(String(event.scorecard.target));
  }
  if (event.scorecard.runsRemaining !== null) {
    allowedNumbers.add(String(event.scorecard.runsRemaining));
  }
  allowedNumbers.add(String(event.scorecard.ballsRemaining));

  const mentionedNumbers = cleaned.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const token of mentionedNumbers) {
    if (!allowedNumbers.has(token)) {
      return null;
    }
  }

  return cleaned;
}

export function createCommentaryWorker(options: CommentaryWorkerOptions): CommentaryWorker {
  const {
    aiClient,
    matchStore,
    deliveryEvents,
    maxQueueSize = 100,
    maxRetries = 1,
    retryDelayMs = 150,
  } = options;

  const queue: DeliveryCommittedEvent[] = [];
  let processing = false;
  let stopped = false;
  let unsubscribe: (() => void) | null = null;
  let drainWaiters: Array<() => void> = [];

  function resolveDrainWaiters(): void {
    if (!processing && queue.length === 0 && drainWaiters.length > 0) {
      const waiters = drainWaiters;
      drainWaiters = [];
      for (const resolve of waiters) {
        resolve();
      }
    }
  }

  async function generateWithRetry(event: DeliveryCommittedEvent): Promise<string> {
    const facts = buildTrustedFactPayload(event);
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const json = await aiClient.generateJson({
          systemPrompt: COMMENTARY_SYSTEM_PROMPT,
          userPrompt: JSON.stringify(facts),
          geminiResponseSchema: {
            type: 'OBJECT',
            properties: {
              commentary: { type: 'STRING' },
            },
            required: ['commentary'],
          },
          temperature: 0.2,
          errorCode: 'COMMENTARY_UNAVAILABLE',
          serviceLabel: 'AI commentary service',
        });

        const parsed = commentaryResponseSchema.safeParse(json);
        if (!parsed.success) {
          throw new Error('Malformed AI commentary payload');
        }

        const validated = validateCommentaryLine(parsed.data.commentary, event);
        if (!validated) {
          throw new Error('AI commentary failed factual validation');
        }

        return validated;
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries && retryDelayMs > 0 && !stopped) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)));
        }
      }
    }

    throw lastError ?? new Error('AI commentary failed');
  }

  async function processOne(event: DeliveryCommittedEvent): Promise<void> {
    let commentary: string;
    let source: 'ai' | 'fallback';

    if (!aiClient.isConfigured) {
      commentary = buildDeterministicFallbackCommentary(event);
      source = 'fallback';
    } else {
      try {
        commentary = await generateWithRetry(event);
        source = 'ai';
      } catch {
        commentary = buildDeterministicFallbackCommentary(event);
        source = 'fallback';
      }
    }

    if (stopped) {
      return;
    }

    try {
      await matchStore.updateBallCommentary(
        event.matchId,
        event.ball.sequence,
        commentary,
        source === 'ai' ? 'AI' : 'FALLBACK',
      );
    } catch (err) {
      console.error(
        `Failed to persist commentary for match "${event.matchId}" seq #${event.ball.sequence}:`,
        err instanceof Error ? err.message : err,
      );
      return;
    }

    deliveryEvents.emitCommentaryUpdated({
      matchId: event.matchId,
      cycleId: event.cycleId,
      seq: event.ball.sequence,
      commentary,
      source,
    });
  }

  async function drain(): Promise<void> {
    if (processing) {
      return;
    }
    processing = true;
    try {
      while (!stopped && queue.length > 0) {
        const next = queue.shift()!;
        await processOne(next);
      }
    } finally {
      processing = false;
      resolveDrainWaiters();
    }
  }

  function enqueue(event: DeliveryCommittedEvent): boolean {
    if (stopped) {
      return false;
    }

    // Bound memory growth: drop oldest queued commentary task if saturated.
    if (queue.length >= maxQueueSize) {
      queue.shift();
    }

    queue.push(event);
    // Schedule asynchronously so delivery persistence & ball broadcast are never delayed.
    queueMicrotask(() => {
      void drain();
    });
    return true;
  }

  return {
    start() {
      stopped = false;
      if (!unsubscribe) {
        unsubscribe = deliveryEvents.onCommitted((event) => {
          enqueue(event);
        });
      }
      return () => this.stop();
    },

    enqueue,

    getPendingCount() {
      return queue.length + (processing ? 1 : 0);
    },

    flush() {
      if (!processing && queue.length === 0) {
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        drainWaiters.push(resolve);
      });
    },

    stop() {
      stopped = true;
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
      queue.length = 0;
      resolveDrainWaiters();
    },
  };
}
