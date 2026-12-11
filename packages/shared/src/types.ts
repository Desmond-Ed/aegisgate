import type { ProviderId, ProviderTarget, VirtualModelId } from './models.js';
import type { ChatCompletionRequest } from './schemas.js';

export type PiiCategory =
  | 'EMAIL'
  | 'PHONE'
  | 'SSN_NIN'
  | 'CREDIT_CARD'
  | 'IPV4'
  | 'IPV6'
  | 'SECRET_KEY';

export interface PiiMatch {
  category: PiiCategory;
  placeholder: string;
  start: number;
  end: number;
}

export interface PiiScrubResult {
  redactedText: string;
  matches: PiiMatch[];
  categories: PiiCategory[];
  count: number;
}

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitStatusItem {
  provider: ProviderId;
  model: string;
  state: CircuitState;
  ttlSeconds: number | null;
}

export interface CanonicalRequest extends Omit<ChatCompletionRequest, 'model'> {
  model: VirtualModelId;
}

export interface OpenAIUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface OpenAIChatCompletionResponse {
  id: string;
  object: 'chat.completion';
  created: number;
  model: string;
  choices: Array<{
    index: number;
    message: {
      role: 'assistant';
      content: string;
    };
    finish_reason: 'stop' | 'length' | 'content_filter' | null;
  }>;
  usage?: OpenAIUsage;
}

export interface OpenAIChatCompletionChunk {
  id: string;
  object: 'chat.completion.chunk';
  created: number;
  model: string;
  choices: Array<{
    index: number;
    delta: {
      role?: 'assistant';
      content?: string;
    };
    finish_reason: 'stop' | 'length' | 'content_filter' | null;
  }>;
}

export interface UpstreamRateLimitMeta {
  retryAfterSeconds?: number;
  remainingRequests?: number;
  errorOrigin?: string;
}

export interface ProviderSuccessJson {
  kind: 'json';
  response: OpenAIChatCompletionResponse;
  rateLimit: UpstreamRateLimitMeta;
  ttfbMs: number;
}

export interface ProviderSuccessStream {
  kind: 'stream';
  stream: ReadableStream<Uint8Array>;
  rateLimit: UpstreamRateLimitMeta;
  ttfbMs: number;
}

export type ProviderSuccess = ProviderSuccessJson | ProviderSuccessStream;

export interface ProviderAdapter {
  readonly provider: ProviderId;
  complete(
    request: CanonicalRequest,
    target: ProviderTarget,
    signal: AbortSignal
  ): Promise<ProviderSuccess>;
}

export interface TelemetryLogEntry {
  apiKeyId: string | null;
  virtualModel: VirtualModelId;
  servedProvider: ProviderId | 'cache';
  servedModel: string;
  statusCode: number;
  cacheHit: boolean;
  failoverCount: number;
  piiRedactedCount: number;
  piiCategories: PiiCategory[];
  ttfbMs: number;
  totalLatencyMs: number;
  promptTokens: number;
  completionTokens: number;
}

export interface MetricsSummary {
  windowHours: number;
  totalRequests: number;
  cacheHitRatio: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  failoverRate: number;
  totalPiiRedacted: number;
  piiByCategory: Record<string, number>;
  providerBreakdown: Array<{
    provider: string;
    requests: number;
    avgLatencyMs: number;
    errorRate: number;
  }>;
  timeseries: Array<{
    bucket: string;
    requests: number;
    cacheHits: number;
    failovers: number;
    p50Ms: number;
    p95Ms: number;
  }>;
  circuits: CircuitStatusItem[];
}
