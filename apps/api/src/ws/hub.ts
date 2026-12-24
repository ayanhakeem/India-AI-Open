import type { Server as HttpServer, IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { WsCaughtUpMessage, WsErrorMessage } from '@krikbuzz/shared';
import type { DataStore } from '../lib/store.js';
import { matchChannel, type RealtimeBus } from '../lib/redis.js';
import { logger } from '../lib/logger.js';

interface ClientMeta {
  ws: WebSocket;
  matchId: string;
  isAlive: boolean;
  ready: boolean;
  buffer: string[];
  lastSentSeq: number;
}

export interface WebSocketHubOptions {
  heartbeatIntervalMs: number;
  maxBufferedAmount: number;
}

export class WebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly clientsByMatch = new Map<string, Set<ClientMeta>>();
  private readonly unsubByMatch = new Map<string, () => void>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(
    httpServer: HttpServer,
    private readonly store: DataStore,
    private readonly bus: RealtimeBus,
    private readonly opts: WebSocketHubOptions
  ) {
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });
    this.wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req);
    });
    this.startHeartbeat();
  }

  private startHeartbeat(): void {
    this.heartbeatTimer = setInterval(() => {
      for (const clients of this.clientsByMatch.values()) {
        for (const client of clients) {
          if (!client.isAlive) {
            logger.debug('Dropping dead WebSocket client', { matchId: client.matchId });
            client.ws.terminate();
            this.removeClient(client);
            continue;
          }
          client.isAlive = false;
          if (client.ws.readyState === WebSocket.OPEN) {
            client.ws.ping();
          }
        }
      }
    }, this.opts.heartbeatIntervalMs);
  }

  private async ensureChannelSubscribed(matchId: string): Promise<void> {
    if (this.unsubByMatch.has(matchId)) return;
    const channel = matchChannel(matchId);
    const unsub = await this.bus.subscribe(channel, (_ch, rawMessage) => {
      this.broadcastRaw(matchId, rawMessage);
    });
    this.unsubByMatch.set(matchId, unsub);
  }

  /**
   * Fans out an ALREADY-SERIALIZED JSON string to every socket subscribed to `matchId`.
   * Zero per-client JSON.stringify overhead. Evicts slow consumers exceeding bufferedAmount.
   */
  private broadcastRaw(matchId: string, rawMessage: string): void {
    const clients = this.clientsByMatch.get(matchId);
    if (!clients || clients.size === 0) return;

    for (const client of clients) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        this.removeClient(client);
        continue;
      }

      if (!client.ready) {
        // Still replaying DB backlog — buffer live message to prevent gaps or out-of-order frames
        client.buffer.push(rawMessage);
        continue;
      }

      this.safeSend(client, rawMessage);
    }
  }

  private safeSend(client: ClientMeta, payload: string): boolean {
    if (client.ws.readyState !== WebSocket.OPEN) {
      this.removeClient(client);
      return false;
    }

    // Slow consumer protection: evict and let the client reconnect & replay
    if (client.ws.bufferedAmount > this.opts.maxBufferedAmount) {
      logger.warn('Disconnecting slow WebSocket consumer', {
        matchId: client.matchId,
        bufferedAmount: client.ws.bufferedAmount,
      });
      client.ws.close(1008, 'Slow consumer; reconnect to replay');
      this.removeClient(client);
      return false;
    }

    try {
      client.ws.send(payload);
      return true;
    } catch {
      this.removeClient(client);
      return false;
    }
  }

  private removeClient(client: ClientMeta): void {
    const set = this.clientsByMatch.get(client.matchId);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) {
      this.clientsByMatch.delete(client.matchId);
      const unsub = this.unsubByMatch.get(client.matchId);
      if (unsub) {
        unsub();
        this.unsubByMatch.delete(client.matchId);
      }
    }
  }

  private async handleConnection(ws: WebSocket, req: IncomingMessage): Promise<void> {
    const url = new URL(req.url ?? '/ws', 'http://localhost');
    const matchId = url.searchParams.get('matchId')?.trim() || '';
    const sinceParam = url.searchParams.get('since');
    const sinceSeq = sinceParam !== null ? Math.max(0, Number.parseInt(sinceParam, 10) || 0) : null;

    if (!matchId) {
      const err: WsErrorMessage = {
        type: 'error',
        code: 'INVALID_MATCH_ID',
        message: 'Query parameter matchId is required',
      };
      ws.send(JSON.stringify(err));
      ws.close(1008, 'matchId required');
      return;
    }

    const client: ClientMeta = {
      ws,
      matchId,
      isAlive: true,
      ready: false,
      buffer: [],
      lastSentSeq: sinceSeq ?? 0,
    };

    ws.on('pong', () => {
      client.isAlive = true;
    });
    ws.on('close', () => this.removeClient(client));
    ws.on('error', () => this.removeClient(client));

    // Step 1: Register and subscribe to live Redis stream FIRST while buffering
    let set = this.clientsByMatch.get(matchId);
    if (!set) {
      set = new Set();
      this.clientsByMatch.set(matchId, set);
    }
    set.add(client);
    await this.ensureChannelSubscribed(matchId);

    // Step 2: Query DB for missed balls with seq > sinceSeq and send them ascending
    let replayedCount = 0;
    try {
      if (sinceSeq !== null) {
        const missed = await this.store.getBallsSince(matchId, sinceSeq);
        for (const ball of missed) {
          const msg = JSON.stringify({ type: 'ball', ...ball });
          if (!this.safeSend(client, msg)) return;
          if (ball.seq > client.lastSentSeq) {
            client.lastSentSeq = ball.seq;
          }
          replayedCount += 1;
        }
      }
    } catch (err) {
      logger.error('WS replay DB query failed', {
        matchId,
        sinceSeq,
        err: err instanceof Error ? err.message : String(err),
      });
    }

    // Step 3: Flush live buffer, skipping ball seqs already sent during replay
    const buffered = client.buffer.splice(0, client.buffer.length);
    for (const raw of buffered) {
      let shouldSkip = false;
      try {
        const parsed = JSON.parse(raw) as { type?: string; seq?: number };
        if (parsed.type === 'ball' && typeof parsed.seq === 'number') {
          if (parsed.seq <= client.lastSentSeq && sinceSeq !== null) {
            shouldSkip = true;
          } else if (parsed.seq > client.lastSentSeq) {
            client.lastSentSeq = parsed.seq;
          }
        }
      } catch {
        // send raw frame as-is if unparseable
      }
      if (!shouldSkip) {
        if (!this.safeSend(client, raw)) return;
      }
    }

    // Step 4: Mark client ready for direct live fan-out and emit caught_up notice
    client.ready = true;
    const caughtUp: WsCaughtUpMessage = {
      type: 'caught_up',
      matchId,
      replayedCount,
      lastSeq: client.lastSentSeq,
    };
    this.safeSend(client, JSON.stringify(caughtUp));
  }

  getConnectedCount(matchId?: string): number {
    if (matchId) {
      return this.clientsByMatch.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const set of this.clientsByMatch.values()) {
      total += set.size;
    }
    return total;
  }

  async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const unsub of this.unsubByMatch.values()) {
      unsub();
    }
    this.unsubByMatch.clear();
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
