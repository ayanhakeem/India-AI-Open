# Krikbuzz Live

A production-grade, mobile-first real-time cricket match centre built for sub-second ball-by-ball updates, gap-free WebSocket replay, over predictions, moderated fan chat, and strictly grounded AI commentary and Q&A.

> **Live Deployment:** Deploy `apps/api` to any container/Node host that supports long-lived WebSockets without sleeping (e.g., Railway, Render, Fly.io) with PostgreSQL and Redis, and `apps/web` to Vercel/Netlify/Cloudflare Pages. Set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` on the web host.  
> *(No public URL is claimed here because cloud credentials are not configured in this workspace.)*

## Demo Logins (seeded by `prisma/seed.ts`)
| Role | Email | Password |
| :--- | :--- | :--- |
| **Admin** | `ADMIN_EMAIL` (default `admin@krikbuzz.live`) | `ADMIN_PASSWORD` (default `ChangeMeAdmin!2025`) |
| **Fan** | `fan@krikbuzz.live` | `FanPass!2025` |

Public reads (`GET /api/matches`, `GET /api/matches/:id/balls`, `GET /api/matches/:id/leaderboard`, `GET /api/health`, `WS /ws`) require **no login**. Writes prompt the bottom-sheet sign-in flow only when triggered.

## Architecture
```mermaid
flowchart LR
  Sim["T20 Simulator (Redis leader lock + renewal)"] -->|"1. Atomic DB tx"| PG[("PostgreSQL (Prisma)")]
  Sim -->|"2. Publish (single JSON)"| Redis[("Redis Pub/Sub + Rate Limits + Locks")]
  Sim -->|"3. Async queue"| AI["Commentary / Summary / Ask AI (Gemini or Groq + Validator)"]
  AI --> PG
  AI --> Redis
  Redis --> API1["API Instance 1 (Express + ws)"]
  Redis --> API2["API Instance 2 (Express + ws)"]
  API1 --> Clients["Mobile & Desktop Clients (Next.js PWA)"]
  API2 --> Clients
  Clients -.->|"Gap / Reconnect ?since=seq"| API1
```

## Monorepo Layout
- `packages/shared` — TypeScript DTOs, Zod schemas, pure `computeScorecard()` engine, prediction scoring (`10 / 3 / 0`), EN/HI/Hinglish local moderation filter, and AI anti-hallucination validators.
- `apps/api` — Express + `ws` server, Prisma/PostgreSQL data store, `ioredis` pub/sub + Lua sliding-window rate limiter + owner-checked Redis simulator lock, T20 simulator engine, async commentary queue with circuit breaker, grounded `ask` endpoint, Web Push alerts, Vitest + Supertest tests.
- `apps/web` — Next.js App Router, Tailwind CSS ("stadium night" dark `#0B1020` / `#141B2E` / lime `#C6F432` + light toggle), Framer Motion (reduced-motion safe), mobile-first `360px` bottom tabs + desktop 3-column layout, PWA manifest & service worker offline scorecard cache, Web Speech API voice Ask.
- `scripts/fanout-test.ts` — 50-client WebSocket fan-out and mid-run disconnect/replay verifier.
- `docker-compose.yml` — PostgreSQL 16, Redis 7, and **2 API instances** (`:4000` and `:4001`) sharing the simulator lock and pub/sub.
- `docs/WALKTHROUGH.md` — Deep-dive answers with exact file references and measured vs. estimated numbers.

## API Contract
All endpoints return consistent JSON errors (`400`, `401`, `403`, `404`, `409`, `422`, `429`).

| Method & Path | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Returns `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `{ token, user }`. Ignores any `role` in body (always `fan`). |
| `POST /api/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET /api/auth/me` | Bearer | Returns current user |
| `GET /api/matches` | Public | List matches |
| `GET /api/matches/:id` | Public | Match details + squad players |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...] }` with `seq > since`, ascending |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Streams `ball`, `commentary`, `chat`, `leaderboard`, `prediction_lock`, `innings_summary`, `caught_up` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` where bucket is `0-5`, `6-10`, or `11+`. Atomic lock check + unique constraint (`409` dup, `422` locked). |
| `GET /api/matches/:id/leaderboard` | Public | Ranked cycle leaderboard with points & exact hits |
| `GET /api/matches/:id/predictions/me` | Bearer | Current user's predictions for the active cycle |
| `GET /api/matches/:id/chat` | Public | Recent persisted fan chat messages |
| `POST /api/matches/:id/chat` | Bearer | `{ text }`. Sliding window 5 msg / 10s (`429`), EN/HI/Hinglish local + LLM moderation (`422`, never broadcast). |
| `POST /api/matches/:id/ask` | Bearer | `{ question }` → `{ answer, intent, grounded, source }`. Rate limited; strict refusal for out-of-scope or prompt injection. |
| `GET /api/matches/:id/summaries` | Public | AI innings summaries for the active cycle |
| `POST /api/matches/:id/simulate` | Admin | `{ action: "start" \| "stop" \| "step" \| "restart" }` (`403` for non-admin) |
| `GET /api/push/vapid-key` | Public | Returns Web Push public key when configured |
| `POST /api/push/subscribe` | Optional | Saves Web Push subscription for wicket alerts |

## Local Setup

### Option A — Docker Compose (Postgres + Redis + 2 API instances)
```bash
cp .env.example .env
# Edit JWT_SECRET and ADMIN_PASSWORD in .env
docker compose up --build
```
API 1 listens on `http://localhost:4000`, API 2 on `http://localhost:4001`. Both share Postgres and Redis; only one acquires the simulator lock and both fan out every delivery via Redis pub/sub.

Run the web app:
```bash
npm install
npm run build:shared
npm run dev:web
```

### Option B — Running Tests & Fan-Out Verification (no Postgres/Redis needed)
```bash
npm install
npm run build:shared
npm test
npx tsx scripts/fanout-test.ts --self-test
```

Run the fan-out script against a live API:
```bash
WS_URL=ws://localhost:4000/ws API_URL=http://localhost:4000 npx tsx scripts/fanout-test.ts
```

## Design Choices & Assumptions
1. **Atomic prediction over numbering:** `over` in `POST /api/matches/:id/predictions` is **0-indexed** (`0` = Over 1, `19` = Over 20) to match ball records directly; the UI displays `Over {over + 1}` to fans.
2. **LLM disabled fallback (`LLM_PROVIDER=none`):** Commentary uses deterministic structured templates, `ask` uses a deterministic keyword intent classifier over the exact same parameterized `computeScorecard()` queries, and moderation always enforces the local EN/HI/Hinglish filter. Setting `LLM_PROVIDER=gemini` or `groq` with `LLM_API_KEY` enables LLM upgrades with timeouts, circuit breaker, and strict factuality validators.
3. **Chat rate-limit ordering:** Rate limiting (`5 / 10s` sliding window in Redis) runs *before* moderation so spammers cannot flood LLM moderation quota with repeated abusive payloads.
4. **Innings 1 → Innings 2 & cycle rollover:** Zero artificial break exceeds 2.5s. The match cursor advances atomically in PostgreSQL when the 10th wicket falls, 20th over finishes, or target is chased, while `seq` increments monotonically forever.
5. **Measured vs. deployed:** Docker Compose, Prisma PostgreSQL, and Redis implementations are complete and ready for deployment. Test runs in this workspace verified the Express + WebSocket + Simulator + AI pipelines via dependency-injected in-memory adapters because Docker, PostgreSQL, and Redis binaries are not installed in this environment.
