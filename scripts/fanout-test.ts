/**
 * Krikbuzz Live — 50-client WebSocket fan-out & reconnect replay load verifier.
 *
 * Usage against a running API:
 *   WS_URL=ws://localhost:4000/ws API_URL=http://localhost:4000 npx tsx scripts/fanout-test.ts
 *
 * Or run in standalone self-hosted verification mode (no external Postgres/Redis required):
 *   npx tsx scripts/fanout-test.ts --self-test
 */
import http from 'node:http';
import { WebSocket } from 'ws';

const SELF_TEST = process.argv.includes('--self-test');
const CLIENTS = Number(process.env.CLIENTS ?? 50);
const DROPPED_CLIENTS = Number(process.env.DROPPED_CLIENTS ?? 10);
const TARGET_BALLS = Number(process.env.TARGET_BALLS ?? 6);
const MATCH_ID = process.env.MATCH_ID ?? 'demo';

interface ClientState {
  id: number;
  ws: WebSocket;
  seenSeqs: Set<number>;
  lastSeq: number;
  latenciesMs: number[];
  droppedOnce: boolean;
  reconnected: boolean;
  replayedSeqs: number[];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

async function runLoadTest(wsBaseUrl: string, apiBaseUrl: string, triggerBall?: () => Promise<void>) {
  // Fetch initial lastSeq so we know which balls are expected
  const initialRes = await fetch(`${apiBaseUrl}/api/matches/${MATCH_ID}/balls?since=0`);
  if (!initialRes.ok) {
    throw new Error(`Failed to fetch initial balls: ${initialRes.status}`);
  }
  const initialData = (await initialRes.json()) as { balls: Array<{ seq: number }> };
  const startSeq =
    initialData.balls.length > 0 ? initialData.balls[initialData.balls.length - 1].seq : 0;

  console.log(
    `[fanout] Connecting ${CLIENTS} clients to ${wsBaseUrl}?matchId=${MATCH_ID}&since=${startSeq}`
  );

  const clients: ClientState[] = [];
  const emittedTimestamps = new Map<number, number>();
  const expectedSeqs: number[] = [];

  const attachSocket = (state: ClientState, since: number) => {
    const ws = new WebSocket(`${wsBaseUrl}?matchId=${MATCH_ID}&since=${since}`);
    state.ws = ws;

    ws.on('message', (raw) => {
      const receivedAt = Date.now();
      const msg = JSON.parse(raw.toString()) as { type: string; seq?: number; timestamp?: string };
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        const seq = msg.seq;
        if (seq <= startSeq) return;
        if (!emittedTimestamps.has(seq) && msg.timestamp) {
          emittedTimestamps.set(seq, Date.parse(msg.timestamp));
        }

        const isDup = state.seenSeqs.has(seq);
        if (!isDup) {
          state.seenSeqs.add(seq);
          if (seq > state.lastSeq) state.lastSeq = seq;
          if (state.reconnected) {
            state.replayedSeqs.push(seq);
          } else if (msg.timestamp) {
            const latency = Math.max(0, receivedAt - Date.parse(msg.timestamp));
            state.latenciesMs.push(latency);
          }
        }
      }
    });
  };

  for (let i = 0; i < CLIENTS; i++) {
    const state: ClientState = {
      id: i,
      ws: null as unknown as WebSocket,
      seenSeqs: new Set(),
      lastSeq: startSeq,
      latenciesMs: [],
      droppedOnce: false,
      reconnected: false,
      replayedSeqs: [],
    };
    attachSocket(state, startSeq);
    clients.push(state);
  }

  // Wait for all sockets to open
  await Promise.all(
    clients.map(
      (c) =>
        new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`Client ${c.id} connect timeout`)), 5000);
          c.ws.once('open', () => {
            clearTimeout(timer);
            resolve();
          });
          c.ws.once('error', (err) => {
            clearTimeout(timer);
            reject(err);
          });
        })
    )
  );
  console.log(`[fanout] All ${CLIENTS} clients connected.`);

  // Wait or trigger balls; drop first DROPPED_CLIENTS mid-run and reconnect before the end
  const dropAt = Math.max(1, Math.floor(TARGET_BALLS / 3));
  const reconnectAt = Math.max(dropAt + 1, TARGET_BALLS - 2);
  for (let b = 0; b < TARGET_BALLS; b++) {
    if (b === dropAt) {
      console.log(`[fanout] Dropping ${DROPPED_CLIENTS} clients mid-run to verify replay...`);
      for (let i = 0; i < DROPPED_CLIENTS; i++) {
        clients[i].droppedOnce = true;
        clients[i].ws.terminate();
      }
    }

    if (triggerBall) {
      await triggerBall();
      await new Promise((r) => setTimeout(r, 150));
    } else {
      await new Promise((r) => setTimeout(r, 2700));
    }

    if (b === reconnectAt) {
      console.log(`[fanout] Reconnecting ${DROPPED_CLIENTS} dropped clients with ?since=<lastSeq>...`);
      for (let i = 0; i < DROPPED_CLIENTS; i++) {
        clients[i].reconnected = true;
        attachSocket(clients[i], clients[i].lastSeq);
      }
    }
  }

  // Give reconnected clients a moment to finish replay and live flush (extra room for remote DB)
  await new Promise((r) => setTimeout(r, 3000));

  const latestRes = await fetch(`${apiBaseUrl}/api/matches/${MATCH_ID}/balls?since=${startSeq}`);
  const latestData = (await latestRes.json()) as { balls: Array<{ seq: number }> };
  for (const b of latestData.balls) expectedSeqs.push(b.seq);

  // Check completeness across all 50 clients
  let missingCount = 0;
  const allLatencies: number[] = [];
  for (const c of clients) {
    for (const seq of expectedSeqs) {
      if (!c.seenSeqs.has(seq)) missingCount += 1;
    }
    allLatencies.push(...c.latenciesMs);
    if (c.ws.readyState === WebSocket.OPEN) c.ws.close();
  }

  allLatencies.sort((a, b) => a - b);
  const p50 = percentile(allLatencies, 50);
  const p95 = percentile(allLatencies, 95);
  const max = allLatencies[allLatencies.length - 1] ?? 0;

  console.log('\n========== FAN-OUT TEST RESULTS ==========');
  console.log(`Clients tested      : ${CLIENTS} (${DROPPED_CLIENTS} dropped & replayed mid-run)`);
  console.log(`Balls delivered     : ${expectedSeqs.length} (seqs ${expectedSeqs[0]}..${expectedSeqs[expectedSeqs.length - 1]})`);
  console.log(`Missing ball frames : ${missingCount}`);
  console.log(`Live latency p50    : ${p50} ms`);
  console.log(`Live latency p95    : ${p95} ms`);
  console.log(`Live latency max    : ${max} ms`);
  console.log('==========================================\n');

  if (missingCount > 0) {
    throw new Error(`Fan-out verification FAILED: ${missingCount} missing ball frames.`);
  }
  if (p95 > 1000) {
    throw new Error(`Fan-out verification FAILED: p95 latency ${p95}ms exceeded 1000ms SLA.`);
  }
  console.log('[fanout] PASS: Every client received every seq (including dropped/replayed clients) under 1s.');
}

async function main() {
  if (!SELF_TEST) {
    const wsUrl = process.env.WS_URL ?? 'ws://localhost:4000/ws';
    const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
    await runLoadTest(wsUrl, apiUrl);
    return;
  }

  // Self-test mode: boots the real Express + WebSocketHub + SimulatorService stack on an ephemeral port
  const { createApp } = await import('../apps/api/src/app.js');
  const { loadConfig } = await import('../apps/api/src/config/env.js');
  const { NoopLlmProvider } = await import('../apps/api/src/ai/provider.js');
  const { CommentaryQueue } = await import('../apps/api/src/ai/commentary.js');
  const { PushService } = await import('../apps/api/src/lib/push.js');
  const { SimulatorService } = await import('../apps/api/src/simulator/service.js');
  const { WebSocketHub } = await import('../apps/api/src/ws/hub.js');
  const { MemoryDataStore, MemoryRealtimeBus } = await import('../apps/api/tests/helpers/memoryAdapters.js');

  const config = loadConfig({ NODE_ENV: 'test', SIMULATOR_ENABLED: 'false' });
  const store = new MemoryDataStore();
  await store.seedDefaults();
  const bus = new MemoryRealtimeBus();
  const llm = new NoopLlmProvider();
  const commentaryQueue = new CommentaryQueue(llm, store, bus, 1000);
  const pushService = new PushService(store, '', '', 'mailto:test@krikbuzz.live');
  const simulator = new SimulatorService(store, bus, commentaryQueue, llm, pushService, {
    matchId: 'demo',
    instanceId: 'fanout-self-test',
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

  try {
    await runLoadTest(`ws://127.0.0.1:${port}/ws`, `http://127.0.0.1:${port}`, async () => {
      await simulator.stepOnce();
    });
  } finally {
    await hub.close();
    await bus.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

main().catch((err) => {
  console.error('[fanout] ERROR:', err);
  process.exit(1);
});
