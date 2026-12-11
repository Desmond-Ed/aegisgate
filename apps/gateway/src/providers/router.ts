import {
  VIRTUAL_MODELS,
  type CanonicalRequest,
  type ProviderAdapter,
  type ProviderId,
  type ProviderSuccess,
  type ProviderTarget,
} from '@aegisgate/shared';
import type { DistributedCircuitBreaker } from '../resilience/circuitBreaker.js';
import { UpstreamProviderError } from './types.js';

export interface RouteExecutionResult {
  target: ProviderTarget;
  result: ProviderSuccess;
  failoverCount: number;
}

export interface RouterOptions {
  adapters: Record<ProviderId, ProviderAdapter>;
  circuitBreaker: DistributedCircuitBreaker;
  firstByteTimeoutMs?: number;
  maxHops?: number;
}

const DEFAULT_FIRST_BYTE_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_HOPS = 3;

export class AllProvidersFailedError extends Error {
  constructor(
    message: string,
    public readonly attempts: Array<{ target: ProviderTarget; statusCode: number; reason: string }>
  ) {
    super(message);
    this.name = 'AllProvidersFailedError';
  }
}

export async function routeWithFailover(
  request: CanonicalRequest,
  options: RouterOptions
): Promise<RouteExecutionResult> {
  const modelDef = VIRTUAL_MODELS[request.model];
  const chain = modelDef.chain;
  const maxHops = Math.min(options.maxHops ?? DEFAULT_MAX_HOPS, chain.length);
  const timeoutMs = options.firstByteTimeoutMs ?? DEFAULT_FIRST_BYTE_TIMEOUT_MS;

  const attempts: Array<{ target: ProviderTarget; statusCode: number; reason: string }> = [];
  let hopsExecuted = 0;

  // Build ordered candidate list: healthy (CLOSED) targets first, then OPEN targets as last resort only if none CLOSED
  const healthyTargets: ProviderTarget[] = [];
  const skippedTargets: ProviderTarget[] = [];

  for (const target of chain) {
    const allowed = await options.circuitBreaker.canExecute(target);
    if (allowed) {
      healthyTargets.push(target);
    } else {
      skippedTargets.push(target);
    }
  }

  const orderedCandidates =
    healthyTargets.length > 0 ? healthyTargets : skippedTargets.slice(0, 1);

  for (const target of orderedCandidates) {
    if (hopsExecuted >= maxHops) break;

    const adapter = options.adapters[target.provider];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const result = await adapter.complete(request, target, controller.signal);
      clearTimeout(timer);

      await options.circuitBreaker.recordSuccess(target, result.rateLimit);

      return {
        target,
        result,
        failoverCount: hopsExecuted + (healthyTargets.length === 0 ? 0 : chain.indexOf(target) > hopsExecuted ? chain.indexOf(target) - hopsExecuted : 0),
      };
    } catch (err) {
      clearTimeout(timer);
      hopsExecuted += 1;

      if (err instanceof UpstreamProviderError) {
        attempts.push({
          target,
          statusCode: err.statusCode,
          reason: err.message,
        });

        // Trip circuit on 429, 503, 5xx, or timeout
        if (err.statusCode === 429 || err.statusCode >= 500 || err.isTimeout) {
          await options.circuitBreaker.recordFailure(target, err.statusCode, err.rateLimit);
        }
      } else {
        const message = err instanceof Error ? err.message : 'Unknown upstream error';
        attempts.push({ target, statusCode: 502, reason: message });
        await options.circuitBreaker.recordFailure(target, 502);
      }
      // Zero artificial wait when hopping to the next healthy secondary provider
    }
  }

  throw new AllProvidersFailedError(
    `All upstream providers failed for ${request.model}`,
    attempts
  );
}
