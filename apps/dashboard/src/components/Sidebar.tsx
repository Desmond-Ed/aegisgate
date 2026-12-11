import {
  ActivityIcon,
  CodeIcon,
  CpuIcon,
  ShieldCheckIcon,
  TerminalIcon,
} from './Icons';

export type NavTab = 'overview' | 'playground' | 'circuits' | 'sdk';

interface SidebarProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  openCircuitCount: number;
  isDemo: boolean;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  hint: string;
  icon: typeof ActivityIcon;
}> = [
  { id: 'overview', label: 'Telemetry NOC', hint: 'Metrics & topology', icon: ActivityIcon },
  { id: 'playground', label: 'PII Inspector', hint: 'Live redaction & diff', icon: TerminalIcon },
  { id: 'circuits', label: 'Circuit Breakers', hint: 'Failover & chaos', icon: CpuIcon },
  { id: 'sdk', label: 'SDK & Config', hint: 'Connect OpenAI SDK', icon: CodeIcon },
];

export function Sidebar({ activeTab, onSelect, openCircuitCount, isDemo }: SidebarProps) {
  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-[#1E2736] bg-[#0B0F16] lg:w-60 lg:border-b-0 lg:border-r">
      {/* Brand header */}
      <div className="flex h-14 items-center gap-2.5 border-b border-[#1E2736] px-4">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
          <ShieldCheckIcon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-semibold tracking-tight text-slate-100">
              AegisGate
            </span>
            <span className="rounded bg-[#161F2E] px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-400">
              EDGE
            </span>
          </div>
          <div className="truncate font-mono text-[10px] text-slate-500">
            CF Workers · v1.0.0
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex gap-1 overflow-x-auto p-2 lg:flex-1 lg:flex-col lg:overflow-visible">
        <div className="hidden px-2.5 pb-1.5 pt-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-slate-500 lg:block">
          Operations
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`group relative flex shrink-0 items-center justify-between gap-2.5 rounded-md px-2.5 py-2 text-left transition ${
                active
                  ? 'bg-[#141C2B] text-slate-100 ring-1 ring-inset ring-sky-500/25'
                  : 'text-slate-400 hover:bg-[#111723] hover:text-slate-200'
              }`}
            >
              {active && (
                <span className="absolute inset-y-1.5 left-0 hidden w-0.5 rounded-r bg-sky-400 lg:block" />
              )}
              <div className="flex items-center gap-2.5">
                <Icon
                  className={`h-4 w-4 ${
                    active ? 'text-sky-400' : 'text-slate-500 group-hover:text-slate-300'
                  }`}
                />
                <div>
                  <div className="text-xs font-medium leading-tight">{item.label}</div>
                  <div className="hidden text-[10px] text-slate-500 lg:block">{item.hint}</div>
                </div>
              </div>
              {item.id === 'circuits' && openCircuitCount > 0 && (
                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-400 ring-1 ring-rose-500/30">
                  {openCircuitCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Edge Runtime Footer */}
      <div className="hidden border-t border-[#1E2736] p-3 lg:block">
        <div className="rounded-md border border-[#1E2736] bg-[#0E131B] p-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
              Data Plane
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {isDemo ? 'SIMULATED' : 'LIVE'}
            </span>
          </div>
          <div className="mt-2 space-y-1 font-mono text-[10px] text-slate-500">
            <div className="flex justify-between">
              <span>CPU Budget</span>
              <span className="text-slate-300 tabular-nums">&lt; 3.2ms / 10ms</span>
            </div>
            <div className="flex justify-between">
              <span>PII Engine</span>
              <span className="text-emerald-400">ReDoS-Safe</span>
            </div>
            <div className="flex justify-between">
              <span>Infra Cost</span>
              <span className="text-slate-300">$0.00 / mo</span>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
