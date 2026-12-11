import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  Download,
  ExternalLink,
  Grid2X2,
  List,
  Pencil,
  Play,
  PlugZap,
  Power,
  Radar,
  Radio,
  Route,
  Search,
  Square,
} from 'lucide-react';
import type {
  LanServiceItem,
  NetworkSummary,
  ScanProgressEvent,
  ScannedHost,
} from '../types/network';
import { ExportActions } from './ExportActions';

interface KnownDeviceRecord {
  nickname: string;
  firstSeen: number;
  lastSeen: number;
}

const KNOWN_DEVICES_KEY = 'netpulse_known_devices_v1';

function getDeviceKey(host: ScannedHost): string {
  return host.mac && host.mac !== '—' ? host.mac.toUpperCase() : `IP:${host.ip}`;
}

interface IpScannerViewProps {
  isActive: boolean;
  summary: NetworkSummary | null;
  injectedCidr: string | null;
  onConsumeInjectedCidr: () => void;
  onPinWatch: (host: ScannedHost) => void;
  onSendToPorts: (ip: string) => void;
  onSendToTrace: (ip: string) => void;
  onRunningChange: (running: boolean) => void;
}

export function IpScannerView({
  isActive,
  summary,
  injectedCidr,
  onConsumeInjectedCidr,
  onPinWatch,
  onSendToPorts,
  onSendToTrace,
  onRunningChange,
}: IpScannerViewProps) {
  const [cidr, setCidr] = useState('192.168.1.0/24');
  const [viewMode, setViewMode] = useState<'table' | 'heatmap' | 'services'>('table');
  const [hosts, setHosts] = useState<ScannedHost[]>([]);
  const [services, setServices] = useState<LanServiceItem[]>([]);
  const [scanning, setScanning] = useState(false);
  const [phase, setPhase] = useState<ScanProgressEvent['phase']>('done');
  const [scanId, setScanId] = useState<string | null>(null);
  const [progress, setProgress] = useState({ scanned: 0, total: 0 });
  const [filter, setFilter] = useState('');
  const [onlyNew, setOnlyNew] = useState(false);
  const [selectedHost, setSelectedHost] = useState<ScannedHost | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedIp, setCopiedIp] = useState<string | null>(null);
  const [wolSentIp, setWolSentIp] = useState<string | null>(null);
  const [pinnedIp, setPinnedIp] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [newKeysThisSession, setNewKeysThisSession] = useState<Set<string>>(new Set());
  const [knownMap, setKnownMap] = useState<Record<string, KnownDeviceRecord>>(() => {
    try {
      const raw = localStorage.getItem(KNOWN_DEVICES_KEY);
      return raw ? (JSON.parse(raw) as Record<string, KnownDeviceRecord>) : {};
    } catch {
      return {};
    }
  });

  const initializedCidr = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (summary?.cidr && !initializedCidr.current) {
      setCidr(summary.cidr);
      initializedCidr.current = true;
    }
  }, [summary?.cidr]);

  useEffect(() => {
    onRunningChange(scanning);
  }, [scanning, onRunningChange]);

  useEffect(() => {
    const unsub = window.netpulse.onIpScanProgress((ev) => {
      setHosts(ev.hosts);
      if (ev.services) setServices(ev.services);
      setProgress({ scanned: ev.scanned, total: ev.total });
      setPhase(ev.phase);
      if (ev.error) setError(ev.error);
      if (ev.done) {
        setScanning(false);
        setScanId(null);

        const now = Date.now();
        setKnownMap((prev) => {
          const next = { ...prev };
          const newlyDiscovered = new Set<string>();
          for (const h of ev.hosts) {
            const key = getDeviceKey(h);
            if (!next[key]) {
              newlyDiscovered.add(key);
              next[key] = { nickname: '', firstSeen: now, lastSeen: now };
            } else {
              next[key] = { ...next[key], lastSeen: now };
            }
          }
          setNewKeysThisSession(newlyDiscovered);
          localStorage.setItem(KNOWN_DEVICES_KEY, JSON.stringify(next));
          return next;
        });
      }
    });
    return unsub;
  }, []);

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

  const handleStart = async (overrideCidr?: string) => {
    const targetCidr = (overrideCidr ?? cidr).trim();
    setError(null);
    setHosts([]);
    setServices([]);
    setSelectedHost(null);
    setPhase('sweeping');
    setProgress({ scanned: 0, total: 0 });
    setScanning(true);
    try {
      const res = await window.netpulse.startIpScan(targetCidr);
      setScanId(res.scanId);
      setProgress({ scanned: 0, total: res.total });
    } catch (err) {
      setScanning(false);
      setError(err instanceof Error ? err.message : 'Failed to start scan');
    }
  };

  useEffect(() => {
    if (!injectedCidr) return;
    setCidr(injectedCidr);
    onConsumeInjectedCidr();
    handleStart(injectedCidr);
  }, [injectedCidr]);

  const handleStop = async () => {
    if (scanId) await window.netpulse.stopIpScan(scanId);
    setScanning(false);
    setScanId(null);
  };

  const handleWol = async (host: ScannedHost) => {
    if (!host.mac || host.mac === '—') return;
    const res = await window.netpulse.sendWakeOnLan(host.mac);
    if (res.ok) {
      setWolSentIp(host.ip);
      setTimeout(() => setWolSentIp(null), 1500);
    } else if (res.error) {
      setError(res.error);
    }
  };

  const saveNickname = (key: string) => {
    const trimmed = editingValue.trim();
    setKnownMap((prev) => {
      const next = {
        ...prev,
        [key]: {
          nickname: trimmed,
          firstSeen: prev[key]?.firstSeen ?? Date.now(),
          lastSeen: Date.now(),
        },
      };
      localStorage.setItem(KNOWN_DEVICES_KEY, JSON.stringify(next));
      return next;
    });
    setEditingKey(null);
  };

  const filteredHosts = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return hosts.filter((h) => {
      const key = getDeviceKey(h);
      const nick = knownMap[key]?.nickname ?? '';
      if (onlyNew && !newKeysThisSession.has(key)) return false;
      if (!q) return true;
      return (
        h.ip.toLowerCase().includes(q) ||
        h.hostname.toLowerCase().includes(q) ||
        h.mac.toLowerCase().includes(q) ||
        h.vendor.toLowerCase().includes(q) ||
        h.deviceType.toLowerCase().includes(q) ||
        nick.toLowerCase().includes(q) ||
        (h.detail?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [hosts, filter, onlyNew, knownMap, newKeysThisSession]);

  // Build 256-slot /24 occupancy map keyed by last octet
  const subnetPrefix = useMemo(() => {
    const m = cidr.trim().match(/^(\d+\.\d+\.\d+)\.\d+/);
    return m ? m[1] : '192.168.1';
  }, [cidr]);

  const octetMap = useMemo(() => {
    const map = new Map<number, ScannedHost>();
    for (const h of hosts) {
      const parts = h.ip.split('.');
      if (parts.length === 4) {
        map.set(Number(parts[3]), h);
      }
    }
    return map;
  }, [hosts]);

  const handleExportCsv = () => {
    if (filteredHosts.length === 0) return;
    const header = 'IP,Status,Badge,Nickname,Type,Hostname,MAC,Vendor,Detail,LatencyMs\n';
    const rows = filteredHosts
      .map((h) => {
        const key = getDeviceKey(h);
        const nick = knownMap[key]?.nickname ?? '';
        const badge = newKeysThisSession.has(key) ? 'NEW' : 'KNOWN';
        return `"${h.ip}","${h.status}","${badge}","${nick}","${h.deviceType}","${h.hostname}","${h.mac}","${h.vendor}","${h.detail ?? ''}",${h.latencyMs ?? ''}`;
      })
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `netpulse-scan-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyIp = async (ip: string) => {
    await navigator.clipboard.writeText(ip).catch(() => {});
    setCopiedIp(ip);
    setTimeout(() => setCopiedIp(null), 1200);
  };

  const pct = progress.total > 0 ? Math.round((progress.scanned / progress.total) * 100) : 0;

  return (
    <div className="h-full flex flex-col gap-4">
      {/* Header + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EDF3]">
            LAN IP Scanner
          </h1>
          <p className="text-xs text-[#7D8590]">
            ICMP + TCP + ARP discovery · Subnet Heatmap · Clickable mDNS & UPnP Services
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded border border-white/[0.08] bg-[#0C1017] p-0.5 text-xs">
            <button
              onClick={() => setViewMode('table')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded cursor-pointer ${
                viewMode === 'table' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Table
            </button>
            <button
              onClick={() => setViewMode('heatmap')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded cursor-pointer ${
                viewMode === 'heatmap' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
              }`}
            >
              <Grid2X2 className="w-3.5 h-3.5" />
              Heatmap
            </button>
            <button
              onClick={() => setViewMode('services')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded cursor-pointer ${
                viewMode === 'services' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              Services ({services.length})
            </button>
          </div>

          <div className="flex items-center rounded border border-white/[0.1] bg-[#0C1017] focus-within:border-cyan-400/50 transition-colors">
            <span className="px-2.5 text-[11px] font-mono-tech uppercase tracking-wider text-[#7D8590] border-r border-white/[0.07]">
              CIDR
            </span>
            <input
              ref={inputRef}
              value={cidr}
              onChange={(e) => setCidr(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !scanning && handleStart()}
              placeholder="192.168.1.0/24"
              className="bg-transparent px-3 py-1.5 w-40 font-mono-tech text-xs text-[#E6EDF3] outline-none"
            />
          </div>

          {!scanning ? (
            <button
              onClick={() => handleStart()}
              className="flex items-center gap-2 px-4 py-1.5 rounded bg-cyan-400 text-[#07090D] font-semibold text-xs hover:bg-cyan-300 transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Scan Subnet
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

      {/* Progress / Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded border border-white/[0.08] bg-[#0C1017]">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-[11px] uppercase tracking-wider text-[#7D8590]">Devices</span>
            <span className="font-mono-tech text-sm font-semibold text-cyan-300">
              {hosts.length}
            </span>
          </div>
          <div className="h-4 w-px bg-white/[0.08]" />
          <div className="flex items-center gap-2.5">
            <div className="w-32 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
              <div
                className="h-full bg-cyan-400 transition-all duration-150"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="font-mono-tech text-[11px] text-[#7D8590]">
              {scanning && phase === 'identifying'
                ? 'Identifying (mDNS/UPnP/OUI)...'
                : progress.total > 0
                ? `${progress.scanned}/${progress.total} (${pct}%)`
                : 'Ready'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-[#7D8590] cursor-pointer select-none mr-1">
            <input
              type="checkbox"
              checked={onlyNew}
              onChange={(e) => setOnlyNew(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>New only ({newKeysThisSession.size})</span>
          </label>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-white/[0.08] bg-[#07090D]">
            <Search className="w-3.5 h-3.5 text-[#7D8590]" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter IP, nickname, vendor..."
              className="bg-transparent text-xs text-[#E6EDF3] placeholder-[#7D8590] outline-none w-44"
            />
          </div>

          <button
            onClick={handleExportCsv}
            disabled={filteredHosts.length === 0}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/[0.08] bg-[#07090D] hover:border-white/20 text-xs text-[#E6EDF3] disabled:opacity-40 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#7D8590]" />
            CSV
          </button>

          <ExportActions
            disabled={filteredHosts.length === 0}
            filenamePrefix="netpulse-lan-scan"
            getJsonData={() =>
              filteredHosts.map((h) => ({
                ...h,
                nickname: knownMap[getDeviceKey(h)]?.nickname || undefined,
                isNew: newKeysThisSession.has(getDeviceKey(h)),
              }))
            }
            getMarkdownText={() =>
              [
                `# LAN Scan (${cidr})`,
                `| IP | Label / Hostname | Type | MAC | Manufacturer | RTT |`,
                `|---|---|---|---|---|---|`,
                ...filteredHosts.map((h) => {
                  const nick = knownMap[getDeviceKey(h)]?.nickname;
                  const name = nick ? `${nick} (${h.hostname})` : h.hostname;
                  return `| ${h.ip} | ${name} | ${h.deviceType} | ${h.mac} | ${h.vendor} | ${h.latencyMs !== null ? `${h.latencyMs}ms` : 'ARP'} |`;
                }),
              ].join('\n')
            }
          />
        </div>
      </div>

      {error && (
        <div className="px-3.5 py-2 rounded border border-rose-500/35 bg-rose-500/10 text-rose-300 text-xs">
          {error}
        </div>
      )}

      {/* View 1: Table */}
      {viewMode === 'table' && (
        <div className="flex-1 min-h-0 rounded border border-white/[0.08] bg-[#0C1017]/90 overflow-hidden flex flex-col">
          <div className="grid grid-cols-[136px_132px_1fr_142px_175px_70px_126px] gap-2 px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
            <div>IP Address</div>
            <div>Device Type</div>
            <div>Label / Fingerprint</div>
            <div>MAC Address</div>
            <div>Manufacturer</div>
            <div className="text-right">RTT</div>
            <div className="text-right">Actions</div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
            {filteredHosts.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#7D8590]">
                <Radar className={`w-9 h-9 mb-3 ${scanning ? 'text-cyan-400 animate-pulse' : 'text-white/20'}`} />
                <div className="text-sm font-medium text-[#E6EDF3]">
                  {scanning ? 'Sweeping subnet for active hosts...' : 'No hosts scanned yet'}
                </div>
                <div className="text-xs mt-1 max-w-md">
                  Click <span className="text-cyan-300">Scan Subnet</span> to discover and fingerprint devices on{' '}
                  <span className="font-mono-tech text-[#E6EDF3]">{cidr}</span>.
                </div>
              </div>
            ) : (
              filteredHosts.map((host) => {
                const key = getDeviceKey(host);
                const nickname = knownMap[key]?.nickname ?? '';
                const isNew = newKeysThisSession.has(key);
                const isEditing = editingKey === key;

                return (
                  <div
                    key={host.ip}
                    className="grid grid-cols-[136px_132px_1fr_142px_175px_70px_126px] gap-2 px-4 py-2.5 items-center hover:bg-white/[0.025] transition-colors group"
                  >
                    <button
                      onClick={() => copyIp(host.ip)}
                      className="flex items-center gap-1.5 font-mono-tech text-xs text-[#E6EDF3] hover:text-cyan-300 text-left cursor-pointer"
                      title="Copy IP"
                    >
                      <span>{host.ip}</span>
                      {copiedIp === host.ip ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3 text-[#7D8590] opacity-0 group-hover:opacity-100" />
                      )}
                    </button>

                    <div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono-tech border inline-block truncate max-w-full ${
                          host.status === 'gateway'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            : host.status === 'self'
                            ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                            : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                        }`}
                      >
                        {host.deviceType}
                      </span>
                    </div>

                    <div className="min-w-0">
                      {isEditing ? (
                        <input
                          autoFocus
                          value={editingValue}
                          onChange={(e) => setEditingValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveNickname(key);
                            if (e.key === 'Escape') setEditingKey(null);
                          }}
                          onBlur={() => saveNickname(key)}
                          placeholder="Device nickname..."
                          className="w-full px-2 py-0.5 rounded border border-cyan-400/50 bg-[#07090D] text-xs text-[#E6EDF3] outline-none"
                        />
                      ) : (
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isNew && (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-mono-tech uppercase bg-amber-400/20 text-amber-300 border border-amber-400/35 shrink-0">
                              NEW
                            </span>
                          )}
                          <span className="text-xs text-[#E6EDF3] truncate font-mono-tech">
                            {nickname || host.hostname}
                          </span>
                          {nickname && host.hostname !== '—' && (
                            <span className="text-[11px] text-[#7D8590] truncate">
                              ({host.hostname})
                            </span>
                          )}
                          <button
                            onClick={() => {
                              setEditingKey(key);
                              setEditingValue(nickname);
                            }}
                            title="Set device nickname"
                            className="p-0.5 text-[#7D8590] hover:text-cyan-300 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      {host.detail && (
                        <div className="text-[11px] text-[#7D8590] truncate">{host.detail}</div>
                      )}
                    </div>

                    <div className="font-mono-tech text-[11px] text-[#7D8590]">{host.mac}</div>

                    <div className="text-xs text-[#E6EDF3]/85 truncate" title={host.vendor}>
                      {host.vendor}
                    </div>

                    <div className="text-right font-mono-tech text-xs">
                      {host.latencyMs !== null ? (
                        <span
                          className={
                            host.latencyMs < 15
                              ? 'text-emerald-400'
                              : host.latencyMs < 60
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }
                        >
                          {host.latencyMs}ms
                        </span>
                      ) : (
                        <span className="text-[#7D8590]" title="Discovered via ARP/TCP">
                          ARP
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => {
                          onPinWatch(host);
                          setPinnedIp(host.ip);
                          setTimeout(() => setPinnedIp(null), 1400);
                        }}
                        title={pinnedIp === host.ip ? 'Pinned to Watchlist!' : 'Pin to Watchlist'}
                        className={`p-1.5 rounded border border-white/[0.07] bg-[#07090D] transition-colors cursor-pointer ${
                          pinnedIp === host.ip
                            ? 'border-emerald-400/50 text-emerald-400'
                            : 'hover:border-cyan-400/40 text-[#7D8590] hover:text-cyan-300'
                        }`}
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onSendToPorts(host.ip)}
                        title="Scan Open Ports"
                        className="p-1.5 rounded border border-white/[0.07] bg-[#07090D] hover:border-cyan-400/40 text-[#7D8590] hover:text-cyan-300 transition-colors cursor-pointer"
                      >
                        <PlugZap className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onSendToTrace(host.ip)}
                        title="Traceroute to IP"
                        className="p-1.5 rounded border border-white/[0.07] bg-[#07090D] hover:border-cyan-400/40 text-[#7D8590] hover:text-cyan-300 transition-colors cursor-pointer"
                      >
                        <Route className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleWol(host)}
                        disabled={!host.mac || host.mac === '—'}
                        title={wolSentIp === host.ip ? 'Magic Packet Sent!' : 'Send Wake-on-LAN'}
                        className={`p-1.5 rounded border border-white/[0.07] bg-[#07090D] transition-colors cursor-pointer disabled:opacity-30 ${
                          wolSentIp === host.ip
                            ? 'border-emerald-400/50 text-emerald-400'
                            : 'hover:border-amber-400/40 text-[#7D8590] hover:text-amber-300'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* View 2: 16x16 /24 Subnet Heatmap */}
      {viewMode === 'heatmap' && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_290px] gap-4 overflow-hidden">
          <div className="rounded border border-white/[0.08] bg-[#0C1017] p-4 flex flex-col justify-between overflow-y-auto">
            <div className="flex items-center justify-between mb-3 text-xs">
              <span className="font-mono-tech text-[#E6EDF3]">
                {subnetPrefix}.0 – {subnetPrefix}.255 Occupancy Grid
              </span>
              <div className="flex items-center gap-3 text-[11px] text-[#7D8590]">
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-400" /> Gateway
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-cyan-400" /> This PC
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400" /> Online
                </span>
              </div>
            </div>

            <div className="grid grid-cols-16 gap-1.5">
              {Array.from({ length: 256 }, (_, octet) => {
                const host = octetMap.get(octet);
                const reserved = octet === 0 || octet === 255;
                const activeBg = !host
                  ? reserved
                    ? 'bg-white/[0.02] text-white/15 border-white/[0.04]'
                    : 'bg-[#07090D] text-[#7D8590]/60 border-white/[0.06] hover:border-white/20'
                  : host.status === 'gateway'
                  ? 'bg-amber-400/25 text-amber-200 border-amber-400/50'
                  : host.status === 'self'
                  ? 'bg-cyan-400/25 text-cyan-200 border-cyan-400/50'
                  : 'bg-emerald-400/25 text-emerald-200 border-emerald-400/45';

                return (
                  <button
                    key={octet}
                    onClick={() => host && setSelectedHost(host)}
                    title={
                      host
                        ? `${host.ip} · ${host.vendor} · ${host.hostname}`
                        : `${subnetPrefix}.${octet} (Unused)`
                    }
                    className={`aspect-square rounded-xs border font-mono-tech text-[10px] flex items-center justify-center transition-all ${activeBg} ${
                      host ? 'cursor-pointer hover:scale-105' : 'cursor-default'
                    }`}
                  >
                    {octet}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded border border-white/[0.08] bg-[#0C1017] p-4 flex flex-col gap-3">
            <div className="text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
              Selected Slot Details
            </div>
            {!selectedHost ? (
              <div className="flex-1 flex items-center justify-center text-center text-xs text-[#7D8590]">
                Click any highlighted cell in the 16×16 grid to inspect its host telemetry.
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                <div className="font-mono-tech text-base font-semibold text-cyan-300">
                  {selectedHost.ip}
                </div>
                <div className="space-y-1.5">
                  <div>
                    <span className="text-[#7D8590]">Type: </span>
                    <span className="text-[#E6EDF3]">{selectedHost.deviceType}</span>
                  </div>
                  <div>
                    <span className="text-[#7D8590]">Hostname: </span>
                    <span className="font-mono-tech text-[#E6EDF3]">{selectedHost.hostname}</span>
                  </div>
                  <div>
                    <span className="text-[#7D8590]">MAC: </span>
                    <span className="font-mono-tech text-[#E6EDF3]">{selectedHost.mac}</span>
                  </div>
                  <div>
                    <span className="text-[#7D8590]">Vendor: </span>
                    <span className="text-[#E6EDF3]">{selectedHost.vendor}</span>
                  </div>
                  {selectedHost.detail && (
                    <div>
                      <span className="text-[#7D8590]">Detail: </span>
                      <span className="text-[#E6EDF3]">{selectedHost.detail}</span>
                    </div>
                  )}
                </div>
                <div className="pt-2 flex flex-wrap gap-2">
                  <button
                    onClick={() => onPinWatch(selectedHost)}
                    className="px-2.5 py-1 rounded border border-cyan-400/40 bg-cyan-400/15 text-cyan-200 text-xs cursor-pointer"
                  >
                    Pin Watch
                  </button>
                  <button
                    onClick={() => onSendToPorts(selectedHost.ip)}
                    className="px-2.5 py-1 rounded border border-white/[0.12] bg-[#07090D] text-[#E6EDF3] text-xs cursor-pointer"
                  >
                    Scan Ports
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* View 3: Clickable LAN Services (mDNS / SSDP / HTTP) */}
      {viewMode === 'services' && (
        <div className="flex-1 min-h-0 rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
          <div className="grid grid-cols-[90px_140px_1fr_180px_160px] gap-3 px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
            <div>Protocol</div>
            <div>IP Address</div>
            <div>Service Name</div>
            <div>Type</div>
            <div className="text-right">Open</div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
            {services.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#7D8590]">
                <Radio className="w-9 h-9 mb-3 text-white/20" />
                <div className="text-sm font-medium text-[#E6EDF3]">No advertised LAN services yet</div>
                <div className="text-xs mt-1 max-w-md">
                  Run a subnet scan to discover mDNS, UPnP/SSDP, and local web admin portals.
                </div>
              </div>
            ) : (
              services.map((svc, idx) => (
                <div
                  key={`${svc.ip}-${svc.protocol}-${idx}`}
                  className="grid grid-cols-[90px_140px_1fr_180px_160px] gap-3 px-4 py-2.5 items-center text-xs hover:bg-white/[0.02]"
                >
                  <span className="px-2 py-0.5 rounded font-mono-tech text-[10px] bg-cyan-400/10 text-cyan-300 border border-cyan-400/25 w-16 text-center">
                    {svc.protocol}
                  </span>
                  <span className="font-mono-tech text-[#E6EDF3]">{svc.ip}</span>
                  <span className="text-[#E6EDF3] truncate">{svc.name}</span>
                  <span className="text-[#7D8590] truncate">{svc.serviceType}</span>
                  <div className="text-right">
                    {svc.url ? (
                      <button
                        onClick={() => window.netpulse.openExternalUrl(svc.url!)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-cyan-400/35 bg-cyan-400/10 text-cyan-200 hover:bg-cyan-400/20 font-mono-tech text-[11px] cursor-pointer"
                      >
                        <span>{svc.url}</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    ) : (
                      <span className="text-[#7D8590]">—</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
