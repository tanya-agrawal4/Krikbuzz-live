import { EventEmitter } from 'node:events';
import type { LeaderboardUpdatedEvent } from '../cricket/predictions.js';
import type { DeliveryCommittedEvent } from '../cricket/types.js';
import type { ChatMessageCreatedEvent } from './chatService.js';
import type { CommentaryUpdatedEvent } from './commentaryWorker.js';
import type { SerializedInningsSummary } from './inningsSummaryWorker.js';

export type DeliveryListener = (event: DeliveryCommittedEvent) => void;
export type LeaderboardListener = (event: LeaderboardUpdatedEvent) => void;
export type ChatMessageListener = (event: ChatMessageCreatedEvent) => void;
export type CommentaryListener = (event: CommentaryUpdatedEvent) => void;
export type InningsSummaryListener = (event: SerializedInningsSummary) => void;

export interface DeliveryEventBus {
  emitCommitted(event: DeliveryCommittedEvent): void;
  onCommitted(listener: DeliveryListener): () => void;
  emitLeaderboardUpdated(event: LeaderboardUpdatedEvent): void;
  onLeaderboardUpdated(listener: LeaderboardListener): () => void;
  emitChatMessage(event: ChatMessageCreatedEvent): void;
  onChatMessage(listener: ChatMessageListener): () => void;
  emitCommentaryUpdated(event: CommentaryUpdatedEvent): void;
  onCommentaryUpdated(listener: CommentaryListener): () => void;
  emitInningsSummary(event: SerializedInningsSummary): void;
  onInningsSummary(listener: InningsSummaryListener): () => void;
}

const DELIVERY_COMMITTED = 'delivery:committed';
const LEADERBOARD_UPDATED = 'leaderboard:updated';
const CHAT_MESSAGE_CREATED = 'chat:created';
const COMMENTARY_UPDATED = 'commentary:updated';
const INNINGS_SUMMARY = 'innings:summary';

export function createDeliveryEventBus(): DeliveryEventBus {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(50);

  return {
    emitCommitted(event: DeliveryCommittedEvent): void {
      emitter.emit(DELIVERY_COMMITTED, event);
    },
    onCommitted(listener: DeliveryListener): () => void {
      emitter.on(DELIVERY_COMMITTED, listener);
      return () => {
        emitter.off(DELIVERY_COMMITTED, listener);
      };
    },
    emitLeaderboardUpdated(event: LeaderboardUpdatedEvent): void {
      emitter.emit(LEADERBOARD_UPDATED, event);
    },
    onLeaderboardUpdated(listener: LeaderboardListener): () => void {
      emitter.on(LEADERBOARD_UPDATED, listener);
      return () => {
        emitter.off(LEADERBOARD_UPDATED, listener);
      };
    },
    emitChatMessage(event: ChatMessageCreatedEvent): void {
      emitter.emit(CHAT_MESSAGE_CREATED, event);
    },
    onChatMessage(listener: ChatMessageListener): () => void {
      emitter.on(CHAT_MESSAGE_CREATED, listener);
      return () => {
        emitter.off(CHAT_MESSAGE_CREATED, listener);
      };
    },
    emitCommentaryUpdated(event: CommentaryUpdatedEvent): void {
      emitter.emit(COMMENTARY_UPDATED, event);
    },
    onCommentaryUpdated(listener: CommentaryListener): () => void {
      emitter.on(COMMENTARY_UPDATED, listener);
      return () => {
        emitter.off(COMMENTARY_UPDATED, listener);
      };
    },
    emitInningsSummary(event: SerializedInningsSummary): void {
      emitter.emit(INNINGS_SUMMARY, event);
    },
    onInningsSummary(listener: InningsSummaryListener): () => void {
      emitter.on(INNINGS_SUMMARY, listener);
      return () => {
        emitter.off(INNINGS_SUMMARY, listener);
      };
    },
  };
}
