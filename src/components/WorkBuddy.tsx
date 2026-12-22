import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { CloudMascotAvatar, type CloudMascotMood } from './CloudMascotAvatar';
import { characterOf, shade, type MascotLook } from '../mascot/looks';
import { SHAPES_BY_ID } from '../mascot/shapes';
import type { WorkScene } from '../../shared/work-scene.ts';
import { prefersReducedMotion } from '../lib/motion';
import '../mascot/work-buddy.css';

/** How long the plane needs to fly out of sight. Nothing replaces it before that. */
const FLIGHT_MS = 2300;
/** A dip, a loop, and away. Also in work-buddy.css, where the plane follows it. */
const FLIGHT = 'M17 27C25 37 41 34 44 20C46 8 32 5 31 15C30 27 54 23 68 9S96 -12 116 -18';
/** The old prop is gone after this. */
const OUT_MS = 260;
/** Scenes that happen once, when something has truly gone out. */
const flies = (scene: WorkScene | null) => scene === 'sent' || scene === 'shipped';
/** These bring their own ground, or have none. */
const NO_SHADOW = new Set<WorkScene>(['think', 'sent', 'shipped', 'push', 'music']);

/** A page being written: the lines draw themselves behind the pencil. */
function Page({ letter = false }: { letter?: boolean }) {
  return (
    <>
      <g className="wb-sheet">
        <rect className="wb-paper" x="7" y="6" width="31" height="37" rx="5" />
        {letter && <path className="wb-tint" d="M31.4 13.6c-1.6-1.3-2.9-2.3-2.9-3.6a1.6 1.6 0 0 1 2.9-.9 1.6 1.6 0 0 1 2.9.9c0 1.3-1.3 2.3-2.9 3.6z" />}
        <path className="wb-ink wb-l1" pathLength={1} d={letter ? 'M12.5 13h9' : 'M12.5 13h15'} />
        <path className="wb-ink wb-l2" pathLength={1} d="M12.5 20h20" />
        <path className="wb-ink wb-l3" pathLength={1} d="M12.5 27h20" />
        <path className="wb-ink wb-l4" pathLength={1} d="M12.5 34h12" />
      </g>
      <g className="wb-pencil">
        <path className="wb-tint-soft" d="M2.2 -5.6L9.5 -15.5a2.2 2.2 0 0 1 3.5 2.6L5.7 -3z" />
        <path className="wb-tint" d="M0 0l2.2 -5.6 3.5 2.6z" />
      </g>
    </>
  );
}

/** The tick that pops up when something has gone out, with a little burst. */
function Done() {
  return (
    <>
    <g className="wb-done">
      <circle className="wb-tint" cx="19" cy="27" r="9.5" />
      <path className="wb-tick" pathLength={1} d="M14.6 27.3l3.1 3.1 5.8 -6.2" />
    </g>
    <g className="wb-burst wb-tint">
      {[0, 1, 2, 3, 4, 5, 6].map((n) => <circle key={n} cx="19" cy="27" r={n % 2 ? 1.3 : 1.9} style={{ '--a': `${n * 51.4}deg` } as CSSProperties} />)}
    </g>
    </>
  );
}

function Rocket() {
  return (
    <>
      <path className="wb-flame" d="M19 32h8c0 4-2 6.5-4 9.5-2-3-4-5.5-4-9.5z" />
      <path className="wb-tint-soft" d="M16 21l-6 6.5v6.5l7-3zM30 21l6 6.5v6.5l-7-3z" />
      <path className="wb-paper" d="M23 3c6 5 8.5 11.5 8.5 18 0 4.5-1.5 8.5-3 11h-11c-1.5-2.5-3-6.5-3-11C14.5 14.5 17 8 23 3z" />
      <path className="wb-tint" d="M23 3c3.3 2.700 5.5 6 6.900 9.400H16.100C17.5 9 19.700 5.700 23 3z" />
      <circle className="wb-tint" cx="23" cy="20" r="3.3" />
    </>
  );
}

const PROPS: Record<WorkScene, ReactNode> = {
  think: (
    <g className="wb-think wb-tint-soft">
      <circle cx="7" cy="27" r="2.3" />
      <circle cx="14.5" cy="20.5" r="3.4" />
      <path d="M22 17.5a5 5 0 0 1 4.3-7.4 6.5 6.5 0 0 1 12 .9 4.6 4.6 0 0 1-.8 9H26a4.6 4.6 0 0 1-4-2.5z" />
    </g>
  ),
  mail: <Page letter />,
  write: <Page />,
  sent: (
    <>
      <g className="wb-flight">
        <path className="wb-trail" pathLength={1} d={FLIGHT} />
        <g className="wb-plane">
          <g className="wb-plane-tilt">
            <path className="wb-tint-soft" d="M-15 1.5L15 -11 5 13 -1.5 5z" />
            <path className="wb-tint" d="M-1.5 5L15 -11 1.2 7.4 0 13z" />
          </g>
        </g>
      </g>
      <Done />
    </>
  ),
  read: (
    <g className="wb-book">
      <path className="wb-paper" d="M23 13C18 9.5 11 9.5 6 11.5v24c5-2 12-2 17 1.5z" />
      <path className="wb-paper" d="M23 13c5-3.5 12-3.5 17-1.5v24c-5-2-12-2-17 1.5z" />
      <path className="wb-ink-soft" d="M10 17.5c3-.8 6-.7 9 .4M10 23c3-.8 6-.7 9 .4M10 28.5c3-.8 6-.7 9 .4M27 17.9c3-1.1 6-1.2 9-.4M27 23.4c3-1.1 6-1.2 9-.4" />
      <path className="wb-paper wb-flip" d="M23 13c5-3.5 12-3.5 17-1.5v24c-5-2-12-2-17 1.5z" />
    </g>
  ),
  search: (
    <>
      <g className="wb-ink-soft">
        <path d="M8 13h26M8 21h20M8 29h24M8 37h14" />
      </g>
      <g className="wb-glass">
        <circle className="wb-lens" cx="0" cy="0" r="8" />
        <path className="wb-handle" d="M6 6l6 6" />
        <path className="wb-shine" d="M-4.5 -1.5a5 5 0 0 1 3-3" />
      </g>
    </>
  ),
  calendar: (
    <>
      <rect className="wb-paper" x="6" y="9" width="34" height="32" rx="6" />
      <path className="wb-tint-soft" d="M12 9h22a6 6 0 0 1 6 6v3H6v-3a6 6 0 0 1 6-6z" />
      <path className="wb-ink" d="M15 6v5.5M31 6v5.5" />
      <g className="wb-days">
        {[0, 1, 2, 3, 4, 5].map((i) => <circle key={i} cx={14 + (i % 3) * 9} cy={25 + Math.floor(i / 3) * 8.5} r="2" />)}
      </g>
      <circle className="wb-tint wb-day" cx="23" cy="33.5" r="4.6" />
    </>
  ),
  code: (
    <>
      <rect className="wb-paper" x="7" y="9" width="33" height="24" rx="4.5" />
      <path className="wb-tint-soft" d="M3.5 35.5h40l-1.8 3a3 3 0 0 1-2.6 1.5H7.9a3 3 0 0 1-2.6-1.5z" />
      <path className="wb-tint-line wb-c1" pathLength={1} d="M13 16h9" />
      <path className="wb-ink wb-c2" pathLength={1} d="M16.5 21.3h14" />
      <path className="wb-ink wb-c3" pathLength={1} d="M13 26.6h8" />
      <path className="wb-tint-line wb-caret" d="M25 24.6v4" />
    </>
  ),
  draw: (
    <>
      <rect className="wb-paper" x="6" y="8" width="34" height="33" rx="5" />
      <circle className="wb-sun" cx="31" cy="17" r="3.6" />
      <path className="wb-tint-line wb-stroke" pathLength={1} d="M11 34c5-11 9-11 12-3s6 4 12-6" />
      <g className="wb-brush">
        <path className="wb-ink" d="M3.5 -4L12 -15" />
        <path className="wb-tint" d="M0 0c-.3-3 1.5-5 4-5.2l1.2 1c0 2.6-2 4.4-5.2 4.2z" />
      </g>
    </>
  ),
  test: (
    <>
      <rect className="wb-paper" x="7" y="7" width="32" height="37" rx="5.5" />
      <rect className="wb-tint-soft" x="16" y="3.5" width="14" height="7" rx="3.5" />
      {[17.5, 26.5, 35.5].map((y, i) => (
        <g key={y}>
          <path className="wb-ink-soft" d={`M22 ${y}h${[11, 8, 10][i]}`} />
          <circle className="wb-ink-soft" cx="14.5" cy={y} r="3.4" />
          <g className={`wb-p wb-p${i + 1}`} style={{ transformOrigin: `14.5px ${y}px` }}>
            <circle className="wb-tint" cx="14.5" cy={y} r="4.4" />
            <path className="wb-white" d={`M12.5 ${y + 0.2}l1.5 1.5 2.7-3`} />
          </g>
        </g>
      ))}
    </>
  ),
  bug: (
    <>
      <path className="wb-ink-soft" d="M7 11h20M7 20h30M7 29h24M7 38h15" />
      <g className="wb-bug">
        <path className="wb-ink wb-legs" d="M-4 -3l-4-2.5M-4.5 1h-4.5M-4 4.5l-3.5 3M4 -3l4-2.5M4.5 1h4.5M4 4.5l3.5 3" />
        <path className="wb-ink" d="M-1.5 -7l-2-3M1.5 -7l2-3" />
        <ellipse className="wb-tint" cx="0" cy="1" rx="5.2" ry="6.4" />
        <circle className="wb-dark" cx="0" cy="-5.5" r="3" />
        <path className="wb-white" d="M0 -2v8.5" />
      </g>
    </>
  ),
  build: (
    <>
      <rect className="wb-tint-soft wb-d wb-d1" x="6" y="29" width="16" height="14" rx="4" />
      <rect className="wb-tint wb-d wb-d2" x="24" y="29" width="16" height="14" rx="4" />
      <rect className="wb-paper wb-d wb-d3" x="15" y="13.5" width="16" height="14" rx="4" />
    </>
  ),
  install: (
    <>
      <g className="wb-arrow"><path className="wb-tint-line" d="M23 3v13M17.5 11l5.5 5.5 5.5-5.5" /></g>
      <g className="wb-box">
        <path className="wb-tint-soft" d="M8 24l-4.5 5.5h10L17 24zM38 24l4.5 5.5h-10L29 24z" />
        <rect className="wb-paper" x="8" y="24" width="30" height="19" rx="4" />
        <path className="wb-tint-soft" d="M19 24h8v8.5l-4-2.5-4 2.5z" />
      </g>
    </>
  ),
  push: (
    <>
      <g className="wb-smoke wb-ink-fill"><circle cx="15" cy="42" r="3" /><circle cx="31" cy="42" r="3" /><circle cx="23" cy="43" r="3.6" /></g>
      <g className="wb-rumble"><Rocket /></g>
    </>
  ),
  shipped: (
    <>
      <g className="wb-cloud wb-ink-fill">{[-13, -7, 0, 7, 13].map((x, i) => <circle key={x} cx="23" cy="41" r={[3, 4, 4.6, 4, 3][i]} style={{ '--x': `${x}px` } as CSSProperties} />)}</g>
      <g className="wb-liftoff"><Rocket /></g>
      <Done />
    </>
  ),
  commit: (
    <>
      <path className="wb-ink-soft" d="M13 5v36" />
      <path className="wb-tint-line" d="M13 33c0-9 18-6 18-17V9" />
      {[[13, 38], [13, 24], [31, 17], [31, 8]].map(([x, y], i) => (
        <circle key={y} className={`${i > 1 ? 'wb-tint' : 'wb-knot'} wb-p wb-p${i + 1}`} cx={x} cy={y} r={i === 3 ? 5 : 4} style={{ transformOrigin: `${x}px ${y}px` }} />
      ))}
    </>
  ),
  diff: (
    <>
      <rect className="wb-paper" x="5" y="6" width="36" height="35" rx="5.5" />
      {[13.5, 20.5, 27.5, 34.5].map((y, i) => (
        <g key={y} className={`wb-p wb-p${i + 1}`} style={{ transformOrigin: `9px ${y}px` }}>
          <rect className={i % 2 ? 'wb-tint-soft' : 'wb-gone'} x="9" y={y - 2.7} width={[20, 27, 16, 23][i]} height="5.4" rx="2.7" />
        </g>
      ))}
    </>
  ),
  chart: (
    <>
      <path className="wb-ink-soft" d="M6 5v34a3 3 0 0 0 3 3h32" />
      {[14, 22, 18, 31].map((h, i) => (
        <rect key={h} className={`${i === 3 ? 'wb-tint' : 'wb-tint-soft'} wb-p wb-g wb-p${i + 1}`} x={11 + i * 7.6} y={38.5 - h} width="5.6" height={h} rx="2.4" style={{ transformOrigin: `${13.8 + i * 7.6}px 38.5px` }} />
      ))}
    </>
  ),
  slides: (
    <>
      <path className="wb-ink" d="M23 33v5M16 43l7-5 7 5" />
      <rect className="wb-paper" x="4" y="6" width="38" height="27" rx="5" />
      <circle className="wb-tint wb-p wb-p1" cx="14.5" cy="19.5" r="6" style={{ transformOrigin: '14.5px 19.5px' }} />
      <path className="wb-ink wb-l2" pathLength={1} d="M25 14.5h11" />
      <path className="wb-ink-soft wb-l3" pathLength={1} d="M25 20h11" />
      <path className="wb-ink-soft wb-l4" pathLength={1} d="M25 25.5h7" />
    </>
  ),
  chat: (
    <>
      <g className="wb-p wb-p1" style={{ transformOrigin: '6px 22px' }}>
        <path className="wb-paper" d="M11 5h17a7 7 0 0 1 0 15H12l-7 3 2-6.5A7 7 0 0 1 11 5z" />
        <g className="wb-typing wb-ink-fill"><circle cx="13.5" cy="12.5" r="1.9" /><circle cx="19.5" cy="12.5" r="1.9" /><circle cx="25.5" cy="12.5" r="1.9" /></g>
      </g>
      <g className="wb-p wb-p3" style={{ transformOrigin: '42px 42px' }}>
        <path className="wb-tint" d="M36 25H21a7 7 0 0 0 0 14h15l6.5 3-2-6.5A7 7 0 0 0 36 25z" />
        <path className="wb-white" d="M20 32h14" />
      </g>
    </>
  ),
  music: (
    <>
      <g className="wb-tint-soft wb-bars">{[8, 16, 24, 32].map((x) => <rect key={x} x={x} y="24" width="5.6" height="18" rx="2.8" />)}</g>
      <g className="wb-note">
        <path className="wb-tint-line" d="M19 20V7l13-3v13" />
        <ellipse className="wb-tint" cx="15.5" cy="20.5" rx="4.2" ry="3.4" /><ellipse className="wb-tint" cx="28.5" cy="17.5" rx="4.2" ry="3.4" />
      </g>
    </>
  ),
  files: (
    <>
      <path className="wb-tint-soft" d="M5 17a4 4 0 0 1 4-4h8l4 4h16a4 4 0 0 1 4 4v18H5z" />
      <g className="wb-file wb-file1"><rect className="wb-paper" x="10" y="9" width="16" height="20" rx="3" /><path className="wb-ink-soft" d="M14 14.5h8M14 19h5" /></g>
      <g className="wb-file wb-file2"><rect className="wb-paper" x="20" y="9" width="16" height="20" rx="3" /><path className="wb-ink-soft" d="M24 14.5h8M24 19h5" /></g>
      <path className="wb-tint wb-front" d="M4 26a3.5 3.5 0 0 1 3.5-3.5h31A3.5 3.5 0 0 1 42 26l-1.5 13a4 4 0 0 1-4 3.5h-27a4 4 0 0 1-4-3.5z" />
    </>
  ),
  web: (
    <>
      <circle className="wb-globe" cx="23" cy="24" r="17" />
      <path className="wb-tint-thin" d="M6.5 24h33M9 15.5h28M9 32.5h28" />
      <ellipse className="wb-tint-thin wb-spin1" cx="23" cy="24" rx="17" ry="17" />
      <ellipse className="wb-tint-thin wb-spin2" cx="23" cy="24" rx="17" ry="17" />
    </>
  ),
  click: (
    <>
      <rect className="wb-paper" x="4" y="7" width="38" height="33" rx="5.5" />
      <g className="wb-ink-fill"><circle cx="10" cy="12.8" r="1.5" /><circle cx="14.8" cy="12.8" r="1.5" /><circle cx="19.6" cy="12.8" r="1.5" /></g>
      <path className="wb-ink-soft" d="M10 20h20" />
      <rect className="wb-tint wb-button" x="10" y="26" width="19" height="9" rx="4.5" />
      <circle className="wb-ring" cx="22" cy="31" r="7" />
      <path className="wb-cursor" d="M0 0l3.6 12.5 2.9-4.6 5.3-1.2z" />
    </>
  ),
  remind: (
    <>
      <g className="wb-waves"><path className="wb-tint-line" d="M7 13a15 15 0 0 0-3 8M39 13a15 15 0 0 1 3 8" /></g>
      <g className="wb-bell">
        <circle className="wb-tint wb-clapper" cx="23" cy="38" r="3.8" />
        <path className="wb-tint-soft" d="M23 6a11.5 11.5 0 0 0-11.5 11.5c0 9-3 11.5-4 13.7A2 2 0 0 0 9.3 34h27.4a2 2 0 0 0 1.8-2.8c-1-2.2-4-4.7-4-13.7A11.5 11.5 0 0 0 23 6z" />
        <circle className="wb-tint" cx="23" cy="5.5" r="2.6" />
      </g>
    </>
  ),
  remember: (
    <>
      <path className="wb-tint-soft" d="M10 9h26a4 4 0 0 1 4 4v17L28 42H10a4 4 0 0 1-4-4V13a4 4 0 0 1 4-4z" />
      <path className="wb-paper" d="M40 30h-8a4 4 0 0 0-4 4v8z" />
      <path className="wb-ink wb-l2" pathLength={1} d="M13 21h19" />
      <path className="wb-ink wb-l3" pathLength={1} d="M13 28.5h12" />
      <g className="wb-pin"><circle className="wb-tint" cx="23" cy="9" r="4.6" /><circle className="wb-shiny" cx="21.5" cy="7.5" r="1.3" /></g>
    </>
  ),
  team: (
    <>
      <g className="wb-pal wb-pal1"><path className="wb-tint-soft" d="M5 36a7 7 0 0 1 2-11 7.5 7.5 0 0 1 13.5 0 7 7 0 0 1 1.5 11 10 10 0 0 1-17 0z" /><path className="wb-eye" d="M12.5 29v4M17 29v4" /></g>
      <g className="wb-pal wb-pal2"><path className="wb-tint" d="M25 36a7 7 0 0 1 1.5-11 7.5 7.5 0 0 1 13.5 0 7 7 0 0 1 2 11 10 10 0 0 1-17 0z" /><path className="wb-eye wb-eye-light" d="M30 29v4M34.5 29v4" /></g>
      <path className="wb-tint-line wb-spark" d="M23.5 17v-6M17.5 18.5l-3.5-4.5M29.5 18.5l3.5-4.5" />
    </>
  ),
  key: (
    <>
      <path className="wb-shackle" d="M14.5 22v-6a8.5 8.5 0 0 1 17 0v6" />
      <rect className="wb-tint" x="8" y="21" width="30" height="22" rx="6.5" />
      <g className="wb-turn"><circle className="wb-keyhole" cx="23" cy="30" r="3" /><path className="wb-white" d="M23 31v5" /></g>
    </>
  ),
};

/** Plays scenes one after another on `hop`, the element that jumps. Null: nothing to act out. */
export function useScenes(scene: WorkScene | null, hop: RefObject<HTMLElement | null>, jump = 8): { shown: WorkScene | null; leaving: WorkScene | null } {
  // A flight is always seen to its end, even when the next step has already begun
  const [shown, setShown] = useState(scene);
  const flownAt = useRef(0);
  const [leaving, setLeaving] = useState<WorkScene | null>(null);
  useEffect(() => {
    const left = flies(shown) && scene !== shown ? flownAt.current + FLIGHT_MS - Date.now() : 0;
    const id = window.setTimeout(() => {
      if (flies(scene) && scene !== shown) flownAt.current = Date.now();
      if (scene === shown) return;
      setLeaving(shown);
      setShown(scene);
    }, Math.max(0, left));
    return () => window.clearTimeout(id);
  }, [scene, shown]);
  // Something new to do: crouch, hop, land soft. Sending gets the big jump.
  const first = useRef(true);
  useEffect(() => {
    const id = window.setTimeout(() => setLeaving(null), OUT_MS);
    if (first.current) first.current = false;
    else if (shown && !prefersReducedMotion()) {
      const up = flies(shown) ? jump * 2 : jump;
      hop.current?.animate(
        [
          { transform: 'none', easing: 'ease-out' },
          { transform: 'scale(1.13, 0.84)', offset: 0.16, easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)' },
          { transform: `translateY(${-up}px) scale(0.93, 1.09)`, offset: 0.42, easing: 'cubic-bezier(0.6, 0, 0.8, 0.5)' },
          { transform: 'scale(1.12, 0.86)', offset: 0.66, easing: 'ease-out' },
          { transform: `translateY(${-up / 5}px) scale(0.97, 1.04)`, offset: 0.82, easing: 'ease-in-out' },
          { transform: 'none' },
        ],
        { duration: flies(shown) ? 820 : 660 },
      );
    }
    return () => window.clearTimeout(id);
  }, [shown, hop, jump]);
  return { shown, leaving };
}

/** Where the mascot looks while it works: down at the thing, or up after what it sent. */
export function eyesOn(shown: WorkScene | null, side: 'left' | 'right' = 'right'): { x: number; y: number } | undefined {
  if (!shown || shown === 'think') return undefined;
  return { x: side === 'left' ? -2.4 : 2.4, y: flies(shown) ? -1.6 : 1.3 };
}
export const isProud = (shown: WorkScene | null) => flies(shown);

const tintOf = (look: MascotLook | undefined, seed: string) => look?.color ?? SHAPES_BY_ID[look?.shape ?? characterOf(seed)].color;

/** The thing it works on, in the bot's colour. On its `left` a plane flies off to the left. */
export function WorkProp({ shown, leaving, look, seed, size = 46, side = 'right' }: { shown: WorkScene | null; leaving: WorkScene | null; look?: MascotLook; seed: string; size?: number; side?: 'left' | 'right' }) {
  const tint = tintOf(look, seed);
  const out = leaving && leaving !== shown ? leaving : null;
  const box = { width: size, height: size, viewBox: '0 0 46 46', fill: 'none' };
  return (
    <span className="wb-stage" aria-hidden data-scene={shown ?? undefined} data-side={side} style={{ width: size, height: size, '--wb-tint': tint, '--wb-tint-soft': shade(tint, 0.45) } as CSSProperties}>
      {out && <svg key={`${out}-out`} className="wb-prop wb-out" {...box}>{PROPS[out]}</svg>}
      {shown && (
        <svg key={shown} className="wb-prop" {...box}>
          {!NO_SHADOW.has(shown) && <ellipse className="wb-ground" cx="23" cy="45" rx="15" ry="1.8" />}
          <g className="wb-float">{PROPS[shown]}</g>
        </svg>
      )}
    </span>
  );
}

interface Props {
  scene: WorkScene;
  mood: CloudMascotMood;
  look?: MascotLook;
  accent?: string;
  seed: string;
}

/** The bot's own mascot, small, with what it is working on in front of it. */
export function WorkBuddy({ scene, mood, look, accent, seed }: Props) {
  const hop = useRef<HTMLSpanElement>(null);
  const { shown, leaving } = useScenes(scene, hop);
  return (
    <span className="wb" data-scene={shown ?? undefined}>
      <span className="wb-body">
        <span ref={hop} className="wb-hop">
          <CloudMascotAvatar size={56} mood={isProud(shown) ? 'success' : mood} look={look} accent={accent} seed={seed} eyeOffset={eyesOn(shown)} bare />
        </span>
      </span>
      <WorkProp shown={shown} leaving={leaving} look={look} seed={seed} />
    </span>
  );
}
