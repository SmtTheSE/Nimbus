import { hexToHsv, hsvToHex, readHex } from './color.ts';

/**
 * A chat wears its bot's colour: a soft tint of it behind your words, the colour itself on the send button,
 * links and highlights. Any colour can be picked, so each use is made readable here, for light and for dark. Pure.
 */
const CANVAS = { light: '#ffffff', dark: '#1e1d1d' };
/** Links and small text sit on a bot's bubble. */
const BUBBLE = { light: '#efefed', dark: '#2a2928' };
/** The page's own text colour: the words on your bubbles too, so a long message reads like any other. */
const TEXT = { light: '#1e1d1d', dark: '#e6e5e3' };
const INK = { light: '#ffffff', dark: '#1e1d1d' };

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((c) => {
    const x = c / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The same hue, moved only as far as it takes to stand out from `on`. */
function until(hex: string, on: string, ratio: number): string {
  const { h, s, v } = hexToHsv(hex);
  const darker = luminance(on) > 0.3;
  let out = hex;
  for (let i = 1; i <= 50 && contrast(out, on) < ratio; i++) {
    const t = i / 50;
    // Lighter: up to full brightness first, then towards white
    out = hsvToHex(darker ? { h, s, v: v * (1 - t) } : { h, s: s * (1 - Math.max(0, t * 2 - 1)), v: v + (1 - v) * Math.min(1, t * 2) });
  }
  return out;
}

/** The colour laid thinly over the page: as much as it takes to see the bubble, so every bot's weighs the same. */
function tint(hex: string, theme: 'light' | 'dark'): string {
  const page = CANVAS[theme];
  const at = (t: number) => '#' + [1, 3, 5].map((i) => {
    const [from, to] = [page, hex].map((c) => parseInt(c.slice(i, i + 2), 16));
    return Math.round(from + (to - from) * t).toString(16).padStart(2, '0');
  }).join('');
  let t = 0.14;
  while (t < 0.5 && contrast(at(t), page) < (theme === 'dark' ? 1.5 : 1.28)) t += 0.02;
  // White on white, black on black: still a bubble
  return until(at(t), page, theme === 'dark' ? 1.25 : 1.12);
}

export interface ChatColors {
  /** Behind your words. */
  bubble: string;
  /** Your words. */
  text: string;
  /** The send button and other strong spots. */
  strong: string;
  /** Icons on the strong colour. */
  ink: string;
  link: string;
}

export function chatColors(color: string, theme: 'light' | 'dark'): ChatColors {
  const own = readHex(color) ?? '#3186FF';
  // White words when the colour stays itself under them, dark ones on the bright colours
  const forWhite = until(own, INK.light, 4.5);
  const white = hexToHsv(forWhite).v >= hexToHsv(own).v * 0.8;
  const strong = until(white ? forWhite : own, CANVAS[theme], theme === 'dark' ? 1.7 : 1.3);
  return { bubble: tint(own, theme), text: TEXT[theme], strong, ink: contrast(strong, INK.light) >= 4.5 ? INK.light : INK.dark, link: until(own, BUBBLE[theme], 4.5) };
}

/** Style for whatever holds the chat; the colours follow the theme by themselves. */
export function chatColorVars(color: string): Record<string, string> {
  const light = chatColors(color, 'light');
  const dark = chatColors(color, 'dark');
  const both = (pick: (c: ChatColors) => string) => `light-dark(${pick(light)}, ${pick(dark)})`;
  return {
    '--bubble-user-bg': both((c) => c.bubble),
    '--bubble-user-fg': both((c) => c.text),
    '--accent': both((c) => c.strong),
    '--on-accent': both((c) => c.ink),
    '--accent-text': both((c) => c.link),
    '--accent-tint': `color-mix(in srgb, ${both((c) => c.strong)} 16%, transparent)`,
  };
}
