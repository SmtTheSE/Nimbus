/**
 * One spring for the whole app. CSS plays it as --spring / --spring-bouncy (src/index.css holds the curves this
 * file generates; tests/motion-tokens.test.ts keeps them equal), and the send animation runs it frame by frame.
 */

/** How settled the spring is at the end of its duration: within a thousandth of the target. */
const SETTLE = Math.log(1000);

/** Damping: 1 never overshoots. `soft` passes its target by about 1.5%, `bouncy` by about 7%. */
export const SPRINGS = { soft: 0.8, bouncy: 0.65 } as const;

/** Where the spring is (0 = start, 1 = target) at `t`, from 0 to 1 of its duration. */
export function springAt(t: number, damping: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const w = SETTLE / damping;
  const wd = w * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-SETTLE * t) * (Math.cos(wd * t) + (SETTLE / wd) * Math.sin(wd * t));
}

/** The same spring as a CSS easing. */
export function springEasing(damping: number, points = 32): string {
  return `linear(${Array.from({ length: points + 1 }, (_, i) => Number(springAt(i / points, damping).toFixed(3))).join(', ')})`;
}
