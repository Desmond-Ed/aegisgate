import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  ChatCompletionRequestSchema,
  VIRTUAL_MODELS,
  type CanonicalRequest,
  type CircuitState,
  type OpenAIChatCompletionResponse,
  type ProviderAdapter,
  type ProviderId,
  type ProviderTarget,
  type VirtualModelId,
} from '@aegisgate/shared';
import type { GatewayEnv } from './env.js';
import { authenticateApiKey, extractBearerToken } from './auth/apiKey.js';
import {
  EphemeralPiiSession,
  createSseRehydrationStream,
  rehydrateText,
} from './pii/index.js';
import {
  DistributedCircuitBreaker,
  buildExactCacheKey,
  checkSlidingWindowRateLimit,
  createRedisStore,
  getCachedCompletion,
  isCacheEligible,
  setCachedCompletion,
  type RedisStore,
} from './resilience/index.js';
import {
  AllProvidersFailedError,
  createGoogleAdapter,
  createGroqAdapter,
  createOpenRouterAdapter,
  routeWithFailover,
} from './providers/index.js';
import { fetchMetricsSummary, recordTelemetry } from './telemetry/index.js';

export interface GatewayAppDependencies {
  redis?: RedisStore;
  adapters?: Record<ProviderId, ProviderAdapter>;
  firstByteTimeoutMs?: number;
}

const PROVIDER_IDS: readonly ProviderId[] = ['google', 'groq', 'openrouter'];
const CIRCUIT_STATES: readonly CircuitState[] = ['CLOSED', 'OPEN', 'HALF_OPEN'];

export function createGatewayApp(deps: GatewayAppDependencies = {}) {
  const app = new Hono<{ Bindings: GatewayEnv }>();

  app.use('*', async (c, next) => {
    const origin = c.env?.AEGIS_CORS_ORIGIN ?? '*';
    const corsMiddleware = cors({
      origin,
      allowHeaders: [
        'Authorization',
        'Content-Type',
        'X-Aegis-Rehydrate',
        'X-Aegis-No-Cache',
      ],
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      exposeHeaders: [
        'X-Aegis-PII-Redacted',
        'X-Aegis-Provider',
        'X-Aegis-Model',
        'X-Aegis-Cache',
        'X-Aegis-Failover-Count',
        'X-RateLimit-Limit',
        'X-RateLimit-Remaining',
        'Retry-After',
      ],
    });
    return corsMiddleware(c, next);
  });

  const getRedis = (env: GatewayEnv) => deps.redis ?? createRedisStore(env);

  const getAdapters = (env: GatewayEnv): Record<ProviderId, ProviderAdapter> =>
    deps.adapters ?? {
      google: createGoogleAdapter(env.GOOGLE_AI_STUDIO_API_KEY),
      groq: createGroqAdapter(env.GROQ_API_KEY),
      openrouter: createOpenRouterAdapter(env.OPENROUTER_API_KEY),
    };

  const scheduleBackground = (
    c: { executionCtx?: { waitUntil(promise: Promise<unknown>): void } },
    promise: Promise<unknown>
  ) => {
    try {
      c.executionCtx?.waitUntil(promise);
    } catch {
      // In non-Worker test environments, executionCtx may throw; swallow safely
      void promise.catch(() => {});
    }
  };

  // GET /v1/health — public health check & circuit state snapshot
  app.get('/v1/health', async (c) => {
    const redis = getRedis(c.env ?? {});
    const breaker = new DistributedCircuitBreaker(redis);
    const circuits = await breaker.snapshotAll();
    const degraded = circuits.some((item) => item.state === 'OPEN');

    return c.json({
      status: degraded ? 'degraded' : 'ok',
      service: 'aegisgate',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      circuits,
    });
  });

  // GET /v1/models — OpenAI-compatible virtual model catalog
  app.get('/v1/models', async (c) => {
    const token = extractBearerToken(c.req.header('authorization'));
    const auth = await authenticateApiKey(token, c.env ?? {});
    if (!auth) {
      return c.json(
        { error: { message: 'Invalid or missing API key', type: 'authentication_error' } },
        401
      );
    }

    const created = Math.floor(Date.now() / 1000);
    return c.json({
      object: 'list',
      data: Object.values(VIRTUAL_MODELS).map((m) => ({
        id: m.id,
        object: 'model',
        created,
        owned_by: 'aegisgate',
        description: m.description,
        routing_chain: m.chain.map((t) => `${t.provider}:${t.model}`),
      })),
    });
  });

  // GET /v1/metrics/summary — Dashboard telemetry aggregation API
  app.get('/v1/metrics/summary', async (c) => {
    const token = extractBearerToken(c.req.header('authorization'));
    const auth = await authenticateApiKey(token, c.env ?? {});
    if (!auth) {
      return c.json(
        { error: { message: 'Invalid or missing API key', type: 'authentication_error' } },
        401
      );
    }

    const windowHours = Math.min(
      168,
      Math.max(1, Number.parseInt(c.req.query('windowHours') ?? '24', 10) || 24)
    );
    const redis = getRedis(c.env ?? {});
    const breaker = new DistributedCircuitBreaker(redis);
    const circuits = await breaker.snapshotAll();
    const summary = await fetchMetricsSummary(c.env ?? {}, circuits, windowHours);

    return c.json(summary);
  });

  // POST /v1/circuits/override — authenticated circuit breaker admin control
  app.post('/v1/circuits/override', async (c) => {
    const token = extractBearerToken(c.req.header('authorization'));
    const auth = await authenticateApiKey(token, c.env ?? {});
    if (!auth) {
      return c.json(
        { error: { message: 'Invalid or missing API key', type: 'authentication_error' } },
        401
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json(
        { error: { message: 'Invalid JSON request body', type: 'invalid_request_error' } },
        400
      );
    }

    if (typeof rawBody !== 'object' || rawBody === null) {
      return c.json(
        { error: { message: 'Request body must be a JSON object', type: 'invalid_request_error' } },
        400
      );
    }

    const body = rawBody as Record<string, unknown>;
    const provider = body.provider;
    const model = body.model;
    const state = body.state;
    const ttlSecondsRaw = body.ttlSeconds;

    if (typeof provider !== 'string' || !PROVIDER_IDS.includes(provider as ProviderId)) {
      return c.json(
        {
          error: {
            message: `Invalid provider; expected one of: ${PROVIDER_IDS.join(', ')}`,
            type: 'invalid_request_error',
          },
        },
        400
      );
    }

    if (typeof model !== 'string' || model.trim().length === 0) {
      return c.json(
        { error: { message: 'Invalid or missing model', type: 'invalid_request_error' } },
        400
      );
    }

    if (typeof state !== 'string' || !CIRCUIT_STATES.includes(state as CircuitState)) {
      return c.json(
        {
          error: {
            message: `Invalid state; expected one of: ${CIRCUIT_STATES.join(', ')}`,
            type: 'invalid_request_error',
          },
        },
        400
      );
    }

    let ttlSeconds: number | undefined;
    if (ttlSecondsRaw !== undefined) {
      if (
        typeof ttlSecondsRaw !== 'number' ||
        !Number.isFinite(ttlSecondsRaw) ||
        ttlSecondsRaw <= 0
      ) {
        return c.json(
          {
            error: {
              message: 'ttlSeconds must be a positive number',
              type: 'invalid_request_error',
            },
          },
          400
        );
      }
      ttlSeconds = ttlSecondsRaw;
    }

    const target: ProviderTarget = {
      provider: provider as ProviderId,
      model: model.trim(),
    };
    const redis = getRedis(c.env ?? {});
    const breaker = new DistributedCircuitBreaker(redis);
    await breaker.override(target, state as CircuitState, ttlSeconds);
    const updated = await breaker.getState(target);

    return c.json(
      {
        provider: target.provider,
        model: target.model,
        state: updated.state,
        ttlSeconds: updated.ttlSeconds,
      },
      200
    );
  });

  // POST /v1/chat/completions — OpenAI-compatible JSON + SSE edge pipeline
  app.post('/v1/chat/completions', async (c) => {
    const requestStartedAt = Date.now();
    const env = c.env ?? {};

    // 1. Authenticate API key
    const token = extractBearerToken(c.req.header('authorization'));
    const auth = await authenticateApiKey(token, env);
    if (!auth) {
      return c.json(
        { error: { message: 'Invalid or missing API key', type: 'authentication_error' } },
        401
      );
    }

    // 2. Sliding-window rate limit check (Upstash Redis)
    const redis = getRedis(env);
    const rl = await checkSlidingWindowRateLimit(redis, auth.apiKeyHash, auth.rpmLimit);
    c.header('X-RateLimit-Limit', String(rl.limit));
    c.header('X-RateLimit-Remaining', String(rl.remaining));

    if (!rl.allowed) {
      c.header('Retry-After', String(rl.retryAfterSeconds));
      return c.json(
        {
          error: {
            message: 'Rate limit exceeded for API key',
            type: 'rate_limit_error',
          },
        },
        429
      );
    }

    // 3. Validate OpenAI request body with Zod
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json(
        { error: { message: 'Invalid JSON request body', type: 'invalid_request_error' } },
        400
      );
    }

    const parsed = ChatCompletionRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: {
            message: 'Request validation failed',
            type: 'invalid_request_error',
            details: parsed.error.flatten(),
          },
        },
        400
      );
    }

    const rehydrateRequested =
      c.req.header('x-aegis-rehydrate')?.toLowerCase() === 'true';
    const noCacheHeader =
      c.req.header('x-aegis-no-cache')?.toLowerCase() === 'true';

    // 4. Deterministic PII scrubbing BEFORE caching or upstream dispatch
    const piiSession = new EphemeralPiiSession();
    const redactedMessages = piiSession.scrubMessages(parsed.data.messages);
    const canonicalRequest: CanonicalRequest = {
      ...parsed.data,
      model: parsed.data.model as VirtualModelId,
      messages: redactedMessages,
    };

    const piiCount = piiSession.getRedactedCount();
    const piiCategories = piiSession.getCategories();

    // 5. Exact response cache lookup (SHA-256 of tier + redactedMessages + temp)
    const cacheEligible = isCacheEligible(canonicalRequest, noCacheHeader);
    const cacheKey = cacheEligible ? await buildExactCacheKey(canonicalRequest) : null;

    if (cacheEligible && cacheKey) {
      const cached = await getCachedCompletion(redis, cacheKey);
      if (cached) {
        const finalResponse = rehydrateRequested
          ? rehydrateCompletionResponse(cached.response, piiSession.getPlaceholderMap())
          : cached.response;

        const totalLatencyMs = Date.now() - requestStartedAt;
        scheduleBackground(
          c,
          recordTelemetry(env, {
            apiKeyId: auth.apiKeyId,
            virtualModel: canonicalRequest.model,
            servedProvider: 'cache',
            servedModel: cached.servedModel,
            statusCode: 200,
            cacheHit: true,
            failoverCount: 0,
            piiRedactedCount: piiCount,
            piiCategories,
            ttfbMs: totalLatencyMs,
            totalLatencyMs,
            promptTokens: finalResponse.usage?.prompt_tokens ?? 0,
            completionTokens: finalResponse.usage?.completion_tokens ?? 0,
          })
        );

        c.header('X-Aegis-PII-Redacted', String(piiCount));
        c.header('X-Aegis-Provider', 'cache');
        c.header('X-Aegis-Model', cached.servedModel);
        c.header('X-Aegis-Cache', 'HIT');
        c.header('X-Aegis-Failover-Count', '0');
        return c.json(finalResponse, 200);
      }
    }

    // 6. Multi-provider failover routing with distributed circuit breaker
    const circuitBreaker = new DistributedCircuitBreaker(redis);
    const adapters = getAdapters(env);

    try {
      const routed = await routeWithFailover(canonicalRequest, {
        adapters,
        circuitBreaker,
        firstByteTimeoutMs: deps.firstByteTimeoutMs,
      });

      const cacheHeaderValue = cacheEligible ? 'MISS' : 'BYPASS';

      if (routed.result.kind === 'stream') {
        const outputStream = rehydrateRequested
          ? createSseRehydrationStream(routed.result.stream, piiSession.getPlaceholderMap())
          : routed.result.stream;

        const totalLatencyMs = Date.now() - requestStartedAt;
        scheduleBackground(
          c,
          recordTelemetry(env, {
            apiKeyId: auth.apiKeyId,
            virtualModel: canonicalRequest.model,
            servedProvider: routed.target.provider,
            servedModel: routed.target.model,
            statusCode: 200,
            cacheHit: false,
            failoverCount: routed.failoverCount,
            piiRedactedCount: piiCount,
            piiCategories,
            ttfbMs: routed.result.ttfbMs,
            totalLatencyMs,
            promptTokens: 0,
            completionTokens: 0,
          })
        );

        return new Response(outputStream, {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'Access-Control-Allow-Origin': env.AEGIS_CORS_ORIGIN ?? '*',
            'Access-Control-Expose-Headers':
              'X-Aegis-PII-Redacted, X-Aegis-Provider, X-Aegis-Model, X-Aegis-Cache, X-Aegis-Failover-Count, X-RateLimit-Limit, X-RateLimit-Remaining',
            'X-Aegis-PII-Redacted': String(piiCount),
            'X-Aegis-Provider': routed.target.provider,
            'X-Aegis-Model': routed.target.model,
            'X-Aegis-Cache': cacheHeaderValue,
            'X-Aegis-Failover-Count': String(routed.failoverCount),
            'X-RateLimit-Limit': String(rl.limit),
            'X-RateLimit-Remaining': String(rl.remaining),
          },
        });
      }

      // Non-streaming JSON response
      const rawCompletion = routed.result.response;

      // Store REDACTED response in cache (never store rehydrated PII in Redis)
      if (cacheEligible && cacheKey) {
        const cacheTtl = Math.max(
          60,
          Number.parseInt(env.AEGIS_CACHE_TTL_SECONDS ?? '3600', 10) || 3600
        );
        scheduleBackground(
          c,
          setCachedCompletion(
            redis,
            cacheKey,
            {
              response: rawCompletion,
              servedModel: routed.target.model,
              cachedAt: Date.now(),
            },
            cacheTtl
          )
        );
      }

      const finalResponse = rehydrateRequested
        ? rehydrateCompletionResponse(rawCompletion, piiSession.getPlaceholderMap())
        : rawCompletion;

      const totalLatencyMs = Date.now() - requestStartedAt;
      scheduleBackground(
        c,
        recordTelemetry(env, {
          apiKeyId: auth.apiKeyId,
          virtualModel: canonicalRequest.model,
          servedProvider: routed.target.provider,
          servedModel: routed.target.model,
          statusCode: 200,
          cacheHit: false,
          failoverCount: routed.failoverCount,
          piiRedactedCount: piiCount,
          piiCategories,
          ttfbMs: routed.result.ttfbMs,
          totalLatencyMs,
          promptTokens: finalResponse.usage?.prompt_tokens ?? 0,
          completionTokens: finalResponse.usage?.completion_tokens ?? 0,
        })
      );

      c.header('X-Aegis-PII-Redacted', String(piiCount));
      c.header('X-Aegis-Provider', routed.target.provider);
      c.header('X-Aegis-Model', routed.target.model);
      c.header('X-Aegis-Cache', cacheHeaderValue);
      c.header('X-Aegis-Failover-Count', String(routed.failoverCount));
      return c.json(finalResponse, 200);
    } catch (err) {
      const totalLatencyMs = Date.now() - requestStartedAt;
      const isAllFailed = err instanceof AllProvidersFailedError;

      scheduleBackground(
        c,
        recordTelemetry(env, {
          apiKeyId: auth.apiKeyId,
          virtualModel: canonicalRequest.model,
          servedProvider: 'openrouter',
          servedModel: canonicalRequest.model,
          statusCode: 503,
          cacheHit: false,
          failoverCount: isAllFailed ? err.attempts.length : 0,
          piiRedactedCount: piiCount,
          piiCategories,
          ttfbMs: totalLatencyMs,
          totalLatencyMs,
          promptTokens: 0,
          completionTokens: 0,
        })
      );

      c.header('X-Aegis-PII-Redacted', String(piiCount));
      return c.json(
        {
          error: {
            message: isAllFailed
              ? err.message
              : 'Upstream gateway error',
            type: 'service_unavailable',
            attempts: isAllFailed ? err.attempts : undefined,
          },
        },
        503
      );
    }
  });

  return app;
}

function rehydrateCompletionResponse(
  response: OpenAIChatCompletionResponse,
  placeholderMap: ReadonlyMap<string, string>
): OpenAIChatCompletionResponse {
  if (placeholderMap.size === 0) return response;
  return {
    ...response,
    choices: response.choices.map((choice) => ({
      ...choice,
      message: {
        ...choice.message,
        content: rehydrateText(choice.message.content, placeholderMap),
      },
    })),
  };
}

const app = createGatewayApp();
export default app;
