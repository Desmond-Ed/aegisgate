import type { CanonicalRequest, OpenAIChatCompletionResponse } from '@aegisgate/shared';
import { sha256Hex } from '../auth/apiKey.js';
import type { RedisStore } from './redis.js';

export interface CacheEntry {
  response: OpenAIChatCompletionResponse;
  servedModel: string;
  cachedAt: number;
}

export function isCacheEligible(request: CanonicalRequest, noCacheHeader: boolean): boolean {
  if (noCacheHeader) return false;
  if (request.stream) return false;
  if ((request.temperature ?? 0.2) > 0.2) return false;
  return true;
}

export async function buildExactCacheKey(request: CanonicalRequest): Promise<string> {
  const canonicalPayload = JSON.stringify({
    model: request.model,
    messages: request.messages.map((m) => ({ role: m.role, content: m.content })),
    temperature: request.temperature ?? 0.2,
    max_tokens: request.max_tokens ?? null,
    top_p: request.top_p ?? null,
    stop: request.stop ?? null,
  });
  const digest = await sha256Hex(canonicalPayload);
  return `cache:${digest}`;
}

export async function getCachedCompletion(
  redis: RedisStore,
  cacheKey: string
): Promise<CacheEntry | null> {
  const raw = await redis.get<string | CacheEntry>(cacheKey);
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as CacheEntry;
    } catch {
      return null;
    }
  }
  return raw;
}

export async function setCachedCompletion(
  redis: RedisStore,
  cacheKey: string,
  entry: CacheEntry,
  ttlSeconds: number = 3600
): Promise<void> {
  await redis.set(cacheKey, JSON.stringify(entry), ttlSeconds);
}
