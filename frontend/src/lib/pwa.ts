import type { MatchSummary } from '../types/cricket';

export const PUBLIC_SCORECARD_CACHE_KEY = 'krikbuzz_public_last_match';

export interface CachedPublicMatch {
  match: MatchSummary;
  updatedAt: string;
}

/**
 * Caches ONLY the public match scorecard and timestamp for offline display.
 * Never stores auth tokens, user profiles, private predictions, or chat messages.
 */
export function savePublicMatchCache(match: MatchSummary, updatedAt = new Date()): void {
  try {
    const payload: CachedPublicMatch = {
      match,
      updatedAt: updatedAt.toISOString(),
    };
    window.localStorage.setItem(PUBLIC_SCORECARD_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function loadPublicMatchCache(): CachedPublicMatch | null {
  try {
    const raw = window.localStorage.getItem(PUBLIC_SCORECARD_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedPublicMatch>;
    if (!parsed.match || typeof parsed.updatedAt !== 'string') return null;
    return { match: parsed.match, updatedAt: parsed.updatedAt };
  } catch {
    return null;
  }
}

export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Service worker registration failure should not disrupt app functionality.
    });
  });
}
