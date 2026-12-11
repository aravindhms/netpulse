import { useEffect, useRef, useState } from 'react';
import { Lock, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { SslWhoisResult } from '../types/network';
import { ExportActions } from './ExportActions';

interface SslWhoisViewProps {
  isActive: boolean;
  injectedTarget: string | null;
  onConsumeInjectedTarget: () => void;
}

export function SslWhoisView({
  isActive,
  injectedTarget,
  onConsumeInjectedTarget,
}: SslWhoisViewProps) {
  const [target, setTarget] = useState('cloudflare.com');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SslWhoisResult | null>(null);
  const [showRawWhois, setShowRawWhois] = useState(false);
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

  const handleInspect = async (custom?: string) => {
    const t = (custom ?? target).trim();
    if (!t) return;
    setLoading(true);
    try {
      const res = await window.netpulse.inspectSslAndWhois(t);
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!injectedTarget) return;
    setTarget(injectedTarget);
    onConsumeInjectedTarget();
    handleInspect(injectedTarget);
  }, [injectedTarget]);

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EDF3]">
            SSL & WHOIS Inspector
          </h1>
          <p className="text-xs text-[#7D8590]">
            Inspect live TLS certificates, expiry countdown, SANs, and RDAP/WHOIS registration
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded border border-white/[0.1] bg-[#0C1017] focus-within:border-cyan-400/50">
            <Lock className="w-3.5 h-3.5 text-[#7D8590] ml-3" />
            <input
              ref={inputRef}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !loading && handleInspect()}
              placeholder="domain.com or host:port"
              className="bg-transparent px-2.5 py-1.5 w-56 font-mono-tech text-xs text-[#E6EDF3] outline-none"
            />
          </div>

          <ExportActions
            disabled={!data}
            filenamePrefix="netpulse-ssl-whois"
            getJsonData={() => data}
            getMarkdownText={() =>
              data
                ? `# SSL & WHOIS (${data.target})\n- SSL Subject: ${data.ssl.subjectCN}\n- Issuer: ${data.ssl.issuer}\n- Days Left: ${data.ssl.daysRemaining}\n- Registrar: ${data.whois.registrar ?? '—'}\n- Expiry: ${data.whois.expiryDate ?? '—'}`
                : ''
            }
          />

          <button
            onClick={() => handleInspect()}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-1.5 rounded bg-cyan-400 text-[#07090D] font-semibold text-xs hover:bg-cyan-300 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {loading ? 'Inspecting...' : 'Inspect'}
          </button>
        </div>
      </div>

      {!data ? (
        <div className="flex-1 rounded border border-white/[0.08] bg-[#0C1017] flex flex-col items-center justify-center text-center p-8 text-[#7D8590]">
          <Lock className="w-9 h-9 mb-3 text-white/20" />
          <div className="text-sm font-medium text-[#E6EDF3]">TLS & Domain Registration</div>
          <div className="text-xs mt-1 max-w-md">
            Enter a domain such as <span className="font-mono-tech text-cyan-300">github.com</span> or{' '}
            <span className="font-mono-tech text-cyan-300">cloudflare.com</span> to verify SSL expiry and WHOIS metadata.
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-4 pr-1">
          {/* SSL Certificate Card */}
          <div className="rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-white/[0.08] bg-[#090C11] flex items-center justify-between">
              <div className="flex items-center gap-2">
                {data.ssl.authorized ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                )}
                <span className="text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
                  TLS / SSL Certificate
                </span>
              </div>
              {!data.ssl.error && (
                <div className="flex items-center gap-2">
                  <span
                    className={`font-mono-tech text-[11px] px-2 py-0.5 rounded border font-bold ${
                      data.ssl.grade === 'A+' || data.ssl.grade === 'A'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : data.ssl.grade === 'B'
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    }`}
                  >
                    Grade {data.ssl.grade}
                  </span>
                  <span
                    className={`font-mono-tech text-[11px] px-2 py-0.5 rounded border ${
                      data.ssl.daysRemaining > 30
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : data.ssl.daysRemaining > 7
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    }`}
                  >
                    {data.ssl.daysRemaining}d left
                  </span>
                </div>
              )}
            </div>

            {data.ssl.error ? (
              <div className="p-4 text-xs text-rose-300">{data.ssl.error}</div>
            ) : (
              <div className="p-4 space-y-3 text-xs">
                <div className="grid grid-cols-[120px_1fr] gap-y-2 gap-x-3">
                  <span className="text-[#7D8590]">Subject CN</span>
                  <span className="font-mono-tech text-[#E6EDF3] break-all">{data.ssl.subjectCN}</span>

                  <span className="text-[#7D8590]">Issuer</span>
                  <span className="text-[#E6EDF3]">{data.ssl.issuer}</span>

                  <span className="text-[#7D8590]">Trust Status</span>
                  <span className={data.ssl.authorized ? 'text-emerald-300' : 'text-amber-300'}>
                    {data.ssl.authorized
                      ? 'Trusted Chain'
                      : `Untrusted (${data.ssl.authorizationError ?? 'Self-signed / Mismatch'})`}
                  </span>

                  <span className="text-[#7D8590]">Protocol / Cipher</span>
                  <span className="font-mono-tech text-cyan-300">
                    {data.ssl.protocol ?? '—'} · {data.ssl.cipher ?? '—'}
                  </span>

                  <span className="text-[#7D8590]">Valid From</span>
                  <span className="font-mono-tech text-[#E6EDF3]">{data.ssl.validFrom}</span>

                  <span className="text-[#7D8590]">Expires On</span>
                  <span className="font-mono-tech text-[#E6EDF3]">{data.ssl.validTo}</span>

                  <span className="text-[#7D8590]">SHA-256</span>
                  <span className="font-mono-tech text-[11px] text-[#7D8590] break-all">
                    {data.ssl.fingerprint256}
                  </span>
                </div>

                {data.ssl.warnings.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {data.ssl.warnings.map((w) => (
                      <span
                        key={w}
                        className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-200 text-[11px]"
                      >
                        {w}
                      </span>
                    ))}
                  </div>
                )}

                {data.ssl.sans.length > 0 && (
                  <div className="pt-2 border-t border-white/[0.06]">
                    <div className="text-[11px] uppercase tracking-wider text-[#7D8590] mb-2">
                      Subject Alternative Names ({data.ssl.sans.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                      {data.ssl.sans.map((san) => (
                        <span
                          key={san}
                          className="px-2 py-0.5 rounded bg-[#07090D] border border-white/[0.08] font-mono-tech text-[11px] text-[#E6EDF3]/90"
                        >
                          {san}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* WHOIS / RDAP Card */}
          <div className="rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-white/[0.08] bg-[#090C11] flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#E6EDF3]">
                Domain Registration ({data.whois.source.toUpperCase()})
              </span>
              {data.whois.rawText && (
                <button
                  onClick={() => setShowRawWhois((v) => !v)}
                  className="text-[11px] font-mono-tech text-cyan-300 hover:underline cursor-pointer"
                >
                  {showRawWhois ? 'Structured' : 'Raw WHOIS'}
                </button>
              )}
            </div>

            {data.whois.error ? (
              <div className="p-4 text-xs text-amber-300">{data.whois.error}</div>
            ) : showRawWhois && data.whois.rawText ? (
              <pre className="p-4 text-[11px] font-mono-tech text-[#E6EDF3]/85 whitespace-pre-wrap overflow-y-auto max-h-[420px]">
                {data.whois.rawText}
              </pre>
            ) : (
              <div className="p-4 space-y-3 text-xs">
                <div className="grid grid-cols-[120px_1fr] gap-y-2 gap-x-3">
                  <span className="text-[#7D8590]">Root Domain</span>
                  <span className="font-mono-tech text-[#E6EDF3]">{data.whois.domain}</span>

                  <span className="text-[#7D8590]">Registrar</span>
                  <span className="text-[#E6EDF3]">{data.whois.registrar ?? '—'}</span>

                  <span className="text-[#7D8590]">Registered</span>
                  <span className="font-mono-tech text-[#E6EDF3]">
                    {data.whois.createdDate ? new Date(data.whois.createdDate).toLocaleString() : '—'}
                  </span>

                  <span className="text-[#7D8590]">Updated</span>
                  <span className="font-mono-tech text-[#E6EDF3]">
                    {data.whois.updatedDate ? new Date(data.whois.updatedDate).toLocaleString() : '—'}
                  </span>

                  <span className="text-[#7D8590]">Expires</span>
                  <span className="font-mono-tech text-amber-300">
                    {data.whois.expiryDate ? new Date(data.whois.expiryDate).toLocaleString() : '—'}
                  </span>
                </div>

                {data.whois.nameservers.length > 0 && (
                  <div className="pt-2 border-t border-white/[0.06]">
                    <div className="text-[11px] uppercase tracking-wider text-[#7D8590] mb-2">
                      Nameservers
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {data.whois.nameservers.map((ns) => (
                        <span
                          key={ns}
                          className="px-2 py-0.5 rounded bg-[#07090D] border border-white/[0.08] font-mono-tech text-[11px] text-cyan-300"
                        >
                          {ns}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {data.whois.statuses.length > 0 && (
                  <div className="pt-2 border-t border-white/[0.06]">
                    <div className="text-[11px] uppercase tracking-wider text-[#7D8590] mb-2">
                      Status Flags
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {data.whois.statuses.map((st) => (
                        <span
                          key={st}
                          className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] font-mono-tech text-[10px] text-[#7D8590]"
                        >
                          {st}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
