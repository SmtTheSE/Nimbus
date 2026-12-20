import { useEffect, useRef, useState } from 'react';
import { hexToHsv, hsvToHex, readHex, type Hsv } from '../lib/color';

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Mix any colour, in place: no window of its own. The markers stop at the edges, so they are never cut off. */
export function ColorMixer({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  // Kept here too, since greys and black have no hue to read back from the hex
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
  const [typed, setTyped] = useState<string | null>(null);
  const hex = hsvToHex(hsv);
  const shown = useRef(hex);
  const root = useRef<HTMLDivElement>(null);
  shown.current = hex;

  // In a short window the editor scrolls: bring the whole mixer into view
  useEffect(() => {
    root.current?.scrollIntoView({ block: 'nearest' });
  }, []);

  useEffect(() => {
    if (readHex(value) !== shown.current) setHsv(hexToHsv(value));
  }, [value]);

  const pick = (next: Hsv) => {
    setHsv(next);
    setTyped(null);
    onChange(hsvToHex(next));
  };
  const pickAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const inset = 12;
    pick({ ...hsv, s: clamp((e.clientX - box.left - inset) / (box.width - inset * 2)), v: 1 - clamp((e.clientY - box.top - inset) / (box.height - inset * 2)) });
  };
  const nudge = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!by) return;
    e.preventDefault();
    pick({ ...hsv, s: clamp(hsv.s + by[0]), v: clamp(hsv.v + by[1]) });
  };

  return (
    <div ref={root} role="group" aria-label="Mix a colour" className="nimbus-enter-pop scroll-mb-4 space-y-2.5 pt-3">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Strength and brightness"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Strength ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pickAt(e); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) pickAt(e); }}
        onKeyDown={nudge}
        className="relative h-28 w-full touch-none rounded-2xl cursor-crosshair focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}
      >
        <span
          aria-hidden
          className="nimbus-color-knob pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
          style={{ left: `calc(12px + (100% - 24px) * ${hsv.s})`, top: `calc(12px + (100% - 24px) * ${1 - hsv.v})`, background: hex }}
        />
      </div>
      <div className="flex items-center gap-2.5">
        <input
          type="range"
          aria-label="Hue"
          min={0}
          max={359}
          value={Math.round(hsv.h)}
          onChange={(e) => {
            // A grey or black shows no hue at all, so moving the bar also brings some colour in
            pick({ h: Number(e.target.value), s: hsv.s < 0.05 ? 0.7 : hsv.s, v: hsv.v < 0.15 ? 0.9 : hsv.v });
          }}
          className="nimbus-hue min-w-0 flex-1"
        />
        <input
          aria-label="Colour code"
          value={typed ?? hex}
          maxLength={7}
          spellCheck={false}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const next = readHex(e.target.value);
            if (next && e.target.value.replace('#', '').length === 6) pick(hexToHsv(next));
            else setTyped(e.target.value);
          }}
          onBlur={() => {
            const next = typed === null ? null : readHex(typed);
            if (next) pick(hexToHsv(next));
            else setTyped(null);
          }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          className="h-8 w-[84px] shrink-0 rounded-full border-[0.8px] border-hairline bg-input text-center text-[12.5px] tabular-nums text-fg focus:border-accent focus:outline-none"
        />
      </div>
    </div>
  );
}
