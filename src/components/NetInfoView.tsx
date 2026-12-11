import { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, Network, RefreshCw, Search } from 'lucide-react';
import type { NetworkConnectionsSnapshot } from '../types/network';

function calculateSubnet(cidrInput: string) {
  const m = cidrInput.trim().match(/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/);
  if (!m) return null;
  const parts = m[1].split('.').map(Number);
  const prefix = Number(m[2]);
  if (parts.some((p) => p < 0 || p > 255) || prefix < 0 || prefix > 32) return null;

  const ipInt = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  const maskInt = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  const wildcardInt = (~maskInt) >>> 0;
  const networkInt = (ipInt & maskInt) >>> 0;
  const broadcastInt = (networkInt | wildcardInt) >>> 0;

  const toIp = (n: number) =>
    [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff].join('.');

  const totalHosts = Math.pow(2, 32 - prefix);
  const usableHosts = prefix >= 31 ? totalHosts : Math.max(0, totalHosts - 2);
  const firstHost = prefix >= 31 ? toIp(networkInt) : toIp((networkInt + 1) >>> 0);
  const lastHost = prefix >= 31 ? toIp(broadcastInt) : toIp((broadcastInt - 1) >>> 0);

  return {
    network: toIp(networkInt),
    broadcast: toIp(broadcastInt),
    netmask: toIp(maskInt),
    wildcard: toIp(wildcardInt),
    range: `${firstHost} — ${lastHost}`,
    usableHosts,
    totalHosts,
  };
}

export function NetInfoView({ isActive }: { isActive: boolean }) {
  const [snapshot, setSnapshot] = useState<NetworkConnectionsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'connections' | 'processes' | 'interfaces' | 'subnet'>('connections');
  const [filter, setFilter] = useState('');
  const [listeningOnly, setListeningOnly] = useState(false);
  const [cidrCalc, setCidrCalc] = useState('192.168.0.100/24');
  const inputRef = useRef<HTMLInputElement>(null);

  const loadSnapshot = async () => {
    setLoading(true);
    try {
      const res = await window.netpulse.getInterfacesAndConnections();
      setSnapshot(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isActive) return;
    loadSnapshot();
    const timer = setInterval(loadSnapshot, 4000);
    return () => clearInterval(timer);
  }, [isActive]);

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

  const filteredConnections = useMemo(() => {
    if (!snapshot) return [];
    const q = filter.trim().toLowerCase();
    return snapshot.connections.filter((c) => {
      if (listeningOnly && c.state !== 'LISTENING' && c.state !== 'BOUND') return false;
      if (!q) return true;
      return (
        c.processName.toLowerCase().includes(q) ||
        c.localPort.includes(q) ||
        c.remoteAddress.toLowerCase().includes(q) ||
        (c.remoteGeo?.toLowerCase().includes(q) ?? false) ||
        c.state.toLowerCase().includes(q) ||
        String(c.pid).includes(q)
      );
    });
  }, [snapshot, filter, listeningOnly]);

  const subnetInfo = useMemo(() => calculateSubnet(cidrCalc), [cidrCalc]);

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EDF3]">
            System Sockets, Traffic & Subnet
          </h1>
          <p className="text-xs text-[#7D8590]">
            Live RX/TX throughput, active connections with Geo/ASN, top apps, and CIDR calculator
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {snapshot?.rxKbps !== null && snapshot?.rxKbps !== undefined && (
            <div className="px-2.5 py-1 rounded border border-white/[0.08] bg-[#0C1017] font-mono-tech text-[11px] flex items-center gap-2">
              <span className="text-cyan-300">↓ {snapshot.rxKbps} KB/s</span>
              <span className="text-emerald-300">↑ {snapshot.txKbps ?? 0} KB/s</span>
            </div>
          )}

          <div className="flex rounded border border-white/[0.08] bg-[#0C1017] p-0.5 text-xs">
            <button
              onClick={() => setTab('connections')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                tab === 'connections' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
              }`}
            >
              Sockets
            </button>
            <button
              onClick={() => setTab('processes')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                tab === 'processes' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
              }`}
            >
              Top Apps
            </button>
            <button
              onClick={() => setTab('interfaces')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                tab === 'interfaces' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
              }`}
            >
              Interfaces
            </button>
            <button
              onClick={() => setTab('subnet')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                tab === 'subnet' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
              }`}
            >
              CIDR Calc
            </button>
          </div>

          <button
            onClick={loadSnapshot}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/[0.1] bg-[#0C1017] hover:border-cyan-400/40 text-xs text-[#E6EDF3] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-cyan-400' : 'text-[#7D8590]'}`} />
            Refresh
          </button>
        </div>
      </div>

      {tab === 'connections' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded border border-white/[0.08] bg-[#0C1017]">
            <div className="flex items-center gap-4 text-xs">
              <span className="text-[#7D8590]">
                Showing{' '}
                <span className="font-mono-tech text-cyan-300">{filteredConnections.length}</span>{' '}
                sockets
              </span>
              <label className="flex items-center gap-1.5 text-[#E6EDF3] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={listeningOnly}
                  onChange={(e) => setListeningOnly(e.target.checked)}
                  className="accent-cyan-400"
                />
                <span>Listening / Bound only</span>
              </label>
            </div>

            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-white/[0.08] bg-[#07090D]">
              <Search className="w-3.5 h-3.5 text-[#7D8590]" />
              <input
                ref={inputRef}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter process, port, remote org..."
                className="bg-transparent text-xs text-[#E6EDF3] placeholder-[#7D8590] outline-none w-56"
              />
            </div>
          </div>

          <div className="flex-1 min-h-0 rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
            <div className="grid grid-cols-[58px_168px_172px_108px_64px_150px_1fr] gap-2 px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
              <div>Proto</div>
              <div>Local Endpoint</div>
              <div>Remote Endpoint</div>
              <div>State</div>
              <div>PID</div>
              <div>Process</div>
              <div>Remote Org / Geo</div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
              {filteredConnections.slice(0, 300).map((c, idx) => (
                <div
                  key={`${c.protocol}-${c.localAddress}-${c.localPort}-${c.remoteAddress}-${c.pid}-${idx}`}
                  className="grid grid-cols-[58px_168px_172px_108px_64px_150px_1fr] gap-2 px-4 py-2 items-center hover:bg-white/[0.02] text-xs font-mono-tech"
                >
                  <span className={c.protocol === 'TCP' ? 'text-cyan-300' : 'text-amber-300'}>
                    {c.protocol}
                  </span>
                  <span className="text-[#E6EDF3] truncate">
                    {c.localAddress}:{c.localPort}
                  </span>
                  <span className="text-[#7D8590] truncate">
                    {c.remoteAddress}:{c.remotePort}
                  </span>
                  <span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] border ${
                        c.state === 'LISTENING' || c.state === 'BOUND'
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                          : c.state === 'ESTABLISHED'
                          ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25'
                          : 'bg-white/[0.04] text-[#7D8590] border-white/[0.08]'
                      }`}
                    >
                      {c.state}
                    </span>
                  </span>
                  <span className="text-[#7D8590]">{c.pid}</span>
                  <span className="text-[#E6EDF3] font-sans truncate">{c.processName}</span>
                  <span className="text-cyan-300/80 text-[11px] truncate">
                    {c.remoteGeo ?? '—'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {tab === 'processes' && (
        <div className="flex-1 min-h-0 rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
          <div className="grid grid-cols-[1fr_130px_130px_130px] gap-3 px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
            <div>Process Name</div>
            <div className="text-right">Total Sockets</div>
            <div className="text-right">Established</div>
            <div className="text-right">Listening</div>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
            {(snapshot?.topProcesses ?? []).map((p) => (
              <div
                key={p.processName}
                className="grid grid-cols-[1fr_130px_130px_130px] gap-3 px-4 py-2.5 items-center text-xs hover:bg-white/[0.02]"
              >
                <span className="font-medium text-[#E6EDF3]">{p.processName}</span>
                <span className="text-right font-mono-tech text-cyan-300">{p.socketCount}</span>
                <span className="text-right font-mono-tech text-emerald-300">
                  {p.establishedCount}
                </span>
                <span className="text-right font-mono-tech text-[#7D8590]">
                  {p.listeningCount}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'interfaces' && (
        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-3 pr-1">
          {(snapshot?.interfaces ?? []).map((iface, i) => (
            <div
              key={`${iface.name}-${iface.address}-${i}`}
              className="rounded border border-white/[0.08] bg-[#0C1017] p-4 space-y-2"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Network className="w-4 h-4 text-cyan-400" />
                  <span className="text-xs font-semibold text-[#E6EDF3]">{iface.name}</span>
                </div>
                <span className="font-mono-tech text-[10px] px-2 py-0.5 rounded border border-white/[0.1] text-[#7D8590]">
                  {iface.family} {iface.internal ? '· Loopback' : ''}
                </span>
              </div>
              <div className="grid grid-cols-[90px_1fr] gap-y-1 text-xs font-mono-tech">
                <span className="text-[#7D8590] font-sans">Address</span>
                <span className="text-cyan-300">{iface.cidr ?? iface.address}</span>
                <span className="text-[#7D8590] font-sans">Netmask</span>
                <span className="text-[#E6EDF3]">{iface.netmask}</span>
                <span className="text-[#7D8590] font-sans">MAC</span>
                <span className="text-[#E6EDF3]">{iface.mac}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'subnet' && (
        <div className="rounded border border-white/[0.08] bg-[#0C1017] p-5 space-y-5 max-w-2xl">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-cyan-400" />
              <span className="text-sm font-semibold text-[#E6EDF3]">IPv4 CIDR Calculator</span>
            </div>
            <input
              ref={inputRef}
              value={cidrCalc}
              onChange={(e) => setCidrCalc(e.target.value)}
              placeholder="192.168.1.0/24"
              className="px-3 py-1.5 rounded border border-white/[0.12] bg-[#07090D] font-mono-tech text-xs text-cyan-300 outline-none focus:border-cyan-400/50 w-52"
            />
          </div>

          {!subnetInfo ? (
            <div className="text-xs text-rose-300">Enter valid IPv4 CIDR notation (e.g. 10.0.0.0/16)</div>
          ) : (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded bg-[#07090D] border border-white/[0.07]">
                <div className="text-[#7D8590] text-[10px] uppercase tracking-wider">Network ID</div>
                <div className="mt-1 font-mono-tech text-sm text-[#E6EDF3]">{subnetInfo.network}</div>
              </div>
              <div className="p-3 rounded bg-[#07090D] border border-white/[0.07]">
                <div className="text-[#7D8590] text-[10px] uppercase tracking-wider">Broadcast</div>
                <div className="mt-1 font-mono-tech text-sm text-[#E6EDF3]">{subnetInfo.broadcast}</div>
              </div>
              <div className="p-3 rounded bg-[#07090D] border border-white/[0.07]">
                <div className="text-[#7D8590] text-[10px] uppercase tracking-wider">Subnet Mask</div>
                <div className="mt-1 font-mono-tech text-sm text-cyan-300">{subnetInfo.netmask}</div>
              </div>
              <div className="p-3 rounded bg-[#07090D] border border-white/[0.07]">
                <div className="text-[#7D8590] text-[10px] uppercase tracking-wider">Wildcard Mask</div>
                <div className="mt-1 font-mono-tech text-sm text-[#E6EDF3]">{subnetInfo.wildcard}</div>
              </div>
              <div className="p-3 rounded bg-[#07090D] border border-white/[0.07] col-span-2 flex items-center justify-between">
                <div>
                  <div className="text-[#7D8590] text-[10px] uppercase tracking-wider">Usable Host Range</div>
                  <div className="mt-1 font-mono-tech text-sm text-emerald-300">{subnetInfo.range}</div>
                </div>
                <div className="text-right">
                  <div className="text-[#7D8590] text-[10px] uppercase tracking-wider">Usable Hosts</div>
                  <div className="mt-1 font-mono-tech text-sm text-[#E6EDF3]">
                    {subnetInfo.usableHosts.toLocaleString()} / {subnetInfo.totalHosts.toLocaleString()}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
