/** Hue 0 to 360, saturation and brightness 0 to 1. */
export interface Hsv { h: number; s: number; v: number }

/** "#f70", "f70", "#FF7700" → "#FF7700"; null for anything else. */
export function readHex(text: string): string | null {
  const hex = text.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) return `#${[...hex].map((c) => c + c).join('')}`.toUpperCase();
  return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex}`.toUpperCase() : null;
}

export function hexToHsv(hex: string): Hsv {
  const n = parseInt((readHex(hex) ?? '#000000').slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((c) => c / 255);
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  const h = d === 0 ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: v === 0 ? 0 : d / v, v };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const part = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0');
  };
  return `#${part(5)}${part(3)}${part(1)}`.toUpperCase();
}
