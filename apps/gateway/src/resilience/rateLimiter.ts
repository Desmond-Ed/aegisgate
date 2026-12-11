import type { RedisStore } from './redis.js';

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Sliding-window per-minute rate limiter backed by Upstash Redis.
 * Keyspace: `rl:{apiKeyHash}:{minuteBucket}` with 120s TTL.
 */
export async function checkSlidingWindowRateLimit(
  redis: RedisStore,
  apiKeyHash: string,
  rpmLimit: number,
  nowMs: number = Date.now()
): Promise<RateLimitDecision> {
  const windowMs = 60_000;
  const currentBucket = Math.floor(nowMs / windowMs);
  const previousBucket = currentBucket - 1;
  const elapsedFraction = (nowMs % windowMs) / windowMs;

  const currentKey = `rl:${apiKeyHash}:${currentBucket}`;
  const previousKey = `rl:${apiKeyHash}:${previousBucket}`;

  const [currentCountRaw, previousCountRaw] = await Promise.all([
    redis.incr(currentKey),
    redis.get<string | number>(previousKey),
  ]);

  if (currentCountRaw === 1) {
    await redis.expire(currentKey, 120);
  }

  const prevCount =
    typeof previousCountRaw === 'number'
      ? previousCountRaw
      : Number.parseInt(previousCountRaw ?? '0', 10) || 0;

  const weightedCount = prevCount * (1 - elapsedFraction) + currentCountRaw;
  const allowed = weightedCount <= rpmLimit;
  const remaining = Math.max(0, Math.floor(rpmLimit - weightedCount));
  const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil((1 - elapsedFraction) * 60));

  return {
    allowed,
    limit: rpmLimit,
    remaining,
    retryAfterSeconds,
  };
}
