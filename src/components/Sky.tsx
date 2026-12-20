import React, { useEffect, useRef } from 'react';
import { SHAPES_BY_ID, outline, type MascotShapeId } from '../mascot/shapes';
import { prefersReducedMotion } from '../lib/motion';

/** x (% of the window), width (px), seconds to cross it, starting point (0–1), blur, strength. Far ones first. */
const CLOUDS: [MascotShapeId, number, number, number, number, number, number][] = [
  ['fog', 22, 150, 34, 0.1, 5, 0.55], ['cumulus', 74, 130, 38, 0.45, 5, 0.5], ['breeze', 48, 110, 42, 0.8, 6, 0.4],
  ['cumulus', 8, 300, 22, 0.6, 3, 0.8], ['fog', 88, 340, 20, 0.2, 3, 0.8], ['dusk', 66, 220, 26, 0.95, 4, 0.55],
  ['fog', -4, 620, 13, 0.35, 10, 0.85], ['cumulus', 100, 680, 12, 0.8, 12, 0.8],
];
const PATHS = Object.fromEntries([...new Set(CLOUDS.map((c) => c[0]))].map((id) => [id, outline(SHAPES_BY_ID[id])]));

/**
 * The sky your bot falls through in the welcome. Clouds rush up past it, a lot faster for a moment each
 * time `step` changes, and the light gets softer the lower you are (`depth` 0 to 1).
 */
export const Sky: React.FC<{ step: string; depth: number }> = ({ step, depth }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (prefersReducedMotion() || !ref.current) return;
    const falls = [...ref.current.querySelectorAll('.nimbus-sky-cloud')].flatMap((el) => el.getAnimations());
    const from = performance.now();
    let frame = 0;
    const rush = () => {
      const t = Math.min(1, (performance.now() - from) / 1100);
      // Quickly up to speed, slowly back to drifting
      const speed = 1 + 15 * Math.sin(Math.PI * Math.sqrt(t)) ** 2 * (1 - t * 0.4);
      for (const fall of falls) fall.updatePlaybackRate(speed);
      if (t < 1) frame = requestAnimationFrame(rush);
      else for (const fall of falls) fall.updatePlaybackRate(1);
    };
    frame = requestAnimationFrame(rush);
    return () => cancelAnimationFrame(frame);
  }, [step]);
  return (
    <div ref={ref} aria-hidden className="nimbus-sky">
      <div className="nimbus-sky-low" style={{ opacity: depth }} />
      {CLOUDS.map(([shape, x, width, seconds, at, blur, strength], i) => (
        <div key={i} className="nimbus-sky-cloud" style={{ left: `${x}%`, width, marginLeft: -width / 2, animationDuration: `${seconds}s`, animationDelay: `${-seconds * at}s`, filter: `blur(${blur}px)`, '--at': `${100 - at * 130}vh`, opacity: strength } as React.CSSProperties}>
          <svg viewBox="8 20 104 80" className="block w-full"><path d={PATHS[shape]} fill="currentColor" /></svg>
        </div>
      ))}
    </div>
  );
};
