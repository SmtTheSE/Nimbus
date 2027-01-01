import { Component, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { prefersReducedMotion } from '../lib/motion';
import { MOTION } from '../lib/motionTokens';

/**
 * The movement between two places, so a switch never looks like a cut: the highlight travels from the row
 * you left to the row you picked, and the chat you open settles in from that side. All three draw nothing
 * of their own, only transform and opacity move, and reduced motion turns them off.
 */

interface RowProps {
  /** The selected item. A new value sends the highlight on its way. */
  selected: string;
  list: () => HTMLElement | null;
  /** The selected row, before and after. */
  row: (list: HTMLElement) => HTMLElement | null;
}

/** Put it after the list, and before anything else that moves its rows. */
export class SelectionGlide extends Component<RowProps> {
  private ghost: HTMLElement | null = null;
  private runs: Animation[] = [];

  getSnapshotBeforeUpdate(prev: RowProps): DOMRect | null {
    if (prev.selected === this.props.selected || prefersReducedMotion()) return null;
    const list = prev.list();
    // Still on its way: it turns around from where it is now
    return (this.ghost ?? (list && prev.row(list)))?.getBoundingClientRect() ?? null;
  }

  componentDidUpdate(_prev: RowProps, _state: unknown, from: DOMRect | null): void {
    if (!from) return;
    this.clear();
    const list = this.props.list();
    const row = list && this.props.row(list);
    if (!list || !row) return;
    const to = row.getBoundingClientRect();
    // Another shape (the list was folded) or far outside the view: nothing to follow
    if (!to.height || Math.abs(to.width - from.width) > 24 || Math.abs(from.top - to.top) > window.innerHeight) return;
    const box = list.getBoundingClientRect();
    if (getComputedStyle(list).position === 'static') list.style.position = 'relative';
    list.style.isolation = 'isolate';
    const style = getComputedStyle(row);
    const ghost = document.createElement('span');
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      position: 'absolute', zIndex: '-1', pointerEvents: 'none',
      left: `${to.left - box.left + list.scrollLeft}px`, top: `${to.top - box.top + list.scrollTop}px`,
      width: `${to.width}px`, height: `${to.height}px`,
      borderRadius: style.borderRadius, background: 'var(--bg-rail-selected)',
    });
    list.append(ghost);
    this.ghost = ghost;
    const timing = { duration: MOTION.spring, easing: MOTION.easeSpring };
    const move = ghost.animate([{ transform: `translateY(${from.top - to.top}px)` }, { transform: 'none' }], timing);
    // The row's own highlight waits until the travelling one has arrived
    const hold = row.animate([{ backgroundColor: 'transparent' }, { backgroundColor: 'transparent' }], { duration: MOTION.spring });
    this.runs = [move, hold];
    move.onfinish = () => this.clear();
  }

  componentWillUnmount(): void {
    this.clear();
  }

  private clear(): void {
    for (const run of this.runs) { run.onfinish = null; run.cancel(); }
    this.runs = [];
    this.ghost?.remove();
    this.ghost = null;
  }

  render() {
    return null;
  }
}

/** The chat you open comes in softly, from below when it is further down the list and from above otherwise. */
export function ChatArrival({ chat, place, target }: { chat?: string; /** How far down the list the open chat is; null when it is not in it. */ place: () => number | null; target: RefObject<HTMLElement | null> }) {
  const last = useRef<{ chat?: string; at: number | null }>({ at: null });
  useLayoutEffect(() => {
    const before = last.current;
    const at = place();
    last.current = { chat, at };
    const el = target.current;
    if (!el || !chat || !before.chat || before.chat === chat || prefersReducedMotion()) return;
    const from = at !== null && before.at !== null && at < before.at ? -14 : 14;
    const runs = [
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.slow, easing: MOTION.easeEnter }),
      el.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], { duration: MOTION.spring, easing: MOTION.easeSpring }),
    ];
    return () => runs.forEach((run) => run.cancel());
    // Only another chat plays it; the same chat moving in the list does not
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat]);
  return null;
}

/** The pill behind the selected tab. Put it after the tabs, in a `relative isolate` list; it slides to the tab you pick. */
export function TabPill({ tab, selected, className = '' }: { tab: () => HTMLElement | null | undefined; selected: string; className?: string }) {
  const [at, setAt] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const moved = useRef(false);
  useLayoutEffect(() => {
    const el = tab();
    if (!el) return void setAt(null);
    const read = () => { if (el.offsetWidth) setAt({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }); };
    read();
    // A count appearing in a tab, or the sheet opening, changes its size
    const watch = new ResizeObserver(read);
    watch.observe(el);
    const frame = requestAnimationFrame(() => { moved.current = true; });
    return () => { watch.disconnect(); cancelAnimationFrame(frame); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);
  if (!at) return null;
  return <span aria-hidden className={`pointer-events-none absolute left-0 top-0 rounded-full ${moved.current ? 'nimbus-segmented-pill' : ''} ${className}`} style={{ width: at.w, height: at.h, transform: `translate(${at.x}px, ${at.y}px)` }} />;
}
