import http from 'node:http';
import { PrismaClient } from '@prisma/client';
import { loadConfig } from './config/env.js';
import { logger } from './lib/logger.js';
import { PrismaDataStore } from './lib/store.js';
import { RedisRealtimeBus } from './lib/redis.js';
import { createLlmProvider } from './ai/provider.js';
import { CommentaryQueue } from './ai/commentary.js';
import { PushService } from './lib/push.js';
import { SimulatorService } from './simulator/service.js';
import { WebSocketHub } from './ws/hub.js';
import { createApp } from './app.js';

async function main() {
  const config = loadConfig();
  const prisma = new PrismaClient();
  await prisma.$connect();

  const store = new PrismaDataStore(prisma);
  const bus = new RedisRealtimeBus(config.REDIS_URL);

  const llm = createLlmProvider({
    provider: config.LLM_PROVIDER,
    apiKey: config.LLM_API_KEY,
    model: config.LLM_MODEL,
    timeoutMs: config.LLM_TIMEOUT_MS,
    breakerThreshold: config.LLM_BREAKER_THRESHOLD,
    breakerCooldownMs: config.LLM_BREAKER_COOLDOWN_MS,
  });

  const commentaryQueue = new CommentaryQueue(llm, store, bus, config.LLM_TIMEOUT_MS);
  const pushService = new PushService(
    store,
    config.VAPID_PUBLIC_KEY,
    config.VAPID_PRIVATE_KEY,
    config.VAPID_SUBJECT
  );

  const simulator = new SimulatorService(store, bus, commentaryQueue, llm, pushService, {
    matchId: config.DEMO_MATCH_ID,
    instanceId: config.INSTANCE_ID,
    intervalMs: config.SIMULATOR_INTERVAL_MS,
    lockTtlMs: config.SIMULATOR_LOCK_TTL_MS,
    lockRenewMs: config.SIMULATOR_LOCK_RENEW_MS,
    llmTimeoutMs: config.LLM_TIMEOUT_MS,
  });

  const app = createApp({ config, store, bus, llm, simulator, pushService });
  const server = http.createServer(app);

  const wsHub = new WebSocketHub(server, store, bus, {
    heartbeatIntervalMs: config.WS_HEARTBEAT_INTERVAL_MS,
    maxBufferedAmount: config.WS_MAX_BUFFERED_AMOUNT,
  });

  server.listen(config.PORT, () => {
    logger.info('Krikbuzz Live API listening', {
      port: config.PORT,
      instanceId: config.INSTANCE_ID,
      llmProvider: llm.name,
      simulatorEnabled: config.SIMULATOR_ENABLED,
    });
    if (config.SIMULATOR_ENABLED) {
      simulator.start();
    }
  });

  const shutdown = async (signal: string) => {
    logger.info('Shutting down gracefully', { signal, instanceId: config.INSTANCE_ID });
    await simulator.stop();
    await wsHub.close();
    await bus.close();
    await prisma.$disconnect();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error('Fatal startup error', { err: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
