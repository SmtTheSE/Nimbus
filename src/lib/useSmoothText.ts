import { useEffect, useRef, useState } from 'react';
import { keptLength, nextRevealLength, wholeWordLength } from '../../shared/smooth-reveal';

/**
 * Shows a streaming reply at a steady pace (see shared/smooth-reveal.ts) instead of in the uneven
 * bursts it arrives in. Under reduced motion the text shows as it arrives.
 */
export function useSmoothText(target: string): string {
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [shown, setShown] = useState(() => target.length);
  const shownRef = useRef(shown);
  const shownTextRef = useRef(target);
  const targetRef = useRef(target);

  useEffect(() => {
    targetRef.current = target;
    const kept = keptLength(shownTextRef.current.slice(0, shownRef.current), target);
    if (kept !== shownRef.current) {
      shownRef.current = kept;
      setShown(kept);
    }
    shownTextRef.current = target;
    if (reduced || shownRef.current >= target.length) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = nextRevealLength(shownRef.current, targetRef.current.length, now - last);
      last = now;
      if (next !== shownRef.current) {
        shownRef.current = next;
        setShown(next);
      }
      if (next < targetRef.current.length) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, reduced]);

  return reduced ? target : target.slice(0, wholeWordLength(target, shown));
}
