import { logger } from '../lib/logger.js';

export interface LlmGenerateOptions {
  systemPrompt: string;
  userPrompt: string;
  timeoutMs?: number;
  jsonMode?: boolean;
  temperature?: number;
  maxTokens?: number;
}

export interface LlmProvider {
  readonly name: string;
  readonly isEnabled: boolean;
  generate(options: LlmGenerateOptions): Promise<string | null>;
}

export class CircuitBreaker {
  private failures = 0;
  private openUntil = 0;

  constructor(
    private readonly threshold: number,
    private readonly cooldownMs: number
  ) {}

  isOpen(): boolean {
    if (this.openUntil === 0) return false;
    if (Date.now() >= this.openUntil) {
      // Half-open: allow next probe
      this.openUntil = 0;
      this.failures = Math.max(0, this.threshold - 1);
      return false;
    }
    return true;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openUntil = 0;
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.threshold) {
      this.openUntil = Date.now() + this.cooldownMs;
    }
  }

  getState(): { open: boolean; failures: number; openUntil: number } {
    return {
      open: this.isOpen(),
      failures: this.failures,
      openUntil: this.openUntil,
    };
  }
}

export class NoopLlmProvider implements LlmProvider {
  readonly name = 'none';
  readonly isEnabled = false;
  async generate(_options: LlmGenerateOptions): Promise<string | null> {
    return null;
  }
}

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini';
  readonly isEnabled = true;

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly defaultTimeoutMs: number,
    private readonly breaker: CircuitBreaker
  ) {}

  async generate(options: LlmGenerateOptions): Promise<string | null> {
    if (this.breaker.isOpen()) return null;

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      options.timeoutMs ?? this.defaultTimeoutMs
    );

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        this.model
      )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

      const body = {
        systemInstruction: { parts: [{ text: options.systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: options.userPrompt }] }],
        generationConfig: {
          temperature: options.temperature ?? 0.2,
          maxOutputTokens: options.maxTokens ?? 256,
          ...(options.jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      };

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        this.breaker.recordFailure();
        logger.warn('Gemini API returned non-OK', { status: res.status });
        return null;
      }

      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? null;
      if (!text) {
        this.breaker.recordFailure();
        return null;
      }
      this.breaker.recordSuccess();
      return text;
    } catch (err) {
      this.breaker.recordFailure();
      logger.warn('Gemini API call failed', {
        err: err instanceof Error ? err.message : String(err),
      });
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }
}

export class GroqProvider implements LlmProvider {
  readonly name = 'groq';
  readonly isEnabled = true;

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly defaultTimeoutMs: number,
    private readonly breaker: CircuitBreaker
  ) {}

  async generate(options: LlmGenerateOptions): Promise<string | null> {
    if (this.breaker.isOpen()) return null;

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      options.timeoutMs ?? this.defaultTimeoutMs
    );

    try {
      const body: Record<string, unknown> = {
        model: this.model,
        messages: [
          { role: 'system', content: options.systemPrompt },
          { role: 'user', content: options.userPrompt },
        ],
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens ?? 256,
      };
      if (options.jsonMode) {
        body.response_format = { type: 'json_object' };
      }

      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        this.breaker.recordFailure();
        logger.warn('Groq API returned non-OK', { status: res.status });
        return null;
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim() ?? null;
      if (!text) {
        this.breaker.recordFailure();
        return null;
      }
      this.breaker.recordSuccess();
      return text;
    } catch (err) {
      this.breaker.recordFailure();
      logger.warn('Groq API call failed', {
        err: err instanceof Error ? err.message : String(err),
      });
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }
}

export function createLlmProvider(opts: {
  provider: 'gemini' | 'groq' | 'none';
  apiKey: string;
  model: string;
  timeoutMs: number;
  breakerThreshold: number;
  breakerCooldownMs: number;
}): LlmProvider {
  if (opts.provider === 'none' || !opts.apiKey.trim()) {
    return new NoopLlmProvider();
  }
  const breaker = new CircuitBreaker(opts.breakerThreshold, opts.breakerCooldownMs);
  if (opts.provider === 'gemini') {
    return new GeminiProvider(opts.apiKey, opts.model, opts.timeoutMs, breaker);
  }
  return new GroqProvider(opts.apiKey, opts.model, opts.timeoutMs, breaker);
}
