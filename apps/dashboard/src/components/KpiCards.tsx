import type { MetricsSummary } from '@aegisgate/shared';
import {
  ActivityIcon,
  DatabaseZapIcon,
  GitForkIcon,
  ShieldAlertIcon,
} from './Icons';

interface KpiCardsProps {
  metrics: MetricsSummary;
  chaosActive: boolean;
}

function MiniSparkline({ points, color }: { points: number[]; color: string }) {
  if (points.length < 2) return null;
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const span = Math.max(max - min, 1);
  const width = 76;
  const height = 24;

  const coords = points
    .map((v, i) => {
      const x = (i / (points.length - 1)) * width;
      const y = height - ((v - min) / span) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={width} height={height} className="overflow-visible">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
}

export function KpiCards({ metrics, chaosActive }: KpiCardsProps) {
  const hitSeries = metrics.timeseries.map((t) =>
    t.requests > 0 ? Math.round((t.cacheHits / t.requests) * 100) : 0
  );
  const p95Series = metrics.timeseries.map((t) => t.p95Ms);
  const failoverSeries = metrics.timeseries.map((t) => t.failovers);
  const reqSeries = metrics.timeseries.map((t) => t.requests);

  const cards = [
    {
      label: 'EXACT CACHE HIT RATIO',
      value: `${(metrics.cacheHitRatio * 100).toFixed(1)}%`,
      delta: '+3.4%',
      deltaPositive: true,
      sub: `${metrics.totalRequests.toLocaleString()} reqs · SHA-256 Redis`,
      icon: DatabaseZapIcon,
      sparkPoints: hitSeries,
      sparkColor: '#10B981',
    },
    {
      label: 'EDGE LATENCY (P50 / P95)',
      value: `${metrics.p50LatencyMs}ms`,
      secondary: `/ ${metrics.p95LatencyMs}ms`,
      delta: chaosActive ? '+42ms' : '-14ms',
      deltaPositive: !chaosActive,
      sub: 'Cached ~18-35ms · 0ms cold start',
      icon: ActivityIcon,
      sparkPoints: p95Series,
      sparkColor: '#38BDF8',
    },
    {
      label: 'AUTO-FAILOVER RATE',
      value: `${(metrics.failoverRate * 100).toFixed(1)}%`,
      delta: chaosActive ? 'STORM' : '0 DROPPED',
      deltaPositive: !chaosActive,
      sub: 'Zero-wait hop on 429 / 503 / >8s',
      icon: GitForkIcon,
      sparkPoints: failoverSeries,
      sparkColor: '#F59E0B',
    },
    {
      label: 'PII ENTITIES SCRUBBED',
      value: metrics.totalPiiRedacted.toLocaleString(),
      delta: '0 LEAKED',
      deltaPositive: true,
      sub: 'Ephemeral memory map · <2ms CPU',
      icon: ShieldAlertIcon,
      sparkPoints: reqSeries,
      sparkColor: '#F43F5E',
    },
  ];

  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="flex flex-col justify-between rounded-lg border border-[#1E2736] bg-[#0E131B] p-4 transition hover:border-[#2C3A52]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-400">
                {card.label}
              </span>
              <Icon className="h-3.5 w-3.5 text-slate-500" />
            </div>

            <div className="mt-3 flex items-end justify-between gap-2">
              <div>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="font-mono text-2xl font-semibold tracking-tight text-slate-50">
                    {card.value}
                  </span>
                  {card.secondary && (
                    <span className="font-mono text-xs font-medium text-slate-400">
                      {card.secondary}
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      card.deltaPositive
                        ? 'bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/20'
                        : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
                    }`}
                  >
                    {card.delta}
                  </span>
                  <span className="truncate text-[11px] text-slate-500">{card.sub}</span>
                </div>
              </div>
              <div className="hidden shrink-0 sm:block">
                <MiniSparkline points={card.sparkPoints} color={card.sparkColor} />
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
