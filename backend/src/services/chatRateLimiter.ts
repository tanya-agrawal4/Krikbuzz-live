export interface ChatRateLimiterOptions {
  windowMs: number;
  maxMessages: number;
  now?: () => number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

export interface ChatRateLimiter {
  consume(userId: string): RateLimitDecision;
}

/**
 * Concurrency-safe in-memory sliding-window limiter.
 * Because check, prune, and record execute synchronously before any await,
 * simultaneous requests from the same user cannot exceed maxMessages.
 */
export function createChatRateLimiter(options: ChatRateLimiterOptions): ChatRateLimiter {
  const { windowMs, maxMessages, now = Date.now } = options;
  const buckets = new Map<string, number[]>();
  let opsSincePrune = 0;

  function pruneStaleBuckets(cutoff: number): void {
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else if (fresh.length !== timestamps.length) {
        buckets.set(key, fresh);
      }
    }
  }

  return {
    consume(userId: string): RateLimitDecision {
      const currentTime = now();
      const cutoff = currentTime - windowMs;

      opsSincePrune += 1;
      if (opsSincePrune >= 200) {
        opsSincePrune = 0;
        pruneStaleBuckets(cutoff);
      }

      const existing = buckets.get(userId) ?? [];
      const active = existing.filter((ts) => ts > cutoff);

      if (active.length >= maxMessages) {
        buckets.set(userId, active);
        const oldest = active[0] ?? currentTime;
        const retryAfterMs = Math.max(1000, oldest + windowMs - currentTime);
        return {
          allowed: false,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
          remaining: 0,
        };
      }

      active.push(currentTime);
      buckets.set(userId, active);

      return {
        allowed: true,
        retryAfterSeconds: 0,
        remaining: Math.max(0, maxMessages - active.length),
      };
    },
  };
}
