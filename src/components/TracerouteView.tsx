import { useEffect, useMemo, useRef, useState } from 'react';
import { Gauge, Play, Route, Square } from 'lucide-react';
import type { PathMtuResult, TracerouteHop } from '../types/network';
import { ExportActions } from './ExportActions';

interface TracerouteViewProps {
  isActive: boolean;
  injectedTarget: string | null;
  onConsumeInjectedTarget: () => void;
  onRunningChange: (running: boolean) => void;
}

export function TracerouteView({
  isActive,
  injectedTarget,
  onConsumeInjectedTarget,
  onRunningChange,
}: TracerouteViewProps) {
  const [target, setTarget] = useState('1.1.1.1');
  const [resolveHostnames, setResolveHostnames] = useState(true);
  const [maxHops, setMaxHops] = useState(30);
  const [hops, setHops] = useState<TracerouteHop[]>([]);
  const [running, setRunning] = useState(false);
  const [traceId, setTraceId] = useState<string | null>(null);
  const [mtuLoading, setMtuLoading] = useState(false);
  const [mtuResult, setMtuResult] = useState<PathMtuResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeTraceRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onRunningChange(running);
  }, [running, onRunningChange]);

  useEffect(() => {
    if (!isActive) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isActive]);

  useEffect(() => {
    const unsub = window.netpulse.onTracerouteEvent((ev) => {
      if (activeTraceRef.current && ev.traceId !== activeTraceRef.current) return;
      if (ev.hop) {
        const nextHop = ev.hop;
        setHops((prev) => {
          const exists = prev.some((h) => h.hop === nextHop.hop);
          if (exists) return prev.map((h) => (h.hop === nextHop.hop ? nextHop : h));
          return [...prev, nextHop].sort((a, b) => a.hop - b.hop);
        });
      }
      if (ev.error) setError(ev.error);
      if (ev.done) {
        setRunning(false);
        setTraceId(null);
        activeTraceRef.current = null;
      }
    });
    return unsub;
  }, []);

  const startTrace = async (customTarget?: string) => {
    const t = (customTarget ?? target).trim();
    if (!t) return;
    if (activeTraceRef.current) {
      await window.netpulse.stopTraceroute(activeTraceRef.current);
    }
    setError(null);
    setHops([]);
    setRunning(true);
    const res = await window.netpulse.startTraceroute(t, { resolveHostnames, maxHops });
    activeTraceRef.current = res.traceId;
    setTraceId(res.traceId);
  };

  useEffect(() => {
    if (!injectedTarget) return;
    setTarget(injectedTarget);
    onConsumeInjectedTarget();
    startTrace(injectedTarget);
  }, [injectedTarget]);

  const stopTrace = async () => {
    if (traceId) {
      await window.netpulse.stopTraceroute(traceId);
    }
    activeTraceRef.current = null;
    setTraceId(null);
    setRunning(false);
  };

  const runMtuProbe = async () => {
    if (!target.trim()) return;
    setMtuLoading(true);
    try {
      const res = await window.netpulse.discoverPathMtu(target.trim());
      setMtuResult(res);
    } finally {
      setMtuLoading(false);
    }
  };

  const maxAvg = useMemo(() => {
    const vals = hops.map((h) => h.avgMs).filter((v): v is number => v !== null);
    return Math.max(10, ...vals);
  }, [hops]);

  const slowestHop = useMemo(() => {
    let best: TracerouteHop | null = null;
    for (const h of hops) {
      if (h.avgMs !== null && (!best || (best.avgMs ?? 0) < h.avgMs)) best = h;
    }
    return best?.hop ?? null;
  }, [hops]);

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EDF3]">
            Visual Traceroute
          </h1>
          <p className="text-xs text-[#7D8590]">
            Real-time hop-by-hop latency waterfall with ASN & Geo enrichment
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded border border-white/[0.1] bg-[#0C1017] focus-within:border-cyan-400/50">
            <span className="px-2.5 text-[11px] font-mono-tech uppercase tracking-wider text-[#7D8590] border-r border-white/[0.07]">
              HOST
            </span>
            <input
              ref={inputRef}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !running && startTrace()}
              placeholder="1.1.1.1 or domain.com"
              className="bg-transparent px-3 py-1.5 w-44 font-mono-tech text-xs text-[#E6EDF3] outline-none"
            />
          </div>

          <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/[0.08] bg-[#0C1017] text-xs text-[#E6EDF3] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={resolveHostnames}
              onChange={(e) => setResolveHostnames(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>rDNS</span>
          </label>

          <select
            value={maxHops}
            onChange={(e) => setMaxHops(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded border border-white/[0.1] bg-[#0C1017] font-mono-tech text-xs text-[#E6EDF3] outline-none cursor-pointer"
          >
            <option value={15}>15 hops</option>
            <option value={30}>30 hops</option>
          </select>

          <button
            onClick={runMtuProbe}
            disabled={mtuLoading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/[0.12] bg-[#0C1017] hover:border-cyan-400/40 text-xs text-[#E6EDF3] disabled:opacity-50 cursor-pointer"
          >
            <Gauge className="w-3.5 h-3.5 text-cyan-400" />
            {mtuLoading ? 'Probing MTU...' : 'Path MTU'}
          </button>

          <ExportActions
            disabled={hops.length === 0}
            filenamePrefix="netpulse-traceroute"
            getJsonData={() => ({ target, hops })}
            getMarkdownText={() =>
              [
                `# Traceroute to ${target}`,
                `| Hop | IP | Hostname | ASN / Geo | Avg RTT |`,
                `|---|---|---|---|---|`,
                ...hops.map(
                  (h) =>
                    `| ${h.hop} | ${h.ip ?? '*'} | ${h.hostname ?? '—'} | ${
                      h.asn ? `${h.asn} ${h.org ?? ''} (${h.countryCode ?? ''})` : 'Local'
                    } | ${h.avgMs !== null ? `${h.avgMs} ms` : 'Timeout'} |`
                ),
              ].join('\n')
            }
          />

          {!running ? (
            <button
              onClick={() => startTrace()}
              className="flex items-center gap-2 px-4 py-1.5 rounded bg-cyan-400 text-[#07090D] font-semibold text-xs hover:bg-cyan-300 transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Trace Route
            </button>
          ) : (
            <button
              onClick={stopTrace}
              className="flex items-center gap-2 px-4 py-1.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 font-semibold text-xs hover:bg-rose-500/30 transition-colors cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop
            </button>
          )}
        </div>
      </div>

      {/* Quick Presets */}
      <div className="flex items-center gap-2 text-xs">
        <span className="text-[#7D8590] text-[11px] uppercase tracking-wider">Presets:</span>
        {['1.1.1.1', '8.8.8.8', 'github.com', 'google.com'].map((preset) => (
          <button
            key={preset}
            onClick={() => {
              setTarget(preset);
              startTrace(preset);
            }}
            className="px-2 py-0.5 rounded border border-white/[0.08] bg-[#0C1017] hover:border-cyan-400/40 font-mono-tech text-[11px] text-[#E6EDF3]/85 cursor-pointer transition-colors"
          >
            {preset}
          </button>
        ))}
      </div>

      {mtuResult && (
        <div className="px-3.5 py-2.5 rounded border border-cyan-400/25 bg-[#0C1017] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-mono-tech font-semibold text-cyan-300">
              Path MTU ({mtuResult.target}): {mtuResult.mtuBytes ? `${mtuResult.mtuBytes} bytes` : 'Unknown'}
            </span>
            {mtuResult.maxPayloadBytes > 0 && (
              <span className="font-mono-tech text-[11px] text-[#7D8590]">
                (Max DF Payload: {mtuResult.maxPayloadBytes}B + 28B header)
              </span>
            )}
          </div>
          <span className={mtuResult.error ? 'text-rose-300' : 'text-[#E6EDF3]/85'}>
            {mtuResult.note}
          </span>
        </div>
      )}

      {error && (
        <div className="px-3.5 py-2 rounded border border-rose-500/35 bg-rose-500/10 text-rose-300 text-xs">
          {error}
        </div>
      )}

      {/* Hop Waterfall */}
      <div className="flex-1 min-h-0 rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
        <div className="grid grid-cols-[50px_142px_1fr_195px_190px] gap-3 px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
          <div>Hop</div>
          <div>IP Address</div>
          <div>Hostname / ASN & Geo</div>
          <div>Probes (1 / 2 / 3)</div>
          <div>Latency Waterfall</div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
          {hops.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#7D8590]">
              <Route className={`w-9 h-9 mb-3 ${running ? 'text-cyan-400 animate-pulse' : 'text-white/20'}`} />
              <div className="text-sm font-medium text-[#E6EDF3]">
                {running ? `Tracing route to ${target}...` : 'No trace executed'}
              </div>
              <div className="text-xs mt-1 max-w-md">
                Enter a destination host or pick a preset above to map every network hop.
              </div>
            </div>
          ) : (
            hops.map((hop) => {
              const barPct = hop.avgMs !== null ? Math.max(4, (hop.avgMs / maxAvg) * 100) : 0;
              const isSlowest = hop.hop === slowestHop && hops.length > 2;
              return (
                <div
                  key={hop.hop}
                  className="grid grid-cols-[50px_142px_1fr_195px_190px] gap-3 px-4 py-2.5 items-center hover:bg-white/[0.02]"
                >
                  <div className="font-mono-tech text-xs text-[#7D8590]">
                    #{String(hop.hop).padStart(2, '0')}
                  </div>

                  <div className="font-mono-tech text-xs text-[#E6EDF3] truncate">
                    {hop.timedOut ? (
                      <span className="text-rose-400/80">* * * Timed Out</span>
                    ) : (
                      hop.ip ?? '—'
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="font-mono-tech text-xs text-[#E6EDF3]/85 truncate">
                      {hop.hostname ?? (hop.timedOut ? 'No ICMP reply' : '—')}
                    </div>
                    {(hop.asn || hop.org || hop.countryCode) && (
                      <div className="text-[11px] text-cyan-300/85 font-mono-tech truncate">
                        {[hop.asn, hop.org, hop.city && hop.countryCode ? `${hop.city}, ${hop.countryCode}` : hop.countryCode]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 font-mono-tech text-[11px]">
                    {hop.rtts.map((r, idx) => (
                      <span
                        key={idx}
                        className={`px-1.5 py-0.5 rounded border w-14 text-center ${
                          r === null
                            ? 'border-white/[0.06] text-[#7D8590]'
                            : r < 25
                            ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                            : r < 90
                            ? 'border-amber-500/25 bg-amber-500/10 text-amber-300'
                            : 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                        }`}
                      >
                        {r === null ? '*' : `${r}ms`}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-2 rounded-full bg-white/[0.06] overflow-hidden">
                      {hop.avgMs !== null && (
                        <div
                          className={`h-full rounded-full transition-all ${
                            isSlowest
                              ? 'bg-rose-400'
                              : hop.avgMs < 25
                              ? 'bg-emerald-400'
                              : hop.avgMs < 90
                              ? 'bg-amber-400'
                              : 'bg-rose-400'
                          }`}
                          style={{ width: `${barPct}%` }}
                        />
                      )}
                    </div>
                    <span className="font-mono-tech text-[11px] w-14 text-right text-[#E6EDF3]">
                      {hop.avgMs !== null ? `${hop.avgMs} ms` : '—'}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
