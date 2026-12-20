/**
 * Motion tokens for code. They mirror the CSS custom properties in src/index.css
 * (--motion-*, --ease-*), which are the source of truth for anything CSS can animate.
 */
import { SPRINGS, springEasing } from './spring.ts';

export const MOTION = {
  instant: 90,
  fast: 150,
  base: 200,
  slow: 240,
  exit: 150,
  /** Springs need longer than an ease: most of the move is over in the first third, the rest is settling. */
  spring: 440,
  bounce: 580,
  /** A bot's mascot hopping away when its work is done. */
  leave: 220,
  easeEnter: 'cubic-bezier(0.22, 1, 0.36, 1)',
  easeExit: 'cubic-bezier(0.4, 0, 1, 1)',
  easeMove: 'cubic-bezier(0.2, 0, 0, 1)',
  easeSpring: springEasing(SPRINGS.soft),
  easeBouncy: springEasing(SPRINGS.bouncy),
} as const;
