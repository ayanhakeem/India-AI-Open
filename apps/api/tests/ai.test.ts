import { describe, expect, it } from 'vitest';
import type { BallEvent, WsCommentaryMessage } from '@krikbuzz/shared';
import { CircuitBreaker, type LlmGenerateOptions, type LlmProvider } from '../src/ai/provider.js';
import { CommentaryQueue } from '../src/ai/commentary.js';
import { moderateChatMessage } from '../src/ai/moderation.js';
import { answerMatchQuestion, REFUSAL_MESSAGE } from '../src/ai/ask.js';
import { matchChannel } from '../src/lib/redis.js';
import { MemoryDataStore, MemoryRealtimeBus } from './helpers/memoryAdapters.js';

class FakeLlmProvider implements LlmProvider {
  readonly name = 'fake';
  readonly isEnabled = true;
  constructor(private readonly fn: (opts: LlmGenerateOptions) => Promise<string | null>) {}
  generate(opts: LlmGenerateOptions) {
    return this.fn(opts);
  }
}

describe('AI commentary queue, moderation fallback, circuit breaker & Ask grounding', () => {
  it('opens circuit breaker after threshold failures and recovers after cooldown', async () => {
    const breaker = new CircuitBreaker(2, 50);
    expect(breaker.isOpen()).toBe(false);
    breaker.recordFailure();
    expect(breaker.isOpen()).toBe(false);
    breaker.recordFailure();
    expect(breaker.isOpen()).toBe(true);
    await new Promise((r) => setTimeout(r, 65));
    expect(breaker.isOpen()).toBe(false);
    breaker.recordSuccess();
    expect(breaker.getState().failures).toBe(0);
  });

  it('rejects hallucinated LLM commentary and publishes validated template fallback', async () => {
    const store = new MemoryDataStore();
    await store.seedDefaults();
    const bus = new MemoryRealtimeBus();

    const received: WsCommentaryMessage[] = [];
    await bus.subscribe(matchChannel('demo'), (_ch, raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === 'commentary') received.push(msg);
    });

    const hallucinatingLlm = new FakeLlmProvider(
      async () => 'What a 99th-over miracle four by Virat Kapoor!' // 99 & wrong player!
    );
    const queue = new CommentaryQueue(hallucinatingLlm, store, bus, 1000);

    const ball: BallEvent = {
      id: 'b1',
      matchId: 'demo',
      cycle: 1,
      seq: 1,
      innings: 1,
      over: 0,
      ballInOver: 1,
      isLegal: true,
      strikerId: 'mm-1',
      strikerName: 'Rohit Nair',
      nonStrikerId: 'mm-2',
      nonStrikerName: 'Ishan Verma',
      bowlerId: 'bc-8',
      bowlerName: 'Mohammed Khan',
      batRuns: 4,
      extraType: 'none',
      extraRuns: 0,
      totalRuns: 4,
      wicketType: 'none',
      playerOutId: null,
      playerOutName: null,
      commentary: '',
      commentarySource: 'pending',
      timestamp: new Date().toISOString(),
    };

    const match = await store.getMatchWithMeta('demo');
    const players = await store.getPlayersByMatch('demo');
    await store.appendBallAtomic({ ...ball, nextCycle: 1, nextInnings: 1 });

    queue.enqueue(ball, players.map((p) => p.name));
    await new Promise((r) => setTimeout(r, 80));

    expect(match).not.toBeNull();
    expect(received).toHaveLength(1);
    expect(received[0].source).toBe('template');
    expect(received[0].commentary).toContain('FOUR');
  });

  it('keeps local EN/HI/Hinglish moderation working when LLM throws', async () => {
    const brokenLlm = new FakeLlmProvider(async () => {
      throw new Error('LLM outage');
    });

    const blocked = await moderateChatMessage('ye bsdk kya kar raha hai', brokenLlm, 500);
    expect(blocked.allowed).toBe(false);
    expect(blocked.layer).toBe('local');

    const clean = await moderateChatMessage('What a cracking cover drive!', brokenLlm, 500);
    expect(clean.allowed).toBe(true);
  });

  it('falls back to exact template when LLM rephrase alters a number in Ask', async () => {
    const store = new MemoryDataStore();
    await store.seedDefaults();
    const match = (await store.getMatchWithMeta('demo'))!;
    const players = await store.getPlayersByMatch('demo');

    const { ball } = await store.appendBallAtomic({
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 0,
      ballInOver: 1,
      isLegal: true,
      strikerId: 'mm-1',
      strikerName: 'Rohit Nair',
      nonStrikerId: 'mm-2',
      nonStrikerName: 'Ishan Verma',
      bowlerId: 'bc-8',
      bowlerName: 'Mohammed Khan',
      batRuns: 4,
      extraType: 'none',
      extraRuns: 0,
      totalRuns: 4,
      wicketType: 'none',
      playerOutId: null,
      playerOutName: null,
      commentary: '',
      commentarySource: 'pending',
    });

    const cheatingLlm = new FakeLlmProvider(async (opts) => {
      if (opts.jsonMode) {
        return JSON.stringify({ intent: 'top_scorer', playerName: null, over: null, innings: 1 });
      }
      // Sneakily invents "55 runs" instead of 4 runs!
      return 'Rohit Nair is the top scorer with 55 runs off 1 ball!';
    });

    const res = await answerMatchQuestion({
      question: 'Who is the top scorer?',
      match,
      players,
      cycleBalls: [ball],
      llm: cheatingLlm,
      timeoutMs: 1000,
    });

    expect(res.source).toBe('template');
    expect(res.answer).toContain('4 runs');
    expect(res.answer).not.toContain('55');

    // Out-of-scope refusal
    const oos = await answerMatchQuestion({
      question: 'Who wins tomorrow?',
      match,
      players,
      cycleBalls: [ball],
      llm: cheatingLlm,
      timeoutMs: 1000,
    });
    expect(oos.answer).toBe(REFUSAL_MESSAGE);
  });
});
