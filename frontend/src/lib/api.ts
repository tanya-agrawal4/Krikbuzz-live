import type {
  AskMatchResponse,
  AuthResponse,
  ChatHistoryResponse,
  InningsSummariesResponse,
  LeaderboardResponse,
  MatchSummary,
  PredictionBucket,
  SendChatResponse,
  SerializedBall,
  SimulateBallResponse,
  SubmitPredictionResponse,
  UserPredictionsResponse,
} from '../types/cricket';
import { clientEnv } from './env';

export interface HealthResponse {
  status: 'ok';
}

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: ApiErrorDetail[];

  constructor(status: number, message: string, code = 'API_ERROR', details?: ApiErrorDetail[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
}

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = `${clientEnv.apiBaseUrl}${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(url, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  if (!response.ok) {
    let code = 'API_ERROR';
    let message = `Request failed with status ${response.status}`;
    let details: ApiErrorDetail[] | undefined;

    try {
      const payload = (await response.json()) as {
        error?: { code?: string; message?: string; details?: ApiErrorDetail[] };
      };
      if (payload?.error?.code) {
        code = payload.error.code;
      }
      if (payload?.error?.message) {
        message = payload.error.message;
      }
      if (Array.isArray(payload?.error?.details)) {
        details = payload.error.details;
      }
    } catch {
      // Fall back to HTTP status message if response body is not JSON.
    }

    throw new ApiError(response.status, message, code, details);
  }

  return (await response.json()) as T;
}

export function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return apiRequest<T>(path, { method: 'GET', signal });
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiGet<HealthResponse>('/api/health', signal);
}

export function fetchMatches(signal?: AbortSignal): Promise<{ matches: MatchSummary[] }> {
  return apiGet<{ matches: MatchSummary[] }>('/api/matches', signal);
}

export function fetchMatchBalls(
  matchId: string,
  since = 0,
  signal?: AbortSignal,
): Promise<{ balls: SerializedBall[] }> {
  const params = new URLSearchParams({ since: String(since) });
  return apiGet<{ balls: SerializedBall[] }>(
    `/api/matches/${encodeURIComponent(matchId)}/balls?${params.toString()}`,
    signal,
  );
}

export function signupRequest(input: {
  email: string;
  password: string;
  name: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/signup', {
    method: 'POST',
    body: input,
  });
}

export function loginRequest(input: { email: string; password: string }): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: input,
  });
}

export function simulateNextBall(matchId: string, token: string): Promise<SimulateBallResponse> {
  return apiRequest<SimulateBallResponse>(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: 'POST',
    token,
  });
}

export function fetchLeaderboard(
  matchId: string,
  signal?: AbortSignal,
): Promise<LeaderboardResponse> {
  return apiGet<LeaderboardResponse>(
    `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
    signal,
  );
}

export function fetchUserPredictions(
  matchId: string,
  token: string,
  signal?: AbortSignal,
): Promise<UserPredictionsResponse> {
  return apiRequest<UserPredictionsResponse>(
    `/api/matches/${encodeURIComponent(matchId)}/predictions`,
    {
      method: 'GET',
      token,
      signal,
    },
  );
}

export function submitPrediction(
  matchId: string,
  token: string,
  input: { innings: number; over: number; bucket: PredictionBucket },
): Promise<SubmitPredictionResponse> {
  return apiRequest<SubmitPredictionResponse>(
    `/api/matches/${encodeURIComponent(matchId)}/predictions`,
    {
      method: 'POST',
      token,
      body: input,
    },
  );
}

export function fetchChatHistory(
  matchId: string,
  limit = 50,
  signal?: AbortSignal,
): Promise<ChatHistoryResponse> {
  const params = new URLSearchParams({ limit: String(limit) });
  return apiGet<ChatHistoryResponse>(
    `/api/matches/${encodeURIComponent(matchId)}/chat?${params.toString()}`,
    signal,
  );
}

export function sendChatMessage(
  matchId: string,
  token: string,
  text: string,
): Promise<SendChatResponse> {
  return apiRequest<SendChatResponse>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
    method: 'POST',
    token,
    body: { text },
  });
}

export function askMatch(matchId: string, question: string): Promise<AskMatchResponse> {
  return apiRequest<AskMatchResponse>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
    method: 'POST',
    body: { question },
  });
}

export function fetchInningsSummaries(
  matchId: string,
  signal?: AbortSignal,
): Promise<InningsSummariesResponse> {
  return apiGet<InningsSummariesResponse>(
    `/api/matches/${encodeURIComponent(matchId)}/summaries`,
    signal,
  );
}
