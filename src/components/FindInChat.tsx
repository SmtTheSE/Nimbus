import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { findRanges } from '../lib/findText';
import { prefersReducedMotion, usePresence } from '../lib/motion';

interface Props {
  open: boolean;
  /** Goes up each time the shortcut is pressed, so pressing it again puts the cursor back. */
  focusKey: number;
  onClose: () => void;
  listRef: React.RefObject<HTMLElement | null>;
  scrollerRef: React.RefObject<HTMLElement | null>;
  /** Changes when the messages on screen do. */
  signal: string;
  /** Before jumping: older messages join, and the chat stops following its end. */
  onSearch: () => void;
}

const button = 'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg active:scale-90 disabled:opacity-35 cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const highlights = () => (typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null);

/** ⌘F: find words in this chat. Matches are marked in place and the arrows go from one to the next. */
export function FindInChat({ open, focusKey, onClose, listRef, scrollerRef, signal, onSearch }: Props) {
  const { mounted, closing } = usePresence(open);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [ranges, setRanges] = useState<Range[]>([]);
  /** Set by typing and the arrows; new messages mark their matches without moving the chat. */
  const jump = useRef(false);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open, focusKey]);

  useEffect(() => {
    const found = open && listRef.current ? findRanges(listRef.current, query) : [];
    setRanges(found);
    if (jump.current) setIndex(Math.max(0, found.length - 1));
  }, [open, query, signal, listRef]);

  const shown = Math.min(index, Math.max(0, ranges.length - 1));
  useEffect(() => {
    const marks = highlights();
    const range = ranges[shown];
    marks?.delete('nimbus-find');
    marks?.delete('nimbus-find-now');
    if (range) {
      marks?.set('nimbus-find', new Highlight(...ranges));
      const now = new Highlight(range);
      now.priority = 1;
      marks?.set('nimbus-find-now', now);
    }
    const el = scrollerRef.current;
    if (range && el && jump.current) {
      jump.current = false;
      const box = range.getBoundingClientRect();
      const view = el.getBoundingClientRect();
      if (box.top < view.top + 70 || box.bottom > view.bottom - 40) {
        el.scrollTo({ top: el.scrollTop + box.top - view.top - view.height / 2, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
      }
    }
    return () => { marks?.delete('nimbus-find'); marks?.delete('nimbus-find-now'); };
  }, [ranges, shown, scrollerRef]);

  if (!mounted) return null;
  const go = (by: number) => {
    if (!ranges.length) return;
    onSearch();
    jump.current = true;
    // A single match has nowhere to go, but may have been scrolled away: look at it again
    if (ranges.length === 1) setRanges([...ranges]);
    else setIndex((shown + by + ranges.length) % ranges.length);
  };
  return (
    <div role="search" data-state={closing ? 'closing' : 'open'} inert={closing} className="nimbus-find absolute right-4 top-[62px] z-40 flex h-11 w-[min(340px,calc(100%-2rem))] items-center gap-0.5 rounded-full border border-hairline bg-surface pl-3.5 pr-1.5 shadow-lg">
      <Search aria-hidden className="mr-1.5 h-4 w-4 shrink-0 stroke-[1.75] text-fg-muted" />
      <input
        ref={inputRef}
        value={query}
        aria-label="Find in chat"
        placeholder="Find in chat"
        spellCheck={false}
        onChange={(e) => { onSearch(); jump.current = true; setQuery(e.target.value); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
          else if (e.key === 'Enter' || e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); go(e.key === 'ArrowDown' || (e.key === 'Enter' && e.shiftKey) ? 1 : -1); }
        }}
        className="min-w-0 flex-1 bg-transparent text-[13.5px] text-fg placeholder:text-fg-muted focus:outline-none"
      />
      <span role="status" className="shrink-0 px-1 text-xs tabular-nums text-fg-muted">{query.trim() ? (ranges.length ? `${shown + 1} of ${ranges.length}` : 'None') : ''}</span>
      <button type="button" aria-label="Earlier match" disabled={!ranges.length} onClick={() => go(-1)} className={button}><ChevronUp aria-hidden className="h-4 w-4 stroke-[1.75]" /></button>
      <button type="button" aria-label="Later match" disabled={!ranges.length} onClick={() => go(1)} className={button}><ChevronDown aria-hidden className="h-4 w-4 stroke-[1.75]" /></button>
      <button type="button" aria-label="Close find" onClick={onClose} className={button}><X aria-hidden className="h-4 w-4 stroke-[1.75]" /></button>
    </div>
  );
}
