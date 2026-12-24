/**
 * Local preview runner — boots the real Express API, WebSocketHub, T20 SimulatorService,
 * AI CommentaryQueue, Chat moderation, Predictions, and Ask engine WITHOUT requiring
 * PostgreSQL, Redis, or Docker to be installed locally.
 *
 * Usage: npm run dev:local
 * For full PostgreSQL + Redis + 2-instance deployment, use: docker compose up --build
 */
import http from 'node:http';
import { createApp } from '../apps/api/src/app.js';
import { loadConfig } from '../apps/api/src/config/env.js';
import { createLlmProvider } from '../apps/api/src/ai/provider.js';
import { CommentaryQueue } from '../apps/api/src/ai/commentary.js';
import { PushService } from '../apps/api/src/lib/push.js';
import { hashPassword } from '../apps/api/src/lib/auth.js';
import { logger } from '../apps/api/src/lib/logger.js';
import { SimulatorService } from '../apps/api/src/simulator/service.js';
import { WebSocketHub } from '../apps/api/src/ws/hub.js';
import {
  MemoryDataStore,
  MemoryRealtimeBus,
} from '../apps/api/tests/helpers/memoryAdapters.js';

async function main() {
  const config = loadConfig({
    PORT: process.env.PORT ?? '4000',
    INSTANCE_ID: 'local-dev-1',
    SIMULATOR_ENABLED: process.env.SIMULATOR_ENABLED ?? 'true',
    SIMULATOR_INTERVAL_MS: process.env.SIMULATOR_INTERVAL_MS ?? '2500',
  });

  const store = new MemoryDataStore();
  await store.seedDefaults(config.ADMIN_EMAIL, config.ADMIN_PASSWORD);

  // Seed demo fan account matching README
  const fanHash = await hashPassword('FanPass!2025');
  await store.createUser({
    email: 'fan@krikbuzz.live',
    passwordHash: fanHash,
    name: 'Aarav Sharma',
    role: 'fan',
  });

  const bus = new MemoryRealtimeBus();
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
    logger.info('Krikbuzz Live API listening in LOCAL DEV MODE (in-memory store/bus)', {
      apiUrl: `http://localhost:${config.PORT}`,
      wsUrl: `ws://localhost:${config.PORT}/ws`,
      llmProvider: llm.name,
      simulatorIntervalMs: config.SIMULATOR_INTERVAL_MS,
      demoAdmin: config.ADMIN_EMAIL,
      demoFan: 'fan@krikbuzz.live',
    });

    if (config.SIMULATOR_ENABLED) {
      simulator.start();
    }
  });

  const shutdown = async (signal: string) => {
    logger.info('Shutting down local dev API', { signal });
    await simulator.stop();
    await wsHub.close();
    await bus.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error('Failed to start local dev API', {
    err: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
