import type { TimeWindow } from '../api/client';
import type { NavTab } from './Sidebar';
import { RefreshCwIcon, ZapIcon } from './Icons';

interface TopBarProps {
  activeTab: NavTab;
  windowHours: TimeWindow;
  onWindowChange: (w: TimeWindow) => void;
  chaosActive: boolean;
  onToggleChaos: () => void;
  loading: boolean;
  onRefresh: () => void;
  openCircuitCount: number;
}

const TAB_TITLES: Record<NavTab, { section: string; title: string }> = {
  overview: { section: 'Operations', title: 'Edge Telemetry & Routing NOC' },
  playground: { section: 'Security', title: 'PII Scrubber Inspector & Live Playground' },
  circuits: { section: 'Resilience', title: 'Distributed Circuit Breakers & Failover Chains' },
  sdk: { section: 'Integration', title: 'OpenAI SDK Quickstart & Gateway Config' },
};

const WINDOWS: Array<{ label: string; value: TimeWindow }> = [
  { label: '1H', value: 1 },
  { label: '6H', value: 6 },
  { label: '24H', value: 24 },
  { label: '7D', value: 168 },
];

export function TopBar({
  activeTab,
  windowHours,
  onWindowChange,
  chaosActive,
  onToggleChaos,
  loading,
  onRefresh,
  openCircuitCount,
}: TopBarProps) {
  const meta = TAB_TITLES[activeTab];

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#1E2736] bg-[#090C12]/90 px-4 backdrop-blur sm:px-6">
      {/* Left breadcrumb & status */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="hidden items-center gap-1.5 font-mono text-[11px] text-slate-500 sm:flex">
          <span>{meta.section}</span>
          <span>/</span>
        </div>
        <h1 className="truncate text-sm font-semibold tracking-tight text-slate-100">
          {meta.title}
        </h1>
        <span
          className={`hidden items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-medium md:inline-flex ${
            chaosActive || openCircuitCount > 1
              ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              chaosActive || openCircuitCount > 1 ? 'animate-pulse bg-amber-400' : 'bg-emerald-400'
            }`}
          />
          {chaosActive
            ? '429 STORM · FAILOVER ACTIVE'
            : openCircuitCount > 0
              ? `${openCircuitCount} CIRCUIT OPEN`
              : 'ALL UPSTREAMS NOMINAL'}
        </span>
      </div>

      {/* Right controls */}
      <div className="flex items-center gap-2">
        {/* Chaos Simulator toggle */}
        <button
          type="button"
          onClick={onToggleChaos}
          className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[11px] font-medium transition ${
            chaosActive
              ? 'border-rose-500/50 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
          }`}
          title="Simulate a Google AI Studio 429 rate-limit storm and watch traffic reroute"
        >
          <ZapIcon className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {chaosActive ? 'Stop 429 Chaos' : 'Simulate 429 Storm'}
          </span>
        </button>

        {/* Time window segmented control */}
        <div className="hidden items-center rounded border border-[#1E2736] bg-[#0E131B] p-0.5 sm:flex">
          {WINDOWS.map((w) => (
            <button
              key={w.value}
              type="button"
              onClick={() => onWindowChange(w.value)}
              className={`rounded px-2 py-0.5 font-mono text-[11px] font-medium transition ${
                windowHours === w.value
                  ? 'bg-[#1D283A] text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {w.label}
            </button>
          ))}
        </div>

        {/* Refresh */}
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#1E2736] bg-[#0E131B] text-slate-300 transition hover:border-slate-600 hover:text-white disabled:opacity-50"
          title="Refresh telemetry"
        >
          <RefreshCwIcon className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
    </header>
  );
}
