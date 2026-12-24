import type {
  BallEvent,
  ChatMessageDTO,
  InningsSummaryDTO,
  LeaderboardEntry,
  MatchDTO,
  MatchScorecard,
  PlayerDTO,
  PredictionBucket,
  PredictionDTO,
  UserDTO,
} from '@krikbuzz/shared';

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || 'http://localhost:4000';

export const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL?.replace(/\/$/, '') ||
  API_URL.replace(/^http/, 'ws') + '/ws';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
  }
}

async function requestJson<T>(path: string, init?: RequestInit, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiError(
      res.status,
      err.code ?? 'HTTP_ERROR',
      err.message ?? `Request failed (${res.status})`,
      err.details
    );
  }
  return data as T;
}

export const api = {
  signup(input: { email: string; password: string; name: string }) {
    return requestJson<{ token: string; user: UserDTO }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  login(input: { email: string; password: string }) {
    return requestJson<{ token: string; user: UserDTO }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  me(token: string) {
    return requestJson<{ user: UserDTO }>('/api/auth/me', undefined, token);
  },
  listMatches() {
    return requestJson<{ matches: MatchDTO[] }>('/api/matches');
  },
  getMatch(id: string) {
    return requestJson<{ match: MatchDTO; players: PlayerDTO[] }>(`/api/matches/${id}`);
  },
  getBalls(id: string, since = 0) {
    return requestJson<{ balls: BallEvent[] }>(`/api/matches/${id}/balls?since=${since}`);
  },
  getLeaderboard(id: string) {
    return requestJson<{ matchId: string; cycle: number; leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${id}/leaderboard`
    );
  },
  getMyPredictions(id: string, token: string) {
    return requestJson<{ matchId: string; cycle: number; predictions: PredictionDTO[] }>(
      `/api/matches/${id}/predictions/me`,
      undefined,
      token
    );
  },
  submitPrediction(
    id: string,
    body: { innings: number; over: number; bucket: PredictionBucket },
    token: string
  ) {
    return requestJson<{ prediction: PredictionDTO }>(
      `/api/matches/${id}/predictions`,
      { method: 'POST', body: JSON.stringify(body) },
      token
    );
  },
  getChat(id: string) {
    return requestJson<{ messages: ChatMessageDTO[] }>(`/api/matches/${id}/chat`);
  },
  sendChat(id: string, text: string, token: string) {
    return requestJson<{ message: ChatMessageDTO }>(
      `/api/matches/${id}/chat`,
      { method: 'POST', body: JSON.stringify({ text }) },
      token
    );
  },
  askMatch(id: string, question: string, token: string) {
    return requestJson<{
      answer: string;
      intent: string;
      grounded: boolean;
      source: string;
    }>(
      `/api/matches/${id}/ask`,
      { method: 'POST', body: JSON.stringify({ question }) },
      token
    );
  },
  getSummaries(id: string) {
    return requestJson<{ matchId: string; cycle: number; summaries: InningsSummaryDTO[] }>(
      `/api/matches/${id}/summaries`
    );
  },
  getVapidKey() {
    return requestJson<{ enabled: boolean; publicKey: string | null }>('/api/push/vapid-key');
  },
  subscribePush(
    body: { endpoint: string; keys: { p256dh: string; auth: string } },
    token?: string | null
  ) {
    return requestJson<{ subscribed: boolean; id: string }>(
      '/api/push/subscribe',
      { method: 'POST', body: JSON.stringify(body) },
      token
    );
  },
};

// Offline scorecard cache for PWA support
export function saveOfflineSnapshot(matchId: string, data: {
  match: MatchDTO;
  players: PlayerDTO[];
  scorecard: MatchScorecard;
  savedAt: string;
}) {
  try {
    localStorage.setItem(`kb_offline_${matchId}`, JSON.stringify(data));
  } catch {
    // storage quota full or unavailable
  }
}

export function loadOfflineSnapshot(matchId: string): {
  match: MatchDTO;
  players: PlayerDTO[];
  scorecard: MatchScorecard;
  savedAt: string;
} | null {
  try {
    const raw = localStorage.getItem(`kb_offline_${matchId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
