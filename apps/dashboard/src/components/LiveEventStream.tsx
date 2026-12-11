import type { RequestLogEvent } from '../api/client';

interface LiveEventStreamProps {
  events: RequestLogEvent[];
}

export function LiveEventStream({ events }: LiveEventStreamProps) {
  return (
    <section className="rounded-lg border border-[#1E2736] bg-[#0E131B] p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-sky-400" />
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            Live Edge Request Tail
          </h2>
        </div>
        <span className="font-mono text-[10px] text-slate-500">
          Zero-PII telemetry stream (metadata only)
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left font-mono text-[11px]">
          <thead>
            <tr className="border-b border-[#1E2736] text-[10px] uppercase text-slate-500">
              <th className="pb-2 pr-3 font-medium">Timestamp</th>
              <th className="pb-2 pr-3 font-medium">Tier</th>
              <th className="pb-2 pr-3 font-medium">Served By</th>
              <th className="pb-2 pr-3 font-medium">Cache</th>
              <th className="pb-2 pr-3 font-medium">Failover</th>
              <th className="pb-2 pr-3 font-medium">PII Scrubbed</th>
              <th className="pb-2 text-right font-medium">TTFB / Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#151D2A] tabular-nums">
            {events.map((ev) => (
              <tr key={ev.id} className="hover:bg-[#131A26]/80">
                <td className="py-2 pr-3 text-slate-400">{ev.timestamp}</td>
                <td className="py-2 pr-3 text-slate-200">{ev.virtualModel}</td>
                <td className="py-2 pr-3">
                  <span className="text-sky-300">{ev.provider}</span>
                  <span className="text-slate-600">:</span>
                  <span className="text-slate-400">{ev.servedModel}</span>
                </td>
                <td className="py-2 pr-3">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      ev.cache === 'HIT'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : ev.cache === 'BYPASS'
                          ? 'bg-slate-800 text-slate-400'
                          : 'bg-sky-500/10 text-sky-300'
                    }`}
                  >
                    {ev.cache}
                  </span>
                </td>
                <td className="py-2 pr-3">
                  {ev.failoverCount > 0 ? (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                      +{ev.failoverCount} HOP
                    </span>
                  ) : (
                    <span className="text-slate-600">—</span>
                  )}
                </td>
                <td className="py-2 pr-3">
                  {ev.piiCount > 0 ? (
                    <span className="text-rose-300">
                      {ev.piiCount} ({ev.piiCategories.slice(0, 2).join(', ')})
                    </span>
                  ) : (
                    <span className="text-slate-600">0</span>
                  )}
                </td>
                <td className="py-2 text-right text-slate-300">
                  {ev.ttfbMs}ms <span className="text-slate-600">/</span> {ev.totalMs}ms
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
