import React, { useState } from 'react';
import { Copy, Check, RotateCcw, ThumbsUp, ThumbsDown } from 'lucide-react';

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
    window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="my-3 overflow-hidden rounded-2xl border border-hairline bg-canvas">
      <div className="flex items-center justify-between border-b border-hairline bg-raised px-3.5 py-1.5 text-[11px] text-fg-muted">
        <span className="font-mono uppercase tracking-wider">{lang || 'text'}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-success-text" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed text-fg">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = parseTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function renderProseLines(prose: string, keyPrefix: string): React.ReactNode[] {
  const lines = prose.split('\n');
  const out: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // GFM pipe table: header row + separator row + 0+ body rows
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(line);
      const bodyRows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim().includes('|')) {
        bodyRows.push(parseTableRow(lines[j]));
        j += 1;
      }
      out.push(
        <div
          key={`${keyPrefix}-tbl-${i}`}
          className="my-2.5 overflow-x-auto rounded-2xl border border-hairline bg-surface"
        >
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="border-b border-hairline bg-raised text-fg">
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-3.5 py-2 font-semibold whitespace-nowrap">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-fg">
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-subtle/60 transition-colors">
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-3.5 py-2 align-top text-fg-muted">
                      {renderInline(row[ci] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      i = j;
      continue;
    }

    if (!line.trim()) {
      out.push(<div key={`${keyPrefix}-${i}`} className="h-1" />);
      i += 1;
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      out.push(<hr key={`${keyPrefix}-${i}`} className="my-2 border-hairline" />);
      i += 1;
      continue;
    }

    if (line.startsWith('> ')) {
      const quoteLines: string[] = [];
      let j = i;
      while (j < lines.length && lines[j].startsWith('> ')) {
        quoteLines.push(lines[j].slice(2));
        j += 1;
      }
      out.push(
        <blockquote
          key={`${keyPrefix}-q-${i}`}
          className="my-1.5 rounded-r-xl border-l-2 border-accent/60 bg-subtle/60 pl-3.5 pr-3 py-1.5 text-fg-muted space-y-1"
        >
          {quoteLines.map((ql, qi) => (
            <p key={qi} className="leading-6">
              {renderInline(ql)}
            </p>
          ))}
        </blockquote>
      );
      i = j;
      continue;
    }

    if (line.startsWith('- ') || line.startsWith('* ')) {
      out.push(
        <div key={`${keyPrefix}-${i}`} className="flex items-start gap-2.5 pl-0.5">
          <span className="mt-3 h-1 w-1 shrink-0 rounded-full bg-fg-muted" />
          <span className="leading-7">{renderInline(line.slice(2))}</span>
        </div>
      );
      i += 1;
      continue;
    }

    const ordered = line.match(/^(\d+)\.\s+(.*)$/);
    if (ordered) {
      out.push(
        <div key={`${keyPrefix}-${i}`} className="flex items-start gap-2 pl-0.5">
          <span className="mt-0.5 shrink-0 font-mono text-xs text-fg-muted leading-7">{ordered[1]}.</span>
          <span className="leading-7">{renderInline(ordered[2])}</span>
        </div>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('### ')) {
      out.push(
        <h4 key={`${keyPrefix}-${i}`} className="pt-2 text-[15.5px] font-semibold tracking-tight text-fg">
          {renderInline(line.slice(4))}
        </h4>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('## ')) {
      out.push(
        <h3 key={`${keyPrefix}-${i}`} className="pt-2.5 text-[17px] font-semibold tracking-tight text-fg">
          {renderInline(line.slice(3))}
        </h3>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('# ')) {
      out.push(
        <h2 key={`${keyPrefix}-${i}`} className="pt-3 text-[19px] font-semibold tracking-tight text-fg">
          {renderInline(line.slice(2))}
        </h2>
      );
      i += 1;
      continue;
    }

    out.push(
      <p key={`${keyPrefix}-${i}`} className="leading-7">
        {renderInline(line)}
      </p>
    );
    i += 1;
  }

  return out;
}

export const MarkdownLite: React.FC<{ content: string }> = ({ content }) => {
  const segments = content.split(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g);
  const blocks: React.ReactNode[] = [];

  for (let i = 0; i < segments.length; i += 3) {
    const prose = segments[i] || '';
    if (prose.trim()) {
      blocks.push(
        <div key={`p-${i}`} className="space-y-2">
          {renderProseLines(prose, `p-${i}`)}
        </div>
      );
    }
    if (i + 2 < segments.length) {
      blocks.push(<CodeBlock key={`c-${i}`} lang={segments[i + 1]} code={segments[i + 2].replace(/\n$/, '')} />);
    }
  }

  return <div className="text-[15px] text-fg">{blocks}</div>;
};

/**
 * Per-message hover action bar: Copy, optional Retry, and optional Thumbs Up / Down.
 * Place inside a `group` message container so it reveals on hover or keyboard focus.
 */
export const MessageActions: React.FC<{
  text: string;
  onRetry?: () => void;
  feedback?: 'up' | 'down' | null;
  onFeedback?: (rating: 'up' | 'down') => void;
  className?: string;
}> = ({ text, onRetry, feedback = null, onFeedback, className = '' }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      role="toolbar"
      aria-label="Message actions"
      className={`inline-flex items-center gap-0.5 rounded-full border border-hairline bg-surface p-0.5 text-fg-muted opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100 ${className}`}
    >
      <button
        type="button"
        onClick={handleCopy}
        title={copied ? 'Copied' : 'Copy reply'}
        aria-label={copied ? 'Copied' : 'Copy reply'}
        className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-success-text" /> : <Copy className="h-3.5 w-3.5" />}
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>

      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          title="Retry"
          aria-label="Retry reply"
          className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Retry</span>
        </button>
      )}

      {onFeedback && (
        <>
          <button
            type="button"
            onClick={() => onFeedback('up')}
            aria-pressed={feedback === 'up'}
            title="Helpful"
            aria-label="Mark reply helpful"
            className={`rounded-full p-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer ${
              feedback === 'up'
                ? 'bg-accent-tint text-accent-text'
                : 'hover:bg-hover hover:text-fg'
            }`}
          >
            <ThumbsUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onFeedback('down')}
            aria-pressed={feedback === 'down'}
            title="Not helpful"
            aria-label="Mark reply not helpful"
            className={`rounded-full p-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer ${
              feedback === 'down'
                ? 'bg-danger-tint text-danger-text'
                : 'hover:bg-hover hover:text-fg'
            }`}
          >
            <ThumbsDown className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </div>
  );
};
