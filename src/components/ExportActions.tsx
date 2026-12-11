import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';

interface ExportActionsProps {
  disabled?: boolean;
  filenamePrefix: string;
  getJsonData: () => unknown;
  getMarkdownText: () => string;
}

export function ExportActions({
  disabled,
  filenamePrefix,
  getJsonData,
  getMarkdownText,
}: ExportActionsProps) {
  const [copiedMd, setCopiedMd] = useState(false);

  const handleJson = () => {
    if (disabled) return;
    const blob = new Blob([JSON.stringify(getJsonData(), null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filenamePrefix}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleMd = async () => {
    if (disabled) return;
    await navigator.clipboard.writeText(getMarkdownText()).catch(() => {});
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 1400);
  };

  return (
    <div className="flex items-center gap-1.5">
      <button
        onClick={handleMd}
        disabled={disabled}
        title="Copy report as Markdown"
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/[0.08] bg-[#0C1017] hover:border-cyan-400/40 text-xs text-[#E6EDF3] disabled:opacity-40 cursor-pointer transition-colors"
      >
        {copiedMd ? (
          <Check className="w-3.5 h-3.5 text-emerald-400" />
        ) : (
          <Copy className="w-3.5 h-3.5 text-[#7D8590]" />
        )}
        <span>MD</span>
      </button>
      <button
        onClick={handleJson}
        disabled={disabled}
        title="Download JSON report"
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/[0.08] bg-[#0C1017] hover:border-cyan-400/40 text-xs text-[#E6EDF3] disabled:opacity-40 cursor-pointer transition-colors"
      >
        <Download className="w-3.5 h-3.5 text-[#7D8590]" />
        <span>JSON</span>
      </button>
    </div>
  );
}
