import { useEffect, useRef, useState } from 'react';
import { MOTION } from './motionTokens';

export { MOTION };

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/**
 * Keeps something mounted for its exit animation. While `open` is true it is mounted and
 * `closing` is false; when `open` turns false, `closing` is true for `exitMs` and then it unmounts.
 * Put data-state={closing ? 'closing' : 'open'} on the element and let CSS play the exit.
 */
export function usePresence(open: boolean, exitMs: number = MOTION.exit): { mounted: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    if (prefersReducedMotion()) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, exitMs]);
  return { mounted: open || mounted, closing: !open && mounted };
}

/**
 * Keeps the last non-empty value around while something closes, so its content does not
 * vanish a frame before the exit animation plays (a panel that unmounts when its tab is null).
 */
export function useLastDefined<T>(value: T | null | undefined): T | null | undefined {
  const ref = useRef(value);
  if (value !== null && value !== undefined) ref.current = value;
  return value ?? ref.current;
}

/**
 * Follows the bottom of a scrolling chat smoothly. Instead of jumping a whole line each time a
 * streamed reply wraps, the scroll position glides toward the bottom with a short exponential
 * ease (about 100 ms to settle) and stops as soon as it is there. Under reduced motion it jumps.
 *
 * `isAuto()` tells the scroll handler that a scroll event came from the follower, not the user,
 * so following is not cancelled by its own movement.
 */
export function createBottomFollower(getEl: () => HTMLElement | null) {
  let raf = 0;
  let last = 0;
  let autoUntil = 0;
  const TAU = 70; // ms; distance left shrinks by e every TAU ms

  const step = (now: number) => {
    const el = getEl();
    if (!el) { raf = 0; return; }
    const target = el.scrollHeight - el.clientHeight;
    const dist = target - el.scrollTop;
    const dt = Math.min(64, now - (last || now));
    last = now;
    autoUntil = now + 120;
    if (dist <= 1) {
      if (dist > 0) el.scrollTop = target;
      raf = 0;
      return;
    }
    const k = 1 - Math.exp(-(dt || 16) / TAU);
    el.scrollTop += Math.max(1, dist * k);
    raf = requestAnimationFrame(step);
  };

  return {
    /** Glide to the bottom (or jump there when `instant`). */
    follow(instant = false) {
      const el = getEl();
      if (!el) return;
      if (instant || prefersReducedMotion()) {
        this.stop();
        autoUntil = performance.now() + 120;
        el.scrollTop = el.scrollHeight;
        return;
      }
      if (raf) return;
      last = 0;
      raf = requestAnimationFrame(step);
    },
    stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
    /** True while a scroll event is the follower's own movement. */
    isAuto() {
      return raf !== 0 || performance.now() < autoUntil;
    },
  };
}
