import React, { useEffect, useId, useMemo, useRef } from 'react';
import type { MascotMood } from '../types';
import { characterOf, luminance, shade, type MascotLook } from '../mascot/looks';
import { SHAPES_BY_ID, eyes, outline, type Face } from '../mascot/shapes';
import { animate, nudge } from '../mascot/motion';

export type CloudMascotMood = MascotMood | 'searching' | 'waiting' | 'resting';

interface Props {
  mood?: CloudMascotMood;
  size?: number;
  className?: string;
  /** A click pokes it. */
  interactive?: boolean;
  /** A colour for a mascot that is nobody's in particular; a bot (`seed`) wears its character's own. */
  accent?: string;
  /** What the person chose for this bot: character, colour, uploaded image. */
  look?: MascotLook;
  /** Fills its box, for lists and rows. Without it there is room around the body. */
  bare?: boolean;
  /** The pointer is on it from outside (the floating cloud). */
  hovered?: boolean;
  /** Where it looks (in old eye units, about ±2.6), instead of by itself. */
  eyeOffset?: { x: number; y: number };
  /** Blinks once when this turns true. */
  blink?: boolean;
  /** A still picture: no looking around, no blinking. */
  noBlink?: boolean;
  /** The bot's id: which character it is when the person has not chosen one. */
  seed?: string;
}

const FACES: Record<CloudMascotMood, Face> = {
  idle: 'idle', listening: 'listening', thinking: 'thinking', searching: 'searching', orchestrating: 'working',
  approval: 'waiting', waiting: 'waiting', speaking: 'speaking', success: 'happy', error: 'sorry', resting: 'resting',
};

const INK = '#0d1024';

/** Pale cloud with dark eyes; a colour too dark for that keeps its own body and gets light eyes. */
function paint(color: string, chosen: boolean): { stops: string[]; ink: string } {
  if (chosen && luminance(color) < 0.06) return { stops: [shade(color, 0.3), shade(color, 0.12), color], ink: '#ffffff' };
  return { stops: [shade(color, 0.86), shade(color, 0.68), shade(color, 0.42)], ink: shade(color, -0.8, INK) };
}

/**
 * A bot's mascot: a small cloud with its own shape and weather. Drawn whole here, so it also works as a
 * still image (Dock icon, phone), then brought to life by mascot/motion.ts.
 */
export const CloudMascotAvatar: React.FC<Props> = React.memo(({
  mood = 'idle', size = 82, className = '', interactive = false, accent, look, bare = false, hovered = false,
  eyeOffset, blink = false, noBlink = false, seed,
}) => {
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const bodyRef = useRef<SVGGElement>(null);
  const shapeRef = useRef<SVGPathElement>(null);
  const eyeRefs = useRef<SVGPathElement[]>([]);

  const shape = SHAPES_BY_ID[look?.shape ?? characterOf(seed)];
  const tint = !seed && /^#[0-9a-f]{6}$/i.test(accent ?? '') ? accent! : shape.color;
  const { stops, ink } = paint(look?.color ?? tint, Boolean(look?.color));
  const face = FACES[mood] ?? 'idle';
  const image = look?.imageDataUrl;
  const still = noBlink || Boolean(image);
  const resting = useMemo(() => outline(shape), [shape]);
  const drawn = eyes(shape, face, [0, 0], 1, size < 26);
  // Edges move on big mascots and on ones that are doing something; resting rows only move their eyes
  const billow = size >= 60 || (size >= 26 && face !== 'idle');

  const latest = useRef({ shape, face, size, eyeOffset, billow });
  latest.current = { shape, face, size, eyeOffset, billow };

  useEffect(() => {
    if (still || !svgRef.current || !bodyRef.current || !shapeRef.current) return;
    return animate({
      svg: svgRef.current, body: bodyRef.current, shape: shapeRef.current, eyes: eyeRefs.current,
      now: () => latest.current,
    });
  }, [still]);
  useEffect(() => nudge(svgRef.current), [shape, face, size, billow, eyeOffset?.x, eyeOffset?.y]);
  useEffect(() => { if (hovered || blink) nudge(svgRef.current, 'blink'); }, [hovered, blink]);

  return (
    <svg
      ref={svgRef}
      width={size}
      height={size}
      viewBox={bare ? '8 8 104 104' : '0 0 120 120'}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      onClick={interactive ? () => nudge(svgRef.current, 'poke') : undefined}
      className={`block shrink-0 select-none overflow-visible ${interactive ? 'cursor-pointer' : ''} ${className}`}
      aria-label={`Nimbus cloud mascot (${mood})`}
    >
      <defs>
        <radialGradient id={`body-${uid}`} gradientUnits="userSpaceOnUse" cx="46" cy="26" r="88">
          <stop offset="0%" stopColor={stops[0]} />
          <stop offset="50%" stopColor={stops[1]} />
          <stop offset="100%" stopColor={stops[2]} />
        </radialGradient>
        {image && <clipPath id={`clip-${uid}`}><circle cx="60" cy="60" r="46" /></clipPath>}
      </defs>
      {image ? (
        <image href={image} x="14" y="14" width="92" height="92" preserveAspectRatio="xMidYMid slice" clipPath={`url(#clip-${uid})`} />
      ) : (
        <g ref={bodyRef}>
          <path ref={shapeRef} d={resting} fill={`url(#body-${uid})`} />
          {drawn.map((e, i) => (
            <path key={i} ref={(el) => { if (el) eyeRefs.current[i] = el; }} d={e.d} strokeWidth={e.width} stroke={ink} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </g>
      )}
    </svg>
  );
});
CloudMascotAvatar.displayName = 'CloudMascotAvatar';
