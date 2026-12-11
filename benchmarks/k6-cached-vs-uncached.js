import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Rate } from 'k6/metrics';

const cachedLatency = new Trend('aegis_cached_latency_ms');
const uncachedLatency = new Trend('aegis_uncached_latency_ms');
const cacheHitRate = new Rate('aegis_cache_hit_rate');

export const options = {
  scenarios: {
    cached_hot_path: {
      executor: 'constant-vus',
      vus: 10,
      duration: '30s',
      exec: 'cachedRequest',
    },
    uncached_cold_path: {
      executor: 'constant-vus',
      vus: 3,
      duration: '30s',
      exec: 'uncachedRequest',
    },
  },
  thresholds: {
    aegis_cached_latency_ms: ['p(95)<120'],
    http_req_failed: ['rate<0.05'],
  },
};

const BASE_URL = __ENV.AEGIS_URL || 'http://localhost:8787';
const API_KEY = __ENV.AEGIS_API_KEY || 'ag_dev_local_key';

export function cachedRequest() {
  const payload = JSON.stringify({
    model: 'aegis/fast',
    temperature: 0,
    messages: [{ role: 'user', content: 'Explain circuit breakers in one sentence.' }],
  });

  const res = http.post(`${BASE_URL}/v1/chat/completions`, payload, {
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
    },
  });

  check(res, { 'status is 200': (r) => r.status === 200 });
  const isHit = res.headers['X-Aegis-Cache'] === 'HIT';
  cacheHitRate.add(isHit);
  if (isHit) {
    cachedLatency.add(res.timings.duration);
  }
  sleep(0.2);
}

export function uncachedRequest() {
  const payload = JSON.stringify({
    model: 'aegis/fast',
    temperature: 0.1,
    messages: [{ role: 'user', content: `Summarize request nonce ${Date.now()}-${__VU}` }],
  });

  const res = http.post(`${BASE_URL}/v1/chat/completions`, payload, {
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
      'X-Aegis-No-Cache': 'true',
    },
  });

  check(res, { 'status is 200': (r) => r.status === 200 });
  uncachedLatency.add(res.timings.duration);
  sleep(0.5);
}
