import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import type { HealthReportBundle } from '../types/network';
import { ExportActions } from './ExportActions';

interface HealthReportModalProps {
  open: boolean;
  onClose: () => void;
}

export function HealthReportModal({ open, onClose }: HealthReportModalProps) {
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<HealthReportBundle | null>(null);

  const runBundle = async () => {
    setLoading(true);
    try {
      const res = await window.netpulse.generateHealthReport();
      setReport(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      runBundle();
    }
  }, [open]);

  if (!open) return null;

  const buildMarkdown = () => {
    if (!report) return '';
    return [
      `# NetPulse Diagnostic Snapshot`,
      `Generated: ${new Date(report.generatedAt).toISOString()}`,
      `- **Interface:** ${report.summary.interfaceName} (\`${report.summary.localIp}\` / \`${report.summary.cidr}\`)`,
      `- **Gateway:** \`${report.summary.gateway}\` (${report.gatewayPing.alive ? `${report.gatewayPing.latencyMs}ms` : 'DOWN'})`,
      `- **Public WAN IP:** \`${report.summary.publicIp ?? 'Offline'}\` (${report.summary.isp ?? 'Unknown ISP'})`,
      `- **WAN Ping (1.1.1.1):** ${report.wanPing.alive ? `${report.wanPing.latencyMs}ms` : 'TIMEOUT'}`,
      `- **System DNS (cloudflare.com):** ${report.dnsCheck.durationMs}ms (${report.dnsCheck.records.length} records)`,
      `- **Path MTU:** ${report.mtu.mtuBytes} bytes (${report.mtu.note})`,
      `- **24h Recorded Outages:** ${report.recentOutages24h}`,
      ``,
      `### First Hops`,
      ...report.topHops.map(
        (h) => `- #${h.hop}: \`${h.ip ?? '*'}\` (${h.avgMs !== null ? `${h.avgMs}ms` : 'Timeout'}) ${h.org ?? ''}`
      ),
    ].join('\n');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded border border-white/[0.14] bg-[#0C1017] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-white/[0.08] bg-[#090C11] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#E6EDF3]">
              One-Click Diagnostic Snapshot
            </h2>
            <p className="text-[11px] text-[#7D8590]">
              Shareable ISP & incident health report
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ExportActions
              disabled={!report || loading}
              filenamePrefix="netpulse-health-report"
              getJsonData={() => report}
              getMarkdownText={buildMarkdown}
            />
            <button
              onClick={runBundle}
              disabled={loading}
              className="p-1.5 rounded border border-white/[0.08] text-[#7D8590] hover:text-[#E6EDF3] cursor-pointer"
              title="Re-run diagnostics"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded text-[#7D8590] hover:text-rose-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-3 text-xs">
          {loading || !report ? (
            <div className="py-12 text-center text-[#7D8590]">
              Running gateway ping, WAN ping, DNS probe, Path MTU, and quick traceroute...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded bg-[#07090D] border border-white/[0.07]">
                  <div className="text-[10px] uppercase text-[#7D8590]">Gateway Ping</div>
                  <div className="mt-1 font-mono-tech text-sm text-emerald-400">
                    {report.gatewayPing.alive ? `${report.gatewayPing.latencyMs} ms` : 'DOWN'}
                  </div>
                </div>
                <div className="p-3 rounded bg-[#07090D] border border-white/[0.07]">
                  <div className="text-[10px] uppercase text-[#7D8590]">WAN Ping (1.1.1.1)</div>
                  <div className="mt-1 font-mono-tech text-sm text-cyan-300">
                    {report.wanPing.alive ? `${report.wanPing.latencyMs} ms` : 'DOWN'}
                  </div>
                </div>
                <div className="p-3 rounded bg-[#07090D] border border-white/[0.07]">
                  <div className="text-[10px] uppercase text-[#7D8590]">Path MTU</div>
                  <div className="mt-1 font-mono-tech text-sm text-[#E6EDF3]">
                    {report.mtu.mtuBytes || '—'} bytes
                  </div>
                </div>
                <div className="p-3 rounded bg-[#07090D] border border-white/[0.07]">
                  <div className="text-[10px] uppercase text-[#7D8590]">DNS Latency</div>
                  <div className="mt-1 font-mono-tech text-sm text-[#E6EDF3]">
                    {report.dnsCheck.durationMs} ms
                  </div>
                </div>
                <div className="p-3 rounded bg-[#07090D] border border-white/[0.07]">
                  <div className="text-[10px] uppercase text-[#7D8590]">Public IP</div>
                  <div className="mt-1 font-mono-tech text-xs text-[#E6EDF3] truncate">
                    {report.summary.publicIp ?? 'Offline'}
                  </div>
                </div>
                <div className="p-3 rounded bg-[#07090D] border border-white/[0.07]">
                  <div className="text-[10px] uppercase text-[#7D8590]">24h Drops</div>
                  <div className="mt-1 font-mono-tech text-sm text-amber-300">
                    {report.recentOutages24h}
                  </div>
                </div>
              </div>

              <div className="rounded bg-[#07090D] border border-white/[0.07] p-3">
                <div className="text-[10px] font-mono-tech uppercase text-[#7D8590] mb-2">
                  Route Summary (1.1.1.1)
                </div>
                <div className="space-y-1 font-mono-tech text-[11px]">
                  {report.topHops.map((h) => (
                    <div key={h.hop} className="flex items-center justify-between gap-2">
                      <span className="text-[#7D8590]">#{h.hop} {h.ip ?? '* * *'}</span>
                      <span className="text-cyan-300/80 truncate">{h.org ?? ''}</span>
                      <span className="text-[#E6EDF3]">{h.avgMs !== null ? `${h.avgMs}ms` : '—'}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
