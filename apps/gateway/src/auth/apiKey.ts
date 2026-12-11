import { neon } from '@neondatabase/serverless';
import type { GatewayEnv } from '../env.js';

export interface AuthContext {
  apiKeyId: string | null;
  apiKeyHash: string;
  rpmLimit: number;
  label: string;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const trimmed = authHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bearer ')) return null;
  const token = trimmed.slice(7).trim();
  return token.length > 0 ? token : null;
}

export async function authenticateApiKey(
  rawKey: string | null,
  env: GatewayEnv
): Promise<AuthContext | null> {
  if (!rawKey) return null;

  const defaultRpm = Math.max(1, Number.parseInt(env.AEGIS_DEFAULT_RPM ?? '30', 10) || 30);
  const keyHash = await sha256Hex(rawKey);

  // 1. Local/dev key check (for local wrangler dev or tests)
  if (env.AEGIS_DEV_API_KEY && timingSafeEqual(rawKey, env.AEGIS_DEV_API_KEY)) {
    return {
      apiKeyId: null,
      apiKeyHash: keyHash,
      rpmLimit: defaultRpm,
      label: 'dev-key',
    };
  }

  // 2. Static allowlist of SHA-256 hashes (zero-DB fast path)
  if (env.AEGIS_VALID_KEY_HASHES) {
    const hashes = env.AEGIS_VALID_KEY_HASHES.split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    if (hashes.some((expected) => timingSafeEqual(expected, keyHash))) {
      return {
        apiKeyId: null,
        apiKeyHash: keyHash,
        rpmLimit: defaultRpm,
        label: 'env-hash-key',
      };
    }
  }

  // 3. Neon Postgres lookup (production multi-key path)
  if (env.DATABASE_URL) {
    try {
      const sql = neon(env.DATABASE_URL);
      const rows = (await sql`
        SELECT id, label, rpm_limit
        FROM api_keys
        WHERE key_hash = ${keyHash} AND is_active = true
        LIMIT 1
      `) as Array<{ id: string; label: string; rpm_limit: number }>;

      if (rows.length > 0) {
        return {
          apiKeyId: rows[0].id,
          apiKeyHash: keyHash,
          rpmLimit: rows[0].rpm_limit || defaultRpm,
          label: rows[0].label,
        };
      }
    } catch {
      // Fail closed if DB lookup errors and no static key matched
      return null;
    }
  }

  return null;
}
