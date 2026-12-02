import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[12px] text-sky-300 border border-slate-700/60"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-slate-300">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const CodeBlock: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="my-2 overflow-hidden rounded-xl border border-slate-700/70 bg-[#060a13]">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5 text-[11px] text-slate-400">
        <span className="font-mono uppercase tracking-wider">{lang || 'output'}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800 hover:text-white transition"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed text-slate-200">
        <code>{code}</code>
      </pre>
    </div>
  );
};

export const MarkdownLite: React.FC<{ content: string }> = ({ content }) => {
  const segments = content.split(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g);
  const blocks: React.ReactNode[] = [];

  for (let i = 0; i < segments.length; i += 3) {
    const prose = segments[i] || '';
    if (prose.trim()) {
      const lines = prose.split('\n');
      blocks.push(
        <div key={`p-${i}`} className="space-y-1.5">
          {lines.map((line, li) => {
            if (!line.trim()) return <div key={li} className="h-1" />;
            if (line.startsWith('> ')) {
              return (
                <blockquote
                  key={li}
                  className="border-l-2 border-amber-400/70 bg-amber-500/5 pl-3 py-1 text-amber-200/90 rounded-r"
                >
                  {renderInline(line.slice(2))}
                </blockquote>
              );
            }
            if (line.startsWith('- ') || line.startsWith('* ')) {
              return (
                <div key={li} className="flex items-start gap-2 pl-1">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400/80" />
                  <span className="leading-relaxed">{renderInline(line.slice(2))}</span>
                </div>
              );
            }
            if (line.startsWith('### ')) {
              return (
                <h4 key={li} className="pt-1 text-sm font-semibold text-white">
                  {renderInline(line.slice(4))}
                </h4>
              );
            }
            return (
              <p key={li} className="leading-relaxed">
                {renderInline(line)}
              </p>
            );
          })}
        </div>
      );
    }
    if (i + 2 < segments.length) {
      blocks.push(<CodeBlock key={`c-${i}`} lang={segments[i + 1]} code={segments[i + 2].replace(/\n$/, '')} />);
    }
  }

  return <div className="text-[13.5px] text-slate-200">{blocks}</div>;
};
