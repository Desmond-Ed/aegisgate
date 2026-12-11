-- AegisGate Telemetry & API Key Schema (Neon Serverless Postgres)
-- Zero raw prompts or PII values are ever stored.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash TEXT UNIQUE NOT NULL,       -- SHA-256 hex digest of issued API key
  label TEXT NOT NULL,
  rpm_limit INT NOT NULL DEFAULT 30,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS request_logs (
  id BIGSERIAL PRIMARY KEY,
  api_key_id UUID REFERENCES api_keys(id),
  virtual_model TEXT NOT NULL,
  served_provider TEXT NOT NULL,       -- 'google' | 'groq' | 'openrouter' | 'cache'
  served_model TEXT NOT NULL,
  status_code INT NOT NULL,
  cache_hit BOOLEAN NOT NULL DEFAULT false,
  failover_count SMALLINT NOT NULL DEFAULT 0,
  pii_redacted_count SMALLINT NOT NULL DEFAULT 0,
  pii_categories TEXT[] DEFAULT '{}',  -- e.g. {'EMAIL','PHONE'} - NEVER raw values
  ttfb_ms INT NOT NULL,
  total_latency_ms INT NOT NULL,
  prompt_tokens INT DEFAULT 0,
  completion_tokens INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_request_logs_created_at
  ON request_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_request_logs_provider_status
  ON request_logs (served_provider, status_code, created_at DESC);
