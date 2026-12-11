import { useEffect, useRef, useState } from 'react';
import { Bell, FileText, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import type { MonitorSnapshot } from '../types/network';

interface WatchlistViewProps {
  isActive: boolean;
  snapshot: MonitorSnapshot;
  onRefreshSnapshot: () => void;
  onOpenHealthReport: () => void;
}

export function WatchlistView({
  isActive,
  snapshot,
  onRefreshSnapshot,
  onOpenHealthReport,
}: WatchlistViewProps) {
  const [label, setLabel] = useState('');
  const [host, setHost] = useState('');
  const [kind, setKind] = useState<'lan' | 'wan' | 'ssl'>('wan');
  const [checking, setChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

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

  const handleAdd = async () => {
    if (!host.trim()) return;
    await window.netpulse.addWatchTarget({
      label: label.trim() || host.trim(),
      host: host.trim(),
      kind,
    });
    setLabel('');
    setHost('');
    onRefreshSnapshot();
  };

  const handleCheckNow = async () => {
    setChecking(true);
    try {
      await window.netpulse.runWatchlistNow();
    } finally {
      setChecking(false);
    }
  };

  const totalOutageSamples = snapshot.outageHistory.length;
  const offlineSamples = snapshot.outageHistory.filter((s) => !s.online).length;
  const uptime24h =
    totalOutageSamples > 0
      ? (((totalOutageSamples - offlineSamples) / totalOutageSamples) * 100).toFixed(2)
      : '100.00';

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EDF3]">
            Watchlist & 24h Outage Log
          </h1>
          <p className="text-xs text-[#7D8590]">
            Pinned LAN/WAN/SSL monitors with Windows toast alerts & background connectivity log
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onOpenHealthReport}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-cyan-400/35 bg-cyan-400/10 text-cyan-200 hover:bg-cyan-400/20 text-xs font-medium cursor-pointer transition-colors"
          >
            <FileText className="w-3.5 h-3.5" />
            Health Report
          </button>

          <button
            onClick={handleCheckNow}
            disabled={checking}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-cyan-400 text-[#07090D] font-semibold text-xs hover:bg-cyan-300 disabled:opacity-50 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            Check Now
          </button>
        </div>
      </div>

      {/* Add Watch Target */}
      <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5 rounded border border-white/[0.08] bg-[#0C1017]">
        <input
          ref={inputRef}
          value={host}
          onChange={(e) => setHost(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
          placeholder="Host, IP, or SSL domain (e.g. api.github.com)"
          className="flex-1 min-w-[200px] px-3 py-1.5 rounded border border-white/[0.08] bg-[#07090D] font-mono-tech text-xs text-[#E6EDF3] outline-none focus:border-cyan-400/50"
        />
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
          placeholder="Nickname (optional)"
          className="w-44 px-3 py-1.5 rounded border border-white/[0.08] bg-[#07090D] text-xs text-[#E6EDF3] outline-none focus:border-cyan-400/50"
        />
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as 'lan' | 'wan' | 'ssl')}
          className="px-2.5 py-1.5 rounded border border-white/[0.08] bg-[#07090D] text-xs text-[#E6EDF3] outline-none cursor-pointer"
        >
          <option value="wan">WAN Host</option>
          <option value="lan">LAN Device</option>
          <option value="ssl">SSL + Ping</option>
        </select>
        <button
          onClick={handleAdd}
          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded border border-cyan-400/40 bg-cyan-400/15 text-cyan-200 hover:bg-cyan-400/25 text-xs font-medium cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Pin Watch
        </button>
      </div>

      {/* 24h Background Availability Strip */}
      <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
              24h WAN Availability
            </span>
            <span className="font-mono-tech font-semibold text-emerald-400">{uptime24h}%</span>
            <span className="font-mono-tech text-[11px] text-[#7D8590]">
              ({totalOutageSamples} samples · {offlineSamples} drops)
            </span>
          </div>
          {totalOutageSamples > 0 && (
            <button
              onClick={() => window.netpulse.clearOutageHistory()}
              className="text-[11px] text-[#7D8590] hover:text-[#E6EDF3] cursor-pointer"
            >
              Clear Log
            </button>
          )}
        </div>
        <div className="h-5 rounded bg-[#07090D] border border-white/[0.06] flex items-stretch gap-0.5 p-1 overflow-hidden">
          {totalOutageSamples === 0 ? (
            <div className="text-[11px] text-[#7D8590] flex items-center px-2">
              Collecting background 30s health samples...
            </div>
          ) : (
            snapshot.outageHistory.slice(-120).map((s, idx) => (
              <div
                key={`${s.timestamp}-${idx}`}
                title={`${new Date(s.timestamp).toLocaleTimeString()} · WAN: ${
                  s.wanMs !== null ? `${s.wanMs}ms` : 'DOWN'
                } · GW: ${s.gatewayMs !== null ? `${s.gatewayMs}ms` : '—'}`}
                className={`flex-1 rounded-xs min-w-[2px] ${
                  !s.online
                    ? 'bg-rose-500'
                    : (s.wanMs ?? 0) > 90
                    ? 'bg-amber-400'
                    : 'bg-emerald-400/80'
                }`}
              />
            ))
          )}
        </div>
      </div>

      {/* Watchlist Grid + Alert Feed */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-4 overflow-hidden">
        {/* Pinned Targets */}
        <div className="rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
            Pinned Targets ({snapshot.watchlist.length})
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
            {snapshot.watchlist.map((item) => {
              const uptime =
                item.totalChecks > 0
                  ? ((item.upChecks / item.totalChecks) * 100).toFixed(0)
                  : '—';
              return (
                <div
                  key={item.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.02]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        item.lastAlive === null
                          ? 'bg-white/25'
                          : item.lastAlive
                          ? 'bg-emerald-400'
                          : 'bg-rose-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#E6EDF3] truncate flex items-center gap-2">
                        <span>{item.label}</span>
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-mono-tech uppercase border border-white/[0.1] text-[#7D8590]">
                          {item.kind}
                        </span>
                      </div>
                      <div className="font-mono-tech text-[11px] text-[#7D8590] truncate">
                        {item.host} · Uptime {uptime}%
                        {item.kind === 'ssl' && item.sslDaysRemaining !== null && item.sslDaysRemaining !== undefined && (
                          <span
                            className={`ml-2 ${
                              item.sslDaysRemaining < 14 ? 'text-amber-300' : 'text-emerald-300'
                            }`}
                          >
                            · SSL {item.sslDaysRemaining}d
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono-tech text-xs text-[#E6EDF3]">
                      {item.lastAlive === null
                        ? '...'
                        : item.lastAlive
                        ? `${item.lastLatencyMs ?? 0} ms`
                        : 'DOWN'}
                    </span>
                    <button
                      onClick={() => window.netpulse.removeWatchTarget(item.id)}
                      className="p-1 text-[#7D8590] hover:text-rose-400 cursor-pointer"
                      title="Remove target"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Desktop Alert History */}
        <div className="rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] flex items-center gap-2 text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
            <Bell className="w-3.5 h-3.5 text-amber-400" />
            <span>Notification & State Log ({snapshot.events.length})</span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
            {snapshot.events.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#7D8590]">
                <ShieldAlert className="w-7 h-7 mx-auto mb-2 text-white/20" />
                No outages or SSL expiry warnings logged yet.
              </div>
            ) : (
              snapshot.events.map((ev) => (
                <div key={ev.id} className="px-4 py-2.5 space-y-0.5 text-xs">
                  <div className="flex items-center justify-between font-mono-tech text-[10px]">
                    <span
                      className={
                        ev.event === 'down'
                          ? 'text-rose-400 uppercase'
                          : ev.event === 'ssl-expiring'
                          ? 'text-amber-300 uppercase'
                          : 'text-emerald-400 uppercase'
                      }
                    >
                      {ev.event}
                    </span>
                    <span className="text-[#7D8590]">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="text-[#E6EDF3]/90">{ev.message}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
