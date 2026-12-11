import { Redis } from '@upstash/redis';
import type { GatewayEnv } from '../env.js';

export interface RedisStore {
  get<T = string>(key: string): Promise<T | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<void>;
  incr(key: string): Promise<number>;
  expire(key: string, ttlSeconds: number): Promise<void>;
  ttl(key: string): Promise<number>;
}

class UpstashRedisStore implements RedisStore {
  private readonly client: Redis;

  constructor(url: string, token: string) {
    this.client = new Redis({ url, token });
  }

  async get<T = string>(key: string): Promise<T | null> {
    const val = await this.client.get<T>(key);
    return val ?? null;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds && ttlSeconds > 0) {
      await this.client.set(key, value, { ex: Math.ceil(ttlSeconds) });
    } else {
      await this.client.set(key, value);
    }
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  async incr(key: string): Promise<number> {
    return await this.client.incr(key);
  }

  async expire(key: string, ttlSeconds: number): Promise<void> {
    await this.client.expire(key, Math.ceil(ttlSeconds));
  }

  async ttl(key: string): Promise<number> {
    return await this.client.ttl(key);
  }
}

interface MemoryEntry {
  value: string;
  expiresAtMs: number | null;
}

/**
 * In-memory TTL store used automatically in local dev or Vitest suites
 * when UPSTASH_REDIS_REST_URL is not configured.
 */
export class MemoryRedisStore implements RedisStore {
  private readonly map = new Map<string, MemoryEntry>();

  private readEntry(key: string): MemoryEntry | null {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs !== null && Date.now() >= entry.expiresAtMs) {
      this.map.delete(key);
      return null;
    }
    return entry;
  }

  async get<T = string>(key: string): Promise<T | null> {
    const entry = this.readEntry(key);
    if (!entry) return null;
    return entry.value as unknown as T;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    const expiresAtMs =
      ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null;
    this.map.set(key, { value, expiresAtMs });
  }

  async del(key: string): Promise<void> {
    this.map.delete(key);
  }

  async incr(key: string): Promise<number> {
    const entry = this.readEntry(key);
    const current = entry ? Number.parseInt(entry.value, 10) || 0 : 0;
    const next = current + 1;
    this.map.set(key, {
      value: String(next),
      expiresAtMs: entry?.expiresAtMs ?? null,
    });
    return next;
  }

  async expire(key: string, ttlSeconds: number): Promise<void> {
    const entry = this.readEntry(key);
    if (!entry) return;
    entry.expiresAtMs = Date.now() + ttlSeconds * 1000;
  }

  async ttl(key: string): Promise<number> {
    const entry = this.readEntry(key);
    if (!entry) return -2;
    if (entry.expiresAtMs === null) return -1;
    return Math.max(0, Math.ceil((entry.expiresAtMs - Date.now()) / 1000));
  }

  clear(): void {
    this.map.clear();
  }
}

const fallbackStore = new MemoryRedisStore();

export function createRedisStore(env: GatewayEnv): RedisStore {
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
    return new UpstashRedisStore(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN);
  }
  return fallbackStore;
}
