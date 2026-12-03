import { Cpu } from 'lucide-react';

const PALETTE = ['#3186FF', '#00B95C', '#FBBC04', '#FC413D', '#749BFF'];

/** Same name → same colour, every time. */
export function tileColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

interface Props {
  name: string;
  /** Data URL from the backend. Rendered only through <img>, so SVG scripts never run. */
  logo?: string;
  builtin?: boolean;
  size?: number;
}

/** A connector's own logo, or a tinted first-letter tile when it has none. */
export function ConnectorLogo({ name, logo, builtin, size = 28 }: Props) {
  const box = { width: size, height: size };
  if (logo && logo.startsWith('data:image/')) {
    return (
      <span className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-1 ring-1 ring-hairline" style={box}>
        <img src={logo} alt="" draggable={false} className="h-full w-full object-contain" />
      </span>
    );
  }
  if (builtin) {
    return (
      <span className="inline-flex shrink-0 items-center justify-center rounded-lg bg-accent-tint text-accent" style={box} aria-hidden>
        <Cpu className="h-4 w-4 stroke-[1.75]" />
      </span>
    );
  }
  const color = tileColor(name);
  const letter = (name.trim().match(/[\p{L}\p{N}]/u)?.[0] || '?').toUpperCase();
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-lg text-xs font-semibold"
      style={{ ...box, color, backgroundColor: `${color}26`, boxShadow: `inset 0 0 0 1px ${color}40` }}
      aria-hidden
    >
      {letter}
    </span>
  );
}
