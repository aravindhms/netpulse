import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, BellOff, Pause, Play, Plus, Trash2, X } from 'lucide-react';
import type { NetworkSummary } from '../types/network';

interface TargetSeries {
  host: string;
  label: string;
  color: string;
  enabled: boolean;
  samples: Array<{ t: number; ms: number | null }>;
}

interface RealtimeGraphViewProps {
  isActive: boolean;
  summary: NetworkSummary | null;
  injectedHost: string | null;
  onConsumeInjectedHost: () => void;
  onLivePingUpdate: (ms: number | null) => void;
  onRunningChange: (running: boolean) => void;
}

const COLORS = ['#22D3EE', '#10B981', '#F59E0B', '#A78BFA', '#FB7185'];
const MAX_SAMPLES = 60;

function playBeep() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
    setTimeout(() => ctx.close().catch(() => {}), 150);
  } catch {
    // ignore audio block
  }
}

export function RealtimeGraphView({
  isActive,
  summary,
  injectedHost,
  onConsumeInjectedHost,
  onLivePingUpdate,
  onRunningChange,
}: RealtimeGraphViewProps) {
  const [targets, setTargets] = useState<TargetSeries[]>([
    { host: '1.1.1.1', label: 'Cloudflare', color: COLORS[0], enabled: true, samples: [] },
    { host: '8.8.8.8', label: 'Google DNS', color: COLORS[1], enabled: true, samples: [] },
  ]);
  const [running, setRunning] = useState(true);
  const [intervalMs, setIntervalMs] = useState(1000);
  const [thresholdMs, setThresholdMs] = useState(100);
  const [thresholdEnabled, setThresholdEnabled] = useState(true);
  const [soundAlerts, setSoundAlerts] = useState(false);
  const [alertCount, setAlertCount] = useState(0);
  const [newHost, setNewHost] = useState('');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const seededGateway = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onRunningChange(running);
  }, [running, onRunningChange]);

  useEffect(() => {
    if (summary?.gateway && summary.gateway !== '—' && !seededGateway.current) {
      seededGateway.current = true;
      setTargets((prev) => {
        if (prev.some((t) => t.host === summary.gateway)) return prev;
        return [
          {
            host: summary.gateway,
            label: 'Gateway',
            color: COLORS[2],
            enabled: true,
            samples: [],
          },
          ...prev,
        ];
      });
    }
  }, [summary?.gateway]);

  useEffect(() => {
    if (!injectedHost) return;
    setTargets((prev) => {
      if (prev.some((t) => t.host === injectedHost)) {
        return prev.map((t) => (t.host === injectedHost ? { ...t, enabled: true } : t));
      }
      const color = COLORS[prev.length % COLORS.length];
      return [
        ...prev,
        { host: injectedHost, label: injectedHost, color, enabled: true, samples: [] },
      ];
    });
    setRunning(true);
    onConsumeInjectedHost();
  }, [injectedHost, onConsumeInjectedHost]);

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

  const enabledHosts = useMemo(
    () => targets.filter((t) => t.enabled).map((t) => t.host),
    [targets]
  );

  useEffect(() => {
    if (!running || enabledHosts.length === 0) return;
    let active = true;

    const tick = async () => {
      try {
        const results = await window.netpulse.pingBatch(enabledHosts);
        if (!active) return;
        const map = new Map(results.map((r) => [r.host, r]));
        const firstEnabled = enabledHosts[0];
        if (firstEnabled && map.has(firstEnabled)) {
          onLivePingUpdate(map.get(firstEnabled)?.latencyMs ?? null);
        }

        let triggeredAlert = false;
        for (const r of results) {
          if (!r.alive || (thresholdEnabled && r.latencyMs !== null && r.latencyMs > thresholdMs)) {
            triggeredAlert = true;
            break;
          }
        }
        if (triggeredAlert) {
          setAlertCount((c) => c + 1);
          if (soundAlerts) playBeep();
        }

        setTargets((prev) =>
          prev.map((series) => {
            if (!series.enabled) return series;
            const res = map.get(series.host);
            const nextSample = {
              t: res?.timestamp ?? Date.now(),
              ms: res?.alive ? res.latencyMs : null,
            };
            return {
              ...series,
              samples: [...series.samples, nextSample].slice(-MAX_SAMPLES),
            };
          })
        );
      } catch {
        // Ignore transient IPC error
      }
    };

    tick();
    const timer = setInterval(tick, intervalMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [running, intervalMs, enabledHosts.join('|'), thresholdEnabled, thresholdMs, soundAlerts, onLivePingUpdate]);

  const handleAddHost = () => {
    const clean = newHost.trim();
    if (!clean) return;
    if (targets.some((t) => t.host === clean)) {
      setNewHost('');
      return;
    }
    const color = COLORS[targets.length % COLORS.length];
    setTargets((prev) => [
      ...prev,
      { host: clean, label: clean, color, enabled: true, samples: [] },
    ]);
    setNewHost('');
  };

  const removeHost = (host: string) => {
    setTargets((prev) => prev.filter((t) => t.host !== host));
  };

  const toggleHost = (host: string) => {
    setTargets((prev) =>
      prev.map((t) => (t.host === host ? { ...t, enabled: !t.enabled } : t))
    );
  };

  const clearSamples = () => {
    setAlertCount(0);
    setTargets((prev) => prev.map((t) => ({ ...t, samples: [] })));
  };

  const chartW = 820;
  const chartH = 270;
  const padL = 44;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const activeSeries = targets.filter((t) => t.enabled);
  const allValues = activeSeries
    .flatMap((s) => s.samples.map((p) => p.ms))
    .filter((v): v is number => v !== null);
  const maxCandidate = Math.max(
    25,
    ...allValues,
    thresholdEnabled ? thresholdMs * 1.1 : 0
  );
  const maxY = Math.ceil((maxCandidate * 1.15) / 5) * 5;
  const sampleCount = Math.max(2, ...activeSeries.map((s) => s.samples.length));

  const getX = (idx: number, len: number) => {
    const offset = MAX_SAMPLES - len;
    return padL + ((offset + idx) / (MAX_SAMPLES - 1)) * plotW;
  };

  const getY = (ms: number) => {
    const clamped = Math.min(maxY, Math.max(0, ms));
    return padT + plotH - (clamped / maxY) * plotH;
  };

  const buildPath = (samples: Array<{ t: number; ms: number | null }>) => {
    let d = '';
    let drawing = false;
    samples.forEach((s, i) => {
      if (s.ms === null) {
        drawing = false;
        return;
      }
      const x = getX(i, samples.length);
      const y = getY(s.ms);
      d += `${drawing ? 'L' : 'M'} ${x.toFixed(1)} ${y.toFixed(1)} `;
      drawing = true;
    });
    return d;
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(maxY * f));

  return (
    <div className="h-full flex flex-col gap-4 overflow-y-auto pr-1">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EDF3]">
            Realtime Latency Oscilloscope
          </h1>
          <p className="text-xs text-[#7D8590]">
            Continuous multi-target ICMP telemetry · Threshold spike & packet drop alerts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded border border-white/[0.1] bg-[#0C1017] focus-within:border-cyan-400/50">
            <input
              ref={inputRef}
              value={newHost}
              onChange={(e) => setNewHost(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddHost()}
              placeholder="Add host / IP..."
              className="bg-transparent px-3 py-1.5 w-36 font-mono-tech text-xs text-[#E6EDF3] outline-none"
            />
            <button
              onClick={handleAddHost}
              className="px-2.5 py-1.5 text-cyan-400 hover:text-cyan-300 border-l border-white/[0.08] cursor-pointer"
              title="Add target"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Threshold Alert Control */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-white/[0.1] bg-[#0C1017] text-xs">
            <input
              type="checkbox"
              checked={thresholdEnabled}
              onChange={(e) => setThresholdEnabled(e.target.checked)}
              className="accent-amber-400"
              title="Toggle latency alert threshold"
            />
            <span className="text-[#7D8590] text-[11px]">Alert &gt;</span>
            <input
              type="number"
              min={5}
              max={2000}
              value={thresholdMs}
              onChange={(e) => setThresholdMs(Math.max(5, Number(e.target.value) || 100))}
              className="w-12 bg-transparent font-mono-tech text-xs text-amber-300 outline-none text-right"
            />
            <span className="font-mono-tech text-[11px] text-[#7D8590]">ms</span>
          </div>

          <button
            onClick={() => setSoundAlerts((s) => !s)}
            title={soundAlerts ? 'Mute spike beep' : 'Enable audible spike beep'}
            className={`p-1.5 rounded border text-xs cursor-pointer transition-colors ${
              soundAlerts
                ? 'border-amber-400/40 bg-amber-400/15 text-amber-300'
                : 'border-white/[0.08] bg-[#0C1017] text-[#7D8590] hover:text-[#E6EDF3]'
            }`}
          >
            {soundAlerts ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
          </button>

          <select
            value={intervalMs}
            onChange={(e) => setIntervalMs(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded border border-white/[0.1] bg-[#0C1017] font-mono-tech text-xs text-[#E6EDF3] outline-none cursor-pointer"
          >
            <option value={500}>0.5s</option>
            <option value={1000}>1.0s</option>
            <option value={2000}>2.0s</option>
          </select>

          <button
            onClick={() => setRunning((r) => !r)}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded font-semibold text-xs transition-colors cursor-pointer ${
              running
                ? 'bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
                : 'bg-cyan-400 text-[#07090D] hover:bg-cyan-300'
            }`}
          >
            {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            {running ? 'Pause' : 'Resume'}
          </button>

          <button
            onClick={clearSamples}
            title="Clear chart"
            className="p-1.5 rounded border border-white/[0.08] bg-[#0C1017] text-[#7D8590] hover:text-[#E6EDF3] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Oscilloscope Chart Card */}
      <div className="rounded border border-white/[0.08] bg-[#0C1017] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex flex-wrap items-center gap-2">
            {targets.map((t) => (
              <div
                key={t.host}
                className={`flex items-center gap-2 px-2.5 py-1 rounded border text-xs transition-colors ${
                  t.enabled
                    ? 'border-white/[0.12] bg-[#07090D] text-[#E6EDF3]'
                    : 'border-white/[0.05] bg-transparent text-[#7D8590] opacity-55'
                }`}
              >
                <button
                  onClick={() => toggleHost(t.host)}
                  className="flex items-center gap-1.5 cursor-pointer"
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} />
                  <span className="font-mono-tech">{t.host}</span>
                </button>
                {targets.length > 1 && (
                  <button
                    onClick={() => removeHost(t.host)}
                    className="text-[#7D8590] hover:text-rose-400 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="font-mono-tech text-[11px] text-[#7D8590] flex items-center gap-3">
            {alertCount > 0 && (
              <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-300">
                {alertCount} spike/drop alerts
              </span>
            )}
            {hoverIdx !== null ? (
              <>
                <span className="text-cyan-300">T-{MAX_SAMPLES - 1 - hoverIdx}s</span>
                {activeSeries.map((s) => {
                  const localIdx = hoverIdx - (MAX_SAMPLES - s.samples.length);
                  const pt = localIdx >= 0 && localIdx < s.samples.length ? s.samples[localIdx] : null;
                  return (
                    <span key={s.host} style={{ color: s.color }}>
                      {s.host}: {pt ? (pt.ms !== null ? `${pt.ms}ms` : 'LOSS') : '—'}
                    </span>
                  );
                })}
              </>
            ) : (
              <span>{running ? 'LIVE STREAM' : 'PAUSED'}</span>
            )}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="w-full h-[270px] select-none"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * chartW;
            const slot = Math.round(((relX - padL) / plotW) * (MAX_SAMPLES - 1));
            if (slot >= 0 && slot < MAX_SAMPLES) setHoverIdx(slot);
            else setHoverIdx(null);
          }}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {yTicks.map((val) => {
            const y = getY(val);
            return (
              <g key={val}>
                <line
                  x1={padL}
                  y1={y}
                  x2={chartW - padR}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray={val === 0 ? undefined : '3 3'}
                />
                <text
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-[#7D8590] text-[10px] font-mono-tech"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Threshold reference line */}
          {thresholdEnabled && thresholdMs <= maxY && (
            <g>
              <line
                x1={padL}
                y1={getY(thresholdMs)}
                x2={chartW - padR}
                y2={getY(thresholdMs)}
                stroke="rgba(245, 158, 11, 0.55)"
                strokeWidth="1.2"
                strokeDasharray="5 4"
              />
              <text
                x={chartW - padR - 4}
                y={getY(thresholdMs) - 4}
                textAnchor="end"
                className="fill-amber-400 text-[9px] font-mono-tech"
              >
                THRESHOLD {thresholdMs}ms
              </text>
            </g>
          )}

          <text
            x={10}
            y={padT + 8}
            className="fill-[#7D8590] text-[9px] font-mono-tech uppercase"
          >
            ms
          </text>

          {activeSeries.map((s) => {
            const path = buildPath(s.samples);
            return (
              <g key={s.host}>
                {path && (
                  <path
                    d={path}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                )}
                {s.samples.map((pt, idx) => {
                  const x = getX(idx, s.samples.length);
                  if (pt.ms === null) {
                    return (
                      <line
                        key={`${s.host}-drop-${idx}`}
                        x1={x}
                        y1={padT}
                        x2={x}
                        y2={padT + plotH}
                        stroke="rgba(244, 63, 94, 0.35)"
                        strokeWidth="1"
                        strokeDasharray="2 2"
                      />
                    );
                  }
                  if (thresholdEnabled && pt.ms > thresholdMs) {
                    return (
                      <circle
                        key={`${s.host}-spike-${idx}`}
                        cx={x}
                        cy={getY(pt.ms)}
                        r="3"
                        fill="#F43F5E"
                      />
                    );
                  }
                  if (idx === s.samples.length - 1) {
                    return (
                      <circle
                        key={`${s.host}-last`}
                        cx={x}
                        cy={getY(pt.ms)}
                        r="3.5"
                        fill={s.color}
                      />
                    );
                  }
                  return null;
                })}
              </g>
            );
          })}

          {hoverIdx !== null && sampleCount > 0 && (
            <line
              x1={padL + (hoverIdx / (MAX_SAMPLES - 1)) * plotW}
              y1={padT}
              x2={padL + (hoverIdx / (MAX_SAMPLES - 1)) * plotW}
              y2={padT + plotH}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
            />
          )}
        </svg>
      </div>

      {/* Per-Target Telemetry Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {targets.map((s) => {
          const valid = s.samples.map((p) => p.ms).filter((v): v is number => v !== null);
          const current = s.samples.length > 0 ? s.samples[s.samples.length - 1].ms : null;
          const avg =
            valid.length > 0 ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
          const min = valid.length > 0 ? Math.min(...valid) : null;
          const max = valid.length > 0 ? Math.max(...valid) : null;
          const loss =
            s.samples.length > 0
              ? ((s.samples.length - valid.length) / s.samples.length) * 100
              : 0;

          return (
            <div
              key={s.host}
              className="rounded border border-white/[0.08] bg-[#0C1017] p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: s.color }}
                  />
                  <span className="font-mono-tech text-xs font-semibold text-[#E6EDF3] truncate">
                    {s.host}
                  </span>
                  {s.label !== s.host && (
                    <span className="text-[11px] text-[#7D8590] truncate">({s.label})</span>
                  )}
                </div>
                <span className="font-mono-tech text-sm font-semibold text-[#E6EDF3]">
                  {current !== null ? `${current.toFixed(1)} ms` : s.samples.length ? 'LOSS' : '—'}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2 pt-1 border-t border-white/[0.06] font-mono-tech text-[11px]">
                <div>
                  <div className="text-[#7D8590] text-[10px]">AVG</div>
                  <div className="text-[#E6EDF3]">{avg !== null ? `${avg.toFixed(1)}` : '—'}</div>
                </div>
                <div>
                  <div className="text-[#7D8590] text-[10px]">MIN</div>
                  <div className="text-emerald-400">{min !== null ? `${min.toFixed(1)}` : '—'}</div>
                </div>
                <div>
                  <div className="text-[#7D8590] text-[10px]">MAX</div>
                  <div className="text-amber-400">{max !== null ? `${max.toFixed(1)}` : '—'}</div>
                </div>
                <div>
                  <div className="text-[#7D8590] text-[10px]">LOSS</div>
                  <div className={loss > 0 ? 'text-rose-400' : 'text-[#E6EDF3]'}>
                    {loss.toFixed(0)}%
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
