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
          className="rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[12.5px] text-zinc-100 border border-white/[0.08]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-zinc-400">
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
    <div className="my-3 overflow-hidden rounded-xl border border-white/[0.09] bg-[#0b0b0d]">
      <div className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2 text-[11px] text-zinc-500">
        <span className="font-mono uppercase tracking-wider">{lang || 'text'}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-zinc-400 hover:bg-white/[0.06] hover:text-white transition"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[12.5px] leading-relaxed text-zinc-200">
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
        <div key={`p-${i}`} className="space-y-2">
          {lines.map((line, li) => {
            if (!line.trim()) return <div key={li} className="h-1" />;
            if (line.startsWith('> ')) {
              return (
                <blockquote
                  key={li}
                  className="border-l-2 border-zinc-600 pl-3.5 py-0.5 text-zinc-400"
                >
                  {renderInline(line.slice(2))}
                </blockquote>
              );
            }
            if (line.startsWith('- ') || line.startsWith('* ')) {
              return (
                <div key={li} className="flex items-start gap-2.5 pl-0.5">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-zinc-500" />
                  <span className="leading-7">{renderInline(line.slice(2))}</span>
                </div>
              );
            }
            if (line.startsWith('### ')) {
              return (
                <h4 key={li} className="pt-2 text-[15px] font-semibold tracking-tight text-white">
                  {renderInline(line.slice(4))}
                </h4>
              );
            }
            return (
              <p key={li} className="leading-7">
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

  return <div className="text-[14.5px] text-zinc-200">{blocks}</div>;
};
