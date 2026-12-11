import {
  VIRTUAL_MODELS,
  type CircuitState,
  type CircuitStatusItem,
  type ProviderTarget,
  type UpstreamRateLimitMeta,
} from '@aegisgate/shared';
import type { RedisStore } from './redis.js';

const DEFAULT_OPEN_TTL_SECONDS = 60;
const HALF_OPEN_PROBE_TTL_SECONDS = 15;

export function circuitKey(target: ProviderTarget): string {
  return `cb:${target.provider}:${target.model}`;
}

/**
 * Computes seconds until next UTC midnight for daily quota exhaustion.
 */
export function secondsUntilUtcMidnight(now: Date = new Date()): number {
  const nextMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0
  );
  return Math.max(60, Math.ceil((nextMidnight - now.getTime()) / 1000));
}

export class DistributedCircuitBreaker {
  constructor(private readonly redis: RedisStore) {}

  async getState(target: ProviderTarget): Promise<{ state: CircuitState; ttlSeconds: number | null }> {
    const key = circuitKey(target);
    const val = await this.redis.get<string>(key);
    if (!val) {
      return { state: 'CLOSED', ttlSeconds: null };
    }
    const ttl = await this.redis.ttl(key);
    if (val === 'OPEN') {
      return { state: 'OPEN', ttlSeconds: ttl > 0 ? ttl : null };
    }
    if (val === 'HALF_OPEN') {
      return { state: 'HALF_OPEN', ttlSeconds: ttl > 0 ? ttl : null };
    }
    return { state: 'CLOSED', ttlSeconds: null };
  }

  /**
   * Returns true if a request is permitted to attempt `target`.
   * If OPEN, returns false.
   * If HALF_OPEN (probe already in flight), returns false so only a single probe executes.
   */
  async canExecute(target: ProviderTarget): Promise<boolean> {
    const { state } = await this.getState(target);
    return state === 'CLOSED';
  }

  /**
   * Marks the target circuit OPEN with a dynamic cooldown TTL.
   */
  async trip(
    target: ProviderTarget,
    options?: {
      retryAfterSeconds?: number;
      dailyExhausted?: boolean;
    }
  ): Promise<void> {
    let ttlSeconds = DEFAULT_OPEN_TTL_SECONDS;
    if (options?.dailyExhausted) {
      ttlSeconds = secondsUntilUtcMidnight();
    } else if (options?.retryAfterSeconds && options.retryAfterSeconds > 0) {
      ttlSeconds = Math.min(Math.max(options.retryAfterSeconds, 5), 86_400);
    }
    await this.redis.set(circuitKey(target), 'OPEN', ttlSeconds);
  }

  /**
   * Transitions a circuit into HALF_OPEN for a single probe window.
   */
  async markHalfOpen(target: ProviderTarget): Promise<void> {
    await this.redis.set(circuitKey(target), 'HALF_OPEN', HALF_OPEN_PROBE_TTL_SECONDS);
  }

  /**
   * Operator/admin override: force a circuit into an explicit state.
   * CLOSED clears the Redis key immediately; OPEN/HALF_OPEN set it with an
   * optional TTL (seconds) so the override self-heals on its own.
   */
  async override(
    target: ProviderTarget,
    state: CircuitState,
    ttlSeconds?: number
  ): Promise<void> {
    if (state === 'CLOSED') {
      await this.redis.del(circuitKey(target));
      return;
    }
    const fallbackTtl =
      state === 'HALF_OPEN' ? HALF_OPEN_PROBE_TTL_SECONDS : DEFAULT_OPEN_TTL_SECONDS;
    const ttl =
      ttlSeconds !== undefined && Number.isFinite(ttlSeconds) && ttlSeconds > 0
        ? Math.min(Math.max(Math.floor(ttlSeconds), 1), 86_400)
        : fallbackTtl;
    await this.redis.set(circuitKey(target), state, ttl);
  }

  /**
   * Resets the circuit to CLOSED after a successful HTTP 200 response.
   * Also inspects rate-limit headers for pre-emptive tripping when remaining <= 1.
   */
  async recordSuccess(target: ProviderTarget, rateLimit?: UpstreamRateLimitMeta): Promise<void> {
    if (
      rateLimit?.remainingRequests !== undefined &&
      rateLimit.remainingRequests <= 1
    ) {
      await this.trip(target, {
        retryAfterSeconds: rateLimit.retryAfterSeconds ?? DEFAULT_OPEN_TTL_SECONDS,
      });
      return;
    }
    await this.redis.del(circuitKey(target));
  }

  /**
   * Records an upstream failure (429, 503, 5xx, timeout) and opens the circuit.
   */
  async recordFailure(
    target: ProviderTarget,
    statusCode: number,
    rateLimit?: UpstreamRateLimitMeta
  ): Promise<void> {
    // OpenRouter shared-pool 429 vs account daily limit detection
    const dailyExhausted =
      statusCode === 429 &&
      rateLimit?.retryAfterSeconds !== undefined &&
      rateLimit.retryAfterSeconds > 3600;

    await this.trip(target, {
      retryAfterSeconds: rateLimit?.retryAfterSeconds,
      dailyExhausted,
    });
  }

  /**
   * Returns a deduplicated snapshot of all configured provider/model circuit states.
   */
  async snapshotAll(): Promise<CircuitStatusItem[]> {
    const seen = new Set<string>();
    const targets: ProviderTarget[] = [];

    for (const def of Object.values(VIRTUAL_MODELS)) {
      for (const target of def.chain) {
        const id = `${target.provider}:${target.model}`;
        if (!seen.has(id)) {
          seen.add(id);
          targets.push(target);
        }
      }
    }

    return Promise.all(
      targets.map(async (target) => {
        const { state, ttlSeconds } = await this.getState(target);
        return {
          provider: target.provider,
          model: target.model,
          state,
          ttlSeconds,
        };
      })
    );
  }
}
