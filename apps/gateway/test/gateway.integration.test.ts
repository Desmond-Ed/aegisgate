import { beforeEach, describe, expect, it } from 'vitest';
import type {
  CanonicalRequest,
  ProviderAdapter,
  ProviderId,
  ProviderSuccess,
  ProviderTarget,
} from '@aegisgate/shared';
import { createGatewayApp } from '../src/index.js';
import { MemoryRedisStore } from '../src/resilience/redis.js';
import { UpstreamProviderError } from '../src/providers/types.js';
import { clearMemoryTelemetry } from '../src/telemetry/neon.js';

const TEST_ENV = {
  AEGIS_DEV_API_KEY: 'ag_test_key',
  AEGIS_DEFAULT_RPM: '50',
  AEGIS_CACHE_TTL_SECONDS: '3600',
};

function makeSuccessJson(model: string, content: string): ProviderSuccess {
  return {
    kind: 'json',
    ttfbMs: 12,
    rateLimit: { remainingRequests: 40 },
    response: {
      id: `chatcmpl-${model}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
    },
  };
}

describe('AegisGate Gateway Integration & Failover Chaos Tests', () => {
  let redis: MemoryRedisStore;

  beforeEach(() => {
    redis = new MemoryRedisStore();
    clearMemoryTelemetry();
  });

  it('rejects missing or invalid API keys with 401', async () => {
    const app = createGatewayApp({ redis });
    const res = await app.request(
      '/v1/models',
      { headers: { Authorization: 'Bearer wrong_key' } },
      TEST_ENV
    );
    expect(res.status).toBe(401);
  });

  it('scrubs PII before upstream dispatch, caches redacted output, and rehydrates on demand', async () => {
    const seenPrompts: string[] = [];
    let upstreamCalls = 0;

    const googleAdapter: ProviderAdapter = {
      provider: 'google',
      async complete(req: CanonicalRequest, target: ProviderTarget) {
        upstreamCalls += 1;
        seenPrompts.push(req.messages[0].content);
        return makeSuccessJson(
          target.model,
          `Confirmed appointment for ${req.messages[0].content}`
        );
      },
    };

    const noopAdapter = (provider: ProviderId): ProviderAdapter => ({
      provider,
      async complete(_req, target) {
        return makeSuccessJson(target.model, 'fallback');
      },
    });

    const app = createGatewayApp({
      redis,
      adapters: {
        google: googleAdapter,
        groq: noopAdapter('groq'),
        openrouter: noopAdapter('openrouter'),
      },
    });

    const body = JSON.stringify({
      model: 'aegis/fast',
      temperature: 0,
      messages: [{ role: 'user', content: 'Email john@clinic.org or +2348012345678' }],
    });

    // 1st request: MISS, PII redacted upstream, rehydrated in response
    const res1 = await app.request(
      '/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ag_test_key',
          'Content-Type': 'application/json',
          'X-Aegis-Rehydrate': 'true',
        },
        body,
      },
      TEST_ENV
    );

    expect(res1.status).toBe(200);
    expect(res1.headers.get('X-Aegis-Cache')).toBe('MISS');
    expect(res1.headers.get('X-Aegis-Provider')).toBe('google');
    expect(res1.headers.get('X-Aegis-PII-Redacted')).toBe('2');
    expect(seenPrompts[0]).toBe('Email [PII_EMAIL_1] or [PII_PHONE_1]');

    const json1 = (await res1.json()) as { choices: Array<{ message: { content: string } }> };
    expect(json1.choices[0].message.content).toContain('john@clinic.org');
    expect(json1.choices[0].message.content).toContain('+2348012345678');

    // Allow background cache write microtask to flush
    await new Promise((r) => setTimeout(r, 10));

    // 2nd identical request: HIT from Redis cache, upstream NOT called again
    const res2 = await app.request(
      '/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ag_test_key',
          'Content-Type': 'application/json',
          'X-Aegis-Rehydrate': 'true',
        },
        body,
      },
      TEST_ENV
    );

    expect(res2.status).toBe(200);
    expect(res2.headers.get('X-Aegis-Cache')).toBe('HIT');
    expect(res2.headers.get('X-Aegis-Provider')).toBe('cache');
    expect(upstreamCalls).toBe(1);
  });

  it('fails over seamlessly during upstream 429 storms and opens circuit breaker', async () => {
    let googleHits = 0;
    let groqHits = 0;

    const app = createGatewayApp({
      redis,
      adapters: {
        google: {
          provider: 'google',
          async complete(_req, target) {
            googleHits += 1;
            throw new UpstreamProviderError('429 rate limited', 'google', target.model, 429, {
              retryAfterSeconds: 120,
            });
          },
        },
        groq: {
          provider: 'groq',
          async complete(_req, target) {
            groqHits += 1;
            return makeSuccessJson(target.model, 'Served by Groq failover');
          },
        },
        openrouter: {
          provider: 'openrouter',
          async complete(_req, target) {
            return makeSuccessJson(target.model, 'Served by OpenRouter');
          },
        },
      },
    });

    const reqInit = {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ag_test_key',
        'Content-Type': 'application/json',
        'X-Aegis-No-Cache': 'true',
      },
      body: JSON.stringify({
        model: 'aegis/fast',
        messages: [{ role: 'user', content: 'Hello world' }],
      }),
    };

    // 1st call: Google 429 -> fails over to Groq
    const res1 = await app.request('/v1/chat/completions', reqInit, TEST_ENV);
    expect(res1.status).toBe(200);
    expect(res1.headers.get('X-Aegis-Provider')).toBe('groq');
    expect(res1.headers.get('X-Aegis-Failover-Count')).toBe('1');
    expect(googleHits).toBe(1);
    expect(groqHits).toBe(1);

    // 2nd call: Google circuit is OPEN, so gateway routes directly to Groq without hitting Google
    const res2 = await app.request('/v1/chat/completions', reqInit, TEST_ENV);
    expect(res2.status).toBe(200);
    expect(res2.headers.get('X-Aegis-Provider')).toBe('groq');
    expect(googleHits).toBe(1);
    expect(groqHits).toBe(2);

    // Health endpoint reports degraded status with google:gemini-3.5-flash-lite OPEN
    const healthRes = await app.request('/v1/health', {}, TEST_ENV);
    const health = (await healthRes.json()) as {
      status: string;
      circuits: Array<{ provider: string; model: string; state: string }>;
    };
    expect(health.status).toBe('degraded');
    expect(
      health.circuits.find(
        (c) => c.provider === 'google' && c.model === 'gemini-3.5-flash-lite'
      )?.state
    ).toBe('OPEN');
  });

  it('streams SSE chunks with stream:true and rehydrates PII across the stream', async () => {
    const seenPrompts: string[] = [];
    const encoder = new TextEncoder();

    const googleAdapter: ProviderAdapter = {
      provider: 'google',
      async complete(req, target) {
        seenPrompts.push(req.messages[0].content);
        const chunk = (content: string) =>
          JSON.stringify({
            id: 'chatcmpl-stream',
            object: 'chat.completion.chunk',
            created: Math.floor(Date.now() / 1000),
            model: target.model,
            choices: [{ index: 0, delta: { content }, finish_reason: null }],
          });

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `data: ${chunk('Confirmed for ')}\n\ndata: ${chunk('[PII_EMAIL_1]')}\n\n`
              )
            );
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          },
        });

        return {
          kind: 'stream',
          stream,
          rateLimit: { remainingRequests: 42 },
          ttfbMs: 7,
        };
      },
    };

    const noopAdapter = (provider: ProviderId): ProviderAdapter => ({
      provider,
      async complete(_req, target) {
        return makeSuccessJson(target.model, 'fallback');
      },
    });

    const app = createGatewayApp({
      redis,
      adapters: {
        google: googleAdapter,
        groq: noopAdapter('groq'),
        openrouter: noopAdapter('openrouter'),
      },
    });

    const res = await app.request(
      '/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ag_test_key',
          'Content-Type': 'application/json',
          'X-Aegis-Rehydrate': 'true',
        },
        body: JSON.stringify({
          model: 'aegis/fast',
          stream: true,
          messages: [{ role: 'user', content: 'Email john@clinic.org' }],
        }),
      },
      TEST_ENV
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/event-stream');
    expect(res.headers.get('X-Aegis-Provider')).toBe('google');
    expect(res.headers.get('X-Aegis-Cache')).toBe('BYPASS');
    expect(seenPrompts[0]).toBe('Email [PII_EMAIL_1]');

    const text = await res.text();
    expect(text).toContain('data: [DONE]');
    expect(text).toContain('Confirmed for ');
    expect(text).toContain('john@clinic.org');
    expect(text).not.toContain('[PII_EMAIL_1]');
  });

  it('trips and resets a circuit via POST /v1/circuits/override', async () => {
    const app = createGatewayApp({ redis });
    const headers = {
      Authorization: 'Bearer ag_test_key',
      'Content-Type': 'application/json',
    };
    const target = { provider: 'google', model: 'gemini-3.5-flash-lite' };

    const unauth = await app.request(
      '/v1/circuits/override',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...target, state: 'OPEN' }),
      },
      TEST_ENV
    );
    expect(unauth.status).toBe(401);

    const tripRes = await app.request(
      '/v1/circuits/override',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...target, state: 'OPEN', ttlSeconds: 90 }),
      },
      TEST_ENV
    );
    expect(tripRes.status).toBe(200);
    const tripped = (await tripRes.json()) as {
      provider: string;
      model: string;
      state: string;
      ttlSeconds: number | null;
    };
    expect(tripped.state).toBe('OPEN');
    expect(tripped.ttlSeconds).not.toBeNull();
    expect(tripped.ttlSeconds ?? 0).toBeGreaterThan(0);

    const healthAfterTrip = (await (
      await app.request('/v1/health', {}, TEST_ENV)
    ).json()) as {
      status: string;
      circuits: Array<{ provider: string; model: string; state: string }>;
    };
    expect(healthAfterTrip.status).toBe('degraded');
    expect(
      healthAfterTrip.circuits.find(
        (c) => c.provider === target.provider && c.model === target.model
      )?.state
    ).toBe('OPEN');

    const resetRes = await app.request(
      '/v1/circuits/override',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...target, state: 'CLOSED' }),
      },
      TEST_ENV
    );
    expect(resetRes.status).toBe(200);
    const reset = (await resetRes.json()) as { state: string; ttlSeconds: number | null };
    expect(reset.state).toBe('CLOSED');
    expect(reset.ttlSeconds).toBeNull();

    const healthAfterReset = (await (
      await app.request('/v1/health', {}, TEST_ENV)
    ).json()) as {
      status: string;
      circuits: Array<{ provider: string; model: string; state: string }>;
    };
    expect(healthAfterReset.status).toBe('ok');
    expect(
      healthAfterReset.circuits.find(
        (c) => c.provider === target.provider && c.model === target.model
      )?.state
    ).toBe('CLOSED');
  });
});
