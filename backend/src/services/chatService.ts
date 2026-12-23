import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.js';
import type { AiModerator } from './aiModerator.js';
import type { ChatRateLimiter } from './chatRateLimiter.js';
import type { DeliveryEventBus } from './deliveryEvents.js';
import type { MatchStore } from './matchStore.js';

export const CHAT_MESSAGE_MAX_LENGTH = 500;

export interface ChatMessageRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  content: string;
  createdAt: Date;
}

export interface SerializedChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface ChatMessageCreatedEvent {
  matchId: string;
  message: SerializedChatMessage;
}

const rawChatBodySchema = z.object({
  text: z.string({ required_error: 'Message text is required' }),
});

export function normalizeChatText(rawText: string): string {
  // Replace control characters (except spaces) and collapse repeated whitespace.
  const withoutControls = Array.from(rawText, (char) => {
    const code = char.charCodeAt(0);
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      return ' ';
    }
    if (code < 0x20 || code === 0x7f) {
      return '';
    }
    return char;
  }).join('');

  return withoutControls.replace(/\s+/g, ' ').trim();
}

export function serializeChatMessage(record: ChatMessageRecord): SerializedChatMessage {
  return {
    id: record.id,
    matchId: record.matchId,
    userId: record.userId,
    userName: record.userName,
    text: record.content,
    createdAt: record.createdAt.toISOString(),
  };
}

export interface ChatServiceOptions {
  matchStore: MatchStore;
  deliveryEvents: DeliveryEventBus;
  moderator: AiModerator;
  rateLimiter: ChatRateLimiter;
}

export interface ChatService {
  sendMessage(
    matchId: string,
    user: { id: string; name: string },
    rawBody: unknown,
  ): Promise<{ message: SerializedChatMessage }>;
  getRecentMessages(
    matchId: string,
    limit?: number,
  ): Promise<{ matchId: string; messages: SerializedChatMessage[] }>;
}

export function createChatService(options: ChatServiceOptions): ChatService {
  const { matchStore, deliveryEvents, moderator, rateLimiter } = options;

  return {
    async sendMessage(matchId, user, rawBody) {
      const parsed = rawChatBodySchema.parse(rawBody);
      const normalized = normalizeChatText(parsed.text);

      if (normalized.length === 0) {
        throw new AppError(400, 'Message cannot be empty', 'VALIDATION_ERROR');
      }
      if (normalized.length > CHAT_MESSAGE_MAX_LENGTH) {
        throw new AppError(
          400,
          `Message must be at most ${CHAT_MESSAGE_MAX_LENGTH} characters`,
          'VALIDATION_ERROR',
        );
      }

      const exists = await matchStore.matchExists(matchId);
      if (!exists) {
        throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
      }

      // Check per-user rate limit synchronously before calling AI moderation.
      const limit = rateLimiter.consume(user.id);
      if (!limit.allowed) {
        throw new AppError(
          429,
          `Rate limit exceeded. Maximum 5 messages per 10 seconds. Try again in ${limit.retryAfterSeconds}s.`,
          'RATE_LIMITED',
          { retryAfterSeconds: limit.retryAfterSeconds },
        );
      }

      // Fail-closed: if moderation throws (timeout / unavailable / unconfigured), message is NOT saved or broadcast.
      const verdict = await moderator.moderateMessage(normalized);
      if (!verdict.allowed) {
        throw new AppError(
          422,
          'Message blocked by moderation policy. Please keep chat respectful.',
          'MESSAGE_REJECTED',
        );
      }

      const saved = await matchStore.createChatMessage({
        matchId,
        userId: user.id,
        content: normalized,
      });

      const message = serializeChatMessage(saved);
      deliveryEvents.emitChatMessage({ matchId, message });

      return { message };
    },

    async getRecentMessages(matchId, limit = 50) {
      const exists = await matchStore.matchExists(matchId);
      if (!exists) {
        throw new AppError(404, `Match not found: ${matchId}`, 'MATCH_NOT_FOUND');
      }

      const safeLimit = Math.min(Math.max(1, limit), 100);
      const records = await matchStore.getRecentChatMessages(matchId, safeLimit);
      return {
        matchId,
        messages: records.map(serializeChatMessage),
      };
    },
  };
}
