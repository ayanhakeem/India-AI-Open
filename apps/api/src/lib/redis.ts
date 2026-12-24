import { Redis } from 'ioredis';
import { logger } from './logger.js';

export type MessageHandler = (channel: string, rawMessage: string) => void;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export interface RealtimeBus {
  publish(channel: string, rawMessage: string): Promise<void>;
  subscribe(channel: string, handler: MessageHandler): Promise<() => void>;
  checkSlidingWindowRateLimit(
    key: string,
    maxRequests: number,
    windowMs: number
  ): Promise<RateLimitResult>;
  acquireLock(key: string, ownerToken: string, ttlMs: number): Promise<boolean>;
  renewLock(key: string, ownerToken: string, ttlMs: number): Promise<boolean>;
  releaseLock(key: string, ownerToken: string): Promise<void>;
  close(): Promise<void>;
}

export function matchChannel(matchId: string): string {
  return `match:${matchId}:events`;
}

// Atomic sliding-window rate limiter using Redis sorted sets.
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local maxReq = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if count >= maxReq then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retryAfter = 0
  if oldest[2] then
    retryAfter = math.max(0, math.ceil((tonumber(oldest[2]) + window) - now))
  end
  return {0, 0, retryAfter}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, maxReq - count - 1, 0}
`;

// Atomic lock renewal — only extends TTL if this instance still owns the lock.
const RENEW_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
else
  return 0
end
`;

// Atomic lock release — only deletes key if this instance still owns the lock.
const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
else
  return 0
end
`;

export class RedisRealtimeBus implements RealtimeBus {
  private readonly pub: Redis;
  private readonly sub: Redis;
  private readonly handlers = new Map<string, Set<MessageHandler>>();

  constructor(redisUrl: string) {
    this.pub = new Redis(redisUrl, { maxRetriesPerRequest: 3, enableReadyCheck: true });
    this.sub = new Redis(redisUrl, { maxRetriesPerRequest: 3, enableReadyCheck: true });

    this.pub.on('error', (err: Error) => logger.error('Redis pub error', { err: err.message }));
    this.sub.on('error', (err: Error) => logger.error('Redis sub error', { err: err.message }));

    this.sub.on('message', (channel: string, message: string) => {
      const set = this.handlers.get(channel);
      if (!set) return;
      for (const handler of set) {
        try {
          handler(channel, message);
        } catch (err) {
          logger.error('Redis message handler error', {
            channel,
            err: err instanceof Error ? err.message : String(err),
          });
        }
      }
    });
  }

  async publish(channel: string, rawMessage: string): Promise<void> {
    await this.pub.publish(channel, rawMessage);
  }

  async subscribe(channel: string, handler: MessageHandler): Promise<() => void> {
    let set = this.handlers.get(channel);
    const needsSub = !set;
    if (!set) {
      set = new Set();
      this.handlers.set(channel, set);
    }
    set.add(handler);

    if (needsSub) {
      await this.sub.subscribe(channel);
    }

    return () => {
      const current = this.handlers.get(channel);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(channel);
        void this.sub.unsubscribe(channel).catch(() => {});
      }
    };
  }

  async checkSlidingWindowRateLimit(
    key: string,
    maxRequests: number,
    windowMs: number
  ): Promise<RateLimitResult> {
    const now = Date.now();
    const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;
    const res = (await this.pub.eval(
      SLIDING_WINDOW_LUA,
      1,
      key,
      String(now),
      String(windowMs),
      String(maxRequests),
      member
    )) as [number, number, number];

    return {
      allowed: res[0] === 1,
      remaining: Number(res[1] ?? 0),
      retryAfterMs: Number(res[2] ?? 0),
    };
  }

  async acquireLock(key: string, ownerToken: string, ttlMs: number): Promise<boolean> {
    const result = await this.pub.set(key, ownerToken, 'PX', ttlMs, 'NX');
    return result === 'OK';
  }

  async renewLock(key: string, ownerToken: string, ttlMs: number): Promise<boolean> {
    const res = await this.pub.eval(RENEW_LOCK_LUA, 1, key, ownerToken, String(ttlMs));
    return Number(res) === 1;
  }

  async releaseLock(key: string, ownerToken: string): Promise<void> {
    await this.pub.eval(RELEASE_LOCK_LUA, 1, key, ownerToken);
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}
