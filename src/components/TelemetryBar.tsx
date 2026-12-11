import { useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  Command,
  Copy,
  FileText,
  Minus,
  Moon,
  RefreshCw,
  Square,
  Sun,
  Wifi,
  X,
} from 'lucide-react';
import type { NetworkSummary, ThemeMode, UpdateStatusEvent } from '../types/network';

interface TelemetryBarProps {
  summary: NetworkSummary | null;
  loading: boolean;
  onRefresh: () => void;
  livePingMs: number | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
  minimizeToTray: boolean;
  onToggleTray: () => void;
  onOpenCommand: () => void;
  onOpenHealthReport: () => void;
  updateStatus: UpdateStatusEvent;
  onCheckOrInstallUpdate: () => void;
}

function CopyChip({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!value || value === '—') return;
    await navigator.clipboard.writeText(value).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <button
      onClick={handleCopy}
      title={`Copy ${label}: ${value}`}
      className="no-drag group flex items-center gap-2 px-2.5 py-1 rounded border border-white/[0.07] bg-[#0C1017] hover:border-cyan-400/40 hover:bg-[#121822] transition-colors cursor-pointer"
    >
      <span className="text-[10px] uppercase tracking-[0.12em] text-[#7D8590] font-medium">
        {label}
      </span>
      <span className="font-mono-tech text-xs text-[#E6EDF3]">{value}</span>
      {copied ? (
        <Check className="w-3 h-3 text-emerald-400" />
      ) : (
        <Copy className="w-3 h-3 text-[#7D8590] opacity-0 group-hover:opacity-100 transition-opacity" />
      )}
    </button>
  );
}

export function TelemetryBar({
  summary,
  loading,
  onRefresh,
  livePingMs,
  theme,
  onToggleTheme,
  minimizeToTray,
  onToggleTray,
  onOpenCommand,
  onOpenHealthReport,
  updateStatus,
  onCheckOrInstallUpdate,
}: TelemetryBarProps) {
  return (
    <header className="drag-region h-12 shrink-0 border-b border-white/[0.08] bg-[#07090D]/95 backdrop-blur flex items-center justify-between px-4 select-none">
      {/* Brand + Glance Readout */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 rounded border border-cyan-400/35 bg-cyan-400/10 flex items-center justify-center">
            <svg viewBox="0 0 24 16" className="w-4 h-3 text-cyan-400" fill="none">
              <path
                d="M1 8H5.5L8 2.5L11.5 13.5L14.5 5.5L17 8H23"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="square"
                strokeLinejoin="miter"
              />
            </svg>
          </div>
          <div className="leading-none">
            <span className="text-sm font-semibold tracking-tight text-[#E6EDF3]">NETPULSE</span>
            <span className="ml-2 text-[10px] font-mono-tech uppercase tracking-widest text-cyan-400/80">
              v1.2
            </span>
          </div>
        </div>

        <div className="h-4 w-px bg-white/[0.08] mx-0.5 shrink-0" />

        <div className="flex items-center gap-2 overflow-x-auto">
          <div className="hidden lg:flex items-center gap-1.5 px-2 py-1 rounded bg-emerald-500/10 border border-emerald-500/25">
            <Wifi className="w-3 h-3 text-emerald-400" />
            <span className="text-[11px] font-medium text-emerald-300 max-w-[100px] truncate">
              {summary?.interfaceName ?? 'Detecting...'}
            </span>
          </div>

          <CopyChip label="LAN" value={summary?.localIp ?? '—'} />
          <CopyChip label="GW" value={summary?.gateway ?? '—'} />
          <CopyChip label="WAN" value={summary?.publicIp ?? (loading ? '...' : 'Offline')} />

          {livePingMs !== null && (
            <div className="hidden xl:flex items-center gap-1.5 px-2 py-1 rounded border border-white/[0.07] bg-[#0C1017]">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse-scan" />
              <span className="font-mono-tech text-[11px] text-cyan-300">
                {livePingMs.toFixed(1)} ms
              </span>
            </div>
          )}

          <button
            onClick={onRefresh}
            title="Refresh network interfaces"
            className="no-drag p-1.5 rounded border border-white/[0.07] bg-[#0C1017] hover:border-white/20 text-[#7D8590] hover:text-[#E6EDF3] transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Right Controls */}
      <div className="no-drag flex items-center gap-1.5 shrink-0">
        {updateStatus.status === 'downloaded' ? (
          <button
            onClick={onCheckOrInstallUpdate}
            className="flex items-center gap-1 px-2 py-1 rounded border border-emerald-400/40 bg-emerald-400/15 text-emerald-300 text-[10px] font-mono-tech cursor-pointer"
          >
            <ArrowDownToLine className="w-3 h-3" />
            Install v{updateStatus.version}
          </button>
        ) : updateStatus.status === 'available' ? (
          <span className="px-2 py-1 rounded border border-cyan-400/30 bg-cyan-400/10 text-cyan-300 text-[10px] font-mono-tech">
            Updating v{updateStatus.version}...
          </span>
        ) : null}

        <button
          onClick={onOpenHealthReport}
          title="One-Click Diagnostic Health Report (Ctrl+Shift+E)"
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded border border-white/[0.08] bg-[#0C1017] hover:border-cyan-400/40 text-[11px] text-[#7D8590] hover:text-[#E6EDF3] transition-colors cursor-pointer"
        >
          <FileText className="w-3 h-3 text-cyan-400" />
          <span>Report</span>
        </button>

        <button
          onClick={onOpenCommand}
          title="Command Omni-Bar (Ctrl+P)"
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded border border-white/[0.08] bg-[#0C1017] hover:border-cyan-400/40 text-[11px] text-[#7D8590] hover:text-[#E6EDF3] transition-colors cursor-pointer"
        >
          <Command className="w-3 h-3 text-cyan-400" />
          <span>Omni</span>
          <kbd className="font-mono-tech text-[9px] text-[#7D8590] border border-white/[0.08] px-1 rounded">
            Ctrl+P
          </kbd>
        </button>

        <button
          onClick={onToggleTray}
          title={minimizeToTray ? 'Tray mode ON (close hides to tray)' : 'Tray mode OFF'}
          className={`px-2 py-1 rounded border text-[10px] font-mono-tech uppercase cursor-pointer transition-colors ${
            minimizeToTray
              ? 'border-cyan-400/30 bg-cyan-400/10 text-cyan-300'
              : 'border-white/[0.07] bg-[#0C1017] text-[#7D8590]'
          }`}
        >
          Tray
        </button>

        <button
          onClick={onToggleTheme}
          title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
          className="w-7 h-7 flex items-center justify-center rounded border border-white/[0.07] bg-[#0C1017] text-[#7D8590] hover:text-[#E6EDF3] cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>

        <div className="h-4 w-px bg-white/[0.08] mx-0.5" />

        <button
          onClick={() => window.netpulse?.windowControl('minimize')}
          aria-label="Minimize"
          className="w-8 h-7 flex items-center justify-center rounded text-[#7D8590] hover:text-[#E6EDF3] hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => window.netpulse?.windowControl('maximize')}
          aria-label="Maximize"
          className="w-8 h-7 flex items-center justify-center rounded text-[#7D8590] hover:text-[#E6EDF3] hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <Square className="w-3 h-3" />
        </button>
        <button
          onClick={() => window.netpulse?.windowControl('close')}
          aria-label="Close"
          className="w-8 h-7 flex items-center justify-center rounded text-[#7D8590] hover:text-rose-300 hover:bg-rose-500/15 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
}
