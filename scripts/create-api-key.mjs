#!/usr/bin/env node
/**
 * AegisGate API Key Provisioning CLI (zero-dependency, Node ESM).
 *
 * Generates a cryptographically secure `ag_live_<32-byte-hex>` key, computes its
 * SHA-256 hex digest, and prints:
 *   1. The raw key (shown ONCE — store it in your secret manager now)
 *   2. The exact Neon Postgres INSERT statement for the api_keys table
 *   3. The AEGIS_VALID_KEY_HASHES env snippet for zero-DB deployments
 *
 * Usage:
 *   npm run key:create
 *   npm run key:create -- --label "production-dashboard" --rpm 60
 */

import { createHash, randomBytes } from 'node:crypto';
import process from 'node:process';

function parseArgs(argv) {
  const args = { label: 'default', rpm: 30 };
  for (let i = 0; i < argv.length; i += 1) {
    const current = argv[i];
    if (current === '--label' || current === '-l') {
      const value = argv[i + 1];
      if (value && !value.startsWith('--')) {
        args.label = value;
        i += 1;
      }
    } else if (current === '--rpm' || current === '-r') {
      const value = Number.parseInt(argv[i + 1] ?? '', 10);
      if (Number.isFinite(value) && value > 0) {
        args.rpm = value;
        i += 1;
      }
    } else if (current.startsWith('--label=')) {
      args.label = current.slice('--label='.length) || args.label;
    } else if (current.startsWith('--rpm=')) {
      const value = Number.parseInt(current.slice('--rpm='.length), 10);
      if (Number.isFinite(value) && value > 0) args.rpm = value;
    }
  }
  return args;
}

function sqlLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function main() {
  const { label, rpm } = parseArgs(process.argv.slice(2));

  const rawKey = `ag_live_${randomBytes(32).toString('hex')}`;
  const keyHash = createHash('sha256').update(rawKey, 'utf8').digest('hex');

  const insertSql =
    'INSERT INTO api_keys (key_hash, label, rpm_limit) VALUES (' +
    `${sqlLiteral(keyHash)}, ${sqlLiteral(label)}, ${rpm});`;

  const line = '─'.repeat(72);

  process.stdout.write(
    [
      '',
      line,
      '  AegisGate API Key Provisioned',
      line,
      '',
      '  RAW KEY (shown once — copy it now, it is NOT stored anywhere):',
      '',
      `    ${rawKey}`,
      '',
      '  SHA-256 key_hash (safe to persist):',
      '',
      `    ${keyHash}`,
      '',
      line,
      '  1) Neon Postgres (multi-key production path)',
      line,
      '  Run this against your Neon database:',
      '',
      `    ${insertSql}`,
      '',
      line,
      '  2) Zero-DB static allowlist (wrangler secret / .dev.vars)',
      line,
      '  Append the hash to the comma-separated AEGIS_VALID_KEY_HASHES value:',
      '',
      `    AEGIS_VALID_KEY_HASHES="${keyHash}"`,
      '',
      '  (If you already have hashes configured, append this one after a comma.)',
      '',
      line,
      '',
    ].join('\n')
  );
}

main();
