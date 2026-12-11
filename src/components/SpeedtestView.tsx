import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Gauge, Play, Square, Zap } from 'lucide-react';
import type { SpeedtestProfile, SpeedtestProgressEvent } from '../types/network';
import { ExportActions } from './ExportActions';

interface SpeedtestHistoryEntry {
  id: string;
  timestamp: number;
  profile: SpeedtestProfile;
  pingMs: number;
  jitterMs: number;
  loadedPingDlMs: number | null;
  loadedPingUlMs: number | null;
  bufferbloatGrade: SpeedtestProgressEvent['bufferbloatGrade'];
  downloadMbps: number;
  uploadMbps: number;
}

interface SpeedtestViewProps {
  triggerCounter: number;
  onRunningChange: (running: boolean) => void;
}

const HISTORY_KEY = 'netpulse_speedtest_history_v2';

function SpeedGauge({
  valueMbps,
  stage,
  progress,
}: {
  valueMbps: number;
  stage: SpeedtestProgressEvent['stage'];
  progress: number;
}) {
  const maxScale = 1000;
  const normalized = Math.min(1, Math.pow(Math.max(0, valueMbps) / maxScale, 0.45));

  const radius = 104;
  const cx = 140;
  const cy = 128;
  const startAngle = -215;
  const endAngle = 35;
  const totalSpan = endAngle - startAngle;

  const polar = (deg: number, r = radius) => {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  };

  const describeArc = (a1: number, a2: number, r = radius) => {
    const p1 = polar(a1, r);
    const p2 = polar(a2, r);
    const large = a2 - a1 > 180 ? 1 : 0;
    return `M ${p1.x} ${p1.y} A ${r} ${r} 0 ${large} 1 ${p2.x} ${p2.y}`;
  };

  const activeEnd = startAngle + totalSpan * normalized;
  const ticks = [0, 10, 50, 150, 350, 700, 1000];
  const accentColor = stage === 'upload' ? '#10B981' : '#22D3EE';

  return (
    <div className="relative flex flex-col items-center justify-center">
      <svg viewBox="0 0 280 215" className="w-[290px] h-[220px]">
        <defs>
          <linearGradient id="gaugeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={stage === 'upload' ? '#34D399' : '#22D3EE'} />
            <stop offset="100%" stopColor={stage === 'upload' ? '#10B981' : '#06B6D4'} />
          </linearGradient>
        </defs>

        <path
          d={describeArc(startAngle, endAngle)}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="12"
          strokeLinecap="round"
        />

        {ticks.map((t) => {
          const frac = Math.pow(t / maxScale, 0.45);
          const ang = startAngle + totalSpan * frac;
          const inner = polar(ang, radius - 14);
          const outer = polar(ang, radius - 8);
          const labelPos = polar(ang, radius - 26);
          return (
            <g key={t}>
              <line
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="1.5"
              />
              <text
                x={labelPos.x}
                y={labelPos.y + 3}
                textAnchor="middle"
                className="fill-[#7D8590] text-[8px] font-mono-tech"
              >
                {t}
              </text>
            </g>
          );
        })}

        {normalized > 0.005 && (
          <path
            d={describeArc(startAngle, activeEnd)}
            fill="none"
            stroke="url(#gaugeGrad)"
            strokeWidth="12"
            strokeLinecap="round"
            style={{
              filter: `drop-shadow(0 0 10px ${accentColor}55)`,
              transition: 'all 140ms ease-out',
            }}
          />
        )}

        <text
          x={cx}
          y={cy - 10}
          textAnchor="middle"
          className="fill-[#7D8590] text-[10px] font-mono-tech uppercase tracking-[0.2em]"
        >
          {stage === 'idle'
            ? 'READY'
            : stage === 'ping'
            ? 'LATENCY PROBE'
            : stage === 'download'
            ? 'DOWNLOADING'
            : stage === 'upload'
            ? 'UPLOADING'
            : stage === 'complete'
            ? 'COMPLETE'
            : stage.toUpperCase()}
        </text>
        <text
          x={cx}
          y={cy + 28}
          textAnchor="middle"
          className="fill-[#E6EDF3] text-[38px] font-bold font-mono-tech"
        >
          {valueMbps.toFixed(1)}
        </text>
        <text
          x={cx}
          y={cy + 48}
          textAnchor="middle"
          className="fill-[#7D8590] text-[11px] font-mono-tech uppercase tracking-widest"
        >
          Mbps
        </text>
      </svg>

      <div className="w-56 h-1 rounded-full bg-white/[0.06] overflow-hidden -mt-2">
        <div
          className="h-full transition-all duration-200"
          style={{ width: `${progress}%`, backgroundColor: accentColor }}
        />
      </div>
    </div>
  );
}

export function SpeedtestView({ triggerCounter, onRunningChange }: SpeedtestViewProps) {
  const [profile, setProfile] = useState<SpeedtestProfile>('standard');
  const [state, setState] = useState<SpeedtestProgressEvent>({
    testId: '',
    profile: 'standard',
    stage: 'idle',
    pingMs: null,
    jitterMs: null,
    loadedPingDlMs: null,
    loadedPingUlMs: null,
    bufferbloatGrade: null,
    downloadMbps: null,
    uploadMbps: null,
    liveMbps: 0,
    progress: 0,
    samples: [],
    serverLabel: 'Cloudflare Edge (standard)',
  });

  const [history, setHistory] = useState<SpeedtestHistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      return raw ? (JSON.parse(raw) as SpeedtestHistoryEntry[]) : [];
    } catch {
      return [];
    }
  });

  const running =
    state.stage === 'ping' || state.stage === 'download' || state.stage === 'upload';

  useEffect(() => {
    onRunningChange(running);
  }, [running, onRunningChange]);

  useEffect(() => {
    const unsub = window.netpulse.onSpeedtestProgress((ev) => {
      setState(ev);
      if (
        ev.stage === 'complete' &&
        ev.downloadMbps !== null &&
        ev.uploadMbps !== null &&
        ev.pingMs !== null
      ) {
        const entry: SpeedtestHistoryEntry = {
          id: ev.testId,
          timestamp: Date.now(),
          profile: ev.profile,
          pingMs: ev.pingMs,
          jitterMs: ev.jitterMs ?? 0,
          loadedPingDlMs: ev.loadedPingDlMs,
          loadedPingUlMs: ev.loadedPingUlMs,
          bufferbloatGrade: ev.bufferbloatGrade,
          downloadMbps: ev.downloadMbps,
          uploadMbps: ev.uploadMbps,
        };
        setHistory((prev) => {
          if (prev.some((p) => p.id === entry.id)) return prev;
          const next = [entry, ...prev].slice(0, 8);
          localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
          return next;
        });
      }
    });
    return unsub;
  }, []);

  const handleStart = async () => {
    setState((prev) => ({
      ...prev,
      profile,
      stage: 'ping',
      pingMs: null,
      jitterMs: null,
      loadedPingDlMs: null,
      loadedPingUlMs: null,
      bufferbloatGrade: null,
      downloadMbps: null,
      uploadMbps: null,
      liveMbps: 0,
      progress: 2,
      samples: [],
      error: undefined,
    }));
    await window.netpulse.startSpeedtest(profile);
  };

  useEffect(() => {
    if (triggerCounter > 0 && !running) {
      handleStart();
    }
  }, [triggerCounter]);

  const handleStop = async () => {
    if (state.testId) {
      await window.netpulse.stopSpeedtest(state.testId);
    }
  };

  const gaugeDisplayMbps = useMemo(() => {
    if (state.stage === 'download' || state.stage === 'upload') return state.liveMbps;
    if (state.stage === 'complete') return state.downloadMbps ?? 0;
    return 0;
  }, [state]);

  const waveformPath = useMemo(() => {
    if (state.samples.length < 2) return '';
    const maxVal = Math.max(10, ...state.samples.map((s) => s.mbps)) * 1.15;
    const w = 540;
    const h = 76;
    return state.samples
      .map((s, idx) => {
        const x = (idx / Math.max(1, state.samples.length - 1)) * w;
        const y = h - (s.mbps / maxVal) * (h - 8) - 4;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [state.samples]);

  return (
    <div className="h-full flex flex-col gap-4 overflow-y-auto pr-1">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EDF3]">
            Throughput & Bufferbloat Test
          </h1>
          <p className="text-xs text-[#7D8590]">
            Multi-stream edge benchmark with loaded latency (bufferbloat) grading · {state.serverLabel}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded border border-white/[0.08] bg-[#0C1017] p-0.5 text-xs">
            {(['quick', 'standard', 'extended'] as SpeedtestProfile[]).map((p) => (
              <button
                key={p}
                disabled={running}
                onClick={() => setProfile(p)}
                className={`px-2.5 py-1 rounded capitalize transition-colors cursor-pointer disabled:opacity-50 ${
                  profile === p ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590] hover:text-[#E6EDF3]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <ExportActions
            disabled={state.downloadMbps === null}
            filenamePrefix="netpulse-speedtest"
            getJsonData={() => state}
            getMarkdownText={() =>
              `# Speedtest (${state.profile})\n- Download: **${state.downloadMbps?.toFixed(1) ?? '—'} Mbps**\n- Upload: **${state.uploadMbps?.toFixed(1) ?? '—'} Mbps**\n- Idle Ping: **${state.pingMs?.toFixed(1) ?? '—'} ms** (Jitter: ${state.jitterMs?.toFixed(1) ?? '—'} ms)\n- Loaded Ping (DL / UL): **${state.loadedPingDlMs ?? '—'} / ${state.loadedPingUlMs ?? '—'} ms** (Bufferbloat: **${state.bufferbloatGrade ?? '—'}**)`
            }
          />

          {!running ? (
            <button
              onClick={handleStart}
              className="flex items-center gap-2 px-5 py-2 rounded bg-cyan-400 text-[#07090D] font-semibold text-xs hover:bg-cyan-300 transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {state.stage === 'complete' ? 'Run Again' : 'Start Test'}
            </button>
          ) : (
            <button
              onClick={handleStop}
              className="flex items-center gap-2 px-5 py-2 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 font-semibold text-xs hover:bg-rose-500/30 transition-colors cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Abort
            </button>
          )}
        </div>
      </div>

      {state.error && (
        <div className="px-3.5 py-2 rounded border border-rose-500/35 bg-rose-500/10 text-rose-300 text-xs">
          {state.error}
        </div>
      )}

      {/* Main Instrument Canvas */}
      <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-4">
        <div className="rounded border border-white/[0.08] bg-[#0C1017] p-5 flex flex-col items-center justify-center">
          <SpeedGauge
            valueMbps={gaugeDisplayMbps}
            stage={state.stage}
            progress={state.progress}
          />
        </div>

        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[#7D8590]">
                <ArrowDown className="w-3.5 h-3.5 text-cyan-400" />
                Download
              </div>
              <div className="mt-2 font-mono-tech text-2xl font-semibold text-[#E6EDF3]">
                {state.downloadMbps !== null ? state.downloadMbps.toFixed(1) : '—'}
              </div>
              <div className="text-[11px] font-mono-tech text-[#7D8590]">Mbps</div>
            </div>

            <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[#7D8590]">
                <ArrowUp className="w-3.5 h-3.5 text-emerald-400" />
                Upload
              </div>
              <div className="mt-2 font-mono-tech text-2xl font-semibold text-[#E6EDF3]">
                {state.uploadMbps !== null ? state.uploadMbps.toFixed(1) : '—'}
              </div>
              <div className="text-[11px] font-mono-tech text-[#7D8590]">Mbps</div>
            </div>

            <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[#7D8590]">
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                Idle Ping
              </div>
              <div className="mt-2 font-mono-tech text-2xl font-semibold text-[#E6EDF3]">
                {state.pingMs !== null ? state.pingMs.toFixed(1) : '—'}
              </div>
              <div className="text-[11px] font-mono-tech text-[#7D8590]">
                ±{state.jitterMs !== null ? state.jitterMs.toFixed(1) : '—'} ms
              </div>
            </div>

            <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[#7D8590]">
                <Gauge className="w-3.5 h-3.5 text-[#7D8590]" />
                Loaded Ping
              </div>
              <div className="mt-2 font-mono-tech text-sm font-semibold text-[#E6EDF3] space-y-0.5">
                <div>↓ {state.loadedPingDlMs !== null ? `${state.loadedPingDlMs} ms` : '—'}</div>
                <div>↑ {state.loadedPingUlMs !== null ? `${state.loadedPingUlMs} ms` : '—'}</div>
              </div>
            </div>

            <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#7D8590]">
                Bufferbloat
              </div>
              <div
                className={`mt-2 font-mono-tech text-2xl font-bold ${
                  state.bufferbloatGrade === 'A+' || state.bufferbloatGrade === 'A'
                    ? 'text-emerald-400'
                    : state.bufferbloatGrade === 'B'
                    ? 'text-amber-400'
                    : state.bufferbloatGrade
                    ? 'text-rose-400'
                    : 'text-[#E6EDF3]'
                }`}
              >
                {state.bufferbloatGrade ?? '—'}
              </div>
              <div className="text-[11px] font-mono-tech text-[#7D8590]">Grade</div>
            </div>
          </div>

          {/* Live Throughput Curve */}
          <div className="flex-1 rounded border border-white/[0.08] bg-[#0C1017] p-4 flex flex-col justify-between min-h-[140px]">
            <div className="flex items-center justify-between text-[11px] font-mono-tech uppercase tracking-wider text-[#7D8590]">
              <span>Throughput Stability Curve</span>
              <span>{state.samples.length} samples</span>
            </div>

            {waveformPath ? (
              <svg viewBox="0 0 540 76" className="w-full h-24 mt-2 overflow-visible">
                <line x1="0" y1="19" x2="540" y2="19" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" />
                <line x1="0" y1="38" x2="540" y2="38" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" />
                <line x1="0" y1="57" x2="540" y2="57" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 3" />
                <path
                  d={waveformPath}
                  fill="none"
                  stroke={state.stage === 'upload' ? '#10B981' : '#22D3EE'}
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <div className="h-24 flex items-center justify-center text-xs text-[#7D8590]">
                Run a speedtest to visualize real-time bandwidth stability
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Recent Runs */}
      <div className="rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] flex items-center justify-between">
          <span className="text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
            Recent Benchmarks
          </span>
          {history.length > 0 && (
            <button
              onClick={() => {
                setHistory([]);
                localStorage.removeItem(HISTORY_KEY);
              }}
              className="text-[11px] text-[#7D8590] hover:text-[#E6EDF3] cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
        {history.length === 0 ? (
          <div className="p-4 text-xs text-[#7D8590]">No completed tests recorded yet.</div>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {history.map((item) => (
              <div
                key={item.id}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs font-mono-tech"
              >
                <div className="flex items-center gap-3">
                  <span className="text-[#7D8590]">
                    {new Date(item.timestamp).toLocaleTimeString()}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-[10px] uppercase text-[#7D8590]">
                    {item.profile}
                  </span>
                </div>
                <div className="flex items-center gap-5">
                  <span className="text-cyan-300">↓ {item.downloadMbps.toFixed(1)} Mbps</span>
                  <span className="text-emerald-300">↑ {item.uploadMbps.toFixed(1)} Mbps</span>
                  <span className="text-amber-300">{item.pingMs.toFixed(1)} ms</span>
                  <span className="text-[#7D8590]">
                    Bloat: {item.bufferbloatGrade ?? '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
