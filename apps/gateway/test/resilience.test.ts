import { describe, expect, it } from 'vitest';
import {
  DistributedCircuitBreaker,
  MemoryRedisStore,
  buildExactCacheKey,
  checkSlidingWindowRateLimit,
  getCachedCompletion,
  isCacheEligible,
  setCachedCompletion,
} from '../src/resilience/index.js';
import type { CanonicalRequest, OpenAIChatCompletionResponse } from '@aegisgate/shared';

describe('Resilience Layer (Rate Limiter, Exact Cache, Circuit Breaker)', () => {
  it('enforces sliding-window RPM limits accurately', async () => {
    const redis = new MemoryRedisStore();
    const now = 1_700_000_000_000;

    const r1 = await checkSlidingWindowRateLimit(redis, 'keyhash1', 2, now);
    const r2 = await checkSlidingWindowRateLimit(redis, 'keyhash1', 2, now + 100);
    const r3 = await checkSlidingWindowRateLimit(redis, 'keyhash1', 2, now + 200);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('caches deterministic non-streaming requests and skips high temperature or no-cache', async () => {
    const redis = new MemoryRedisStore();
    const req: CanonicalRequest = {
      model: 'aegis/fast',
      messages: [{ role: 'user', content: 'Summarize [PII_EMAIL_1]' }],
      temperature: 0.1,
      stream: false,
    };

    expect(isCacheEligible(req, false)).toBe(true);
    expect(isCacheEligible(req, true)).toBe(false);
    expect(isCacheEligible({ ...req, temperature: 0.7 }, false)).toBe(false);
    expect(isCacheEligible({ ...req, stream: true }, false)).toBe(false);

    const key = await buildExactCacheKey(req);
    const response: OpenAIChatCompletionResponse = {
      id: 'chatcmpl-1',
      object: 'chat.completion',
      created: 123,
      model: 'gemini-3.5-flash-lite',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Summary for [PII_EMAIL_1]' }, finish_reason: 'stop' }],
    };

    await setCachedCompletion(redis, key, {
      response,
      servedModel: 'gemini-3.5-flash-lite',
      cachedAt: Date.now(),
    });

    const hit = await getCachedCompletion(redis, key);
    expect(hit?.response.choices[0].message.content).toBe('Summary for [PII_EMAIL_1]');
  });

  it('manages 3-state circuit breaker and trips pre-emptively when remaining <= 1', async () => {
    const redis = new MemoryRedisStore();
    const breaker = new DistributedCircuitBreaker(redis);
    const target = { provider: 'groq' as const, model: 'llama-3.1-8b' };

    expect((await breaker.getState(target)).state).toBe('CLOSED');
    expect(await breaker.canExecute(target)).toBe(true);

    // Pre-emptive trip on remainingRequests === 1
    await breaker.recordSuccess(target, { remainingRequests: 1, retryAfterSeconds: 45 });
    const afterPreempt = await breaker.getState(target);
    expect(afterPreempt.state).toBe('OPEN');
    expect(await breaker.canExecute(target)).toBe(false);

    // Half-open probe state blocks concurrent probes
    await breaker.markHalfOpen(target);
    expect((await breaker.getState(target)).state).toBe('HALF_OPEN');
    expect(await breaker.canExecute(target)).toBe(false);

    // Successful probe resets to CLOSED
    await breaker.recordSuccess(target, { remainingRequests: 50 });
    expect((await breaker.getState(target)).state).toBe('CLOSED');
  });
});
