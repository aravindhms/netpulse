import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Globe, Play, Columns2 } from 'lucide-react';
import type { DnsLookupResult, DnsRecordType } from '../types/network';
import { ExportActions } from './ExportActions';

const RECORD_TYPES: DnsRecordType[] = ['ALL', 'A', 'AAAA', 'MX', 'TXT', 'CNAME', 'NS', 'SOA'];

const RESOLVERS = [
  { value: 'system', label: 'System Default' },
  { value: '1.1.1.1', label: 'Cloudflare 1.1.1.1' },
  { value: '8.8.8.8', label: 'Google 8.8.8.8' },
  { value: '9.9.9.9', label: 'Quad9 9.9.9.9' },
];

const TYPE_BADGE: Record<string, string> = {
  A: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  AAAA: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  MX: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  TXT: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  CNAME: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  NS: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  SOA: 'bg-white/10 text-[#E6EDF3] border-white/20',
};

interface DnsLookupViewProps {
  isActive: boolean;
  injectedDomain: string | null;
  onConsumeInjectedDomain: () => void;
}

export function DnsLookupView({
  isActive,
  injectedDomain,
  onConsumeInjectedDomain,
}: DnsLookupViewProps) {
  const [domain, setDomain] = useState('cloudflare.com');
  const [recordType, setRecordType] = useState<DnsRecordType>('ALL');
  const [resolver, setResolver] = useState('1.1.1.1');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<DnsLookupResult[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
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

  const runSingle = async (
    targetType = recordType,
    targetResolver = resolver,
    overrideDomain?: string
  ) => {
    const targetDom = (overrideDomain ?? domain).trim();
    if (!targetDom) return;
    setLoading(true);
    try {
      const res = await window.netpulse.dnsLookup(targetDom, targetType, targetResolver);
      setResults([res]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!injectedDomain) return;
    setDomain(injectedDomain);
    onConsumeInjectedDomain();
    runSingle(recordType, resolver, injectedDomain);
  }, [injectedDomain]);

  const runCompare = async () => {
    if (!domain.trim()) return;
    setLoading(true);
    try {
      const all = await Promise.all(
        RESOLVERS.map((r) => window.netpulse.dnsLookup(domain, recordType, r.value))
      );
      setResults(all);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1200);
  };

  return (
    <div className="h-full flex flex-col gap-4 overflow-hidden">
      {/* Header + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#E6EDF3]">
            DNS Record Inspector
          </h1>
          <p className="text-xs text-[#7D8590]">
            Query authoritative DNS records & compare propagation across resolvers
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded border border-white/[0.1] bg-[#0C1017] focus-within:border-cyan-400/50">
            <Globe className="w-3.5 h-3.5 text-[#7D8590] ml-3" />
            <input
              ref={inputRef}
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runSingle()}
              placeholder="example.com"
              className="bg-transparent px-2.5 py-1.5 w-48 font-mono-tech text-xs text-[#E6EDF3] outline-none"
            />
          </div>

          <select
            value={resolver}
            onChange={(e) => setResolver(e.target.value)}
            className="px-2.5 py-1.5 rounded border border-white/[0.1] bg-[#0C1017] text-xs text-[#E6EDF3] outline-none cursor-pointer"
          >
            {RESOLVERS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>

          <button
            onClick={() => runSingle()}
            disabled={loading}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-cyan-400 text-[#07090D] font-semibold text-xs hover:bg-cyan-300 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {loading ? 'Querying...' : 'Lookup'}
          </button>

          <button
            onClick={runCompare}
            disabled={loading}
            title="Query System, Cloudflare, Google, and Quad9 side-by-side"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/[0.12] bg-[#0C1017] hover:border-cyan-400/40 text-xs text-[#E6EDF3] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Columns2 className="w-3.5 h-3.5 text-cyan-400" />
            Compare All
          </button>

          <ExportActions
            disabled={results.length === 0}
            filenamePrefix="netpulse-dns"
            getJsonData={() => results}
            getMarkdownText={() =>
              results
                .map(
                  (r) =>
                    `### ${r.domain} via ${r.resolverLabel} (${r.durationMs}ms)\n` +
                    r.records.map((rec) => `- \`${rec.type}\` ${rec.value}`).join('\n')
                )
                .join('\n\n')
            }
          />
        </div>
      </div>

      {/* Record Type Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {RECORD_TYPES.map((t) => (
          <button
            key={t}
            onClick={() => {
              setRecordType(t);
              if (domain.trim()) runSingle(t, resolver);
            }}
            className={`px-2.5 py-1 rounded font-mono-tech text-[11px] border transition-colors cursor-pointer ${
              recordType === t
                ? 'border-cyan-400/45 bg-cyan-400/15 text-cyan-200'
                : 'border-white/[0.08] bg-[#0C1017] text-[#7D8590] hover:text-[#E6EDF3]'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Results Area */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-1">
        {results.length === 0 ? (
          <div className="h-full min-h-[260px] rounded border border-white/[0.08] bg-[#0C1017] flex flex-col items-center justify-center text-center p-8 text-[#7D8590]">
            <Globe className="w-9 h-9 mb-3 text-white/20" />
            <div className="text-sm font-medium text-[#E6EDF3]">Ready to inspect DNS</div>
            <div className="text-xs mt-1 max-w-md">
              Enter any domain and press <span className="text-cyan-300">Lookup</span>, or click{' '}
              <span className="text-cyan-300">Compare All</span> to benchmark 4 resolvers at once.
            </div>
          </div>
        ) : (
          <div
            className={`grid gap-4 ${
              results.length > 1 ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {results.map((res) => (
              <div
                key={`${res.resolver}-${res.domain}`}
                className="rounded border border-white/[0.08] bg-[#0C1017] overflow-hidden flex flex-col"
              >
                <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#090C11] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#E6EDF3]">
                      {res.resolverLabel}
                    </span>
                    <span className="font-mono-tech text-[11px] text-[#7D8590]">
                      {res.records.length} records
                    </span>
                  </div>
                  <span className="font-mono-tech text-[11px] px-2 py-0.5 rounded bg-cyan-400/10 text-cyan-300 border border-cyan-400/25">
                    {res.durationMs} ms
                  </span>
                </div>

                {res.error ? (
                  <div className="p-4 text-xs text-rose-300">{res.error}</div>
                ) : res.records.length === 0 ? (
                  <div className="p-4 text-xs text-[#7D8590]">
                    No {recordType} records found for {res.domain}.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.05]">
                    {res.records.map((rec, i) => {
                      const copyId = `${res.resolver}-${rec.type}-${i}`;
                      return (
                        <div
                          key={copyId}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.02] group"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-mono-tech border shrink-0 w-14 text-center ${
                                TYPE_BADGE[rec.type] ?? TYPE_BADGE.SOA
                              }`}
                            >
                              {rec.type}
                            </span>
                            <span className="font-mono-tech text-xs text-[#E6EDF3] break-all">
                              {rec.priority !== undefined ? `[${rec.priority}] ` : ''}
                              {rec.value}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {rec.ttl !== undefined && (
                              <span className="font-mono-tech text-[10px] text-[#7D8590]">
                                TTL {rec.ttl}s
                              </span>
                            )}
                            <button
                              onClick={() => handleCopy(copyId, rec.value)}
                              className="p-1 rounded text-[#7D8590] hover:text-cyan-300 opacity-60 group-hover:opacity-100 cursor-pointer"
                              title="Copy record value"
                            >
                              {copiedKey === copyId ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
