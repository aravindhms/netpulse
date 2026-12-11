import {
  Bell,
  Gauge,
  Globe,
  Lock,
  Network,
  PlugZap,
  Radar,
  Route,
  Timer,
  Wifi,
} from 'lucide-react';
import type { ToolId } from '../types/network';

interface SideRailProps {
  activeTool: ToolId;
  onSelect: (id: ToolId) => void;
  activeIndicators: Partial<Record<ToolId, boolean>>;
}

const TOOLS: Array<{
  id: ToolId;
  label: string;
  sub: string;
  shortcut: string;
  icon: typeof Radar;
}> = [
  { id: 'ip-scanner', label: 'IP Scanner', sub: 'LAN & Heatmap', shortcut: '1', icon: Radar },
  { id: 'speedtest', label: 'Speedtest', sub: 'Throughput & Auto', shortcut: '2', icon: Gauge },
  { id: 'watchlist', label: 'Watchlist', sub: 'Alerts & 24h Log', shortcut: '3', icon: Bell },
  { id: 'port-scanner', label: 'Port Scanner', sub: 'TCP & Echo', shortcut: '4', icon: PlugZap },
  { id: 'dns-lookup', label: 'DNS Lookup', sub: 'DoH & Leak Check', shortcut: '5', icon: Globe },
  { id: 'traceroute', label: 'Traceroute', sub: 'Hops & Path MTU', shortcut: '6', icon: Route },
  { id: 'ssl-whois', label: 'SSL & WHOIS', sub: 'Certs & RDAP', shortcut: '7', icon: Lock },
  { id: 'http-probe', label: 'HTTP Probe', sub: 'Timing & Grade', shortcut: '8', icon: Timer },
  { id: 'wifi-analyzer', label: 'Wi-Fi Scan', sub: 'Signal & Channels', shortcut: '9', icon: Wifi },
  { id: 'net-info', label: 'Net & Ports', sub: 'Traffic & CIDR', shortcut: '0', icon: Network },
];

export function SideRail({ activeTool, onSelect, activeIndicators }: SideRailProps) {
  return (
    <aside className="w-52 shrink-0 border-r border-white/[0.08] bg-[#090C11] flex flex-col justify-between p-3 select-none overflow-y-auto">
      <div className="space-y-1">
        <div className="px-2.5 pb-1.5 pt-0.5 text-[10px] font-mono-tech uppercase tracking-[0.16em] text-[#7D8590]">
          Instruments
        </div>
        {TOOLS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          const running = Boolean(activeIndicators[tool.id]);
          return (
            <button
              key={tool.id}
              onClick={() => onSelect(tool.id)}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded border text-left transition-all cursor-pointer ${
                active
                  ? 'bg-cyan-400/[0.09] border-cyan-400/35 text-[#E6EDF3]'
                  : 'bg-transparent border-transparent text-[#7D8590] hover:text-[#E6EDF3] hover:bg-white/[0.03] hover:border-white/[0.06]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-cyan-400' : 'text-[#7D8590]'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium leading-tight truncate flex items-center gap-1.5">
                    {tool.label}
                    {running && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse-scan" />
                    )}
                  </div>
                  <div className="text-[11px] text-[#7D8590] leading-tight mt-0.5 truncate">
                    {tool.sub}
                  </div>
                </div>
              </div>
              <kbd
                className={`font-mono-tech text-[10px] px-1.5 py-0.5 rounded border ${
                  active
                    ? 'border-cyan-400/30 text-cyan-300 bg-cyan-400/10'
                    : 'border-white/[0.08] text-[#7D8590] bg-[#0C1017]'
                }`}
              >
                {tool.shortcut}
              </kbd>
            </button>
          );
        })}
      </div>

      <div className="border-t border-white/[0.07] pt-2.5 px-2 space-y-1 mt-2">
        <div className="flex items-center justify-between text-[11px] text-[#7D8590]">
          <span>Omni-Bar</span>
          <span className="font-mono-tech text-[#E6EDF3]/80">Ctrl + P</span>
        </div>
        <div className="flex items-center justify-between text-[11px] text-[#7D8590]">
          <span>Switch tool</span>
          <span className="font-mono-tech text-[#E6EDF3]/80">Ctrl + 1–0</span>
        </div>
        <div className="flex items-center justify-between text-[11px] text-[#7D8590]">
          <span>Health report</span>
          <span className="font-mono-tech text-[#E6EDF3]/80">Ctrl+Shift+E</span>
        </div>
      </div>
    </aside>
  );
}
