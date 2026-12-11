import { VIRTUAL_MODELS, type CircuitState, type CircuitStatusItem } from '@aegisgate/shared';

interface CircuitStatusProps {
  circuits: CircuitStatusItem[];
  onOverrideCircuit: (provider: string, model: string, nextState: CircuitState) => void;
}

export function CircuitStatus({ circuits, onOverrideCircuit }: CircuitStatusProps) {
  const findState = (provider: string, model: string): CircuitStatusItem | undefined =>
    circuits.find((c) => c.provider === provider && c.model === model);

  const stateBadge = (state: CircuitState) => {
    if (state === 'CLOSED') {
      return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
    }
    if (state === 'HALF_OPEN') {
      return 'border-amber-500/35 bg-amber-500/10 text-amber-300';
    }
    return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
  };

  return (
    <div className="space-y-4">
      {/* Virtual Tier Ordered Failover Chains */}
      <section className="rounded-lg border border-[#1E2736] bg-[#0E131B] p-4">
        <div className="mb-3">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            Virtual Model Failover Chains
          </h2>
          <p className="text-[11px] text-slate-500">
            Ordered multi-provider hops executed within a single HTTP request (max 3 hops · 8s TTFB cap)
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {Object.values(VIRTUAL_MODELS).map((def) => (
            <div
              key={def.id}
              className="rounded-md border border-[#1E2736] bg-[#090C12] p-3"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-sky-300">{def.id}</span>
                <span className="font-mono text-[10px] text-slate-500">
                  {def.chain.length} hops
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{def.description}</p>

              <div className="mt-3 space-y-1.5">
                {def.chain.map((target, idx) => {
                  const status = findState(target.provider, target.model)?.state ?? 'CLOSED';
                  return (
                    <div
                      key={`${target.provider}:${target.model}`}
                      className="flex items-center justify-between rounded border border-[#1A2230] bg-[#0E131B] px-2.5 py-1.5 font-mono text-[11px]"
                    >
                      <div className="min-w-0 truncate">
                        <span className="mr-1.5 text-[10px] text-slate-600">#{idx + 1}</span>
                        <span className="text-slate-300">{target.provider}</span>
                        <span className="text-slate-600">:</span>
                        <span className="text-slate-400">{target.model}</span>
                      </div>
                      <span
                        className={`ml-2 shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold ${stateBadge(
                          status
                        )}`}
                      >
                        {status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive Redis Circuit Breaker Matrix */}
      <section className="rounded-lg border border-[#1E2736] bg-[#0E131B] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Distributed Circuit Breaker Matrix (Upstash Redis)
            </h2>
            <p className="text-[11px] text-slate-500">
              Keyspace <code className="text-slate-300">cb:&#123;provider&#125;:&#123;model&#125;</code> — click Trip or Reset to test failover behavior live
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead>
              <tr className="border-b border-[#1E2736] text-[10px] uppercase text-slate-500">
                <th className="pb-2 pr-3 font-medium">Redis Key</th>
                <th className="pb-2 pr-3 font-medium">Provider</th>
                <th className="pb-2 pr-3 font-medium">State</th>
                <th className="pb-2 pr-3 font-medium">Cooldown TTL</th>
                <th className="pb-2 text-right font-medium">Chaos Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#151D2A] tabular-nums">
              {circuits.map((item) => (
                <tr key={`${item.provider}:${item.model}`} className="hover:bg-[#131A26]/70">
                  <td className="py-2.5 pr-3 text-slate-300">
                    cb:{item.provider}:{item.model}
                  </td>
                  <td className="py-2.5 pr-3 uppercase text-slate-400">{item.provider}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${stateBadge(
                        item.state
                      )}`}
                    >
                      {item.state}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-slate-400">
                    {item.ttlSeconds ? `${item.ttlSeconds}s` : '—'}
                  </td>
                  <td className="py-2.5 text-right">
                    {item.state === 'OPEN' ? (
                      <button
                        type="button"
                        onClick={() => onOverrideCircuit(item.provider, item.model, 'CLOSED')}
                        className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
                      >
                        Reset CLOSED
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOverrideCircuit(item.provider, item.model, 'OPEN')}
                        className="rounded border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-300 transition hover:bg-rose-500/20"
                      >
                        Trip 429
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
