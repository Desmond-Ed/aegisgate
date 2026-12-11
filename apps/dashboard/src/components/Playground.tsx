import { useMemo, useState } from 'react';
import { VIRTUAL_MODEL_IDS, type VirtualModelId } from '@aegisgate/shared';
import {
  analyzePiiPreview,
  runPlaygroundPrompt,
  type PlaygroundResult,
  type RequestLogEvent,
} from '../api/client';
import { PlayIcon, ShieldAlertIcon, TerminalIcon } from './Icons';

interface PlaygroundProps {
  chaosActive: boolean;
  onRequestLogged: (event: RequestLogEvent) => void;
}

const PRESETS = [
  {
    label: 'Healthtech Intake',
    prompt:
      'Draft a telehealth reminder for patient john@clinic.org (phone +2348012345678, SSN 123-45-6789) confirming their cardiology follow-up tomorrow at 10:00 AM.',
  },
  {
    label: 'Fintech Payment',
    prompt:
      'Refund dispute from billing@acme.io for card 4532-0151-1283-0366 initiated from client IP 192.168.1.42. Summarize next steps.',
  },
  {
    label: 'DevOps Secret Leak',
    prompt:
      'Debug this auth failure using token sk-proj-abc123XYZ78901234567890 and callback admin@prod-cluster.io on host 10.0.4.18.',
  },
];

const CATEGORY_COLORS: Record<string, string> = {
  EMAIL: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  PHONE: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  SSN_NIN: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  CREDIT_CARD: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/35',
  SECRET_KEY: 'bg-red-500/20 text-red-300 border-red-500/40',
  IPV4: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35',
};

function ToggleSwitch({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex items-center gap-2.5 rounded-md border border-[#1E2736] bg-[#0B0F16] px-2.5 py-1.5 text-left transition hover:border-[#2C3A52]"
    >
      <span
        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition ${
          checked ? 'bg-sky-500' : 'bg-slate-700'
        }`}
      >
        <span
          className={`inline-block h-3 w-3 transform rounded-full bg-white transition ${
            checked ? 'translate-x-3.5' : 'translate-x-0.5'
          }`}
        />
      </span>
      <div>
        <div className="font-mono text-[11px] font-medium text-slate-200">{label}</div>
        <div className="text-[10px] text-slate-500">{hint}</div>
      </div>
    </button>
  );
}

export function Playground({ chaosActive, onRequestLogged }: PlaygroundProps) {
  const [model, setModel] = useState<VirtualModelId>('aegis/balanced');
  const [prompt, setPrompt] = useState(PRESETS[0].prompt);
  const [rehydrate, setRehydrate] = useState(true);
  const [noCache, setNoCache] = useState(false);
  const [stream, setStream] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PlaygroundResult | null>(null);
  const [streaming, setStreaming] = useState<{ content: string; ttfbMs: number } | null>(
    null
  );

  const livePreview = useMemo(() => analyzePiiPreview(prompt), [prompt]);

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim()) return;
    setRunning(true);
    setResult(null);
    if (stream) setStreaming({ content: '', ttfbMs: 0 });
    try {
      const res = await runPlaygroundPrompt({
        model,
        prompt,
        rehydrate,
        noCache,
        stream,
        chaosActive,
        onDelta: stream
          ? (content, meta) => setStreaming({ content, ttfbMs: meta.ttfbMs })
          : undefined,
      });
      setResult(res);

      const now = new Date();
      const ts = now.toISOString().slice(11, 23);
      onRequestLogged({
        id: `req_${Math.random().toString(16).slice(2, 8)}`,
        timestamp: ts,
        virtualModel: model,
        provider: res.provider,
        servedModel: res.model,
        status: 200,
        cache: res.cache,
        failoverCount: res.failoverCount,
        piiCount: res.piiRedacted,
        piiCategories: Array.from(new Set(res.spans.map((s) => s.category))),
        ttfbMs: res.ttfbMs,
        totalMs: res.latencyMs,
      });
    } finally {
      setRunning(false);
      setStreaming(null);
    }
  }

  // Render inline highlighted prompt segments
  const highlightedSegments = useMemo(() => {
    const nodes: Array<{ text: string; category?: string; placeholder?: string }> = [];
    let cursor = 0;
    for (const span of livePreview.spans) {
      if (span.start > cursor) {
        nodes.push({ text: prompt.slice(cursor, span.start) });
      }
      nodes.push({
        text: span.original,
        category: span.category,
        placeholder: span.placeholder,
      });
      cursor = span.end;
    }
    if (cursor < prompt.length) {
      nodes.push({ text: prompt.slice(cursor) });
    }
    return nodes;
  }, [prompt, livePreview.spans]);

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* Left Pane: Request Composer & Live Pre-Flight PII Scanner */}
      <section className="flex flex-col gap-4 rounded-lg border border-[#1E2736] bg-[#0E131B] p-4 xl:col-span-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TerminalIcon className="h-4 w-4 text-sky-400" />
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Request Composer
            </h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setPrompt(p.prompt)}
                className="rounded border border-[#1E2736] bg-[#0B0F16] px-2 py-0.5 font-mono text-[10px] text-slate-400 transition hover:border-sky-500/40 hover:text-sky-300"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleRun} className="space-y-4">
          {/* Virtual Model Tier Selector */}
          <div>
            <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-500">
              Virtual Model Routing Tier
            </div>
            <div className="grid grid-cols-3 gap-1.5 rounded-md border border-[#1E2736] bg-[#090C12] p-1">
              {VIRTUAL_MODEL_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setModel(id)}
                  className={`rounded py-1.5 font-mono text-[11px] font-medium transition ${
                    model === id
                      ? 'bg-[#172234] text-sky-300 ring-1 ring-sky-500/30'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {id}
                </button>
              ))}
            </div>
          </div>

          {/* Prompt Editor */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                User Prompt (Raw Input)
              </span>
              <span className="font-mono text-[10px] text-rose-400">
                {livePreview.spans.length} PII token(s) detected live
              </span>
            </div>
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full rounded-md border border-[#1E2736] bg-[#090C12] p-3 font-mono text-xs leading-relaxed text-slate-100 focus:border-sky-500/60 focus:outline-none"
              placeholder="Enter text with emails, phones, SSN/NIN, credit cards, IPs, or API keys..."
            />
          </div>

          {/* Live Inline Highlighted PII Preview */}
          <div className="rounded-md border border-[#1E2736] bg-[#090C12] p-3">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                <ShieldAlertIcon className="h-3.5 w-3.5 text-rose-400" />
                Pre-Flight Edge PII Inspection
              </span>
              <span className="font-mono text-[10px] text-slate-500">Deterministic · &lt;2ms</span>
            </div>
            <div className="font-mono text-xs leading-6 text-slate-300">
              {highlightedSegments.map((seg, i) =>
                seg.category ? (
                  <span
                    key={i}
                    title={`Replaced with ${seg.placeholder}`}
                    className={`mx-0.5 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${
                      CATEGORY_COLORS[seg.category] ??
                      'border-slate-600 bg-slate-800 text-slate-200'
                    }`}
                  >
                    <span className="line-through opacity-75">{seg.text}</span>
                    <span className="font-semibold">{seg.placeholder}</span>
                  </span>
                ) : (
                  <span key={i}>{seg.text}</span>
                )
              )}
            </div>
          </div>

          {/* Header Controls */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <ToggleSwitch
              checked={rehydrate}
              onChange={setRehydrate}
              label="X-Aegis-Rehydrate"
              hint="Restore tokens in response"
            />
            <ToggleSwitch
              checked={noCache}
              onChange={setNoCache}
              label="X-Aegis-No-Cache"
              hint="Force upstream execution"
            />
            <ToggleSwitch
              checked={stream}
              onChange={setStream}
              label="Stream SSE"
              hint="Token-by-token output"
            />
          </div>

          <button
            type="submit"
            disabled={running}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-sky-500 px-4 py-2 font-mono text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            <PlayIcon className="h-3.5 w-3.5" />
            {running ? 'Executing Edge Pipeline...' : 'Dispatch POST /v1/chat/completions'}
          </button>
        </form>
      </section>

      {/* Right Pane: Edge Waterfall, Transparency Headers & Diff */}
      <section className="flex flex-col gap-4 rounded-lg border border-[#1E2736] bg-[#0E131B] p-4 xl:col-span-6">
        <div className="flex items-center justify-between">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            Edge Execution Inspector
          </h2>
          {result && (
            <span className="rounded bg-[#141C2B] px-2 py-0.5 font-mono text-[10px] text-sky-300 tabular-nums">
              {result.latencyMs}ms total · TTFB {result.ttfbMs}ms ·{' '}
              {result.isDemo ? 'SIMULATED' : 'LIVE WORKER'}
            </span>
          )}
        </div>

        {!result && !streaming ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-md border border-dashed border-[#1E2736] bg-[#090C12] p-8 text-center">
            <TerminalIcon className="h-8 w-8 text-slate-600" />
            <div className="mt-3 font-mono text-xs font-medium text-slate-300">
              Awaiting Edge Request
            </div>
            <p className="mt-1 max-w-sm text-[11px] text-slate-500">
              Dispatch a prompt on the left to inspect the exact scrubbed upstream payload, latency waterfall, and <code className="text-slate-300">X-Aegis-*</code> transparency headers.
            </p>
          </div>
        ) : !result && streaming ? (
          <div className="flex flex-1 flex-col gap-2">
            <div className="flex items-center justify-between rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-sky-300">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />
                Live SSE · streaming tokens
              </span>
              <span className="tabular-nums">TTFB {streaming.ttfbMs}ms</span>
            </div>
            <pre className="flex-1 whitespace-pre-wrap rounded-md border border-[#1E2736] bg-[#090C12] p-3 font-mono text-[11px] leading-relaxed text-slate-200">
              {streaming.content}
              <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-sky-400 align-middle" />
            </pre>
          </div>
        ) : result ? (
          <div className="space-y-4">
            {/* Edge Latency Waterfall */}
            <div className="rounded-md border border-[#1E2736] bg-[#090C12] p-3">
              <div className="mb-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-slate-400">
                <span>Edge Latency Waterfall</span>
                <span className="tabular-nums text-slate-300">
                  {result.latencyMs}ms total · TTFB {result.ttfbMs}ms
                </span>
              </div>
              <div className="space-y-1.5 font-mono text-[11px]">
                {[
                  { label: 'Auth & Sliding Window', ms: result.waterfall.authMs, color: 'bg-sky-400' },
                  { label: 'Deterministic PII Scrub', ms: result.waterfall.piiMs, color: 'bg-rose-400' },
                  { label: 'Upstash Redis Lookup', ms: result.waterfall.cacheMs, color: 'bg-emerald-400' },
                  { label: `Upstream (${result.provider})`, ms: result.waterfall.upstreamMs, color: 'bg-amber-400' },
                  ...(result.streamed
                    ? [
                        {
                          label: 'SSE Token Stream',
                          ms: Math.max(0, result.latencyMs - result.ttfbMs),
                          color: 'bg-violet-400',
                        },
                      ]
                    : []),
                ].map((stage) => {
                  const pct = Math.max(2, (stage.ms / Math.max(1, result.latencyMs)) * 100);
                  return (
                    <div key={stage.label} className="grid grid-cols-12 items-center gap-2">
                      <span className="col-span-5 truncate text-slate-400">{stage.label}</span>
                      <div className="col-span-5 h-2 overflow-hidden rounded-sm bg-[#161E2B]">
                        <div className={`h-full ${stage.color}`} style={{ width: `${pct}%` }} />
                      </div>
                      <span className="col-span-2 text-right tabular-nums text-slate-300">
                        {stage.ms}ms
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* HTTP Transparency Headers */}
            <div className="rounded-md border border-[#1E2736] bg-[#090C12] p-3">
              <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                HTTP Response Transparency Headers
              </div>
              <div className="grid grid-cols-1 gap-1.5 font-mono text-[11px] sm:grid-cols-2">
                <div className="flex justify-between rounded bg-[#0E131B] px-2 py-1">
                  <span className="text-slate-500">X-Aegis-Provider</span>
                  <span className="font-semibold text-sky-300">{result.provider}</span>
                </div>
                <div className="flex justify-between rounded bg-[#0E131B] px-2 py-1">
                  <span className="text-slate-500">X-Aegis-Model</span>
                  <span className="truncate pl-2 text-slate-200">{result.model}</span>
                </div>
                <div className="flex justify-between rounded bg-[#0E131B] px-2 py-1">
                  <span className="text-slate-500">X-Aegis-Cache</span>
                  <span className="font-semibold text-emerald-300">{result.cache}</span>
                </div>
                <div className="flex justify-between rounded bg-[#0E131B] px-2 py-1">
                  <span className="text-slate-500">X-Aegis-PII-Redacted</span>
                  <span className="font-semibold text-rose-300">{result.piiRedacted}</span>
                </div>
                <div className="flex justify-between rounded bg-[#0E131B] px-2 py-1 sm:col-span-2">
                  <span className="text-slate-500">X-Aegis-Failover-Count</span>
                  <span
                    className={
                      result.failoverCount > 0
                        ? 'font-semibold text-amber-300'
                        : 'text-slate-300'
                    }
                  >
                    {result.failoverCount}
                  </span>
                </div>
              </div>
            </div>

            {/* Scrubbed Upstream vs Final Output */}
            <div className="space-y-3">
              <div>
                <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-amber-400">
                  Payload Sent to Upstream LLM (Zero Raw PII)
                </div>
                <pre className="whitespace-pre-wrap rounded-md border border-amber-500/20 bg-[#090C12] p-3 font-mono text-[11px] leading-relaxed text-amber-200/90">
                  {result.redactedPreview}
                </pre>
              </div>
              <div>
                <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-emerald-400">
                  Client Response ({rehydrate ? 'Rehydrated In-Memory' : 'Placeholders Kept'})
                </div>
                <pre className="whitespace-pre-wrap rounded-md border border-[#1E2736] bg-[#090C12] p-3 font-mono text-[11px] leading-relaxed text-slate-200">
                  {result.content}
                </pre>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
