import type { MetricsSummary } from '@aegisgate/shared';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

interface MetricsChartsProps {
  metrics: MetricsSummary;
}

export function MetricsCharts({ metrics }: MetricsChartsProps) {
  const totalProviderReqs = Math.max(
    1,
    metrics.providerBreakdown.reduce((sum, p) => sum + p.requests, 0)
  );
  const piiEntries = Object.entries(metrics.piiByCategory).sort((a, b) => b[1] - a[1]);
  const maxPii = Math.max(1, ...piiEntries.map(([, c]) => c));

  return (
    <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* Latency Percentiles */}
      <div className="rounded-lg border border-[#1E2736] bg-[#0E131B] p-4 xl:col-span-7">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Latency Percentiles (P50 / P95)
            </h2>
            <p className="text-[11px] text-slate-500">
              End-to-end edge completion latency across cached &amp; upstream paths
            </p>
          </div>
          <div className="flex items-center gap-3 font-mono text-[10px]">
            <span className="flex items-center gap-1.5 text-sky-400">
              <span className="h-2 w-2 rounded-sm bg-sky-400" /> P95 ms
            </span>
            <span className="flex items-center gap-1.5 text-emerald-400">
              <span className="h-2 w-2 rounded-sm bg-emerald-400" /> P50 ms
            </span>
          </div>
        </div>
        <div className="h-60">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={metrics.timeseries} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="p95Fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#38BDF8" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#38BDF8" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="p50Fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10B981" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="2 4" stroke="#1E2736" vertical={false} />
              <XAxis
                dataKey="bucket"
                stroke="#64748B"
                tick={{ fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                stroke="#64748B"
                tick={{ fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={false}
                tickLine={false}
                unit="ms"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0B0F16',
                  borderColor: '#283548',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontFamily: 'JetBrains Mono',
                }}
              />
              <Area
                type="monotone"
                dataKey="p95Ms"
                name="P95"
                stroke="#38BDF8"
                strokeWidth={1.75}
                fill="url(#p95Fill)"
              />
              <Area
                type="monotone"
                dataKey="p50Ms"
                name="P50"
                stroke="#10B981"
                strokeWidth={1.75}
                fill="url(#p50Fill)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Request Volume vs Cache Hits & Failovers */}
      <div className="rounded-lg border border-[#1E2736] bg-[#0E131B] p-4 xl:col-span-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Throughput &amp; Failover Volume
            </h2>
            <p className="text-[11px] text-slate-500">
              Requests served vs. Redis cache hits &amp; 429 failovers
            </p>
          </div>
          <div className="flex items-center gap-2.5 font-mono text-[10px]">
            <span className="text-slate-400">Total</span>
            <span className="text-emerald-400">Cache</span>
            <span className="text-amber-400">Failover</span>
          </div>
        </div>
        <div className="h-60">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={metrics.timeseries} margin={{ top: 6, right: 4, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="2 4" stroke="#1E2736" vertical={false} />
              <XAxis
                dataKey="bucket"
                stroke="#64748B"
                tick={{ fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                stroke="#64748B"
                tick={{ fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: 'rgba(148, 163, 184, 0.06)' }}
                contentStyle={{
                  backgroundColor: '#0B0F16',
                  borderColor: '#283548',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontFamily: 'JetBrains Mono',
                }}
              />
              <Bar dataKey="requests" name="Requests" fill="#334155" radius={[3, 3, 0, 0]} />
              <Bar dataKey="cacheHits" name="Cache Hits" fill="#10B981" radius={[3, 3, 0, 0]} />
              <Bar dataKey="failovers" name="Failovers" fill="#F59E0B" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Provider Telemetry Data Table */}
      <div className="rounded-lg border border-[#1E2736] bg-[#0E131B] p-4 xl:col-span-7">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            Provider Routing Breakdown
          </h2>
          <span className="font-mono text-[10px] text-slate-500">
            Aggregated via Neon Postgres
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead>
              <tr className="border-b border-[#1E2736] text-[10px] uppercase text-slate-500">
                <th className="pb-2 font-medium">Provider</th>
                <th className="pb-2 font-medium">Traffic Share</th>
                <th className="pb-2 text-right font-medium">Requests</th>
                <th className="pb-2 text-right font-medium">Avg Latency</th>
                <th className="pb-2 text-right font-medium">Error Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#161E2B] tabular-nums">
              {metrics.providerBreakdown.map((row) => {
                const sharePct = (row.requests / totalProviderReqs) * 100;
                const barColor =
                  row.provider === 'cache'
                    ? 'bg-emerald-400'
                    : row.provider === 'google'
                      ? 'bg-sky-400'
                      : row.provider === 'groq'
                        ? 'bg-amber-400'
                        : 'bg-indigo-400';

                return (
                  <tr key={row.provider} className="hover:bg-[#131A26]/70">
                    <td className="py-2.5 font-semibold uppercase text-slate-200">
                      {row.provider}
                    </td>
                    <td className="w-40 py-2.5 pr-4">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#1A2230]">
                          <div
                            className={`h-full rounded-full ${barColor}`}
                            style={{ width: `${Math.max(4, sharePct)}%` }}
                          />
                        </div>
                        <span className="w-10 text-right text-[11px] text-slate-400">
                          {sharePct.toFixed(0)}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 text-right text-slate-300">
                      {row.requests.toLocaleString()}
                    </td>
                    <td className="py-2.5 text-right text-slate-300">{row.avgLatencyMs}ms</td>
                    <td className="py-2.5 text-right">
                      <span
                        className={
                          row.errorRate > 0.05
                            ? 'text-amber-400'
                            : row.errorRate === 0
                              ? 'text-emerald-400'
                              : 'text-slate-300'
                        }
                      >
                        {(row.errorRate * 100).toFixed(2)}%
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* PII Redaction Audit Counters */}
      <div className="rounded-lg border border-[#1E2736] bg-[#0E131B] p-4 xl:col-span-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            PII Entities Blocked by Category
          </h2>
          <span className="rounded bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] text-rose-300">
            0 RAW VALUES STORED
          </span>
        </div>
        <div className="space-y-2.5">
          {piiEntries.map(([category, count]) => (
            <div key={category} className="space-y-1">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-slate-300">{category}</span>
                <span className="tabular-nums text-slate-400">{count.toLocaleString()}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1A2230]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400"
                  style={{ width: `${Math.max(4, (count / maxPii) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
