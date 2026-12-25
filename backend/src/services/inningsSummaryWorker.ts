import { z } from 'zod';
import { validateGroundedNumbers } from '../cricket/matchQa.js';
import type { DeliveryCommittedEvent, InningsSummary } from '../cricket/types.js';
import type { AiClient } from './aiClient.js';
import type { DeliveryEventBus } from './deliveryEvents.js';
import type { MatchStore } from './matchStore.js';

export interface PersistedInningsSummary {
  id: string;
  matchId: string;
  cycleId: string;
  cycleNumber: number;
  innings: 1 | 2;
  summary: string;
  highlights: [string, string, string];
  source: 'ai' | 'fallback';
  createdAt: Date;
}

export interface SerializedInningsSummary {
  id: string;
  matchId: string;
  cycleId: string;
  cycleNumber: number;
  innings: 1 | 2;
  summary: string;
  highlights: [string, string, string];
  source: 'ai' | 'fallback';
  createdAt: string;
}

export interface InningsSummaryWorkerOptions {
  aiClient: AiClient;
  matchStore: MatchStore;
  deliveryEvents: DeliveryEventBus;
  maxRetries?: number;
  retryDelayMs?: number;
}

export interface InningsSummaryWorker {
  start(): () => void;
  flush(): Promise<void>;
  stop(): void;
}

const aiSummarySchema = z.object({
  summary: z.string().trim().min(10).max(260),
  highlights: z.tuple([
    z.string().trim().min(5).max(160),
    z.string().trim().min(5).max(160),
    z.string().trim().min(5).max(160),
  ]),
});

const INNINGS_SUMMARY_PROMPT = [
  'You are a concise cricket analyst summarizing a completed innings.',
  'Use ONLY the verified JSON statistics provided. Do NOT invent shots, events, players, or numbers.',
  'Return JSON matching exactly: {"summary": "1-2 concise sentences", "highlights": ["fact 1", "fact 2", "fact 3"]}.',
  'The highlights array must contain EXACTLY three factual strings.',
].join(' ');

export function serializeInningsSummary(record: PersistedInningsSummary): SerializedInningsSummary {
  return {
    id: record.id,
    matchId: record.matchId,
    cycleId: record.cycleId,
    cycleNumber: record.cycleNumber,
    innings: record.innings,
    summary: record.summary,
    highlights: record.highlights,
    source: record.source,
    createdAt: record.createdAt.toISOString(),
  };
}

function buildVerifiedInningsPayload(summary: InningsSummary, cycleNumber: number) {
  const topBatter = [...summary.battingScorecard]
    .filter((b) => b.runs > 0)
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowler = [...summary.bowlingScorecard]
    .filter((b) => b.wickets > 0)
    .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];
  const fours = summary.battingScorecard.reduce((sum, b) => sum + b.fours, 0);
  const sixes = summary.battingScorecard.reduce((sum, b) => sum + b.sixes, 0);

  const allowedNumbers = new Set<string>([
    String(cycleNumber),
    String(summary.innings),
    String(summary.runs),
    String(summary.wickets),
    String(summary.legalBalls),
    summary.overs,
    String(summary.currentRunRate),
    summary.currentRunRate.toFixed(2),
    String(summary.extras.total),
    String(summary.extras.wides),
    String(summary.extras.noBalls),
    String(fours),
    String(sixes),
    String(fours + sixes),
  ]);

  if (topBatter) {
    allowedNumbers.add(String(topBatter.runs));
    allowedNumbers.add(String(topBatter.balls));
  }
  if (topBowler) {
    allowedNumbers.add(String(topBowler.wickets));
    allowedNumbers.add(String(topBowler.runsConceded));
    allowedNumbers.add(topBowler.overs);
  }

  return {
    facts: {
      cycleNumber,
      innings: summary.innings,
      battingTeam: summary.battingTeam,
      bowlingTeam: summary.bowlingTeam,
      runs: summary.runs,
      wickets: summary.wickets,
      overs: summary.overs,
      runRate: Number(summary.currentRunRate.toFixed(2)),
      extras: summary.extras.total,
      wides: summary.extras.wides,
      noBalls: summary.extras.noBalls,
      fours,
      sixes,
      topBatter: topBatter
        ? { name: topBatter.name, runs: topBatter.runs, balls: topBatter.balls }
        : null,
      topBowler: topBowler
        ? {
            name: topBowler.name,
            wickets: topBowler.wickets,
            runsConceded: topBowler.runsConceded,
          }
        : null,
    },
    allowedNumbers,
    topBatter,
    topBowler,
    fours,
    sixes,
  };
}

export function buildDeterministicInningsSummary(
  innings: InningsSummary,
  cycleNumber: number,
): { summary: string; highlights: [string, string, string] } {
  const { topBatter, topBowler, fours, sixes } = buildVerifiedInningsPayload(innings, cycleNumber);

  const summary = `${innings.battingTeam} posted ${innings.runs}/${innings.wickets} in ${innings.overs} overs at a run rate of ${innings.currentRunRate.toFixed(2)}.`;
  const h1 = topBatter
    ? `Top scorer: ${topBatter.name} with ${topBatter.runs} runs off ${topBatter.balls} balls.`
    : `No batter scored runs during the innings.`;
  const h2 = topBowler
    ? `Best bowler: ${topBowler.name} with ${topBowler.wickets}/${topBowler.runsConceded}.`
    : `${innings.bowlingTeam} did not record a bowler wicket in this innings.`;
  const h3 = `Boundaries & extras: ${fours} fours, ${sixes} sixes, and ${innings.extras.total} extras.`;

  return { summary, highlights: [h1, h2, h3] };
}

export function createInningsSummaryWorker(
  options: InningsSummaryWorkerOptions,
): InningsSummaryWorker {
  const { aiClient, matchStore, deliveryEvents, maxRetries = 1, retryDelayMs = 150 } = options;

  const processedKeys = new Set<string>();
  const queue: Array<{ event: DeliveryCommittedEvent; inningsSummary: InningsSummary }> = [];
  let processing = false;
  let stopped = false;
  let unsubscribe: (() => void) | null = null;
  let drainWaiters: Array<() => void> = [];

  function resolveDrainWaiters(): void {
    if (!processing && queue.length === 0 && drainWaiters.length > 0) {
      const waiters = drainWaiters;
      drainWaiters = [];
      for (const resolve of waiters) resolve();
    }
  }

  async function generateWithAi(
    inningsSummary: InningsSummary,
    cycleNumber: number,
  ): Promise<{ summary: string; highlights: [string, string, string] }> {
    const { facts, allowedNumbers } = buildVerifiedInningsPayload(inningsSummary, cycleNumber);

    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const json = await aiClient.generateJson({
          systemPrompt: INNINGS_SUMMARY_PROMPT,
          userPrompt: JSON.stringify(facts),
          geminiResponseSchema: {
            type: 'OBJECT',
            properties: {
              summary: { type: 'STRING' },
              highlights: {
                type: 'ARRAY',
                items: { type: 'STRING' },
                minItems: 3,
                maxItems: 3,
              },
            },
            required: ['summary', 'highlights'],
          },
          temperature: 0.2,
          errorCode: 'SUMMARY_UNAVAILABLE',
          serviceLabel: 'AI innings summary service',
        });

        const parsed = aiSummarySchema.safeParse(json);
        if (!parsed.success) {
          throw new Error('Malformed innings summary JSON');
        }

        const combinedText = [parsed.data.summary, ...parsed.data.highlights].join(' ');
        if (/[<>]/.test(combinedText) || !validateGroundedNumbers(combinedText, allowedNumbers)) {
          throw new Error('Innings summary failed factual validation');
        }

        return parsed.data;
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries && retryDelayMs > 0 && !stopped) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)));
        }
      }
    }

    throw lastError ?? new Error('Unable to generate AI innings summary');
  }

  async function processItem(
    event: DeliveryCommittedEvent,
    inningsSummary: InningsSummary,
  ): Promise<void> {
    let payload: { summary: string; highlights: [string, string, string] };
    let source: 'ai' | 'fallback';

    if (!aiClient.isConfigured) {
      payload = buildDeterministicInningsSummary(inningsSummary, event.cycleNumber);
      source = 'fallback';
    } else {
      try {
        payload = await generateWithAi(inningsSummary, event.cycleNumber);
        source = 'ai';
      } catch {
        payload = buildDeterministicInningsSummary(inningsSummary, event.cycleNumber);
        source = 'fallback';
      }
    }

    if (stopped) return;

    const saved = await matchStore.saveInningsSummary({
      matchId: event.matchId,
      cycleId: event.cycleId,
      innings: inningsSummary.innings,
      summary: payload.summary,
      highlights: payload.highlights,
      source: source === 'ai' ? 'AI' : 'FALLBACK',
    });

    deliveryEvents.emitInningsSummary(serializeInningsSummary(saved));
  }

  async function drain(): Promise<void> {
    if (processing) return;
    processing = true;
    try {
      while (!stopped && queue.length > 0) {
        const item = queue.shift()!;
        await processItem(item.event, item.inningsSummary);
      }
    } catch (err) {
      console.error('Innings summary generation failed:', err instanceof Error ? err.message : err);
    } finally {
      processing = false;
      resolveDrainWaiters();
    }
  }

  function handleCommitted(event: DeliveryCommittedEvent): void {
    if (stopped) return;

    for (const inningsSummary of event.scorecard.inningsSummaries) {
      if (!inningsSummary.isComplete) continue;
      const key = `${event.cycleId}:${inningsSummary.innings}`;
      if (processedKeys.has(key)) continue;

      processedKeys.add(key);
      // Bound key cache for infinite looping demo cycles.
      if (processedKeys.size > 200) {
        const firstKey = processedKeys.values().next().value;
        if (firstKey) processedKeys.delete(firstKey);
      }

      queue.push({ event, inningsSummary });
      queueMicrotask(() => {
        void drain();
      });
    }
  }

  return {
    start() {
      stopped = false;
      if (!unsubscribe) {
        unsubscribe = deliveryEvents.onCommitted(handleCommitted);
      }
      return () => this.stop();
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
