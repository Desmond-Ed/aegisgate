# AegisGate Architecture Tradeoffs ($0 Infrastructure)

## 1. Cloudflare Workers vs. Render Free / Fly.io
- **Decision**: Run the core gateway (`apps/gateway`) on **Cloudflare Workers**.
- **Tradeoff**: Render Free spins down after 15 minutes of inactivity (~60s cold start), breaking OpenAI SDK timeouts and live demos. Cloudflare Workers offers 0ms cold starts, 100,000 requests/day free, and meters only active CPU time (10ms cap)—waiting on upstream LLM network I/O and proxying SSE streams consumes near-zero CPU.
- **Constraint Accepted**: No heavy Node.js native binaries or local ML/NER models in the Worker bundle.

## 2. Deterministic Regex + Luhn vs. Local NER/ML Models
- **Decision**: Use linear-time, ReDoS-safe regexes plus Luhn validation (`< 2ms` CPU).
- **Tradeoff**: Captures structured PII (emails, phones, SSN/NIN, credit cards, IPs, JWT/API keys) deterministically with zero external latency and zero extra failure surface. Free-form entity names (NER) are deferred to v2.0.

## 3. SHA-256 Exact Cache vs. Semantic Vector Cache
- **Decision**: Exact SHA-256 cache over `(virtualModel + redactedMessages + temperature)` in Upstash Redis, skipped when `temperature > 0.2`, `stream: true`, or `X-Aegis-No-Cache: true`.
- **Tradeoff**: Semantic caching requires calling an embedding model on every request, adding 80–250ms latency, extra rate-limit exposure, and false-positive cache collisions. Exact caching hits in 15–40ms with zero false positives.

## 4. Non-Blocking Neon Postgres Telemetry (`ctx.waitUntil`)
- **Decision**: Persist aggregated request metadata asynchronously to Neon Serverless Postgres over HTTP (`@neondatabase/serverless`) using `ctx.waitUntil()`.
- **Tradeoff**: Telemetry writes add **0ms** to client response latency. If Neon is transiently unreachable, LLM requests continue uninterrupted.

## 5. Header-Aware Circuit Breaker in Upstash Redis
- **Decision**: Share circuit breaker state (`cb:{provider}:{model}`) across global edge isolates via Upstash Redis REST.
- **Tradeoff**: Inspecting `x-ratelimit-remaining-requests` and `retry-after` lets AegisGate trip circuits pre-emptively before hitting upstream 429s, avoiding wasted retry hops during rate-limit storms.
