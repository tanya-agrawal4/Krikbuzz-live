import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  clearStoredSession,
  isJwtExpired,
  loadStoredSession,
  saveStoredSession,
} from '../lib/auth';
import type { AuthResponse, PublicUser } from '../types/cricket';

interface AuthContextValue {
  user: PublicUser | null;
  token: string | null;
  sessionExpiredNotice: string | null;
  setSession: (auth: AuthResponse) => void;
  logout: () => void;
  expireSession: (message?: string) => void;
  clearNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(() => loadStoredSession());
  const [token, setToken] = useState<string | null>(initial.session?.token ?? null);
  const [user, setUser] = useState<PublicUser | null>(initial.session?.user ?? null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(
    initial.expired ? 'Your previous session expired. Please sign in again.' : null,
  );

  const setSession = useCallback((auth: AuthResponse) => {
    saveStoredSession({ token: auth.token, user: auth.user });
    setToken(auth.token);
    setUser(auth.user);
    setSessionExpiredNotice(null);
  }, []);

  const logout = useCallback(() => {
    clearStoredSession();
    setToken(null);
    setUser(null);
    setSessionExpiredNotice(null);
  }, []);

  const expireSession = useCallback((message?: string) => {
    clearStoredSession();
    setToken(null);
    setUser(null);
    setSessionExpiredNotice(message ?? 'Your session has expired. Please sign in again.');
  }, []);

  const clearNotice = useCallback(() => {
    setSessionExpiredNotice(null);
  }, []);

  useEffect(() => {
    if (!token) {
      return;
    }
    const timer = window.setInterval(() => {
      if (isJwtExpired(token)) {
        expireSession('Your session expired. Please sign in again.');
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [token, expireSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        sessionExpiredNotice,
        setSession,
        logout,
        expireSession,
        clearNotice,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
