import { useEffect, useRef, useState } from 'react';
import { Play, Timer } from 'lucide-react';
import type { HttpProbeResult } from '../types/network';
import { ExportActions } from './ExportActions';

interface HttpProbeViewProps {
  isActive: boolean;
  injectedUrl: string | null;
  onConsumeInjectedUrl: () => void;
}

export function HttpProbeView({
  isActive,
  injectedUrl,
  onConsumeInjectedUrl,
}: HttpProbeViewProps) {
  const [url, setUrl] = useState('https://api.github.com');
  const [method, setMethod] = useState<'GET' | 'HEAD' | 'POST'>('GET');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<HttpProbeResult | null>(null);
  const [tab, setTab] = useState<'headers' | 'security' | 'body'>('headers');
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

  const runProbe = async (overrideUrl?: string) => {
    const targetUrl = (overrideUrl ?? url).trim();
    if (!targetUrl) return;
    setLoading(true);
    try {
      const res = await window.netpulse.probeHttpEndpoint({ url: targetUrl, method });
      setResult(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!injectedUrl) return;
    setUrl(injectedUrl);
    onConsumeInjectedUrl();
    runProbe(injectedUrl);
  }, [injectedUrl]);

  const total = Math.max(1, result?.timings.totalMs ?? 1);
  const phases = result
    ? [
        { label: 'DNS Lookup', ms: result.timings.dnsMs, color: '#38BDF8', offset: 0 },
        {
          label: 'TCP Connect',
          ms: result.timings.tcpMs,
          color: '#22D3EE',
          offset: result.timings.dnsMs,
        },
        {
          label: 'TLS Handshake',
          ms: result.timings.tlsMs,
          color: '#A78BFA',
          offset: result.timings.dnsMs + result.timings.tcpMs,
        },
        {
          label: 'TTFB (Wait)',
          ms: result.timings.ttfbMs,
          color: '#10B981',
          offset: result.timings.dnsMs + result.timings.tcpMs + result.timings.tlsMs,
        },
        {
          label: 'Transfer',
          ms: result.timings.transferMs,
          color: '#F59E0B',
          offset:
            result.timings.dnsMs +
            result.timings.tcpMs +
            result.timings.tlsMs +
            result.timings.ttfbMs,
        },
      ]
    : [];

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EDF3]">
            HTTP Timing Probe
          </h1>
          <p className="text-xs text-[#7D8590]">
            DNS → TCP → TLS → TTFB → Content Transfer waterfall & header inspector
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as 'GET' | 'HEAD' | 'POST')}
            className="px-2.5 py-1.5 rounded border border-white/[0.1] bg-[#0C1017] font-mono-tech text-xs text-cyan-300 outline-none cursor-pointer"
          >
            <option value="GET">GET</option>
            <option value="HEAD">HEAD</option>
            <option value="POST">POST</option>
          </select>

          <div className="flex items-center rounded border border-white/[0.1] bg-[#0C1017] focus-within:border-cyan-400/50">
            <Timer className="w-3.5 h-3.5 text-[#7D8590] ml-3" />
            <input
              ref={inputRef}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !loading && runProbe()}
              placeholder="https://example.com"
              className="bg-transparent px-2.5 py-1.5 w-64 font-mono-tech text-xs text-[#E6EDF3] outline-none"
            />
          </div>

          <ExportActions
            disabled={!result}
            filenamePrefix="netpulse-http-probe"
            getJsonData={() => result}
            getMarkdownText={() =>
              result
                ? `# HTTP Probe (${result.method} ${result.url})\n- Status: ${result.statusCode ?? 'ERR'} ${result.statusText}\n- DNS: ${result.timings.dnsMs}ms | TCP: ${result.timings.tcpMs}ms | TLS: ${result.timings.tlsMs}ms | TTFB: ${result.timings.ttfbMs}ms | Transfer: ${result.timings.transferMs}ms\n- Total: **${result.timings.totalMs}ms**`
                : ''
            }
          />

          <button
            onClick={() => runProbe()}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-1.5 rounded bg-cyan-400 text-[#07090D] font-semibold text-xs hover:bg-cyan-300 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {loading ? 'Probing...' : 'Probe'}
          </button>
        </div>
      </div>

      {!result ? (
        <div className="flex-1 rounded border border-white/[0.08] bg-[#0C1017] flex flex-col items-center justify-center text-center p-8 text-[#7D8590]">
          <Timer className="w-9 h-9 mb-3 text-white/20" />
          <div className="text-sm font-medium text-[#E6EDF3]">Ready to profile HTTP timing</div>
          <div className="text-xs mt-1 max-w-md">
            Enter an API or website URL to inspect every millisecond from DNS resolution through first byte.
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col gap-4 overflow-hidden">
          {result.error && (
            <div className="px-3.5 py-2 rounded border border-rose-500/35 bg-rose-500/10 text-rose-300 text-xs">
              {result.error}
            </div>
          )}

          {/* Summary Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#7D8590]">Status</div>
              <div
                className={`mt-1 font-mono-tech text-lg font-semibold ${
                  result.ok ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {result.statusCode ?? 'ERR'} {result.statusText}
              </div>
            </div>
            <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#7D8590]">Total Time</div>
              <div className="mt-1 font-mono-tech text-lg font-semibold text-cyan-300">
                {result.timings.totalMs} ms
              </div>
            </div>
            <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#7D8590]">Remote IP</div>
              <div className="mt-1 font-mono-tech text-xs text-[#E6EDF3] truncate">
                {result.remoteIp ?? '—'}
              </div>
            </div>
            <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#7D8590]">Protocol</div>
              <div className="mt-1 font-mono-tech text-xs text-[#E6EDF3]">
                {result.httpVersion ?? '—'} {result.tlsProtocol ? `· ${result.tlsProtocol}` : ''}
              </div>
            </div>
            <div className="rounded border border-white/[0.08] bg-[#0C1017] p-3">
              <div className="text-[10px] uppercase tracking-wider text-[#7D8590]">Security Grade</div>
              <div
                className={`mt-1 font-mono-tech text-lg font-bold ${
                  result.securityGrade === 'A+' || result.securityGrade === 'A'
                    ? 'text-emerald-400'
                    : result.securityGrade === 'B' || result.securityGrade === 'C'
                    ? 'text-amber-400'
                    : 'text-rose-400'
                }`}
              >
                {result.securityGrade ?? '—'}
              </div>
            </div>
          </div>

          {/* Waterfall */}
          <div className="rounded border border-white/[0.08] bg-[#0C1017] p-4 space-y-2.5">
            <div className="text-[10px] font-mono-tech uppercase tracking-[0.14em] text-[#7D8590]">
              Connection Timing Waterfall
            </div>
            {phases.map((p) => {
              const leftPct = Math.min(98, (p.offset / total) * 100);
              const widthPct = Math.max(1.5, (p.ms / total) * 100);
              return (
                <div key={p.label} className="grid grid-cols-[125px_1fr_72px] gap-3 items-center text-xs">
                  <span className="text-[#E6EDF3]/85">{p.label}</span>
                  <div className="h-3 rounded bg-white/[0.05] relative overflow-hidden">
                    <div
                      className="h-full rounded absolute top-0"
                      style={{
                        left: `${leftPct}%`,
                        width: `${Math.min(100 - leftPct, widthPct)}%`,
                        backgroundColor: p.color,
                      }}
                    />
                  </div>
                  <span className="font-mono-tech text-right text-[#E6EDF3]">{p.ms} ms</span>
                </div>
              );
            })}
          </div>

          {/* Headers / Preview */}
          <div className="flex-1 min-h-0 rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
            <div className="px-4 py-2 border-b border-white/[0.08] bg-[#090C11] flex items-center gap-3 text-xs">
              <button
                onClick={() => setTab('headers')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  tab === 'headers' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
                }`}
              >
                Response Headers ({Object.keys(result.headers).length})
              </button>
              <button
                onClick={() => setTab('security')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  tab === 'security' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
                }`}
              >
                Security Audit ({result.securityChecks.filter((c) => c.present).length}/
                {result.securityChecks.length})
              </button>
              <button
                onClick={() => setTab('body')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  tab === 'body' ? 'bg-cyan-400/15 text-cyan-200' : 'text-[#7D8590]'
                }`}
              >
                Body Preview
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 font-mono-tech text-xs">
              {tab === 'headers' ? (
                <div className="space-y-1.5">
                  {Object.entries(result.headers).map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[200px_1fr] gap-3">
                      <span className="text-cyan-300 truncate">{k}</span>
                      <span className="text-[#E6EDF3] break-all">{v}</span>
                    </div>
                  ))}
                </div>
              ) : tab === 'security' ? (
                <div className="space-y-2">
                  {result.securityChecks.map((chk) => (
                    <div
                      key={chk.header}
                      className="flex items-center justify-between gap-3 p-2.5 rounded border border-white/[0.07] bg-[#07090D]"
                    >
                      <div className="min-w-0">
                        <div className="text-[#E6EDF3]">{chk.header}</div>
                        {chk.value && (
                          <div className="text-[11px] text-[#7D8590] truncate">{chk.value}</div>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] border shrink-0 ${
                          chk.present
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                        }`}
                      >
                        {chk.present ? 'PRESENT' : 'MISSING'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <pre className="whitespace-pre-wrap break-all text-[#E6EDF3]/85">
                  {result.bodyPreview || '(Empty response body)'}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
