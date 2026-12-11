import type { CircuitStatusItem } from '@aegisgate/shared';

interface RoutingTopologyProps {
  circuits: CircuitStatusItem[];
  chaosActive: boolean;
  cacheHitRatio: number;
}

export function RoutingTopology({
  circuits,
  chaosActive,
  cacheHitRatio,
}: RoutingTopologyProps) {
  const providerHealth = (provider: 'google' | 'groq' | 'openrouter') => {
    const items = circuits.filter((c) => c.provider === provider);
    const openCount = items.filter((c) => c.state === 'OPEN').length;
    const halfOpenCount = items.filter((c) => c.state === 'HALF_OPEN').length;
    if (openCount === items.length && items.length > 0) return 'OPEN';
    if (openCount > 0 || halfOpenCount > 0) return 'DEGRADED';
    return 'CLOSED';
  };

  const googleStatus = providerHealth('google');
  const groqStatus = providerHealth('groq');
  const openrouterStatus = providerHealth('openrouter');

  const statusColor = (status: string) => {
    if (status === 'CLOSED') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
    if (status === 'DEGRADED') return 'border-amber-500/35 bg-amber-500/10 text-amber-300';
    return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
  };

  const dotColor = (status: string) => {
    if (status === 'CLOSED') return 'bg-emerald-400';
    if (status === 'DEGRADED') return 'bg-amber-400';
    return 'bg-rose-400 animate-pulse';
  };

  return (
    <section className="rounded-lg border border-[#1E2736] bg-[#0E131B] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            Edge Request Pipeline &amp; Failover Topology
          </h2>
          <p className="text-[11px] text-slate-500">
            Real-time Cloudflare Worker execution path — PII scrubbing executes before cache &amp; upstream dispatch
          </p>
        </div>
        <div className="flex items-center gap-3 font-mono text-[10px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> CLOSED
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> HALF_OPEN / DEGRADED
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-400" /> OPEN (BYPASSED)
          </span>
        </div>
      </div>

      <div className="noc-grid-bg overflow-x-auto rounded-md border border-[#1A2230] bg-[#090C12] p-4">
        <div className="flex min-w-[760px] items-center justify-between gap-2">
          {/* Stage 1: Client */}
          <div className="w-36 rounded-md border border-[#253145] bg-[#0E131B] p-2.5">
            <div className="font-mono text-[10px] text-sky-400">INGRESS</div>
            <div className="mt-0.5 text-xs font-semibold text-slate-100">OpenAI SDK</div>
            <div className="mt-1 font-mono text-[10px] text-slate-500">POST /v1/chat/*</div>
          </div>

          <div className="h-px flex-1 bg-gradient-to-r from-sky-500/60 to-sky-500/30" />

          {/* Stage 2: Auth & PII */}
          <div className="w-44 rounded-md border border-[#253145] bg-[#0E131B] p-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] text-rose-400">SECURITY</span>
              <span className="font-mono text-[10px] text-slate-400">&lt;2ms</span>
            </div>
            <div className="mt-0.5 text-xs font-semibold text-slate-100">Auth + PII Scrubber</div>
            <div className="mt-1 font-mono text-[10px] text-slate-500">
              SHA-256 · Luhn · ReDoS-safe
            </div>
          </div>

          <div className="h-px flex-1 bg-gradient-to-r from-sky-500/40 to-emerald-500/50" />

          {/* Stage 3: Redis Exact Cache */}
          <div className="w-44 rounded-md border border-emerald-500/30 bg-[#0E131B] p-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] text-emerald-400">UPSTASH REDIS</span>
              <span className="font-mono text-[10px] text-emerald-300 tabular-nums">
                {(cacheHitRatio * 100).toFixed(0)}% HIT
              </span>
            </div>
            <div className="mt-0.5 text-xs font-semibold text-slate-100">Exact Cache &amp; RL</div>
            <div className="mt-1 font-mono text-[10px] text-slate-500">
              HIT → 18ms · MISS → Router
            </div>
          </div>

          <div className="flex w-10 flex-col items-center justify-center">
            <div className="h-px w-full bg-amber-500/50" />
            <span className="mt-1 font-mono text-[9px] text-slate-500">MISS</span>
          </div>

          {/* Stage 4: Upstream Provider Pool */}
          <div className="flex w-60 flex-col gap-2">
            {[
              {
                name: 'Google AI Studio',
                tier: 'Primary',
                models: 'Gemini 4 Hydrogen / 3.8 Flash',
                status: googleStatus,
                activeRoute: !chaosActive && googleStatus !== 'OPEN',
              },
              {
                name: 'Groq Free Pool',
                tier: 'Failover 1',
                models: 'Llama 3.1 8B / GPT-OSS',
                status: groqStatus,
                activeRoute: chaosActive && groqStatus !== 'OPEN',
              },
              {
                name: 'OpenRouter :free',
                tier: 'Failover 2',
                models: 'openrouter/free · Qwen 3.8',
                status: openrouterStatus,
                activeRoute: chaosActive && groqStatus === 'OPEN',
              },
            ].map((node) => (
              <div
                key={node.name}
                className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 transition ${
                  node.activeRoute
                    ? 'border-sky-500/45 bg-[#121D2E]'
                    : 'border-[#1E2736] bg-[#0E131B]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className={`h-1.5 w-1.5 rounded-full ${dotColor(node.status)}`} />
                    <span className="truncate text-[11px] font-semibold text-slate-100">
                      {node.name}
                    </span>
                  </div>
                  <div className="truncate font-mono text-[10px] text-slate-500">
                    {node.tier} · {node.models}
                  </div>
                </div>
                <span
                  className={`ml-2 shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${statusColor(
                    node.status
                  )}`}
                >
                  {node.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
