# Krikbuzz Live — Architecture Walkthrough

## 1. How does a reconnecting fan get missed balls (without gaps or duplicates)?

Every delivery carries a monotonically increasing integer `seq` enforced by `UNIQUE(match_id, seq)` in PostgreSQL ([schema.prisma](file:///d:/Buildathon/apps/api/prisma/schema.prisma)). `seq` never resets across match cycles.

**Server-side sequence ([hub.ts](file:///d:/Buildathon/apps/api/src/ws/hub.ts)):**
1. **Subscribe & buffer first:** On `WS /ws?matchId=<id>&since=<seq>`, `WebSocketHub.handleConnection()` adds the socket to `clientsByMatch` with `ready = false` and subscribes to the Redis channel `match:<id>:events` *before* querying the database. Any live ball published while the replay query is in flight is pushed into `client.buffer`.
2. **Replay from DB in order:** It queries `store.getBallsSince(matchId, sinceSeq)` (`WHERE seq > since ORDER BY seq ASC`) and sends each ball frame ascending, updating `client.lastSentSeq`.
3. **Deduplicating buffer flush:** It drains `client.buffer`, skipping any `ball` frame with `seq <= client.lastSentSeq`.
4. **Go live:** Only after flushing does it set `client.ready = true` and send a `caught_up` control message containing `replayedCount`.

**Client-side guardrails ([useMatchStream.ts](file:///d:/Buildathon/apps/web/src/hooks/useMatchStream.ts)):**
- Tracks `lastSeqRef` and `seenSeqsRef` (`Set<number>`). Duplicate frames are ignored immediately.
- If a live ball arrives with `ball.seq > lastSeqRef.current + 1` (a gap), the client calls `GET /api/matches/:id/balls?since=<lastSeq>` and merges the missing deliveries *before* applying the newer ball.
- Reconnects use exponential backoff with jitter (`min(10000, 500 * 2^attempt) + random(0..400) ms`), and the header pill briefly shows `Caught up N balls` after replay.
- Slow consumers exceeding `WS_MAX_BUFFERED_AMOUNT` (256 KB default) are disconnected with code `1008` so they reconnect and replay instead of bloating API heap memory.

**Single serialization & DB-first ordering ([service.ts](file:///d:/Buildathon/apps/api/src/simulator/service.ts)):**
- For each ball: `appendBallAtomic()` (DB transaction locking the match row) → `bus.publish()` (Redis pub/sub) → `broadcastRaw()` (calls `JSON.stringify` once per event, sends the exact same string to every socket). LLM commentary is enqueued *after* publishing and never blocks the feed.

---

## 2. How do you stop the AI from inventing stats?

We apply defense-in-depth across all three AI features so the LLM **never writes SQL, never does arithmetic, and never emits unverified numbers or player names**:

1. **Ball Commentary ([commentary.ts](file:///d:/Buildathon/apps/api/src/ai/commentary.ts), [validators.ts](file:///d:/Buildathon/packages/shared/src/validators.ts)):**
   - The prompt receives *only* that delivery's structured JSON fields.
   - `validateBallCommentary()` extracts every numeric token (`/\d+(?:\.\d+)?/g`) and checks it against the ball's exact allowed numbers (`over`, `over+1`, `ballInOver`, `innings`, `batRuns`, `extraRuns`, `totalRuns`, `over.ballInOver`). It also rejects any roster player name outside `{striker, nonStriker, bowler, playerOut}`.
   - Any rejection, timeout, API error, or open circuit breaker (`CircuitBreaker` in [provider.ts](file:///d:/Buildathon/apps/api/src/ai/provider.ts)) falls back deterministically to `buildCommentaryTemplate(ball)`.

2. **Ask the Match ([ask.ts](file:///d:/Buildathon/apps/api/src/ai/ask.ts)):**
   - Step 1: The LLM *only* classifies the question into a fixed Zod-validated intent union (`top_scorer`, `best_bowler`, `score`, `run_rate`, `required_rate`, `player_stats`, `over_runs`, `fours_and_sixes`, `partnership`, `last_wicket`, `out_of_scope`) using `askIntentSchema`. Prompt-injection patterns (e.g., "ignore previous instructions", "system prompt", "drop table") are rejected up front.
   - Step 2: Server code runs parameterized queries and computes every stat using the single pure function `computeScorecard()` in [scoring.ts](file:///d:/Buildathon/packages/shared/src/scoring.ts).
   - Step 3: A deterministic template builds the answer. If the LLM is enabled to rephrase it, `validateLlmFactuality()` checks that every number and player name in the rephrased sentence matches the computed result set; otherwise the template is returned directly.
   - Step 4: Anything outside the fixed intents receives the exact refusal: `"I can't answer that from this match's data."`

3. **Innings Summary ([summary.ts](file:///d:/Buildathon/apps/api/src/ai/summary.ts)):**
   - Highlights are validated against `buildInningsSummaryAllowedNumbers()` and `buildInningsSummaryAllowedNames()` from the computed `InningsScorecard`, falling back to `buildInningsSummaryTemplate()` on any mismatch or outage.

4. **Chat Moderation ([moderation.ts](file:///d:/Buildathon/apps/api/src/ai/moderation.ts)):**
   - Chat text is passed as JSON data (`JSON.stringify({ message: text })`), never concatenated as instructions. The fast local EN/HI/Hinglish filter always runs first; if the LLM classifier times out or fails, the local filter still blocks abusive messages with HTTP `422` and nothing is broadcast.

---

## 3. What breaks first at 100,000 concurrent fans?

### Bottleneck Analysis (in order of failure)

| Failure Point | Why it breaks at 100k fans | Estimate vs. Measured |
| :--- | :--- | :--- |
| **1. Reconnect storm on PostgreSQL** | After a brief network blip or deploy, 50k–100k clients reconnect simultaneously with `?since=<seq>`. Executing `SELECT * FROM balls WHERE seq > $1` 100,000 times inside 5 seconds saturates the Postgres connection pool (typically 20–100 conns) and pins DB CPU. | **Estimate** (not load-tested against Postgres) |
| **2. Single-node socket memory & fan-out CPU** | Each open TCP/WS socket in Node.js (`ws`) consumes ~15–40 KB of kernel + V8 buffers (**~1.5–4 GB RAM** for 100k sockets). Even with single serialization, looping `ws.send()` over 100k sockets in one event loop tick creates multi-second tail latency spikes and GC pauses. | **Estimate**; local 50-client test measured **p50 15 ms, p95 29 ms, max 31 ms** |
| **3. Leaderboard push amplification** | Pushing a full leaderboard snapshot on every over completion (`100k × ~2 KB = ~200 MB` burst) compounds outbound bandwidth and TLS encryption CPU. | **Estimate** |
| **4. LLM API quotas & latency** | Calling Gemini/Groq per-user or per-question fails immediately at 100k fans (rate limits are typically 60–1,000 RPM). | **Estimate** |
| **5. Redis Pub/Sub egress & single-thread CPU** | One Redis instance can easily publish 1 ball every 2.5s to 20–50 API nodes (**< 20 msgs/s**), so Redis itself handles ball fan-out well—but **chat** at 1,000 msgs/s × 50 subscribers = 50,000 deliveries/s plus sliding-window `ZADD` scripts starts saturating a single Redis CPU core. | **Estimate** |

### Production Fixes
1. **Horizontal WebSocket gateway tier:** Run 20–50 stateless WS nodes behind an L7 load balancer (sticky optional), each handling ~2,500–5,000 sockets comfortably within 256–512 MB RAM. Keep our single-serialization `broadcastRaw()` pattern and `bufferedAmount` eviction.
2. **Redis replay cache (ring buffer / Stream):** Store the last ~200 balls per match in a Redis `ZSET` or Stream (`match:<id>:recent`). Serve `?since=<seq>` replays from Redis in sub-millisecond time; hit PostgreSQL only when a client is further behind than the cache window. Add randomized jitter on client reconnects (already implemented in `useMatchStream.ts`).
3. **Batched / differential leaderboard pushes:** Push only the top 10–25 entries at most once per completed over (or coalesce updates every 3–5s), and let clients fetch their personal rank via cached REST.
4. **One commentary call per ball shared by all:** Already implemented in `SimulatorService` + `CommentaryQueue`: the single leader instance generates **1** commentary line per delivery, stores it once, and fans it out to all 100k fans. For `POST /api/matches/:id/ask`, cache answers by `(matchId, cycle, intent, params, lastSeq)` for 2–5 seconds so thousands of fans asking "top scorer?" hit memory/Redis instead of the LLM.
5. **CDN & edge caching for public reads:** Put `GET /api/matches`, `GET /api/matches/:id/leaderboard`, and static `apps/web` assets behind a CDN with short `s-maxage=2, stale-while-revalidate=5` headers so DB read load stays O(1) regardless of fan count.
6. **Shard Redis for chat & rate limits:** Separate pub/sub Redis from rate-limit Redis (or use Redis Cluster) once chat exceeds thousands of writes/second.

---

## 4. Measured vs. Estimated Verification Summary

**Measured in this environment (`npx tsx scripts/fanout-test.ts --self-test`, Node v22.14.0, Windows):**
- **Test suites:** `packages/shared` **16/16 passed**; `apps/api` **13/13 passed** (`api.test.ts`, `realtime.test.ts`, `ai.test.ts`).
- **50-client WS fan-out test (10 clients dropped mid-run & replayed with `?since=<lastSeq>`):**
  - Balls delivered: `6` (`seq` 1–6)
  - Missing ball frames: **`0`**
  - Live latency **p50:** **`15 ms`**
  - Live latency **p95:** **`29 ms`**
  - Live latency **max:** **`31 ms`**
- **Note:** Measurements above used `MemoryDataStore` / `MemoryRealtimeBus` inside the real Express + `WebSocketHub` + `SimulatorService` stack because Docker, PostgreSQL, and Redis are not installed in this local environment. Run `docker compose up --build` followed by `WS_URL=ws://localhost:4000/ws API_URL=http://localhost:4000 npx tsx scripts/fanout-test.ts` to capture measurements against live PostgreSQL + Redis + 2 API instances.

**Estimated (not measured at scale):**
- All 100,000-fan RAM, CPU, Postgres pool, Redis ops/sec, and LLM RPM figures in Section 3 are engineering estimates.
