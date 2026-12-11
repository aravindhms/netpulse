import { useEffect, useRef, useState } from 'react';
import { Play, PlugZap, Radio, Square } from 'lucide-react';
import type { EchoListenerStatus, PortScanItem } from '../types/network';
import { ExportActions } from './ExportActions';

interface PortScannerViewProps {
  isActive: boolean;
  injectedTarget: string | null;
  onConsumeInjectedTarget: () => void;
  onRunningChange: (running: boolean) => void;
}

const PORT_PRESETS = [
  {
    label: 'Common (Top 22)',
    ports: '21,22,23,25,53,80,110,135,139,143,443,445,587,993,1433,3306,3389,5432,5900,6379,8080,8443',
  },
  { label: 'Web & Dev', ports: '80,443,3000,5000,5173,8000,8080,8443,9000,9090' },
  { label: 'Databases', ports: '1433,1521,3306,5432,5672,6379,9200,27017' },
  { label: '1–1024 Range', ports: '1-1024' },
];

export function PortScannerView({
  isActive,
  injectedTarget,
  onConsumeInjectedTarget,
  onRunningChange,
}: PortScannerViewProps) {
  const [tab, setTab] = useState<'scan' | 'echo'>('scan');
  const [target, setTarget] = useState('127.0.0.1');
  const [portsSpec, setPortsSpec] = useState(PORT_PRESETS[0].ports);
  const [scanning, setScanning] = useState(false);
  const [scanId, setScanId] = useState<string | null>(null);
  const [progress, setProgress] = useState({ scanned: 0, total: 0 });
  const [ports, setPorts] = useState<PortScanItem[]>([]);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Echo Listener state
  const [echoPort, setEchoPort] = useState(8088);
  const [echoMode, setEchoMode] = useState<'http' | 'tcp'>('http');
  const [echoStatus, setEchoStatus] = useState<EchoListenerStatus>({
    running: false,
    port: null,
    mode: 'http',
    hits: [],
  });

  const activeIdRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onRunningChange(scanning || echoStatus.running);
  }, [scanning, echoStatus.running, onRunningChange]);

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
    const unsubScan = window.netpulse.onPortScanProgress((ev) => {
      if (activeIdRef.current && ev.scanId !== activeIdRef.current) return;
      setPorts(ev.ports);
      setProgress({ scanned: ev.scanned, total: ev.total });
      if (ev.error) setError(ev.error);
      if (ev.done) {
        setScanning(false);
        setScanId(null);
        activeIdRef.current = null;
      }
    });
    const unsubEcho = window.netpulse.onEchoListenerStatus((st) => {
      setEchoStatus(st);
    });
    return () => {
      unsubScan();
      unsubEcho();
    };
  }, []);

  const handleStart = async (customTarget?: string) => {
    const t = (customTarget ?? target).trim();
    if (!t) return;
    setTab('scan');
    setError(null);
    setPorts([]);
    setScanning(true);
    try {
      const res = await window.netpulse.startPortScan(t, portsSpec);
      activeIdRef.current = res.scanId;
      setScanId(res.scanId);
      setProgress({ scanned: 0, total: res.total });
      setOnlyOpen(res.total > 100);
    } catch (err) {
      setScanning(false);
      setError(err instanceof Error ? err.message : 'Failed to start port scan');
    }
  };

  useEffect(() => {
    if (!injectedTarget) return;
    setTarget(injectedTarget);
    onConsumeInjectedTarget();
    handleStart(injectedTarget);
  }, [injectedTarget]);

  const handleStop = async () => {
    if (scanId) await window.netpulse.stopPortScan(scanId);
    activeIdRef.current = null;
    setScanId(null);
    setScanning(false);
  };

  const toggleEcho = async () => {
    if (echoStatus.running) {
      const st = await window.netpulse.stopEchoListener();
      setEchoStatus(st);
    } else {
      const st = await window.netpulse.startEchoListener(echoPort, echoMode);
      setEchoStatus(st);
    }
  };

  const displayed = onlyOpen ? ports.filter((p) => p.state === 'open') : ports;
  const openCount = ports.filter((p) => p.state === 'open').length;
  const pct = progress.total > 0 ? Math.round((progress.scanned / progress.total) * 100) : 0;

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EDF3]">
            Port Scanner & Echo Listener
          </h1>
          <p className="text-xs text-[#7D8590]">
            Concurrent TCP service probe with banner grab · Local HTTP/TCP port-forward test listener
          </p>
        </div>

        <div className="flex rounded border border-white/[0.08] bg-[#0C1017] p-0.5 text-xs">
          <button
            onClick={() => setTab('scan')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded cursor-pointer ${
              tab === 'scan' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
            }`}
          >
            <PlugZap className="w-3.5 h-3.5" />
            Port Scan
          </button>
          <button
            onClick={() => setTab('echo')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded cursor-pointer ${
              tab === 'echo' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            Echo Listener {echoStatus.running ? `(:${echoStatus.port})` : ''}
          </button>
        </div>
      </div>

      {tab === 'scan' ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded border border-white/[0.1] bg-[#0C1017] focus-within:border-cyan-400/50">
                <span className="px-2.5 text-[11px] font-mono-tech uppercase tracking-wider text-[#7D8590] border-r border-white/[0.07]">
                  TARGET
                </span>
                <input
                  ref={inputRef}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !scanning && handleStart()}
                  placeholder="127.0.0.1 or host"
                  className="bg-transparent px-3 py-1.5 w-44 font-mono-tech text-xs text-[#E6EDF3] outline-none"
                />
              </div>

              <div className="flex items-center rounded border border-white/[0.1] bg-[#0C1017] focus-within:border-cyan-400/50">
                <span className="px-2.5 text-[11px] font-mono-tech uppercase tracking-wider text-[#7D8590] border-r border-white/[0.07]">
                  PORTS
                </span>
                <input
                  value={portsSpec}
                  onChange={(e) => setPortsSpec(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !scanning && handleStart()}
                  placeholder="80,443 or 1-1024"
                  className="bg-transparent px-3 py-1.5 w-52 font-mono-tech text-xs text-[#E6EDF3] outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <ExportActions
                disabled={ports.length === 0}
                filenamePrefix="netpulse-ports"
                getJsonData={() => ({ target, ports })}
                getMarkdownText={() =>
                  [
                    `# Port Scan (${target})`,
                    `| Port | State | Service | Latency | Banner |`,
                    `|---|---|---|---|---|`,
                    ...displayed.map(
                      (p) =>
                        `| ${p.port} | ${p.state.toUpperCase()} | ${p.service} | ${
                          p.latencyMs !== null ? `${p.latencyMs}ms` : '—'
                        } | ${p.banner ?? '—'} |`
                    ),
                  ].join('\n')
                }
              />

              {!scanning ? (
                <button
                  onClick={() => handleStart()}
                  className="flex items-center gap-2 px-4 py-1.5 rounded bg-cyan-400 text-[#07090D] font-semibold text-xs hover:bg-cyan-300 transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Scan Ports
                </button>
              ) : (
                <button
                  onClick={handleStop}
                  className="flex items-center gap-2 px-4 py-1.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 font-semibold text-xs hover:bg-rose-500/30 transition-colors cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded border border-white/[0.08] bg-[#0C1017]">
            <div className="flex flex-wrap items-center gap-1.5">
              {PORT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  onClick={() => setPortsSpec(preset.ports)}
                  className={`px-2.5 py-1 rounded text-[11px] border transition-colors cursor-pointer ${
                    portsSpec === preset.ports
                      ? 'border-cyan-400/45 bg-cyan-400/15 text-cyan-200'
                      : 'border-white/[0.08] bg-[#07090D] text-[#7D8590] hover:text-[#E6EDF3]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-4">
              <label className="flex items-center gap-1.5 text-xs text-[#7D8590] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyOpen}
                  onChange={(e) => setOnlyOpen(e.target.checked)}
                  className="accent-cyan-400"
                />
                <span>Open only ({openCount})</span>
              </label>

              <div className="flex items-center gap-2">
                <div className="w-28 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                  <div
                    className="h-full bg-cyan-400 transition-all duration-150"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="font-mono-tech text-[11px] text-[#7D8590]">
                  {progress.total > 0 ? `${progress.scanned}/${progress.total}` : 'Ready'}
                </span>
              </div>
            </div>
          </div>

          {error && (
            <div className="px-3.5 py-2 rounded border border-rose-500/35 bg-rose-500/10 text-rose-300 text-xs">
              {error}
            </div>
          )}

          <div className="flex-1 min-h-0 rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
            <div className="grid grid-cols-[90px_110px_160px_95px_1fr] gap-3 px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
              <div>Port</div>
              <div>State</div>
              <div>Service</div>
              <div className="text-right">Latency</div>
              <div>Banner / Response</div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
              {displayed.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#7D8590]">
                  <PlugZap className={`w-9 h-9 mb-3 ${scanning ? 'text-cyan-400 animate-pulse' : 'text-white/20'}`} />
                  <div className="text-sm font-medium text-[#E6EDF3]">
                    {scanning ? `Probing ports on ${target}...` : 'No ports scanned yet'}
                  </div>
                  <div className="text-xs mt-1 max-w-md">
                    Pick a preset or enter custom ports (e.g. <span className="font-mono-tech">22,80,443,3000-3010</span>).
                  </div>
                </div>
              ) : (
                displayed.map((item) => (
                  <div
                    key={item.port}
                    className="grid grid-cols-[90px_110px_160px_95px_1fr] gap-3 px-4 py-2.5 items-center hover:bg-white/[0.02]"
                  >
                    <div className="font-mono-tech text-xs font-semibold text-[#E6EDF3]">
                      :{item.port}
                    </div>
                    <div>
                      {item.state === 'open' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono-tech uppercase bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          OPEN
                        </span>
                      ) : item.state === 'closed' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono-tech uppercase bg-white/[0.05] text-[#7D8590] border border-white/[0.08]">
                          CLOSED
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono-tech uppercase bg-amber-500/10 text-amber-300 border border-amber-500/25">
                          TIMEOUT
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#E6EDF3]/90">{item.service}</div>
                    <div className="text-right font-mono-tech text-xs text-[#7D8590]">
                      {item.latencyMs !== null ? `${item.latencyMs} ms` : '—'}
                    </div>
                    <div className="font-mono-tech text-[11px] text-[#7D8590] truncate">
                      {item.banner ?? '—'}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col gap-4 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded border border-white/[0.08] bg-[#0C1017]">
            <div className="flex items-center gap-3 text-xs">
              <div className="flex items-center rounded border border-white/[0.1] bg-[#07090D]">
                <span className="px-2.5 text-[11px] font-mono-tech text-[#7D8590] border-r border-white/[0.07]">
                  PORT
                </span>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  disabled={echoStatus.running}
                  value={echoPort}
                  onChange={(e) => setEchoPort(Number(e.target.value) || 8088)}
                  className="bg-transparent px-3 py-1.5 w-24 font-mono-tech text-xs text-[#E6EDF3] outline-none"
                />
              </div>

              <select
                disabled={echoStatus.running}
                value={echoMode}
                onChange={(e) => setEchoMode(e.target.value as 'http' | 'tcp')}
                className="px-2.5 py-1.5 rounded border border-white/[0.1] bg-[#07090D] font-mono-tech text-xs text-[#E6EDF3] outline-none cursor-pointer"
              >
                <option value="http">HTTP Webhook / JSON Echo</option>
                <option value="tcp">Raw TCP Socket Echo</option>
              </select>

              {echoStatus.running && (
                <span className="font-mono-tech text-emerald-300">
                  Listening on 0.0.0.0:{echoStatus.port} ({echoStatus.mode.toUpperCase()})
                </span>
              )}
            </div>

            <button
              onClick={toggleEcho}
              className={`flex items-center gap-2 px-4 py-1.5 rounded font-semibold text-xs cursor-pointer ${
                echoStatus.running
                  ? 'bg-rose-500/20 border border-rose-500/40 text-rose-300'
                  : 'bg-cyan-400 text-[#07090D]'
              }`}
            >
              {echoStatus.running ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              {echoStatus.running ? 'Stop Listener' : 'Start Listener'}
            </button>
          </div>

          {echoStatus.error && (
            <div className="px-3.5 py-2 rounded border border-rose-500/35 bg-rose-500/10 text-rose-300 text-xs">
              {echoStatus.error}
            </div>
          )}

          <div className="flex-1 min-h-0 rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
              Incoming Requests / Payloads ({echoStatus.hits.length})
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
              {echoStatus.hits.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#7D8590]">
                  Start the listener and send traffic to <span className="font-mono-tech text-cyan-300">http://localhost:{echoPort}</span> (or your LAN IP) to verify firewall rules or webhooks.
                </div>
              ) : (
                echoStatus.hits.map((hit) => (
                  <div key={hit.id} className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs font-mono-tech">
                    <div className="min-w-0">
                      <span className="text-cyan-300 mr-2">{hit.remoteIp}:{hit.remotePort}</span>
                      <span className="text-[#E6EDF3] break-all">{hit.preview}</span>
                    </div>
                    <span className="text-[#7D8590] shrink-0">
                      {new Date(hit.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
