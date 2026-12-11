import type {
  ProviderId,
  UpstreamRateLimitMeta,
} from '@aegisgate/shared';

export class UpstreamProviderError extends Error {
  constructor(
    message: string,
    public readonly provider: ProviderId,
    public readonly model: string,
    public readonly statusCode: number,
    public readonly rateLimit: UpstreamRateLimitMeta = {},
    public readonly isTimeout: boolean = false
  ) {
    super(message);
    this.name = 'UpstreamProviderError';
  }
}

export function parseRateLimitHeaders(headers: Headers): UpstreamRateLimitMeta {
  const retryAfterRaw = headers.get('retry-after');
  const remainingRaw =
    headers.get('x-ratelimit-remaining-requests') ??
    headers.get('x-ratelimit-remaining');
  const errorOrigin = headers.get('x-openrouter-error-origin') ?? undefined;

  let retryAfterSeconds: number | undefined;
  if (retryAfterRaw) {
    const asNumber = Number(retryAfterRaw);
    if (Number.isFinite(asNumber) && asNumber > 0) {
      retryAfterSeconds = Math.ceil(asNumber);
    } else {
      const asDate = Date.parse(retryAfterRaw);
      if (Number.isFinite(asDate)) {
        const diff = Math.ceil((asDate - Date.now()) / 1000);
        if (diff > 0) retryAfterSeconds = diff;
      }
    }
  }

  let remainingRequests: number | undefined;
  if (remainingRaw !== null && remainingRaw !== '') {
    const parsed = Number.parseInt(remainingRaw, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      remainingRequests = parsed;
    }
  }

  return {
    retryAfterSeconds,
    remainingRequests,
    errorOrigin,
  };
}
