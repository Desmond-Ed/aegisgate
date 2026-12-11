import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const failoversObserved = new Counter('aegis_failovers_observed');
const piiRedactedTotal = new Counter('aegis_pii_redacted_total');

export const options = {
  stages: [
    { duration: '15s', target: 15 },
    { duration: '30s', target: 30 },
    { duration: '15s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.10'],
  },
};

const BASE_URL = __ENV.AEGIS_URL || 'http://localhost:8787';
const API_KEY = __ENV.AEGIS_API_KEY || 'ag_dev_local_key';

export default function () {
  const payload = JSON.stringify({
    model: 'aegis/balanced',
    temperature: 0.1,
    messages: [
      {
        role: 'user',
        content: `Triage note for patient${__VU}@clinic.org (+2348012345678): check vitals #${__ITER}`,
      },
    ],
  });

  const res = http.post(`${BASE_URL}/v1/chat/completions`, payload, {
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
      'X-Aegis-No-Cache': 'true',
      'X-Aegis-Rehydrate': 'true',
    },
  });

  check(res, {
    'served successfully or rate-limited cleanly': (r) => r.status === 200 || r.status === 429,
    'PII header present': (r) => Number(r.headers['X-Aegis-PII-Redacted'] || 0) >= 2,
  });

  const hops = Number(res.headers['X-Aegis-Failover-Count'] || 0);
  if (hops > 0) failoversObserved.add(hops);

  const pii = Number(res.headers['X-Aegis-PII-Redacted'] || 0);
  if (pii > 0) piiRedactedTotal.add(pii);

  sleep(0.3);
}
