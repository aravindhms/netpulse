import { useEffect, useMemo, useRef, useState } from 'react';
import { Command, CornerDownLeft, Search } from 'lucide-react';
import type { ToolId } from '../types/network';

export interface CommandAction {
  id: string;
  label: string;
  hint: string;
  tool?: ToolId;
  special?: 'health-report';
  payload?: string;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onExecute: (action: CommandAction) => void;
}

const TOOL_ITEMS: CommandAction[] = [
  { id: 'special-health', label: 'Generate One-Click Diagnostic Health Report', hint: 'Snapshot', special: 'health-report' },
  { id: 'tool-ip', label: 'Open LAN IP Scanner (Table, Heatmap, Services)', hint: 'Ctrl+1', tool: 'ip-scanner' },
  { id: 'tool-speed', label: 'Open Speedtest & Bufferbloat', hint: 'Ctrl+2', tool: 'speedtest' },
  { id: 'tool-watch', label: 'Open Watchlist & 24h Outage Log', hint: 'Ctrl+3', tool: 'watchlist' },
  { id: 'tool-port', label: 'Open Port Scanner & Echo Listener', hint: 'Ctrl+4', tool: 'port-scanner' },
  { id: 'tool-dns', label: 'Open DNS & DoH Inspector', hint: 'Ctrl+5', tool: 'dns-lookup' },
  { id: 'tool-trace', label: 'Open Visual Traceroute & Path MTU', hint: 'Ctrl+6', tool: 'traceroute' },
  { id: 'tool-ssl', label: 'Open SSL & WHOIS Inspector', hint: 'Ctrl+7', tool: 'ssl-whois' },
  { id: 'tool-http', label: 'Open HTTP Timing & Security Probe', hint: 'Ctrl+8', tool: 'http-probe' },
  { id: 'tool-wifi', label: 'Open Wi-Fi Channel Analyzer', hint: 'Ctrl+9', tool: 'wifi-analyzer' },
  { id: 'tool-net', label: 'Open System Sockets, Traffic & CIDR', hint: 'Ctrl+0', tool: 'net-info' },
];

export function CommandPalette({ open, onClose, onExecute }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const actions = useMemo(() => {
    const q = query.trim();
    const smart: CommandAction[] = [];

    if (q) {
      const isCidr = /^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/.test(q);
      const isUrl = /^https?:\/\//i.test(q);
      const isHostPort = /^([a-zA-Z0-9.-]+):(\d{1,5})$/.test(q) && !isUrl;
      const isIp = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(q);
      const isDomain = !isCidr && !isIp && !isUrl && !isHostPort && q.includes('.') && !q.includes(' ');

      if (isCidr) {
        smart.push({
          id: 'smart-cidr',
          label: `Scan Subnet ${q}`,
          hint: 'IP Scanner',
          tool: 'ip-scanner',
          payload: q,
        });
      } else if (isUrl) {
        smart.push({
          id: 'smart-http',
          label: `Probe HTTP Timing & Headers for ${q}`,
          hint: 'HTTP Probe',
          tool: 'http-probe',
          payload: q,
        });
        const host = q.replace(/^https?:\/\//i, '').split('/')[0];
        smart.push({
          id: 'smart-ssl',
          label: `Inspect SSL & WHOIS for ${host}`,
          hint: 'SSL & WHOIS',
          tool: 'ssl-whois',
          payload: host,
        });
      } else if (isHostPort) {
        const host = q.split(':')[0];
        smart.push(
          {
            id: 'smart-ports',
            label: `Scan Ports on ${host}`,
            hint: 'Port Scanner',
            tool: 'port-scanner',
            payload: host,
          },
          {
            id: 'smart-ssl-hp',
            label: `Inspect TLS Certificate on ${q}`,
            hint: 'SSL & WHOIS',
            tool: 'ssl-whois',
            payload: q,
          }
        );
      } else if (isIp) {
        smart.push(
          {
            id: 'smart-ports-ip',
            label: `Scan Open Ports on ${q}`,
            hint: 'Port Scanner',
            tool: 'port-scanner',
            payload: q,
          },
          {
            id: 'smart-trace-ip',
            label: `Traceroute & Path MTU to ${q}`,
            hint: 'Traceroute',
            tool: 'traceroute',
            payload: q,
          },
          {
            id: 'smart-watch-ip',
            label: `Pin ${q} to Watchlist`,
            hint: 'Watchlist',
            tool: 'watchlist',
            payload: q,
          }
        );
      } else if (isDomain) {
        smart.push(
          {
            id: 'smart-dns',
            label: `DNS / DoH Lookup for ${q}`,
            hint: 'DNS Lookup',
            tool: 'dns-lookup',
            payload: q,
          },
          {
            id: 'smart-ssl-dom',
            label: `Inspect SSL & WHOIS for ${q}`,
            hint: 'SSL & WHOIS',
            tool: 'ssl-whois',
            payload: q,
          },
          {
            id: 'smart-http-dom',
            label: `HTTP Probe https://${q}`,
            hint: 'HTTP Probe',
            tool: 'http-probe',
            payload: `https://${q}`,
          },
          {
            id: 'smart-trace-dom',
            label: `Traceroute to ${q}`,
            hint: 'Traceroute',
            tool: 'traceroute',
            payload: q,
          }
        );
      }
    }

    const lower = q.toLowerCase();
    const filteredTools = TOOL_ITEMS.filter(
      (item) =>
        !lower ||
        item.label.toLowerCase().includes(lower) ||
        item.hint.toLowerCase().includes(lower)
    );

    return [...smart, ...filteredTools];
  }, [query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [actions.length]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-start justify-center pt-24 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded border border-white/[0.14] bg-[#0C1017] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/[0.08]">
          <Search className="w-4 h-4 text-cyan-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(actions.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && actions[selectedIdx]) {
                e.preventDefault();
                onExecute(actions[selectedIdx]);
                onClose();
              }
            }}
            placeholder="Paste IP, domain, CIDR, URL, or type a tool name..."
            className="flex-1 bg-transparent text-sm text-[#E6EDF3] placeholder-[#7D8590] outline-none font-mono-tech"
          />
          <kbd className="text-[10px] font-mono-tech px-1.5 py-0.5 rounded border border-white/[0.1] text-[#7D8590]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-white/[0.04]">
          {actions.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#7D8590]">No matching actions</div>
          ) : (
            actions.map((act, idx) => (
              <button
                key={act.id}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => {
                  onExecute(act);
                  onClose();
                }}
                className={`w-full px-4 py-2.5 flex items-center justify-between text-left text-xs transition-colors cursor-pointer ${
                  idx === selectedIdx ? 'bg-cyan-400/15 text-[#E6EDF3]' : 'text-[#E6EDF3]/85 hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Command className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>{act.label}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono-tech text-[10px] text-[#7D8590]">{act.hint}</span>
                  {idx === selectedIdx && <CornerDownLeft className="w-3 h-3 text-cyan-300" />}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
