import { hexToHsv, hsvToHex, readHex } from './color.ts';

/**
 * A chat wears its bot's colour: your bubbles, the send button, links and highlights. Any colour can be
 * picked, so each use is made readable here, for light and for dark. Pure.
 */
const CANVAS = { light: '#ffffff', dark: '#1e1d1d' };
/** Links and small text sit on a bot's bubble. */
const BUBBLE = { light: '#efefed', dark: '#2a2928' };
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

export interface ChatColors {
  bubble: string;
  /** Words on the bubble and icons on the send button. */
  ink: string;
  link: string;
}

export function chatColors(color: string, theme: 'light' | 'dark'): ChatColors {
  const own = readHex(color) ?? '#3186FF';
  // White words when the colour stays itself under them, dark ones on the bright colours
  const forWhite = until(own, INK.light, 4.5);
  const white = hexToHsv(forWhite).v >= hexToHsv(own).v * 0.8;
  const bubble = until(white ? forWhite : own, CANVAS[theme], theme === 'dark' ? 1.7 : 1.3);
  return { bubble, ink: contrast(bubble, INK.light) >= 4.5 ? INK.light : INK.dark, link: until(own, BUBBLE[theme], 4.5) };
}

/** Style for whatever holds the chat; the colours follow the theme by themselves. */
export function chatColorVars(color: string): Record<string, string> {
  const light = chatColors(color, 'light');
  const dark = chatColors(color, 'dark');
  const both = (pick: (c: ChatColors) => string) => `light-dark(${pick(light)}, ${pick(dark)})`;
  return {
    '--bubble-user-bg': both((c) => c.bubble),
    '--bubble-user-fg': both((c) => c.ink),
    '--accent': both((c) => c.bubble),
    '--on-accent': both((c) => c.ink),
    '--accent-text': both((c) => c.link),
    '--accent-tint': `color-mix(in srgb, ${both((c) => c.bubble)} 16%, transparent)`,
  };
}
