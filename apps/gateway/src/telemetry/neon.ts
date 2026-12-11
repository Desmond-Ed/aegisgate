import { neon } from '@neondatabase/serverless';
import type {
  CircuitStatusItem,
  MetricsSummary,
  TelemetryLogEntry,
} from '@aegisgate/shared';
import type { GatewayEnv } from '../env.js';

interface MemoryTelemetryRecord extends TelemetryLogEntry {
  createdAtMs: number;
}

const MAX_MEMORY_LOGS = 500;
const memoryTelemetryBuffer: MemoryTelemetryRecord[] = [];

export function clearMemoryTelemetry(): void {
  memoryTelemetryBuffer.length = 0;
}

export async function recordTelemetry(
  env: GatewayEnv,
  entry: TelemetryLogEntry
): Promise<void> {
  // Always update local ring buffer for dev/single-isolate instant feedback
  memoryTelemetryBuffer.push({ ...entry, createdAtMs: Date.now() });
  if (memoryTelemetryBuffer.length > MAX_MEMORY_LOGS) {
    memoryTelemetryBuffer.shift();
  }

  if (!env.DATABASE_URL) return;

  try {
    const sql = neon(env.DATABASE_URL);
    await sql`
      INSERT INTO request_logs (
        api_key_id,
        virtual_model,
        served_provider,
        served_model,
        status_code,
        cache_hit,
        failover_count,
        pii_redacted_count,
        pii_categories,
        ttfb_ms,
        total_latency_ms,
        prompt_tokens,
        completion_tokens
      ) VALUES (
        ${entry.apiKeyId},
        ${entry.virtualModel},
        ${entry.servedProvider},
        ${entry.servedModel},
        ${entry.statusCode},
        ${entry.cacheHit},
        ${entry.failoverCount},
        ${entry.piiRedactedCount},
        ${entry.piiCategories},
        ${Math.max(0, Math.round(entry.ttfbMs))},
        ${Math.max(0, Math.round(entry.totalLatencyMs))},
        ${entry.promptTokens},
        ${entry.completionTokens}
      )
    `;
  } catch {
    // Non-blocking telemetry must never impact request execution
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

export async function fetchMetricsSummary(
  env: GatewayEnv,
  circuits: CircuitStatusItem[],
  windowHours: number = 24
): Promise<MetricsSummary> {
  if (env.DATABASE_URL) {
    try {
      const sql = neon(env.DATABASE_URL);
      const summaryRows = (await sql`
        SELECT
          COUNT(*)::int AS total_requests,
          COALESCE(AVG(CASE WHEN cache_hit THEN 1.0 ELSE 0.0 END), 0)::float AS cache_hit_ratio,
          COALESCE(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY total_latency_ms), 0)::float AS p50_ms,
          COALESCE(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY total_latency_ms), 0)::float AS p95_ms,
          COALESCE(AVG(CASE WHEN failover_count > 0 THEN 1.0 ELSE 0.0 END), 0)::float AS failover_rate,
          COALESCE(SUM(pii_redacted_count), 0)::int AS total_pii
        FROM request_logs
        WHERE created_at >= now() - (${windowHours} * interval '1 hour')
      `) as Array<{
        total_requests: number;
        cache_hit_ratio: number;
        p50_ms: number;
        p95_ms: number;
        failover_rate: number;
        total_pii: number;
      }>;

      const providerRows = (await sql`
        SELECT
          served_provider AS provider,
          COUNT(*)::int AS requests,
          COALESCE(AVG(total_latency_ms), 0)::float AS avg_latency_ms,
          COALESCE(AVG(CASE WHEN status_code >= 400 THEN 1.0 ELSE 0.0 END), 0)::float AS error_rate
        FROM request_logs
        WHERE created_at >= now() - (${windowHours} * interval '1 hour')
        GROUP BY served_provider
        ORDER BY requests DESC
      `) as Array<{
        provider: string;
        requests: number;
        avg_latency_ms: number;
        error_rate: number;
      }>;

      const piiRows = (await sql`
        SELECT cat, COUNT(*)::int AS cnt
        FROM request_logs, unnest(pii_categories) AS cat
        WHERE created_at >= now() - (${windowHours} * interval '1 hour')
        GROUP BY cat
      `) as Array<{ cat: string; cnt: number }>;

      const seriesRows = (await sql`
        SELECT
          to_char(date_trunc('hour', created_at), 'HH24:00') AS bucket,
          COUNT(*)::int AS requests,
          SUM(CASE WHEN cache_hit THEN 1 ELSE 0 END)::int AS cache_hits,
          SUM(CASE WHEN failover_count > 0 THEN 1 ELSE 0 END)::int AS failovers,
          COALESCE(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY total_latency_ms), 0)::float AS p50_ms,
          COALESCE(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY total_latency_ms), 0)::float AS p95_ms
        FROM request_logs
        WHERE created_at >= now() - (${windowHours} * interval '1 hour')
        GROUP BY date_trunc('hour', created_at)
        ORDER BY date_trunc('hour', created_at) ASC
      `) as Array<{
        bucket: string;
        requests: number;
        cache_hits: number;
        failovers: number;
        p50_ms: number;
        p95_ms: number;
      }>;

      const s = summaryRows[0];
      const piiByCategory: Record<string, number> = {};
      for (const row of piiRows) {
        piiByCategory[row.cat] = row.cnt;
      }

      return {
        windowHours,
        totalRequests: s?.total_requests ?? 0,
        cacheHitRatio: Number((s?.cache_hit_ratio ?? 0).toFixed(4)),
        p50LatencyMs: Math.round(s?.p50_ms ?? 0),
        p95LatencyMs: Math.round(s?.p95_ms ?? 0),
        failoverRate: Number((s?.failover_rate ?? 0).toFixed(4)),
        totalPiiRedacted: s?.total_pii ?? 0,
        piiByCategory,
        providerBreakdown: providerRows.map((r) => ({
          provider: r.provider,
          requests: r.requests,
          avgLatencyMs: Math.round(r.avg_latency_ms),
          errorRate: Number(r.error_rate.toFixed(4)),
        })),
        timeseries: seriesRows.map((r) => ({
          bucket: r.bucket,
          requests: r.requests,
          cacheHits: r.cache_hits,
          failovers: r.failovers,
          p50Ms: Math.round(r.p50_ms),
          p95Ms: Math.round(r.p95_ms),
        })),
        circuits,
      };
    } catch {
      // Fall through to in-memory telemetry if DB query fails
    }
  }

  return aggregateMemoryMetrics(circuits, windowHours);
}

function aggregateMemoryMetrics(
  circuits: CircuitStatusItem[],
  windowHours: number
): MetricsSummary {
  const cutoff = Date.now() - windowHours * 3600 * 1000;
  const rows = memoryTelemetryBuffer.filter((r) => r.createdAtMs >= cutoff);
  const totalRequests = rows.length;

  if (totalRequests === 0) {
    return {
      windowHours,
      totalRequests: 0,
      cacheHitRatio: 0,
      p50LatencyMs: 0,
      p95LatencyMs: 0,
      failoverRate: 0,
      totalPiiRedacted: 0,
      piiByCategory: {},
      providerBreakdown: [],
      timeseries: [],
      circuits,
    };
  }

  const latencies = rows.map((r) => r.totalLatencyMs).sort((a, b) => a - b);
  const cacheHits = rows.filter((r) => r.cacheHit).length;
  const failovers = rows.filter((r) => r.failoverCount > 0).length;
  const totalPiiRedacted = rows.reduce((sum, r) => sum + r.piiRedactedCount, 0);

  const piiByCategory: Record<string, number> = {};
  const providerMap = new Map<
    string,
    { requests: number; latencySum: number; errors: number }
  >();
  const bucketMap = new Map<
    string,
    { requests: number; cacheHits: number; failovers: number; latencies: number[] }
  >();

  for (const row of rows) {
    for (const cat of row.piiCategories) {
      piiByCategory[cat] = (piiByCategory[cat] ?? 0) + 1;
    }

    const pStat = providerMap.get(row.servedProvider) ?? {
      requests: 0,
      latencySum: 0,
      errors: 0,
    };
    pStat.requests += 1;
    pStat.latencySum += row.totalLatencyMs;
    if (row.statusCode >= 400) pStat.errors += 1;
    providerMap.set(row.servedProvider, pStat);

    const d = new Date(row.createdAtMs);
    const bucket = `${String(d.getUTCHours()).padStart(2, '0')}:00`;
    const bStat = bucketMap.get(bucket) ?? {
      requests: 0,
      cacheHits: 0,
      failovers: 0,
      latencies: [],
    };
    bStat.requests += 1;
    if (row.cacheHit) bStat.cacheHits += 1;
    if (row.failoverCount > 0) bStat.failovers += 1;
    bStat.latencies.push(row.totalLatencyMs);
    bucketMap.set(bucket, bStat);
  }

  return {
    windowHours,
    totalRequests,
    cacheHitRatio: Number((cacheHits / totalRequests).toFixed(4)),
    p50LatencyMs: Math.round(percentile(latencies, 50)),
    p95LatencyMs: Math.round(percentile(latencies, 95)),
    failoverRate: Number((failovers / totalRequests).toFixed(4)),
    totalPiiRedacted,
    piiByCategory,
    providerBreakdown: Array.from(providerMap.entries()).map(([provider, s]) => ({
      provider,
      requests: s.requests,
      avgLatencyMs: Math.round(s.latencySum / s.requests),
      errorRate: Number((s.errors / s.requests).toFixed(4)),
    })),
    timeseries: Array.from(bucketMap.entries()).map(([bucket, b]) => {
      const sorted = [...b.latencies].sort((a, bVal) => a - bVal);
      return {
        bucket,
        requests: b.requests,
        cacheHits: b.cacheHits,
        failovers: b.failovers,
        p50Ms: Math.round(percentile(sorted, 50)),
        p95Ms: Math.round(percentile(sorted, 95)),
      };
    }),
    circuits,
  };
}
