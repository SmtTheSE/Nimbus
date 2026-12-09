/**
 * Motion tokens for code. They mirror the CSS custom properties in src/index.css
 * (--motion-*, --ease-*), which are the source of truth for anything CSS can animate.
 */
export const MOTION = {
  instant: 90,
  fast: 150,
  base: 200,
  slow: 240,
  exit: 150,
  easeEnter: 'cubic-bezier(0.22, 1, 0.36, 1)',
  easeExit: 'cubic-bezier(0.4, 0, 1, 1)',
  easeMove: 'cubic-bezier(0.2, 0, 0, 1)',
} as const;
