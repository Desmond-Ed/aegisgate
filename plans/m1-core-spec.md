# Milestone 1 — Core Specification & Frozen Contracts

**Status:** Frozen (v1.0 MVP)  
**Scope:** OpenAI-compatible edge gateway (`apps/gateway`), shared contracts (`packages/shared`), observability UI (`apps/dashboard`), benchmarks, and documentation.

---

## 1. Public HTTP API Contract

| Endpoint | Method | Auth | Description |
| --- | --- | --- | --- |
| `/v1/chat/completions` | `POST` | Bearer API Key | OpenAI-compatible JSON + SSE streaming chat completions with PII scrubbing, exact caching, and multi-provider failover |
| `/v1/models` | `GET` | Bearer API Key | Lists virtual model tiers (`aegis/fast`, `aegis/balanced`, `aegis/reasoning`) |
| `/v1/health` | `GET` | Public | Edge runtime health check + circuit breaker snapshot |
| `/v1/metrics/summary` | `GET` | Bearer API Key | Aggregated dashboard telemetry (cache hit ratio, P50/P95 latency, failover rate, PII counts, provider breakdown) |

### Transparency Response Headers
- `X-Aegis-PII-Redacted`: Integer count of redacted PII tokens in the request.
- `X-Aegis-Provider`: `google` | `groq` | `openrouter` | `cache`
- `X-Aegis-Model`: Upstream model ID that served the request.
- `X-Aegis-Cache`: `HIT` | `MISS` | `BYPASS`
- `X-Aegis-Failover-Count`: Integer count of upstream hops before a successful response.

### Optional Request Control Headers
- `X-Aegis-Rehydrate: true` — Re-substitutes `[PII_<CATEGORY>_<N>]` placeholders in JSON or SSE responses using the ephemeral in-memory map.
- `X-Aegis-No-Cache: true` — Bypasses exact completion cache lookup and write.

---

## 2. Virtual Model Routing Chains

1. **`aegis/fast`**
   - `google:gemini-3.5-flash-lite` -> `groq:llama-3.1-8b` -> `openrouter:openrouter/free`
2. **`aegis/balanced`**
   - `google:gemini-3.8-flash` -> `google:gemini-4-hydrogen` -> `openrouter:qwen3.8-27b:free`
3. **`aegis/reasoning`**
   - `google:gemini-4-hydrogen` -> `openrouter:nemotron-3-ultra:free` -> `groq:gpt-oss-120b`

---

## 3. Core TypeScript Interfaces (`packages/shared`)

- `CanonicalRequest`: Validated OpenAI chat completion request with resolved `VirtualModelId`.
- `PiiCategory`: `'EMAIL' | 'PHONE' | 'SSN_NIN' | 'CREDIT_CARD' | 'IPV4' | 'IPV6' | 'SECRET_KEY'`
- `PiiMatch`: `{ category: PiiCategory; placeholder: string; start: number; end: number }`
- `CircuitState`: `'CLOSED' | 'OPEN' | 'HALF_OPEN'`
- `ProviderAdapter`: `complete(req, target, signal) => Promise<ProviderResult>` supporting both JSON and `ReadableStream<Uint8Array>` SSE output.

---

## 4. Redis Keyspace (Upstash REST)

| Key Pattern | Type | TTL | Purpose |
| --- | --- | --- | --- |
| `rl:{apiKeyHash}:{minuteBucket}` | Counter | `120s` | Sliding/fixed-window client rate limiting |
| `cache:{sha256}` | JSON String | `3600s` | Exact completion cache (skipped if `temperature > 0.2` or `X-Aegis-No-Cache: true` or `stream: true`) |
| `cb:{provider}:{model}` | String (`OPEN\|HALF_OPEN`) | Dynamic (`Retry-After` or `60s`) | Distributed circuit breaker state |

---

## 5. Neon Postgres Telemetry Schema

Defined in `apps/gateway/migrations/0001_init.sql`.
- `api_keys` (stores SHA-256 `key_hash`, never plaintext keys)
- `request_logs` (stores latency, provider, failover count, PII categories only — **zero raw prompts or PII values**)
