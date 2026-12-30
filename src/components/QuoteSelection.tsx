import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { TextQuote } from 'lucide-react';
import { cleanQuote } from '../../shared/quote.ts';

const BUBBLES = '.nimbus-user-bubble, .nimbus-bot-bubble';

/** Select words in a message and a small button offers to ask about them. */
export function QuoteSelection({ listRef, onQuote }: { listRef: React.RefObject<HTMLElement | null>; onQuote: (text: string) => void }) {
  const [pick, setPick] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null);
  useEffect(() => {
    const read = () => {
      const sel = window.getSelection();
      const list = listRef.current;
      if (!sel || sel.isCollapsed || !sel.rangeCount || !list) return setPick(null);
      const range = sel.getRangeAt(0);
      const inBubble = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest(BUBBLES);
      const text = cleanQuote(sel.toString());
      if (!text || !list.contains(range.commonAncestorContainer) || (!inBubble(range.startContainer) && !inBubble(range.endContainer))) return setPick(null);
      const box = range.getBoundingClientRect();
      const below = box.top < 110;
      setPick({ text, x: Math.max(80, Math.min(window.innerWidth - 80, box.left + box.width / 2)), y: below ? box.bottom + 8 : box.top - 8, below });
    };
    // Offered once the selection is made, not while it is being dragged
    const done = (e: Event) => { if (!(e.target instanceof Element && e.target.closest('[data-quote-button]'))) window.setTimeout(read, 0); };
    const changed = () => { if (window.getSelection()?.isCollapsed) setPick(null); };
    const hide = () => setPick(null);
    document.addEventListener('mouseup', done);
    document.addEventListener('keyup', done);
    document.addEventListener('selectionchange', changed);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      document.removeEventListener('mouseup', done);
      document.removeEventListener('keyup', done);
      document.removeEventListener('selectionchange', changed);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [listRef]);
  if (!pick) return null;
  return createPortal(
    <div data-quote-button className="fixed z-50" style={{ left: pick.x, top: pick.y, translate: `-50% ${pick.below ? '0' : '-100%'}` }}>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => { onQuote(pick.text); window.getSelection()?.removeAllRanges(); setPick(null); }}
        className="nimbus-enter-pop-up flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-3.5 text-[13px] font-medium text-fg shadow-lg hover:bg-hover active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <TextQuote aria-hidden className="h-4 w-4 stroke-[1.75] text-fg-muted" />
        Add to chat
      </button>
    </div>,
    document.body,
  );
}
