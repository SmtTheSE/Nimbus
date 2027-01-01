import { MentionText } from './BotMentions';
import { copyText } from '../lib/copyText.ts';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Copy, Check, ExternalLink, ChevronDown, ChevronUp, ChartColumn, WrapText } from 'lucide-react';

const openLink = (e: React.MouseEvent, url: string) => {
  e.preventDefault();
  // nimbus:// links open a screen inside Nimbus (like "Connect Gmail"), never the browser
  if (url.startsWith('nimbus://')) {
    window.dispatchEvent(new CustomEvent('nimbus:navigate', { detail: url }));
    return;
  }
  if (window.nimbus?.openExternal) window.nimbus.openExternal(url);
};

const LINK_CLASS = 'text-accent-text underline decoration-accent/40 underline-offset-2 hover:decoration-accent';

/** True while a reply is still streaming in: new words then fade in one by one. */
const StreamingWords = React.createContext(false);

/** Plain text; while streaming, each word is its own span so only words that just arrived fade in. */
const WordText: React.FC<{ text: string }> = ({ text }) => {
  const streaming = React.useContext(StreamingWords);
  if (!streaming) return <>{text}</>;
  return (
    <>
      {text.split(/(\s+)/).map((token, i) =>
        !token || /^\s+$/.test(token) ? token : <span key={i} className="nimbus-word-in">{token}</span>,
      )}
    </>
  );
};

function renderInline(text: string): React.ReactNode[] {
  // Order matters: code spans first so links/emphasis inside code stay literal.
  const parts = text.split(/(`[^`]+`|\[[^\]]+\]\((?:https?|nimbus):\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    const md = part.match(/^\[([^\]]+)\]\(((?:https?|nimbus):\/\/[^\s)]+)\)$/);
    if (md && md[2].startsWith('nimbus://report/')) {
      // A report a bot drew: a card that opens it full window
      return (
        <button
          key={idx}
          type="button"
          onClick={(e) => openLink(e, md[2])}
          className="my-1 inline-flex max-w-full items-center gap-2.5 rounded-xl border-[0.8px] border-hairline bg-raised px-3 py-2 text-left align-middle transition hover:bg-subtle active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
            <ChartColumn size={16} aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-semibold text-fg">{md[1].replace(/^Open report:\s*/, '')}</span>
            <span className="block text-[11.5px] text-fg-muted">Report · open to view and share</span>
          </span>
        </button>
      );
    }
    if (md) {
      return (
        <a key={idx} href={md[2]} title={md[2]} onClick={(e) => openLink(e, md[2])} className={LINK_CLASS}>
          {md[1]}
        </a>
      );
    }
    if (/^https?:\/\//.test(part)) {
      return (
        <a key={idx} href={part} onClick={(e) => openLink(e, part)} className={`${LINK_CLASS} [overflow-wrap:anywhere]`}>
          {part}
        </a>
      );
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-fg">
          <MentionText text={part.slice(2, -2)}>{(plain) => plain}</MentionText>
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
    return <MentionText key={idx} text={part}>{(plain) => <WordText text={plain} />}</MentionText>;
  });
}

const COLLAPSE_LINES = 20;
const WRAP_KEY = 'nimbus.wrapCode';

const CodeBlock: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(() => { try { return localStorage.getItem(WRAP_KEY) === '1'; } catch { return false; } });
  const toggleWrap = () => {
    try { localStorage.setItem(WRAP_KEY, wrap ? '0' : '1'); } catch { /* Kept for this block only */ }
    setWrap(!wrap);
  };
  const lines = code.split('\n');
  const hasLongLine = lines.some((l) => l.length > 72);
  const isLong = lines.length > COLLAPSE_LINES;
  const [expanded, setExpanded] = useState(false);
  const shownCode = isLong && !expanded ? lines.slice(0, COLLAPSE_LINES).join('\n') : code;

  const copy = () => {
    void copyText(code).then((ok) => {
      if (!ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };
  return (
    <div className="my-2 overflow-hidden rounded-[10px] border border-hairline bg-canvas">
      <div className="flex items-center justify-between border-b border-hairline bg-raised px-3.5 py-1.5 text-xs text-fg-muted">
        <span className="font-mono uppercase tracking-wider">{lang || 'text'}</span>
        <span className="flex items-center">
        {hasLongLine && (
          <button
            type="button"
            aria-pressed={wrap}
            aria-label="Wrap lines"
            title="Wrap lines"
            onClick={toggleWrap}
            className={`inline-flex items-center rounded-full px-2 py-1 transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer ${wrap ? 'text-accent-text' : 'text-fg-muted'}`}
          >
            <WrapText aria-hidden className="h-3.5 w-3.5 stroke-[1.75]" />
          </button>
        )}
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 stroke-[1.75] text-success-text" /> : <Copy className="w-3.5 h-3.5 stroke-[1.75]" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
        </span>
      </div>
      <pre className={`p-3.5 font-mono text-[13px] leading-relaxed text-fg ${wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'overflow-x-auto'}`}>
        <code>{shownCode}</code>
      </pre>
      {isLong && (
        <div className="border-t border-hairline bg-raised px-3.5 py-1.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-accent-text hover:bg-hover transition cursor-pointer"
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5 stroke-[1.75]" /> : <ChevronDown className="h-3.5 w-3.5 stroke-[1.75]" />}
            <span>{expanded ? 'See less' : 'See more'}</span>
          </button>
        </div>
      )}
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

function renderProseLines(prose: string, keyPrefix: string, finalSegment = false): React.ReactNode[] {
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
          className="my-2 overflow-x-auto rounded-2xl border border-hairline bg-surface"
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
                <tr key={ri} className="hover:bg-subtle/60 transition">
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
          {renderProseLines(quoteLines.join('\n'), `${keyPrefix}-q-${i}`)}
        </blockquote>
      );
      i = j;
      continue;
    }

    const unordered = /^[-*•] /.test(line);
    const ordered = line.match(/^(\d+)\.\s+(.*)$/);
    if (unordered || ordered) {
      const items: { text: string; number?: number }[] = [];
      let j = i;
      while (j < lines.length) {
        const match = lines[j].match(/^(\d+)\.\s+(.*)$/);
        if (unordered ? !/^[-*•] /.test(lines[j]) : !match) break;
        items.push(unordered ? { text: lines[j].slice(2) } : { text: match![2], number: Number(match![1]) });
        j += 1;
      }
      const Tag = unordered ? 'ul' : 'ol';
      out.push(
        <Tag key={`${keyPrefix}-list-${i}`} className={`space-y-0.5 pl-5 leading-[1.5] ${unordered ? 'list-disc' : 'list-decimal'}`} style={{ marginBlock: 6 }}>
          {items.map((item, index) => <li key={index} value={item.number} className="pl-0.5 marker:text-fg-muted">{renderInline(item.text)}</li>)}
        </Tag>
      );
      i = j;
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
        <h3 key={`${keyPrefix}-${i}`} className="pt-2 text-[17px] font-semibold tracking-tight text-fg">
          {renderInline(line.slice(3))}
        </h3>
      );
      i += 1;
      continue;
    }

    if (line.startsWith('# ')) {
      out.push(
        <h2 key={`${keyPrefix}-${i}`} className="pt-2 text-[17px] font-semibold tracking-tight text-fg">
          {renderInline(line.slice(2))}
        </h2>
      );
      i += 1;
      continue;
    }

    const paragraph: string[] = [line];
    let j = i + 1;
    while (j < lines.length && lines[j].trim() &&
      !/^(?:#{1,3} |[-*•] |\d+\.\s|> |---+$)/.test(lines[j]) &&
      !(lines[j].includes('|') && j + 1 < lines.length && isTableSeparator(lines[j + 1]))) {
      paragraph.push(lines[j]);
      j += 1;
    }
    const text = paragraph.join('\n');
    const leadIn = finalSegment && lines.slice(j).every((rest) => !rest.trim()) && /^\*\*[^*\n]+(?::\*\*|\*\*:)(?:\s|$)/.test(text);
    out.push(
      <p key={`${keyPrefix}-${i}`} className={`nimbus-density-transition leading-[var(--d-leading,1.55)] ${leadIn ? 'nimbus-next-action text-[13px] text-fg-muted' : ''}`} style={leadIn ? { marginTop: 4, marginBottom: 0 } : undefined}>
        {renderInline(text)}
      </p>
    );
    i = j;
  }

  return out;
}

function extractPreviewLinks(content: string): { url: string; host: string; isImage: boolean }[] {
  const matches = content.match(/https?:\/\/[^\s<>()"'\]]+/g);
  if (!matches) return [];
  const seen = new Set<string>();
  const out: { url: string; host: string; isImage: boolean }[] = [];
  for (const raw of matches) {
    const clean = raw.replace(/[.,;:!?)]+$/, '');
    if (seen.has(clean)) continue;
    seen.add(clean);
    try {
      const u = new URL(clean);
      const isImage = /\.(png|jpe?g|gif|webp|svg)$/i.test(u.pathname);
      out.push({ url: clean, host: u.hostname.replace(/^www\./, ''), isImage });
    } catch {
      // ignore invalid URLs
    }
    if (out.length >= 4) break;
  }
  return out;
}

/** A reply taller than this (plus some slack, so "See more" never hides just a line or two) is folded. */
const FOLD_HEIGHT = 420;
const FOLD_SLACK = 160;

/** A long reply: the top of it, then See more. Nothing is removed, so finding and copying still see it all. */
const Foldable: React.FC<{ fold: boolean; children: React.ReactNode }> = ({ fold, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !fold) return;
    const measure = () => setLong(el.scrollHeight > FOLD_HEIGHT + FOLD_SLACK);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [fold]);

  const folded = fold && long && !open;
  return (
    <>
      <div
        data-reply-fold={folded ? 'closed' : 'open'}
        // A link reached with Tab below the fold opens the reply, so focus is never out of sight
        onFocus={(e) => {
          if (folded && e.target !== e.currentTarget && e.target.offsetTop > FOLD_HEIGHT - 40) setOpen(true);
        }}
        style={
          folded
            ? { position: 'relative', maxHeight: FOLD_HEIGHT, overflow: 'hidden', maskImage: 'linear-gradient(to bottom, #000 calc(100% - 72px), transparent)', WebkitMaskImage: 'linear-gradient(to bottom, #000 calc(100% - 72px), transparent)' }
            : undefined
        }
      >
        <div ref={ref}>{children}</div>
      </div>
      {fold && long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={(e) => {
            const top = e.currentTarget.parentElement;
            setOpen(!open);
            // Closing a long reply: stay at that reply instead of somewhere far below it
            if (open) requestAnimationFrame(() => top?.scrollIntoView({ block: 'nearest' }));
          }}
          className="inline-flex items-center gap-1 rounded-full border border-hairline bg-raised px-3 py-1 text-xs font-medium text-accent-text hover:bg-hover transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {open ? <ChevronUp className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden /> : <ChevronDown className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />}
          <span>{open ? 'See less' : 'See more'}</span>
        </button>
      )}
    </>
  );
};

/** `whole` shows a long reply without See more, e.g. one that asks for an OK. */
export const MarkdownLite: React.FC<{ content: string; streaming?: boolean; whole?: boolean }> = React.memo(({ content, streaming = false, whole = false }) => {
  const links = useMemo(() => extractPreviewLinks(content), [content]);
  const imageLinks = links.filter((l) => l.isImage);
  const webLinks = links.filter((l) => !l.isImage);

  const segments = content.split(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g);
  const blocks: React.ReactNode[] = [];

  for (let i = 0; i < segments.length; i += 3) {
    const prose = segments[i] || '';
    if (prose.trim()) {
      blocks.push(...renderProseLines(prose, `p-${i}`, !streaming && i === segments.length - 1));
    }
    if (i + 2 < segments.length) {
      blocks.push(<CodeBlock key={`c-${i}`} lang={segments[i + 1]} code={segments[i + 2].replace(/\n$/, '')} />);
    }
  }

  return (
    <div className="nimbus-density-transition text-fg space-y-2" style={{ fontFamily: 'var(--d-chat-font)', fontSize: 'var(--d-text, 15px)', lineHeight: 'var(--d-leading, 1.52)' }}>
      <StreamingWords.Provider value={streaming}>
        <Foldable fold={!streaming && !whole}>
          <div className="space-y-2 [&>*:has(+.nimbus-next-action)]:!mb-1">
            {blocks}
            {imageLinks.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {imageLinks.map((img) => (
                  <button
                    key={img.url}
                    type="button"
                    onClick={(e) => openLink(e, img.url)}
                    className="overflow-hidden rounded-xl border border-hairline bg-raised hover:opacity-90 transition cursor-pointer"
                  >
                    <img src={img.url} alt={img.host} className="h-24 max-w-[180px] object-cover" loading="lazy" />
                  </button>
                ))}
              </div>
            )}
            {webLinks.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {webLinks.map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    title={link.url}
                    onClick={(e) => openLink(e, link.url)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-raised px-2.5 py-1 text-xs font-medium text-fg-muted hover:bg-hover hover:text-fg transition"
                  >
                    <ExternalLink className="h-3.5 w-3.5 stroke-[1.75] text-accent-text" />
                    <span className="max-w-[160px] truncate">{link.host}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </Foldable>
      </StreamingWords.Provider>
    </div>
  );
});
