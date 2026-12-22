import type { PublicUser } from '../types/cricket';

export const AUTH_STORAGE_KEY = 'krikbuzz_auth_session';

export interface StoredSession {
  token: string;
  user: PublicUser;
}

function decodeBase64Url(segment: string): string | null {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    return atob(padded);
  } catch {
    return null;
  }
}

export function isJwtExpired(token: string, nowMs = Date.now()): boolean {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) {
    return true;
  }

  const decoded = decodeBase64Url(parts[1]);
  if (!decoded) {
    return true;
  }

  try {
    const payload = JSON.parse(decoded) as { exp?: unknown };
    if (typeof payload.exp !== 'number') {
      return false;
    }
    return payload.exp * 1000 <= nowMs;
  } catch {
    return true;
  }
}

export function loadStoredSession(): { session: StoredSession | null; expired: boolean } {
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) {
      return { session: null, expired: false };
    }
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (!parsed.token || !parsed.user || typeof parsed.token !== 'string') {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
      return { session: null, expired: false };
    }
    if (isJwtExpired(parsed.token)) {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
      return { session: null, expired: true };
    }
    return { session: { token: parsed.token, user: parsed.user }, expired: false };
  } catch {
    return { session: null, expired: false };
  }
}

export function saveStoredSession(session: StoredSession): void {
  try {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota/privacy mode failures; session stays in memory.
  }
}

export function clearStoredSession(): void {
  try {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}
