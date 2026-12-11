import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CircuitState, MetricsSummary } from '@aegisgate/shared';
import {
  INITIAL_LOG_EVENTS,
  buildDemoMetrics,
  loadMetricsSummary,
  overrideCircuit,
  type RequestLogEvent,
  type TimeWindow,
} from './api/client';
import { Sidebar, type NavTab } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { KpiCards } from './components/KpiCards';
import { RoutingTopology } from './components/RoutingTopology';
import { MetricsCharts } from './components/MetricsCharts';
import { LiveEventStream } from './components/LiveEventStream';
import { Playground } from './components/Playground';
import { CircuitStatus } from './components/CircuitStatus';
import { SdkConfigView } from './components/SdkConfigView';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [windowHours, setWindowHours] = useState<TimeWindow>(24);
  const [metrics, setMetrics] = useState<MetricsSummary>(() => buildDemoMetrics(24));
  const [isDemo, setIsDemo] = useState(true);
  const [loading, setLoading] = useState(false);
  const [chaosActive, setChaosActive] = useState(false);
  const [circuitOverrides, setCircuitOverrides] = useState<Record<string, CircuitState>>({});
  const [logEvents, setLogEvents] = useState<RequestLogEvent[]>(INITIAL_LOG_EVENTS);

  const refresh = useCallback(async (w: TimeWindow = windowHours) => {
    setLoading(true);
    try {
      const result = await loadMetricsSummary(w);
      setMetrics(result.data);
      setIsDemo(result.isDemo);
    } finally {
      setLoading(false);
    }
  }, [windowHours]);

  useEffect(() => {
    void refresh(windowHours);
  }, [windowHours, refresh]);

  // Apply interactive chaos storm or manual per-circuit overrides onto live circuit state
  const effectiveCircuits = useMemo(() => {
    return metrics.circuits.map((item) => {
      const key = `${item.provider}:${item.model}`;
      if (circuitOverrides[key]) {
        const state = circuitOverrides[key];
        return {
          ...item,
          state,
          ttlSeconds: state === 'OPEN' ? 60 : state === 'HALF_OPEN' ? 15 : null,
        };
      }
      if (chaosActive && item.provider === 'google') {
        return { ...item, state: 'OPEN' as const, ttlSeconds: 58 };
      }
      return item;
    });
  }, [metrics.circuits, circuitOverrides, chaosActive]);

  const effectiveMetrics = useMemo<MetricsSummary>(() => {
    if (!chaosActive) {
      return { ...metrics, circuits: effectiveCircuits };
    }
    return {
      ...metrics,
      failoverRate: Math.min(0.99, Number((metrics.failoverRate + 0.34).toFixed(4))),
      p95LatencyMs: metrics.p95LatencyMs + 42,
      circuits: effectiveCircuits,
    };
  }, [metrics, effectiveCircuits, chaosActive]);

  const openCircuitCount = useMemo(
    () => effectiveCircuits.filter((c) => c.state === 'OPEN').length,
    [effectiveCircuits]
  );

  function handleToggleChaos() {
    const next = !chaosActive;
    setChaosActive(next);
    if (next) {
      const now = new Date().toISOString().slice(11, 23);
      setLogEvents((prev) => [
        {
          id: `chaos_${Math.random().toString(16).slice(2, 8)}`,
          timestamp: now,
          virtualModel: 'aegis/balanced',
          provider: 'groq',
          servedModel: 'llama-3.1-8b',
          status: 200,
          cache: 'MISS',
          failoverCount: 1,
          piiCount: 2,
          piiCategories: ['EMAIL', 'PHONE'],
          ttfbMs: 138,
          totalMs: 214,
        },
        ...prev.slice(0, 14),
      ]);
    }
  }

  function handleOverrideCircuit(provider: string, model: string, nextState: CircuitState) {
    const key = `${provider}:${model}`;

    // Optimistic local update keeps the matrix responsive in both modes.
    setCircuitOverrides((prev) => ({
      ...prev,
      [key]: nextState,
    }));

    void (async () => {
      const result = await overrideCircuit(provider, model, nextState);
      if (result.isDemo) return;

      // Live worker mutated Redis successfully — drop the local override and
      // re-read the authoritative circuit snapshot from the edge.
      setCircuitOverrides((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      void refresh(windowHours);
    })();
  }

  function handleRequestLogged(event: RequestLogEvent) {
    setLogEvents((prev) => [event, ...prev.slice(0, 14)]);
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#090C12] text-slate-100 lg:flex-row">
      <Sidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        openCircuitCount={openCircuitCount}
        isDemo={isDemo}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          activeTab={activeTab}
          windowHours={windowHours}
          onWindowChange={setWindowHours}
          chaosActive={chaosActive}
          onToggleChaos={handleToggleChaos}
          loading={loading}
          onRefresh={() => void refresh(windowHours)}
          openCircuitCount={openCircuitCount}
        />

        <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-4 p-4 sm:p-6">
          {activeTab === 'overview' && (
            <>
              <KpiCards metrics={effectiveMetrics} chaosActive={chaosActive} />
              <RoutingTopology
                circuits={effectiveCircuits}
                chaosActive={chaosActive}
                cacheHitRatio={effectiveMetrics.cacheHitRatio}
              />
              <MetricsCharts metrics={effectiveMetrics} />
              <LiveEventStream events={logEvents} />
            </>
          )}

          {activeTab === 'playground' && (
            <>
              <Playground chaosActive={chaosActive} onRequestLogged={handleRequestLogged} />
              <LiveEventStream events={logEvents.slice(0, 6)} />
            </>
          )}

          {activeTab === 'circuits' && (
            <>
              <RoutingTopology
                circuits={effectiveCircuits}
                chaosActive={chaosActive}
                cacheHitRatio={effectiveMetrics.cacheHitRatio}
              />
              <CircuitStatus
                circuits={effectiveCircuits}
                onOverrideCircuit={handleOverrideCircuit}
              />
            </>
          )}

          {activeTab === 'sdk' && <SdkConfigView onConfigSaved={() => void refresh()} />}
        </main>
      </div>
    </div>
  );
}
