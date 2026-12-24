'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeScorecard,
  type BallEvent,
  type ChatMessageDTO,
  type InningsSummaryDTO,
  type LeaderboardEntry,
  type MatchDTO,
  type MatchScorecard,
  type PlayerDTO,
  type WsServerMessage,
} from '@krikbuzz/shared';
import { api, loadOfflineSnapshot, saveOfflineSnapshot, WS_URL } from '@/lib/api';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'caught_up' | 'offline';

export interface UseMatchStreamResult {
  match: MatchDTO | null;
  players: PlayerDTO[];
  balls: BallEvent[];
  scorecard: MatchScorecard | null;
  chatMessages: ChatMessageDTO[];
  leaderboard: LeaderboardEntry[];
  summaries: InningsSummaryDTO[];
  connectionState: ConnectionState;
  caughtUpCount: number;
  lastSeq: number;
  isLoading: boolean;
  error: string | null;
  lastEventFlash: 'four' | 'six' | 'wicket' | null;
  lockedOver: { innings: number; lockedOver: number; nextPredictableOver: number | null } | null;
  retry: () => void;
  appendLocalChat: (msg: ChatMessageDTO) => void;
}

export function useMatchStream(matchId: string): UseMatchStreamResult {
  const [match, setMatch] = useState<MatchDTO | null>(null);
  const [players, setPlayers] = useState<PlayerDTO[]>([]);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageDTO[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [summaries, setSummaries] = useState<InningsSummaryDTO[]>([]);
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [caughtUpCount, setCaughtUpCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastEventFlash, setLastEventFlash] = useState<'four' | 'six' | 'wicket' | null>(null);
  const [lockedOver, setLockedOver] = useState<{
    innings: number;
    lockedOver: number;
    nextPredictableOver: number | null;
  } | null>(null);

  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef(new Set<number>());
  const wsRef = useRef<WebSocket | null>(null);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gapFetchingRef = useRef(false);
  const caughtUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const mergeBalls = useCallback((incoming: BallEvent[], triggerFlash = false) => {
    const fresh: BallEvent[] = [];
    for (const b of incoming) {
      if (!seenSeqsRef.current.has(b.seq)) {
        seenSeqsRef.current.add(b.seq);
        fresh.push(b);
      }
    }
    if (fresh.length === 0) return 0;

    fresh.sort((a, b) => a.seq - b.seq);
    const newest = fresh[fresh.length - 1];
    if (newest.seq > lastSeqRef.current) {
      lastSeqRef.current = newest.seq;
    }

    setBalls((prev) => {
      const merged = [...prev, ...fresh].sort((a, b) => a.seq - b.seq);
      return merged;
    });

    // Update match cursor for cycle/innings switches seamlessly
    setMatch((prev) => {
      if (!prev) return prev;
      let nextCycle = prev.currentCycle;
      let nextInnings = prev.currentInnings;
      if (newest.cycle > nextCycle) {
        nextCycle = newest.cycle;
        nextInnings = newest.innings;
      } else if (newest.cycle === nextCycle && newest.innings > nextInnings) {
        nextInnings = newest.innings;
      }
      if (newest.matchState?.matchComplete) {
        nextCycle = newest.cycle + 1;
        nextInnings = 1;
      } else if (newest.matchState?.inningsComplete && newest.innings === 1) {
        nextInnings = 2;
      }
      return {
        ...prev,
        currentCycle: nextCycle,
        currentInnings: nextInnings,
        lastSeq: Math.max(prev.lastSeq, newest.seq),
      };
    });

    if (triggerFlash) {
      if (newest.wicketType !== 'none') {
        setLastEventFlash('wicket');
        setTimeout(() => setLastEventFlash(null), 1200);
      } else if (newest.batRuns === 6) {
        setLastEventFlash('six');
        setTimeout(() => setLastEventFlash(null), 900);
      } else if (newest.batRuns === 4) {
        setLastEventFlash('four');
        setTimeout(() => setLastEventFlash(null), 900);
      }
    }

    return fresh.length;
  }, []);

  const catchUpViaRest = useCallback(
    async (fromSeq: number) => {
      if (gapFetchingRef.current) return;
      gapFetchingRef.current = true;
      try {
        const res = await api.getBalls(matchId, fromSeq);
        if (mountedRef.current && res.balls.length > 0) {
          mergeBalls(res.balls, false);
        }
      } catch {
        // will retry on next reconnect
      } finally {
        gapFetchingRef.current = false;
      }
    },
    [matchId, mergeBalls]
  );

  const loadInitial = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    seenSeqsRef.current.clear();
    lastSeqRef.current = 0;

    try {
      const [matchRes, ballsRes, chatRes, lbRes, sumRes] = await Promise.all([
        api.getMatch(matchId),
        api.getBalls(matchId, 0),
        api.getChat(matchId),
        api.getLeaderboard(matchId),
        api.getSummaries(matchId),
      ]);
      if (!mountedRef.current) return;

      setMatch(matchRes.match);
      setPlayers(matchRes.players);
      setBalls([]);
      mergeBalls(ballsRes.balls, false);
      setChatMessages(chatRes.messages);
      setLeaderboard(lbRes.leaderboard);
      setSummaries(sumRes.summaries);
      setIsLoading(false);
    } catch (err) {
      if (!mountedRef.current) return;
      const offline = loadOfflineSnapshot(matchId);
      if (offline) {
        setMatch(offline.match);
        setPlayers(offline.players);
        setConnectionState('offline');
        setIsLoading(false);
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load match data');
      setIsLoading(false);
    }
  }, [matchId, mergeBalls]);

  const connectWs = useCallback(() => {
    if (!mountedRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setConnectionState('offline');
      return;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
    }

    const since = lastSeqRef.current;
    setConnectionState(retryCountRef.current === 0 ? 'connecting' : 'reconnecting');

    const ws = new WebSocket(`${WS_URL}?matchId=${encodeURIComponent(matchId)}&since=${since}`);
    wsRef.current = ws;

    ws.onopen = () => {
      if (!mountedRef.current) return;
      retryCountRef.current = 0;
      setConnectionState('live');
    };

    ws.onmessage = async (event) => {
      if (!mountedRef.current) return;
      let msg: WsServerMessage;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'ball') {
        const { type: _t, ...ball } = msg;
        if (seenSeqsRef.current.has(ball.seq)) {
          return; // Ignore duplicate seq
        }
        // Detect sequence gap -> fetch REST catch-up BEFORE applying this ball
        if (lastSeqRef.current > 0 && ball.seq > lastSeqRef.current + 1) {
          await catchUpViaRest(lastSeqRef.current);
        }
        mergeBalls([ball], true);
      } else if (msg.type === 'commentary') {
        setBalls((prev) =>
          prev.map((b) =>
            b.seq === msg.seq
              ? { ...b, commentary: msg.commentary, commentarySource: msg.source }
              : b
          )
        );
      } else if (msg.type === 'chat') {
        const { type: _t, ...chat } = msg;
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === chat.id)) return prev;
          return [...prev.slice(-99), chat];
        });
      } else if (msg.type === 'leaderboard') {
        setLeaderboard(msg.leaderboard);
      } else if (msg.type === 'prediction_lock') {
        setLockedOver({
          innings: msg.innings,
          lockedOver: msg.lockedOver,
          nextPredictableOver: msg.nextPredictableOver,
        });
      } else if (msg.type === 'innings_summary') {
        setSummaries((prev) => {
          const rest = prev.filter(
            (s) => !(s.cycle === msg.summary.cycle && s.innings === msg.summary.innings)
          );
          return [...rest, msg.summary].sort((a, b) => a.innings - b.innings);
        });
      } else if (msg.type === 'caught_up') {
        if (msg.replayedCount > 0) {
          setCaughtUpCount(msg.replayedCount);
          setConnectionState('caught_up');
          if (caughtUpTimerRef.current) clearTimeout(caughtUpTimerRef.current);
          caughtUpTimerRef.current = setTimeout(() => {
            if (mountedRef.current) setConnectionState('live');
          }, 4000);
        } else {
          setConnectionState('live');
        }
      }
    };

    ws.onclose = () => {
      if (!mountedRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setConnectionState('offline');
        return;
      }
      setConnectionState('reconnecting');
      const attempt = retryCountRef.current++;
      // Exponential backoff with jitter (capped at 10s)
      const base = Math.min(10000, 500 * Math.pow(2, attempt));
      const jitter = Math.floor(Math.random() * 400);
      retryTimerRef.current = setTimeout(() => {
        connectWs();
      }, base + jitter);
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }, [matchId, mergeBalls, catchUpViaRest]);

  useEffect(() => {
    mountedRef.current = true;
    void loadInitial().then(() => {
      if (mountedRef.current) connectWs();
    });

    const onOnline = () => {
      if (!mountedRef.current) return;
      retryCountRef.current = 0;
      connectWs();
    };
    const onOffline = () => {
      if (!mountedRef.current) return;
      setConnectionState('offline');
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      mountedRef.current = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (caughtUpTimerRef.current) clearTimeout(caughtUpTimerRef.current);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
    };
  }, [loadInitial, connectWs]);

  // Determine active cycle (use highest cycle present in balls or match state)
  const activeCycle = useMemo(() => {
    const ballMaxCycle = balls.length > 0 ? Math.max(...balls.map((b) => b.cycle)) : 1;
    return Math.max(match?.currentCycle ?? 1, ballMaxCycle);
  }, [balls, match?.currentCycle]);

  // Pure shared scorecard calculation — single source of truth with API server
  const scorecard = useMemo<MatchScorecard | null>(() => {
    if (!match) return null;
    const cycleToRender = balls.some((b) => b.cycle === activeCycle)
      ? activeCycle
      : Math.max(1, activeCycle - 1);
    return computeScorecard(balls, {
      matchId: match.id,
      cycle: cycleToRender,
      teamA: match.teamA,
      teamB: match.teamB,
      players,
      oversLimit: match.oversLimit,
    });
  }, [match, balls, players, activeCycle]);

  // Cache latest scorecard snapshot for offline PWA viewing
  useEffect(() => {
    if (match && scorecard) {
      saveOfflineSnapshot(matchId, {
        match,
        players,
        scorecard,
        savedAt: new Date().toISOString(),
      });
    }
  }, [matchId, match, players, scorecard]);

  const appendLocalChat = useCallback((msg: ChatMessageDTO) => {
    setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-99), msg]));
  }, []);

  const retry = useCallback(() => {
    retryCountRef.current = 0;
    void loadInitial().then(() => connectWs());
  }, [loadInitial, connectWs]);

  return {
    match,
    players,
    balls,
    scorecard,
    chatMessages,
    leaderboard,
    summaries,
    connectionState,
    caughtUpCount,
    lastSeq: lastSeqRef.current,
    isLoading,
    error,
    lastEventFlash,
    lockedOver,
    retry,
    appendLocalChat,
  };
}
