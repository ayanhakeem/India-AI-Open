import http from 'node:http';
import { WebSocket } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { NoopLlmProvider } from '../src/ai/provider.js';
import { CommentaryQueue } from '../src/ai/commentary.js';
import { PushService } from '../src/lib/push.js';
import { SimulatorService } from '../src/simulator/service.js';
import { WebSocketHub } from '../src/ws/hub.js';
import { MemoryDataStore, MemoryRealtimeBus } from './helpers/memoryAdapters.js';

function waitForMessages(ws: WebSocket, predicate: (msgs: Array<Record<string, unknown>>) => boolean, timeoutMs = 4000) {
  return new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
    const msgs: Array<Record<string, unknown>> = [];
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for WS messages. Got: ${JSON.stringify(msgs.map((m) => [m.type, m.seq]))}`));
    }, timeoutMs);

    ws.on('message', (data) => {
      msgs.push(JSON.parse(data.toString()));
      if (predicate(msgs)) {
        clearTimeout(timer);
        resolve(msgs);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe('WebSocket replay ordering & multi-instance simulator lock', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('replays missed balls in ascending order without gaps or duplicates', async () => {
    const config = loadConfig({ NODE_ENV: 'test', SIMULATOR_ENABLED: 'false' });
    const store = new MemoryDataStore();
    await store.seedDefaults();
    const bus = new MemoryRealtimeBus();
    const llm = new NoopLlmProvider();
    const commentaryQueue = new CommentaryQueue(llm, store, bus, 1000);
    const pushService = new PushService(store, '', '', 'mailto:test@krikbuzz.live');
    const simulator = new SimulatorService(store, bus, commentaryQueue, llm, pushService, {
      matchId: 'demo',
      instanceId: 'ws-test',
      intervalMs: 2500,
      lockTtlMs: 10000,
      lockRenewMs: 3000,
      llmTimeoutMs: 1000,
    });

    const app = createApp({ config, store, bus, llm, simulator, pushService });
    const server = http.createServer(app);
    const hub = new WebSocketHub(server, store, bus, {
      heartbeatIntervalMs: 15000,
      maxBufferedAmount: 262144,
    });

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as { port: number }).port;
    cleanups.push(async () => {
      await hub.close();
      await bus.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    // Emit 5 balls before client connects
    for (let i = 0; i < 5; i++) {
      await simulator.stepOnce();
    }

    // Reconnect client claiming last seen seq = 2; should receive 3, 4, 5 in order
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=2`);
    const msgsPromise = waitForMessages(ws, (msgs) => {
      const ballSeqs = msgs.filter((m) => m.type === 'ball').map((m) => m.seq);
      return ballSeqs.length >= 4;
    });

    await new Promise<void>((resolve) => ws.once('open', resolve));
    // Emit ball 6 right after connect
    await simulator.stepOnce();

    const msgs = await msgsPromise;
    ws.close();

    const ballSeqs = msgs.filter((m) => m.type === 'ball').map((m) => m.seq);
    expect(ballSeqs).toEqual([3, 4, 5, 6]);
    const uniqueSeqs = new Set(ballSeqs);
    expect(uniqueSeqs.size).toBe(ballSeqs.length);
  });

  it('ensures only one simulator leads with 2 instances and standby takes over when leader stops', async () => {
    const store = new MemoryDataStore();
    await store.seedDefaults();
    const bus = new MemoryRealtimeBus();
    const llm = new NoopLlmProvider();
    const pushService = new PushService(store, '', '', 'mailto:test@krikbuzz.live');
    const q1 = new CommentaryQueue(llm, store, bus, 1000);
    const q2 = new CommentaryQueue(llm, store, bus, 1000);

    const sim1 = new SimulatorService(store, bus, q1, llm, pushService, {
      matchId: 'demo',
      instanceId: 'api-1',
      intervalMs: 200,
      lockTtlMs: 800,
      lockRenewMs: 200,
      llmTimeoutMs: 1000,
    });
    const sim2 = new SimulatorService(store, bus, q2, llm, pushService, {
      matchId: 'demo',
      instanceId: 'api-2',
      intervalMs: 200,
      lockTtlMs: 800,
      lockRenewMs: 200,
      llmTimeoutMs: 1000,
    });

    sim1.start();
    sim2.start();
    cleanups.push(async () => {
      await sim1.stop();
      await sim2.stop();
      await bus.close();
    });

    await new Promise((r) => setTimeout(r, 150));
    const leaders = [sim1.getIsLeader(), sim2.getIsLeader()].filter(Boolean);
    expect(leaders).toHaveLength(1);

    // Stop the active leader; standby should take over promptly
    const active = sim1.getIsLeader() ? sim1 : sim2;
    const standby = sim1.getIsLeader() ? sim2 : sim1;
    await active.stop();

    await new Promise((r) => setTimeout(r, 350));
    expect(standby.getIsLeader()).toBe(true);
  });
});
