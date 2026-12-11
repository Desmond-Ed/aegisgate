import type {
  CanonicalRequest,
  OpenAIChatCompletionResponse,
  ProviderAdapter,
  ProviderSuccess,
  ProviderTarget,
} from '@aegisgate/shared';
import { parseRateLimitHeaders, UpstreamProviderError } from './types.js';

interface OpenAICompatibleConfig {
  provider: 'google' | 'groq' | 'openrouter';
  endpoint: string;
  apiKey?: string;
  extraHeaders?: Record<string, string>;
  fetchFn?: typeof fetch;
}

export class OpenAICompatibleAdapter implements ProviderAdapter {
  public readonly provider: 'google' | 'groq' | 'openrouter';
  private readonly endpoint: string;
  private readonly apiKey?: string;
  private readonly extraHeaders: Record<string, string>;
  private readonly fetchFn: typeof fetch;

  constructor(config: OpenAICompatibleConfig) {
    this.provider = config.provider;
    this.endpoint = config.endpoint;
    this.apiKey = config.apiKey;
    this.extraHeaders = config.extraHeaders ?? {};
    this.fetchFn = config.fetchFn ?? fetch;
  }

  async complete(
    request: CanonicalRequest,
    target: ProviderTarget,
    signal: AbortSignal
  ): Promise<ProviderSuccess> {
    if (!this.apiKey) {
      throw new UpstreamProviderError(
        `Missing API key for provider ${this.provider}`,
        this.provider,
        target.model,
        503
      );
    }

    const startedAt = Date.now();
    const payload: Record<string, unknown> = {
      model: target.model,
      messages: request.messages,
      temperature: request.temperature,
      stream: request.stream,
    };

    if (request.max_tokens !== undefined) payload.max_tokens = request.max_tokens;
    if (request.top_p !== undefined) payload.top_p = request.top_p;
    if (request.stop !== undefined) payload.stop = request.stop;

    let response: Response;
    try {
      response = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          ...this.extraHeaders,
        },
        body: JSON.stringify(payload),
        signal,
      });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      throw new UpstreamProviderError(
        isAbort
          ? `Upstream ${this.provider}:${target.model} timed out waiting for first byte`
          : `Network error calling ${this.provider}:${target.model}`,
        this.provider,
        target.model,
        isAbort ? 504 : 503,
        {},
        isAbort
      );
    }

    const ttfbMs = Date.now() - startedAt;
    const rateLimit = parseRateLimitHeaders(response.headers);

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new UpstreamProviderError(
        `Upstream ${this.provider}:${target.model} failed (${response.status}): ${errText.slice(0, 200)}`,
        this.provider,
        target.model,
        response.status,
        rateLimit
      );
    }

    if (request.stream) {
      if (!response.body) {
        throw new UpstreamProviderError(
          `Upstream ${this.provider}:${target.model} returned empty stream body`,
          this.provider,
          target.model,
          502,
          rateLimit
        );
      }
      return {
        kind: 'stream',
        stream: response.body,
        rateLimit,
        ttfbMs,
      };
    }

    const json = (await response.json()) as OpenAIChatCompletionResponse;
    return {
      kind: 'json',
      response: json,
      rateLimit,
      ttfbMs,
    };
  }
}
