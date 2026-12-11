import type { CircuitState, MetricsSummary, VirtualModelId } from '@aegisgate/shared';

const STORAGE_URL_KEY = 'aegisgate_gateway_url';
const STORAGE_KEY_KEY = 'aegisgate_gateway_api_key';

export type TimeWindow = 1 | 6 | 24 | 168;

export interface GatewayConfig {
  url: string;
  apiKey: string;
}

export function getGatewayConfig(): GatewayConfig {
  const defaultUrl =
    (import.meta.env.VITE_GATEWAY_URL as string | undefined) || 'http://localhost:8787';
  const defaultKey =
    (import.meta.env.VITE_GATEWAY_API_KEY as string | undefined) || 'ag_dev_local_key';

  try {
    return {
      url: localStorage.getItem(STORAGE_URL_KEY) || defaultUrl,
      apiKey: localStorage.getItem(STORAGE_KEY_KEY) || defaultKey,
    };
  } catch {
    return { url: defaultUrl, apiKey: defaultKey };
  }
}

export function saveGatewayConfig(cfg: GatewayConfig): void {
  try {
    localStorage.setItem(STORAGE_URL_KEY, cfg.url.trim().replace(/\/+$/, ''));
    localStorage.setItem(STORAGE_KEY_KEY, cfg.apiKey.trim());
  } catch {
    // Ignore storage quota errors
  }
}

export interface RequestLogEvent {
  id: string;
  timestamp: string;
  virtualModel: VirtualModelId;
  provider: 'google' | 'groq' | 'openrouter' | 'cache';
  servedModel: string;
  status: number;
  cache: 'HIT' | 'MISS' | 'BYPASS';
  failoverCount: number;
  piiCount: number;
  piiCategories: string[];
  ttfbMs: number;
  totalMs: number;
}

export const INITIAL_LOG_EVENTS: RequestLogEvent[] = [
  {
    id: 'req_9f41a2',
    timestamp: '23:24:18.412',
    virtualModel: 'aegis/balanced',
    provider: 'google',
    servedModel: 'gemini-3.8-flash',
    status: 200,
    cache: 'MISS',
    failoverCount: 0,
    piiCount: 3,
    piiCategories: ['EMAIL', 'PHONE', 'SSN_NIN'],
    ttfbMs: 184,
    totalMs: 312,
  },
  {
    id: 'req_9f419e',
    timestamp: '23:24:14.089',
    virtualModel: 'aegis/fast',
    provider: 'cache',
    servedModel: 'gemini-3.5-flash-lite',
    status: 200,
    cache: 'HIT',
    failoverCount: 0,
    piiCount: 1,
    piiCategories: ['EMAIL'],
    ttfbMs: 19,
    totalMs: 21,
  },
  {
    id: 'req_9f4198',
    timestamp: '23:24:09.774',
    virtualModel: 'aegis/fast',
    provider: 'groq',
    servedModel: 'llama-3.1-8b',
    status: 200,
    cache: 'MISS',
    failoverCount: 1,
    piiCount: 2,
    piiCategories: ['CREDIT_CARD', 'EMAIL'],
    ttfbMs: 142,
    totalMs: 228,
  },
  {
    id: 'req_9f4191',
    timestamp: '23:24:02.115',
    virtualModel: 'aegis/reasoning',
    provider: 'openrouter',
    servedModel: 'nemotron-3-ultra:free',
    status: 200,
    cache: 'BYPASS',
    failoverCount: 1,
    piiCount: 1,
    piiCategories: ['SECRET_KEY'],
    ttfbMs: 412,
    totalMs: 648,
  },
  {
    id: 'req_9f418b',
    timestamp: '23:23:55.902',
    virtualModel: 'aegis/balanced',
    provider: 'cache',
    servedModel: 'gemini-3.8-flash',
    status: 200,
    cache: 'HIT',
    failoverCount: 0,
    piiCount: 0,
    piiCategories: [],
    ttfbMs: 16,
    totalMs: 18,
  },
  {
    id: 'req_9f4184',
    timestamp: '23:23:49.331',
    virtualModel: 'aegis/fast',
    provider: 'google',
    servedModel: 'gemini-3.5-flash-lite',
    status: 200,
    cache: 'MISS',
    failoverCount: 0,
    piiCount: 2,
    piiCategories: ['PHONE', 'IPV4'],
    ttfbMs: 129,
    totalMs: 244,
  },
];

export function buildDemoMetrics(windowHours: TimeWindow): MetricsSummary {
  const scale = windowHours === 1 ? 0.12 : windowHours === 6 ? 0.42 : windowHours === 24 ? 1 : 4.6;
  const scaleInt = (n: number) => Math.max(1, Math.round(n * scale));

  const buckets =
    windowHours === 1
      ? ['22:30', '22:40', '22:50', '23:00', '23:10', '23:20']
      : windowHours === 6
        ? ['18:00', '19:00', '20:00', '21:00', '22:00', '23:00']
        : windowHours === 24
          ? ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00']
          : ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5', 'Day 6'];

  return {
    windowHours,
    totalRequests: scaleInt(4_820),
    cacheHitRatio: 0.418,
    p50LatencyMs: 38,
    p95LatencyMs: 612,
    failoverRate: 0.084,
    totalPiiRedacted: scaleInt(1_246),
    piiByCategory: {
      EMAIL: scaleInt(512),
      PHONE: scaleInt(389),
      SSN_NIN: scaleInt(142),
      CREDIT_CARD: scaleInt(96),
      IPV4: scaleInt(64),
      SECRET_KEY: scaleInt(43),
    },
    providerBreakdown: [
      { provider: 'cache', requests: scaleInt(2015), avgLatencyMs: 21, errorRate: 0 },
      { provider: 'google', requests: scaleInt(1840), avgLatencyMs: 318, errorRate: 0.024 },
      { provider: 'groq', requests: scaleInt(645), avgLatencyMs: 204, errorRate: 0.068 },
      { provider: 'openrouter', requests: scaleInt(320), avgLatencyMs: 562, errorRate: 0.039 },
    ],
    timeseries: [
      { bucket: buckets[0], requests: scaleInt(310), cacheHits: scaleInt(120), failovers: scaleInt(18), p50Ms: 41, p95Ms: 590 },
      { bucket: buckets[1], requests: scaleInt(420), cacheHits: scaleInt(185), failovers: scaleInt(22), p50Ms: 36, p95Ms: 540 },
      { bucket: buckets[2], requests: scaleInt(790), cacheHits: scaleInt(335), failovers: scaleInt(74), p50Ms: 44, p95Ms: 685 },
      { bucket: buckets[3], requests: scaleInt(1120), cacheHits: scaleInt(492), failovers: scaleInt(112), p50Ms: 39, p95Ms: 640 },
      { bucket: buckets[4], requests: scaleInt(1250), cacheHits: scaleInt(525), failovers: scaleInt(108), p50Ms: 35, p95Ms: 610 },
      { bucket: buckets[5], requests: scaleInt(930), cacheHits: scaleInt(358), failovers: scaleInt(71), p50Ms: 37, p95Ms: 575 },
    ],
    circuits: [
      { provider: 'google', model: 'gemini-3.5-flash-lite', state: 'CLOSED', ttlSeconds: null },
      { provider: 'google', model: 'gemini-3.8-flash', state: 'CLOSED', ttlSeconds: null },
      { provider: 'google', model: 'gemini-4-hydrogen', state: 'CLOSED', ttlSeconds: null },
      { provider: 'groq', model: 'llama-3.1-8b', state: 'OPEN', ttlSeconds: 42 },
      { provider: 'groq', model: 'gpt-oss-120b', state: 'CLOSED', ttlSeconds: null },
      { provider: 'openrouter', model: 'openrouter/free', state: 'CLOSED', ttlSeconds: null },
      { provider: 'openrouter', model: 'qwen3.8-27b:free', state: 'HALF_OPEN', ttlSeconds: 11 },
      { provider: 'openrouter', model: 'nemotron-3-ultra:free', state: 'CLOSED', ttlSeconds: null },
    ],
  };
}

export async function loadMetricsSummary(
  windowHours: TimeWindow = 24
): Promise<{ data: MetricsSummary; isDemo: boolean }> {
  const { url, apiKey } = getGatewayConfig();
  try {
    const res = await fetch(`${url}/v1/metrics/summary?windowHours=${windowHours}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as MetricsSummary;
    if (data.totalRequests === 0) {
      return { data: { ...buildDemoMetrics(windowHours), circuits: data.circuits }, isDemo: true };
    }
    return { data, isDemo: false };
  } catch {
    return { data: buildDemoMetrics(windowHours), isDemo: true };
  }
}

export interface PiiSpanPreview {
  category: string;
  original: string;
  placeholder: string;
  start: number;
  end: number;
}

export interface PlaygroundResult {
  content: string;
  provider: 'google' | 'groq' | 'openrouter' | 'cache';
  model: string;
  cache: 'HIT' | 'MISS' | 'BYPASS';
  piiRedacted: number;
  failoverCount: number;
  latencyMs: number;
  ttfbMs: number;
  streamed: boolean;
  redactedPreview: string;
  spans: PiiSpanPreview[];
  waterfall: {
    authMs: number;
    piiMs: number;
    cacheMs: number;
    upstreamMs: number;
  };
  isDemo: boolean;
}

export function analyzePiiPreview(text: string): {
  redacted: string;
  spans: PiiSpanPreview[];
} {
  const rules: Array<[RegExp, string]> = [
    [
      /\b(?:eyJ[A-Za-z0-9_-]{8,128}\.eyJ[A-Za-z0-9_-]{8,256}\.[A-Za-z0-9_-]{8,128}|(?:sk-or-v1-|sk-proj-|sk-|gsk_|AIza|ghp_|AKIA)[A-Za-z0-9_-]{16,128})\b/g,
      'SECRET_KEY',
    ],
    [/\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,24}\b/g, 'EMAIL'],
    [/\b(?:\d[ -]?){12,18}\d\b/g, 'CREDIT_CARD'],
    [/\b(?:\d{3}-\d{2}-\d{4}|(?:NIN|SSN)[:#\s-]{1,3}\d{9,11})\b/gi, 'SSN_NIN'],
    [/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, 'IPV4'],
    [
      /(?:\+\d{1,3}[\s.-]?\d{2,4}[\s.-]?\d{3,4}[\s.-]?\d{3,5}|\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b)/g,
      'PHONE',
    ],
  ];

  const rawSpans: Array<{ start: number; end: number; original: string; category: string }> = [];
  for (const [pattern, category] of rules) {
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text)) !== null) {
      rawSpans.push({
        start: m.index,
        end: m.index + m[0].length,
        original: m[0],
        category,
      });
    }
  }

  rawSpans.sort((a, b) => a.start - b.start || b.end - a.end);
  const nonOverlapping: typeof rawSpans = [];
  let cursor = 0;
  for (const s of rawSpans) {
    if (s.start >= cursor) {
      nonOverlapping.push(s);
      cursor = s.end;
    }
  }

  const counters = new Map<string, number>();
  const valMap = new Map<string, string>();
  const spans: PiiSpanPreview[] = [];
  let redacted = '';
  let last = 0;

  for (const s of nonOverlapping) {
    redacted += text.slice(last, s.start);
    const key = `${s.category}::${s.original}`;
    let placeholder = valMap.get(key);
    if (!placeholder) {
      const next = (counters.get(s.category) ?? 0) + 1;
      counters.set(s.category, next);
      placeholder = `[PII_${s.category}_${next}]`;
      valMap.set(key, placeholder);
    }
    redacted += placeholder;
    spans.push({
      category: s.category,
      original: s.original,
      placeholder,
      start: s.start,
      end: s.end,
    });
    last = s.end;
  }
  redacted += text.slice(last);

  return { redacted, spans };
}

export type StreamDeltaHandler = (
  content: string,
  meta: { ttfbMs: number }
) => void;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractSseData(line: string): string | null {
  const trimmed = line.replace(/\r$/, '').trimEnd();
  if (!trimmed.startsWith('data:')) return null;
  return trimmed.slice(5).trim();
}

export async function runPlaygroundPrompt(params: {
  model: VirtualModelId;
  prompt: string;
  rehydrate: boolean;
  noCache: boolean;
  stream?: boolean;
  chaosActive?: boolean;
  onDelta?: StreamDeltaHandler;
}): Promise<PlaygroundResult> {
  const { url, apiKey } = getGatewayConfig();
  const startedAt = performance.now();
  const preview = analyzePiiPreview(params.prompt);
  const wantsStream = Boolean(params.stream);

  try {
    const res = await fetch(`${url}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'X-Aegis-Rehydrate': String(params.rehydrate),
        'X-Aegis-No-Cache': String(params.noCache),
      },
      body: JSON.stringify({
        model: params.model,
        temperature: 0.1,
        stream: wantsStream,
        messages: [{ role: 'user', content: params.prompt }],
      }),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const providerHeader = (res.headers.get('X-Aegis-Provider') ?? 'google') as
      | 'google'
      | 'groq'
      | 'openrouter'
      | 'cache';
    const cacheHeader = (res.headers.get('X-Aegis-Cache') ?? 'MISS') as
      | 'HIT'
      | 'MISS'
      | 'BYPASS';
    const piiRedacted = Number(
      res.headers.get('X-Aegis-PII-Redacted') ?? preview.spans.length
    );
    const failoverCount = Number(res.headers.get('X-Aegis-Failover-Count') ?? 0);
    const servedModel = res.headers.get('X-Aegis-Model') ?? params.model;

    if (wantsStream) {
      if (!res.body) throw new Error('Streaming response had no body');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let content = '';
      let ttfbMs = 0;

      const consumeLine = (line: string) => {
        const payload = extractSseData(line);
        if (payload === null || payload === '[DONE]' || payload === '') return;
        let delta: string | undefined;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          delta = parsed.choices?.[0]?.delta?.content;
        } catch {
          return;
        }
        if (typeof delta !== 'string' || delta.length === 0) return;
        if (ttfbMs === 0) {
          ttfbMs = Math.max(1, Math.round(performance.now() - startedAt));
        }
        content += delta;
        params.onDelta?.(content, { ttfbMs });
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() ?? '';
        for (const line of lines) consumeLine(line);
      }
      sseBuffer += decoder.decode();
      if (sseBuffer.length > 0) consumeLine(sseBuffer);

      const totalMs = Math.max(1, Math.round(performance.now() - startedAt));
      if (ttfbMs === 0) ttfbMs = totalMs;

      const authMs = 2;
      const piiMs = 1;
      const cacheMs = cacheHeader === 'BYPASS' ? 0 : 12;
      const overhead = authMs + piiMs + cacheMs;

      return {
        content,
        provider: providerHeader,
        model: servedModel,
        cache: cacheHeader,
        piiRedacted,
        failoverCount,
        latencyMs: totalMs,
        ttfbMs,
        streamed: true,
        redactedPreview: preview.redacted,
        spans: preview.spans,
        waterfall: {
          authMs,
          piiMs,
          cacheMs,
          upstreamMs: Math.max(1, ttfbMs - overhead),
        },
        isDemo: false,
      };
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };

    const totalMs = Math.max(8, Math.round(performance.now() - startedAt));
    const cacheMs = cacheHeader === 'BYPASS' ? 0 : 12;

    return {
      content: json.choices?.[0]?.message?.content ?? '',
      provider: providerHeader,
      model: servedModel,
      cache: cacheHeader,
      piiRedacted,
      failoverCount,
      latencyMs: totalMs,
      ttfbMs: totalMs,
      streamed: false,
      redactedPreview: preview.redacted,
      spans: preview.spans,
      waterfall: {
        authMs: 2,
        piiMs: 1,
        cacheMs,
        upstreamMs: Math.max(1, totalMs - 15),
      },
      isDemo: false,
    };
  } catch {
    const chaosFailover = Boolean(params.chaosActive);
    const simulatedProvider: 'google' | 'groq' | 'openrouter' = chaosFailover
      ? 'groq'
      : 'google';
    const simulatedModel = chaosFailover
      ? params.model === 'aegis/reasoning'
        ? 'gpt-oss-120b'
        : 'llama-3.1-8b'
      : params.model === 'aegis/fast'
        ? 'gemini-3.5-flash-lite'
        : params.model === 'aegis/reasoning'
          ? 'gemini-4-hydrogen'
          : 'gemini-3.8-flash';

    const upstreamMs = chaosFailover ? 214 : 186;
    const authMs = 2;
    const piiMs = 1;
    const cacheMs = params.noCache ? 0 : 14;
    const latencyMs = authMs + piiMs + cacheMs + upstreamMs;
    const ttfbMs = Math.min(
      latencyMs - 1,
      authMs + piiMs + cacheMs + Math.round(upstreamMs * 0.4)
    );

    const simulatedContent = params.rehydrate
      ? `Follow-up confirmed via ${simulatedProvider}:${simulatedModel}.\n\nRehydrated response restored ${preview.spans.length} protected entity token(s) in-memory without exposing raw PII to the upstream free tier.`
      : `Follow-up confirmed via ${simulatedProvider}:${simulatedModel}.\n\nUpstream processed scrubbed payload:\n"${preview.redacted}"\n(Rehydration disabled — placeholders preserved.)`;

    if (wantsStream) {
      const tokenSize = Math.max(4, Math.ceil(simulatedContent.length / 28));
      let accumulated = '';
      for (let i = 0; i < simulatedContent.length; i += tokenSize) {
        accumulated += simulatedContent.slice(i, i + tokenSize);
        params.onDelta?.(accumulated, { ttfbMs });
        await delay(26);
      }
    }

    return {
      content: simulatedContent,
      provider: simulatedProvider,
      model: simulatedModel,
      cache: params.noCache ? 'BYPASS' : 'MISS',
      piiRedacted: preview.spans.length,
      failoverCount: chaosFailover ? 1 : 0,
      latencyMs,
      ttfbMs,
      streamed: wantsStream,
      redactedPreview: preview.redacted,
      spans: preview.spans,
      waterfall: { authMs, piiMs, cacheMs, upstreamMs },
      isDemo: true,
    };
  }
}

export interface CircuitOverrideResult {
  provider: string;
  model: string;
  state: CircuitState;
  ttlSeconds: number | null;
  isDemo: boolean;
}

/**
 * Mutates the real Upstash Redis `cb:{provider}:{model}` key via the worker.
 * Falls back to `isDemo: true` when the worker is unreachable so the UI can
 * keep operating on local state.
 */
export async function overrideCircuit(
  provider: string,
  model: string,
  state: CircuitState,
  ttlSeconds?: number
): Promise<CircuitOverrideResult> {
  const { url, apiKey } = getGatewayConfig();
  const effectiveTtl =
    ttlSeconds ??
    (state === 'OPEN' ? 60 : state === 'HALF_OPEN' ? 15 : undefined);

  try {
    const res = await fetch(`${url}/v1/circuits/override`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ provider, model, state, ttlSeconds: effectiveTtl }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      provider: string;
      model: string;
      state: CircuitState;
      ttlSeconds: number | null;
    };
    return {
      provider: data.provider,
      model: data.model,
      state: data.state,
      ttlSeconds: data.ttlSeconds,
      isDemo: false,
    };
  } catch {
    return {
      provider,
      model,
      state,
      ttlSeconds:
        state === 'CLOSED' ? null : (effectiveTtl ?? (state === 'OPEN' ? 60 : 15)),
      isDemo: true,
    };
  }
}
