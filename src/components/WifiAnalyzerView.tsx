import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import type { WifiScanSnapshot } from '../types/network';

export function WifiAnalyzerView({ isActive }: { isActive: boolean }) {
  const [snapshot, setSnapshot] = useState<WifiScanSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  const runScan = async () => {
    setLoading(true);
    try {
      const res = await window.netpulse.scanWifiNetworks();
      setSnapshot(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isActive && !snapshot) {
      runScan();
    }
  }, [isActive, snapshot]);

  const channelCounts = useMemo(() => {
    const map = new Map<number, { count: number; band: string }>();
    for (const n of snapshot?.networks ?? []) {
      if (!n.channel) continue;
      const cur = map.get(n.channel) ?? { count: 0, band: n.band };
      cur.count += 1;
      map.set(n.channel, cur);
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [snapshot]);

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EDF3]">
            Wi-Fi Signal & Channel Analyzer
          </h1>
          <p className="text-xs text-[#7D8590]">
            Wireless adapter telemetry, nearby BSSID signal strength & channel congestion
          </p>
        </div>

        <button
          onClick={runScan}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-1.5 rounded bg-cyan-400 text-[#07090D] font-semibold text-xs hover:bg-cyan-300 disabled:opacity-50 transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Scanning...' : 'Scan Wi-Fi'}
        </button>
      </div>

      {!snapshot || !snapshot.available ? (
        <div className="flex-1 rounded border border-white/[0.08] bg-[#0C1017] flex flex-col items-center justify-center text-center p-8 text-[#7D8590]">
          <WifiOff className="w-10 h-10 mb-3 text-white/20" />
          <div className="text-sm font-medium text-[#E6EDF3]">
            {loading ? 'Scanning wireless adapters...' : 'No Wi-Fi Adapter Detected'}
          </div>
          <div className="text-xs mt-1 max-w-md">
            {snapshot?.message ??
              'This system appears to be wired via Ethernet with no active wireless interface.'}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col gap-4 overflow-hidden">
          {/* Active Interface */}
          {snapshot.activeInterface && (
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#7D8590]">SSID</div>
                <div className="mt-1 text-sm font-semibold text-cyan-300 truncate">
                  {snapshot.activeInterface.ssid ?? snapshot.activeInterface.state}
                </div>
              </div>
              <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#7D8590]">Signal</div>
                <div className="mt-1 font-mono-tech text-lg font-semibold text-emerald-400">
                  {snapshot.activeInterface.signalPct ?? '—'}%
                </div>
              </div>
              <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#7D8590]">Channel / Band</div>
                <div className="mt-1 font-mono-tech text-xs text-[#E6EDF3]">
                  Ch {snapshot.activeInterface.channel ?? '—'} ({snapshot.activeInterface.band ?? '—'})
                </div>
              </div>
              <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#7D8590]">Link Speed</div>
                <div className="mt-1 font-mono-tech text-xs text-[#E6EDF3]">
                  ↓{snapshot.activeInterface.receiveRateMbps ?? '—'} / ↑
                  {snapshot.activeInterface.transmitRateMbps ?? '—'} Mbps
                </div>
              </div>
              <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#7D8590]">Radio</div>
                <div className="mt-1 font-mono-tech text-xs text-[#E6EDF3] truncate">
                  {snapshot.activeInterface.radioType ?? '—'}
                </div>
              </div>
              <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3">
                <div className="text-[10px] uppercase tracking-wider text-[#7D8590]">Security</div>
                <div className="mt-1 font-mono-tech text-xs text-[#E6EDF3] truncate">
                  {snapshot.activeInterface.authentication ?? '—'}
                </div>
              </div>
            </div>
          )}

          {/* Channel Congestion */}
          {channelCounts.length > 0 && (
            <div className="rounded border border-white/[0.08] bg-[#0C1017] p-4">
              <div className="text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590] mb-3">
                Channel Congestion Map
              </div>
              <div className="flex flex-wrap items-end gap-3">
                {channelCounts.map(([ch, info]) => (
                  <div key={ch} className="flex flex-col items-center gap-1 min-w-[44px]">
                    <span className="font-mono-tech text-[10px] text-cyan-300">{info.count} AP</span>
                    <div className="w-6 h-12 rounded bg-white/[0.06] flex items-end overflow-hidden">
                      <div
                        className={`w-full ${
                          info.count >= 4
                            ? 'bg-rose-400'
                            : info.count >= 2
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                        }`}
                        style={{ height: `${Math.min(100, info.count * 22)}%` }}
                      />
                    </div>
                    <span className="font-mono-tech text-[10px] text-[#E6EDF3]">Ch {ch}</span>
                    <span className="text-[9px] text-[#7D8590]">{info.band}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Nearby BSSIDs */}
          <div className="flex-1 min-h-0 rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
            <div className="grid grid-cols-[1fr_145px_95px_95px_125px_125px] gap-2 px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
              <div>SSID</div>
              <div>BSSID</div>
              <div>Channel</div>
              <div>Band</div>
              <div>Security</div>
              <div>Signal</div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
              {snapshot.networks.map((n, i) => (
                <div
                  key={`${n.bssid}-${i}`}
                  className="grid grid-cols-[1fr_145px_95px_95px_125px_125px] gap-2 px-4 py-2.5 items-center text-xs hover:bg-white/[0.02]"
                >
                  <div className="flex items-center gap-2 font-medium text-[#E6EDF3] truncate">
                    <Wifi className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="truncate">{n.ssid}</span>
                  </div>
                  <div className="font-mono-tech text-[11px] text-[#7D8590]">{n.bssid}</div>
                  <div className="font-mono-tech text-xs text-[#E6EDF3]">Ch {n.channel}</div>
                  <div className="font-mono-tech text-[11px] text-[#7D8590]">{n.band}</div>
                  <div className="text-xs text-[#7D8590] truncate">{n.authentication}</div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                      <div
                        className={`h-full ${
                          n.signalPct >= 70
                            ? 'bg-emerald-400'
                            : n.signalPct >= 45
                            ? 'bg-amber-400'
                            : 'bg-rose-400'
                        }`}
                        style={{ width: `${n.signalPct}%` }}
                      />
                    </div>
                    <span className="font-mono-tech text-[11px] w-8 text-right text-[#E6EDF3]">
                      {n.signalPct}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
