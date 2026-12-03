import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';

const openLink = (e: React.MouseEvent, url: string) => {
  e.preventDefault();
  if (window.nimbus?.openExternal) window.nimbus.openExternal(url);
};

const LINK_CLASS = 'text-accent-text underline decoration-accent/40 underline-offset-2 hover:decoration-accent';

function renderInline(text: string): React.ReactNode[] {
  // Order matters: code spans first so links/emphasis inside code stay literal.
  const parts = text.split(/(`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    const md = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (md) {
      return (
        <a key={idx} href={md[2]} title={md[2]} onClick={(e) => openLink(e, md[2])} className={LINK_CLASS}>
          {md[1]}
        </a>
      );
    }
    if (/^https?:\/\//.test(part)) {
      return (
        <a key={idx} href={part} onClick={(e) => openLink(e, part)} className={`${LINK_CLASS} break-all`}>
          {part}
        </a>
      );
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-fg">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[13px] text-fg border-[0.8px] border-hairline"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-fg-muted">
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
    <div className="my-3 overflow-hidden rounded-xl border-[0.8px] border-hairline bg-canvas">
      <div className="flex items-center justify-between border-b-[0.8px] border-hairline px-3.5 py-2 text-[11px] text-fg-muted">
        <span className="font-mono uppercase tracking-wider">{lang || 'text'}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-fg-muted hover:bg-hover hover:text-fg transition"
        >
          {copied ? <Check className="w-3 h-3 text-success-text" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed text-fg">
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
                  className="border-l-2 border-hairline pl-3.5 py-0.5 text-fg-muted"
                >
                  {renderInline(line.slice(2))}
                </blockquote>
              );
            }
            if (line.startsWith('- ') || line.startsWith('* ')) {
              return (
                <div key={li} className="flex items-start gap-2.5 pl-0.5">
                  <span className="mt-3 h-1 w-1 shrink-0 rounded-full bg-fg-muted" />
                  <span className="leading-7">{renderInline(line.slice(2))}</span>
                </div>
              );
            }
            if (line.startsWith('### ')) {
              return (
                <h4 key={li} className="pt-2 text-[16px] font-semibold tracking-tight text-fg">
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

  return <div className="text-[15px] text-fg">{blocks}</div>;
};
