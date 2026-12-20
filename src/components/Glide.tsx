import { Component } from 'react';
import { prefersReducedMotion } from '../lib/motion';
import { MOTION } from '../lib/motionTokens';

interface Props {
  /** A new value means the list changed: whatever moved glides to its new place. */
  signal: string;
  /** A new value means it is another list altogether (another chat): nothing glides. */
  scope?: string;
  items: () => Element[];
  /** Runs once the new content is in place and before positions are read (scroll to the bottom, say). */
  settle?: () => void;
  /** Each item further from the end starts this much later, so a chat moves like beads on a string. */
  staggerMs?: number;
}

const gliding = new WeakMap<Element, Animation>();
/** More than a screenful never shows, and reading it costs time. */
const MOST = 16;

const onScreen = (r: DOMRect) => r.height > 0 && r.bottom > -200 && r.top < window.innerHeight + 200;

/**
 * Makes rows and messages slide to their new place with a soft spring instead of jumping there. Draws nothing.
 * Put it after the list it watches, so the list is already in place when it looks.
 */
export class Glide extends Component<Props> {
  getSnapshotBeforeUpdate(prev: Props): Map<Element, number> | null {
    if (prev.signal === this.props.signal || (prev.scope ?? '') !== (this.props.scope ?? '') || prefersReducedMotion()) return null;
    const tops = new Map<Element, number>();
    const items = prev.items();
    for (let i = items.length - 1; i >= 0 && tops.size < MOST; i--) {
      const r = items[i].getBoundingClientRect();
      if (onScreen(r)) tops.set(items[i], r.top);
      else if (tops.size) break;
    }
    return tops;
  }

  componentDidUpdate(_prev: Props, _state: unknown, tops: Map<Element, number> | null): void {
    if (!tops) return;
    this.props.settle?.();
    for (const el of tops.keys()) gliding.get(el)?.cancel();
    const moves: [Element, number][] = [];
    for (const [el, top] of tops) {
      if (!el.isConnected) continue;
      const by = top - el.getBoundingClientRect().top;
      if (Math.abs(by) >= 1 && Math.abs(by) < window.innerHeight) moves.push([el, by]);
    }
    moves.forEach(([el, by], i) => {
      const run = el.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], {
        duration: MOTION.spring, easing: MOTION.easeSpring, delay: Math.min(i, 8) * (this.props.staggerMs ?? 0), fill: 'backwards',
      });
      gliding.set(el, run);
    });
  }

  render() {
    return null;
  }
}
