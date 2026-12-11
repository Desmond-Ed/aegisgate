# AegisGate Security & Threat Model

## 1. Security Goals
1. **Zero Raw PII Leakage to Free-Tier LLMs**: Free LLM providers may retain or train on submitted prompts. All `messages[].content` strings are deterministically tokenized at the edge before cache lookup or upstream dispatch.
2. **Zero Raw PII Persistence**: The reverse placeholder map (`[PII_EMAIL_1] -> john@clinic.org`) lives exclusively inside an ephemeral per-request `EphemeralPiiSession` instance in Worker isolate memory. It is never written to Upstash Redis, Neon Postgres, or console logs.
3. **Zero ReDoS Exposure**: Cloudflare Workers enforce a strict 10ms active CPU cap. Adversarial inputs must not trigger catastrophic regex backtracking.

---

## 2. PII Detection Coverage & ReDoS Defenses
| Category | Detection Strategy | ReDoS Guardrail |
| --- | --- | --- |
| `SECRET_KEY` | JWT (`eyJ...`) & known key prefixes (`sk-`, `gsk_`, `AIza`, `ghp_`, `AKIA`) | Bounded character classes `{8,128}` |
| `EMAIL` | Linear RFC-subset character class | Bounded local `{1,64}` & domain `{1,128}` |
| `CREDIT_CARD` | 13–19 digit sequences + **Luhn checksum** | Bounded repetition `{12,18}` |
| `SSN_NIN` | US `XXX-XX-XXXX` + labeled `NIN`/`SSN` 9–11 digit IDs | Fixed-length quantifiers |
| `IPV4` / `IPV6` | Strict octet range validation (`0–255`) / bounded hex groups | No nested quantifiers |
| `PHONE` | E.164 international & formatted local numbers (10–15 digits) | Fixed group lengths |

Automated ReDoS timing tests in `apps/gateway/test/pii.test.ts` assert linear-time execution on 20KB pathological payloads.

---

## 3. API Key Authentication & Storage
- Plaintext API keys are **never stored** in Postgres.
- Keys are hashed with Web Crypto `SHA-256` (`apps/gateway/src/auth/apiKey.ts`) and compared using constant-time byte XOR comparison to prevent timing side-channels.
- Cached completions in Upstash Redis store **only the scrubbed version** of completions; rehydration occurs dynamically per request when `X-Aegis-Rehydrate: true` is supplied.

---

## 4. Known v1.0 Limitations
- Deterministic regex + checksum redaction cannot detect unstructured free-text person names or clinical diagnoses without NER/ML models (intentionally deferred to v2.0 due to the 10ms edge CPU budget).
- Clients handling regulated PHI/HIPAA workloads should treat AegisGate v1.0 as a defense-in-depth perimeter for prototyping rather than a standalone BAA replacement.
