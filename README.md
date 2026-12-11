# AegisGate — Zero-Cost OpenAI-Compatible Edge AI Gateway

**AegisGate** is a zero-cost, OpenAI-compatible edge AI gateway built on **Cloudflare Workers + Hono + Upstash Redis + Neon Serverless Postgres + Cloudflare Pages**. It solves the two biggest blockers preventing developers, startups, and healthtech teams from using free-tier LLMs in production:

1. **Aggressive Upstream Rate Limits (429 Storms)**: Pools free quotas across **Google AI Studio**, **Groq**, and **OpenRouter** behind virtual model tiers (`aegis/fast`, `aegis/balanced`, `aegis/reasoning`) with a header-aware, 3-state distributed circuit breaker.
2. **Unredacted PII Exposure**: Runs a deterministic, ReDoS-safe, sub-2ms PII scrubber (Email, Phone, SSN/NIN, Luhn-validated Credit Card, IPv4/IPv6, JWT/API keys) at the edge before caching or upstream dispatch, with optional per-request response rehydration (`X-Aegis-Rehydrate: true`) for both JSON and SSE streams.

---

## Repository Layout

```text
aegisgate/
├── .agents/agents/             # Antigravity custom subagent specs (.md)
├── plans/                      # Frozen architecture & milestone specs
├── apps/
│   ├── gateway/                # Cloudflare Worker (Hono, adapters, PII, circuit breaker, telemetry)
│   └── dashboard/              # Cloudflare Pages React observability UI + live playground
├── packages/
│   └── shared/                 # Shared Zod schemas, OpenAI types, virtual tier routing tables
├── benchmarks/                 # k6 load-test scripts (cached vs uncached + failover chaos)
├── docs/
│   ├── openapi.yaml            # OpenAPI 3.1 specification
│   ├── SECURITY.md             # PII & ReDoS threat model
│   └── TRADEOFFS.md            # Zero-cost architecture decisions
└── .github/workflows/ci.yml    # Typecheck, Vitest chaos tests, and dashboard build CI
```

---

## Quick Start

### 1. Install & Build
```bash
npm install
npm run build
npm test
```

### 2. Run Gateway Locally (Cloudflare Workers)
Copy `.env.example` to `apps/gateway/.dev.vars` and fill in your free-tier keys, then run:
```bash
npm run dev:gateway
```

### 3. Run Observability Dashboard Locally
```bash
npm run dev:dashboard
```

### 4. Drop-In OpenAI SDK Usage
```ts
import OpenAI from 'openai';

const client = new OpenAI({
  baseURL: 'http://localhost:8787/v1',
  apiKey: 'ag_dev_local_key',
  defaultHeaders: {
    'X-Aegis-Rehydrate': 'true',
  },
});

const completion = await client.chat.completions.create({
  model: 'aegis/balanced',
  messages: [
    { role: 'user', content: 'Email john@clinic.org to confirm their visit.' },
  ],
});
```

---

## Documentation
- [Milestone 1 Core Spec](plans/m1-core-spec.md)
- [OpenAPI 3.1 Spec](docs/openapi.yaml)
- [Security & ReDoS Threat Model](docs/SECURITY.md)
- [Zero-Cost Architecture Tradeoffs](docs/TRADEOFFS.md)
