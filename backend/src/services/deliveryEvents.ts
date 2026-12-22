import { EventEmitter } from 'node:events';
import type { DeliveryCommittedEvent } from '../cricket/types.js';

export type DeliveryListener = (event: DeliveryCommittedEvent) => void;

export interface DeliveryEventBus {
  emitCommitted(event: DeliveryCommittedEvent): void;
  onCommitted(listener: DeliveryListener): () => void;
}

const DELIVERY_COMMITTED = 'delivery:committed';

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
  };
}
