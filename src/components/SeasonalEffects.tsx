import React, { useEffect, useRef, useState } from 'react';

export type Season = 'winter' | 'spring' | 'summer' | 'autumn';

const VALID_SEASONS = new Set<Season>(['winter', 'spring', 'summer', 'autumn']);

export function getCurrentSeason(date: Date = new Date()): Season {
  try {
    const override = localStorage.getItem('nimbus.season')?.trim().toLowerCase() as Season | undefined;
    if (override && VALID_SEASONS.has(override)) return override;
  } catch {
    // ignore storage errors
  }
  const month = date.getMonth(); // 0 = Jan .. 11 = Dec
  if (month === 11 || month === 0 || month === 1) return 'winter';
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  return 'autumn';
}

function useSeason(): Season {
  const [season, setSeason] = useState<Season>(() => getCurrentSeason());
  useEffect(() => {
    const sync = () => setSeason(getCurrentSeason());
    window.addEventListener('storage', sync);
    window.addEventListener('nimbus-season-change', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('nimbus-season-change', sync);
    };
  }, []);
  return season;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

function detectDarkTheme(): boolean {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement;
  const attr = root.dataset.theme;
  if (attr === 'dark') return true;
  if (attr === 'light') return false;
  if (root.classList.contains('dark')) return true;
  return Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
}

function useIsDarkTheme(): boolean {
  const [isDark, setIsDark] = useState<boolean>(() => detectDarkTheme());
  useEffect(() => {
    const update = () => setIsDark(detectDarkTheme());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener('change', update);
    return () => {
      observer.disconnect();
      mq?.removeEventListener('change', update);
    };
  }, []);
  return isDark;
}

interface Particle {
  x: number;
  y: number;
  size: number;
  speedY: number;
  driftAmp: number;
  driftFreq: number;
  phase: number;
  opacity: number;
  rot: number;
  rotSpeed: number;
  colorIdx: number;
}

const AUTUMN_COLORS_DARK = ['rgba(232, 138, 72, ', 'rgba(205, 108, 56, ', 'rgba(186, 122, 62, '];
const AUTUMN_COLORS_LIGHT = ['rgba(208, 108, 42, ', 'rgba(182, 84, 34, ', 'rgba(158, 96, 40, '];

function createNonWinterParticles(season: Exclude<Season, 'winter'>, width: number, height: number): Particle[] {
  const count = 10;
  const list: Particle[] = [];
  for (let i = 0; i < count; i += 1) {
    if (season === 'spring') {
      list.push({
        x: Math.random() * width,
        y: Math.random() * height,
        size: 3.5 + Math.random() * 2.5,
        speedY: 16 + Math.random() * 16,
        driftAmp: 22 + Math.random() * 24,
        driftFreq: 0.5 + Math.random() * 0.5,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.45 + Math.random() * 0.35,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 1.1,
        colorIdx: 0,
      });
    } else if (season === 'summer') {
      list.push({
        x: Math.random() * width,
        y: Math.random() * height,
        size: 1.6 + Math.random() * 1.6,
        speedY: (Math.random() - 0.5) * 10,
        driftAmp: 18 + Math.random() * 22,
        driftFreq: 0.35 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.25 + Math.random() * 0.45,
        rot: 0,
        rotSpeed: 0.7 + Math.random() * 0.8,
        colorIdx: 0,
      });
    } else {
      list.push({
        x: Math.random() * width,
        y: Math.random() * height,
        size: 4.5 + Math.random() * 3,
        speedY: 18 + Math.random() * 18,
        driftAmp: 24 + Math.random() * 26,
        driftFreq: 0.45 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.5 + Math.random() * 0.35,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 1.3,
        colorIdx: i % 3,
      });
    }
  }
  return list;
}

/**
 * Full-pane backdrop for spring petals, summer dark fireflies, and autumn leaves.
 * Winter snow is NOT rendered full-pane (Section 60A: snow falls only in the strip above the composer).
 */
export const SeasonalBackdrop: React.FC<{
  enabled: boolean;
  paused?: boolean;
}> = ({ enabled, paused = false }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const season = useSeason();
  const isDark = useIsDarkTheme();
  const reducedMotion = usePrefersReducedMotion();

  const shouldRender =
    enabled && !reducedMotion && season !== 'winter' && !(season === 'summer' && !isDark);

  useEffect(() => {
    if (!shouldRender) return;
    const activeSeason = season as Exclude<Season, 'winter'>;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isWindows = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
    const maxDpr = isWindows ? 1 : 2;
    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    let particles: Particle[] = [];

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const nextW = parent.clientWidth;
      const nextH = parent.clientHeight;
      const nextDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      if (nextW === width && nextH === height && nextDpr === dpr) return;
      width = Math.max(1, nextW);
      height = Math.max(1, nextH);
      dpr = nextDpr;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (particles.length === 0) {
        particles = createNonWinterParticles(activeSeason, width, height);
      } else {
        for (const p of particles) {
          if (p.x > width) p.x = Math.random() * width;
          if (p.y > height) p.y = Math.random() * height;
        }
      }
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);
    window.addEventListener('resize', resize);

    let rafId: number | null = null;
    let lastDraw = 0;
    let elapsed = 0;
    const FRAME_MS = 1000 / 30;

    let windowBlurred = !document.hasFocus();

    const drawFrame = (now: number) => {
      rafId = null;
      if (document.hidden || paused || windowBlurred) return;
      const deltaMs = lastDraw ? Math.min(now - lastDraw, 100) : FRAME_MS;
      if (lastDraw && now - lastDraw < FRAME_MS - 1) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }
      lastDraw = now;
      const dt = deltaMs / 1000;
      elapsed += dt;

      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        if (season === 'summer') {
          p.y += p.speedY * dt;
          p.x += Math.sin(elapsed * p.driftFreq + p.phase) * p.driftAmp * dt;
          if (p.y < -12) p.y = height + 12;
          if (p.y > height + 12) p.y = -12;
          if (p.x < -12) p.x = width + 12;
          if (p.x > width + 12) p.x = -12;
          const pulse = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(elapsed * p.rotSpeed + p.phase));
          const alpha = p.opacity * pulse;
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 3.2);
          grad.addColorStop(0, `rgba(255, 236, 153, ${alpha.toFixed(3)})`);
          grad.addColorStop(1, 'rgba(255, 236, 153, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 3.2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          p.y += p.speedY * dt;
          const drawX = p.x + Math.sin(elapsed * p.driftFreq + p.phase) * p.driftAmp;
          p.rot += p.rotSpeed * dt;
          if (p.y > height + 14) {
            p.y = -10;
            p.x = Math.random() * width;
          }
          ctx.save();
          ctx.translate(drawX, p.y);
          ctx.rotate(p.rot);
          if (season === 'spring') {
            ctx.fillStyle = isDark
              ? `rgba(248, 180, 204, ${(p.opacity * 0.78).toFixed(3)})`
              : `rgba(232, 134, 168, ${(p.opacity * 0.72).toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
          } else {
            const palette = isDark ? AUTUMN_COLORS_DARK : AUTUMN_COLORS_LIGHT;
            ctx.fillStyle = `${palette[p.colorIdx]}${(p.opacity * 0.8).toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(0, 0, p.size, p.size * 0.52, 0.25, 0, Math.PI * 2);
          }
          ctx.fill();
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    const start = () => {
      if (rafId !== null || document.hidden || paused || windowBlurred) return;
      lastDraw = 0;
      rafId = requestAnimationFrame(drawFrame);
    };

    const stop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const onVisibility = () => {
      if (document.hidden || windowBlurred) stop();
      else start();
    };
    const onBlur = () => {
      windowBlurred = true;
      stop();
    };
    const onFocus = () => {
      windowBlurred = false;
      start();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    if (!paused && !document.hidden && !windowBlurred) start();

    return () => {
      stop();
      ro?.disconnect();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [shouldRender, season, isDark, paused]);

  if (!shouldRender) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-seasonal-canvas={season}
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    />
  );
};

interface StripFlake {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  driftAmp: number;
  driftFreq: number;
  phase: number;
  opacity: number;
  bright: boolean;
}

function createStripFlakes(width: number, height: number): StripFlake[] {
  const count = 30; // Section 60A: 25–35 flakes in the 140px strip above the composer
  const flakes: StripFlake[] = [];
  for (let i = 0; i < count; i += 1) {
    const bright = i % 6 === 0; // a few slightly bigger and brighter
    flakes.push({
      x: 8 + Math.random() * Math.max(10, width - 16),
      y: Math.random() * height,
      radius: bright ? 1.8 + Math.random() * 0.7 : 0.9 + Math.random() * 1.1, // 1–2.5px
      speedY: bright ? 18 + Math.random() * 10 : 12 + Math.random() * 12,
      driftAmp: 2.5 + Math.random() * 4.5, // slow, straight-ish fall with tiny drift
      driftFreq: 0.5 + Math.random() * 0.6,
      phase: Math.random() * Math.PI * 2,
      opacity: bright ? 0.78 + Math.random() * 0.14 : 0.5 + Math.random() * 0.34, // 50–90%
      bright,
    });
  }
  return flakes;
}

const STRIP_HEIGHT = 140;

/**
 * Localised winter snow strip right above the composer (140px tall, composer width).
 * Flakes fade in at the top and land cleanly on the snow pile.
 */
const ComposerSnowStrip: React.FC<{
  active: boolean;
  paused: boolean;
  isDark: boolean;
}> = ({ active, paused, isDark }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    const height = STRIP_HEIGHT;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let flakes: StripFlake[] = [];

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const nextW = Math.max(1, parent.clientWidth);
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (nextW === width && nextDpr === dpr) return;
      width = nextW;
      dpr = nextDpr;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (flakes.length === 0) {
        flakes = createStripFlakes(width, height);
      } else {
        for (const f of flakes) {
          if (f.x > width - 8) f.x = 8 + Math.random() * Math.max(10, width - 16);
        }
      }
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);
    window.addEventListener('resize', resize);

    let dprMedia: MediaQueryList | null = null;
    const onDprChange = () => {
      resize();
      bindDprWatch();
    };
    const bindDprWatch = () => {
      dprMedia?.removeEventListener('change', onDprChange);
      if (typeof window.matchMedia === 'function') {
        dprMedia = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
        dprMedia.addEventListener('change', onDprChange);
      }
    };
    bindDprWatch();

    let rafId: number | null = null;
    let lastDraw = 0;
    let elapsed = 0;
    const FRAME_MS = 1000 / 30;

    const draw = (now: number) => {
      rafId = null;
      if (document.hidden || paused) return;
      const deltaMs = lastDraw ? Math.min(now - lastDraw, 100) : FRAME_MS;
      if (lastDraw && now - lastDraw < FRAME_MS - 1) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      lastDraw = now;
      const dt = deltaMs / 1000;
      elapsed += dt;

      ctx.clearRect(0, 0, width, height);

      for (const f of flakes) {
        f.y += f.speedY * dt;
        const drawX = f.x + Math.sin(elapsed * f.driftFreq + f.phase) * f.driftAmp;
        if (f.y >= height - 2) {
          f.y = 0;
          f.x = 8 + Math.random() * Math.max(10, width - 16);
        }
        // Smooth fade-in across the top 34px, gentle settle on bottom 10px
        const topFade = Math.min(1, f.y / 34);
        const landFade = f.y > height - 10 ? Math.max(0.15, (height - f.y) / 10) : 1;
        const alpha = f.opacity * topFade * landFade;

        ctx.fillStyle = isDark
          ? `rgba(255, 255, 255, ${alpha.toFixed(3)})`
          : `rgba(120, 140, 170, ${(alpha * 0.65).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(drawX, f.y, f.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    };

    const start = () => {
      if (rafId !== null || document.hidden || paused) return;
      lastDraw = 0;
      rafId = requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        start();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    if (!paused && !document.hidden) start();

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', resize);
      dprMedia?.removeEventListener('change', onDprChange);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, paused, isDark]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-seasonal-canvas="winter"
      style={{ height: `${STRIP_HEIGHT}px` }}
      className="pointer-events-none absolute bottom-full left-0 right-0 z-10 w-full"
    />
  );
};

const SHAKE_FLAKES = [
  { left: '7%', delay: '0ms', dx: '-7px', size: 4 },
  { left: '17%', delay: '30ms', dx: '5px', size: 5 },
  { left: '28%', delay: '15ms', dx: '-5px', size: 4 },
  { left: '39%', delay: '45ms', dx: '6px', size: 6 },
  { left: '51%', delay: '10ms', dx: '-4px', size: 5 },
  { left: '63%', delay: '35ms', dx: '7px', size: 4 },
  { left: '74%', delay: '20ms', dx: '-6px', size: 5 },
  { left: '85%', delay: '40ms', dx: '5px', size: 4 },
  { left: '93%', delay: '12ms', dx: '-4px', size: 5 },
];

// Crusty, jagged, windswept snow drift (viewBox 0 0 660 36, baseline y=21):
// Asymmetric height along the length — thin ~4px crusty stretches alternating with
// broader 10–13px snow clumps, broken icy points along the top edge, and rounded corner overhangs.
const LUMPY_DRIFT_PATH = [
  'M 3 29',
  'C 1 23, 3 16, 10 13',
  // Left corner bank (medium-tall ~10-11px, jagged)
  'L 15 11 L 19 13 L 24 9 L 30 11 L 34 8 L 40 11 L 45 9 L 51 12 L 58 11 L 64 14',
  // Left-mid thin crusty stretch (~4-5px)
  'L 72 16 L 80 15 L 88 17 L 97 16 L 105 17 L 114 15 L 122 17 L 132 16 L 140 14',
  // Center-left broad tall drift (~11-13px) with broken crystalline ridge
  'L 147 11 L 153 12 L 159 8 L 165 10 L 171 6 L 178 9 L 184 7 L 190 10 L 197 6',
  'L 204 9 L 210 7 L 217 11 L 224 9 L 231 12 L 239 10 L 247 13 L 256 15',
  // Center thin icy crust (~4-5px) with one small stray jagged lump around x=316
  'L 266 17 L 276 16 L 286 17 L 296 16 L 304 14 L 310 15 L 316 12 L 322 14 L 328 13 L 336 16',
  'L 346 17 L 356 16 L 366 14',
  // Right-mid irregular bank (~8-11px)
  'L 374 11 L 381 13 L 388 9 L 395 11 L 402 8 L 409 11 L 416 9 L 423 12 L 431 10 L 439 13 L 448 11 L 456 14 L 465 13 L 474 16',
  // Short low dip (~4-5px) before far-right corner bank
  'L 485 17 L 496 16 L 508 17 L 518 15 L 528 13',
  // Far-right windswept corner bank (~11-13px) spilling over the corner
  'L 536 10 L 543 12 L 550 7 L 557 10 L 564 6 L 571 9 L 578 7 L 586 10 L 593 7 L 601 10 L 609 8 L 617 11 L 626 10 L 635 12 L 645 13',
  'C 654 16, 658 23, 654 30',
  'C 650 32, 646 28, 643 24',
  'C 639 21, 632 20, 620 20',
  'L 586 21 L 542 20 L 498 21 L 450 20 L 404 21 L 356 20 L 308 21 L 260 20 L 212 21 L 164 20 L 116 21 L 68 20 L 40 21',
  'C 27 21, 21 22, 17 24',
  'C 12 27, 9 31, 6 30',
  'C 4 30, 3 29, 3 29 Z',
].join(' ');

const LUMPY_SHADOW_PATH =
  'M 9 28 C 14 23, 24 21, 38 21 L 622 21 C 636 21, 646 23, 651 28 C 644 25, 634 25, 620 25 L 40 25 C 26 25, 16 25, 9 28 Z';

// Subtle internal crust/drift shadow bands clipped inside the taller banks for non-flat depth
const SNOW_CRUST_SHADING_PATHS = [
  'M 14 17 L 26 14 L 38 15 L 52 16 L 62 19 L 16 19 Z',
  'M 148 16 L 164 12 L 182 13 L 200 11 L 218 14 L 242 16 L 252 19 L 146 19 Z',
  'M 374 16 L 392 13 L 412 14 L 434 15 L 456 17 L 464 19 L 372 19 Z',
  'M 534 16 L 554 12 L 574 13 L 596 12 L 618 14 L 642 16 L 646 20 L 530 19 Z',
];

// Irregular polygonal snow crumbs & tiny icy specks sitting loosely above the crusty ridge
const LOOSE_CLUMPS: Array<{ points: string; opacity: number }> = [
  { points: '22,6.2 25.2,5.6 26.1,7.3 23.0,7.7', opacity: 0.88 },
  { points: '35.5,5.0 37.8,4.4 38.4,6.1 36.0,6.5', opacity: 0.78 },
  { points: '91.5,13.6 93.4,13.2 93.8,14.6 91.9,14.8', opacity: 0.68 },
  { points: '156.5,5.4 159.4,4.8 160.2,6.4 157.2,6.8', opacity: 0.85 },
  { points: '169.5,3.2 173.1,2.6 174.0,4.5 170.3,4.9', opacity: 0.92 },
  { points: '185.0,4.1 187.0,3.8 187.5,5.2 185.4,5.4', opacity: 0.76 },
  { points: '195.8,3.4 199.0,2.8 199.8,4.4 196.6,4.8', opacity: 0.88 },
  { points: '226.0,6.5 228.0,6.0 228.5,7.4 226.4,7.6', opacity: 0.72 },
  { points: '314.5,9.4 317.2,8.8 317.8,10.3 315.1,10.6', opacity: 0.78 },
  { points: '399.5,5.2 403.0,4.6 403.8,6.3 400.4,6.7', opacity: 0.86 },
  { points: '417.0,6.2 419.1,5.7 419.6,7.1 417.4,7.4', opacity: 0.74 },
  { points: '548.5,4.2 551.8,3.6 552.6,5.3 549.2,5.6', opacity: 0.88 },
  { points: '562.5,3.0 566.2,2.5 567.0,4.3 563.2,4.7', opacity: 0.92 },
  { points: '592.0,4.0 594.8,3.5 595.4,5.0 592.6,5.3', opacity: 0.84 },
  { points: '611.5,5.4 613.5,5.0 614.0,6.3 611.9,6.6', opacity: 0.74 },
];

/**
 * Irregular crystalline frost overlay (random fractalNoise speckle + faint feathery streaks)
 * fading inward from the top-right corner and right edge — never a regular dot grid.
 */
const ComposerFrostOverlay: React.FC<{ isDark: boolean }> = ({ isDark }) => {
  const strokeColor = isDark ? 'rgba(220, 236, 255, 0.22)' : 'rgba(118, 148, 186, 0.24)';
  const softStroke = isDark ? 'rgba(205, 226, 252, 0.14)' : 'rgba(118, 148, 186, 0.16)';
  return (
    <svg
      aria-hidden
      data-snow-frost="true"
      viewBox="0 0 640 110"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 z-[1] h-full w-full overflow-hidden rounded-[22px]"
    >
      <defs>
        <filter id="nimbus-frost-grain" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.72" numOctaves="3" seed="17" result="noise" />
          <feColorMatrix
            type="matrix"
            values={
              isDark
                ? '0 0 0 0 0.86  0 0 0 0 0.93  0 0 0 0 1  0 0 0 0.26 -0.09'
                : '0 0 0 0 0.48  0 0 0 0 0.60  0 0 0 0 0.76  0 0 0 0.24 -0.08'
            }
          />
        </filter>
        <radialGradient id="nimbus-frost-mask-grad" cx="98%" cy="14%" r="36%" fx="100%" fy="8%">
          <stop offset="0%" stopColor="white" stopOpacity="0.95" />
          <stop offset="48%" stopColor="white" stopOpacity="0.45" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="nimbus-frost-edge-grad" x1="100%" y1="0%" x2="72%" y2="0%">
          <stop offset="0%" stopColor="white" stopOpacity="0.65" />
          <stop offset="55%" stopColor="white" stopOpacity="0.18" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <mask id="nimbus-frost-mask">
          <rect width="640" height="110" fill="url(#nimbus-frost-mask-grad)" />
          <rect width="640" height="110" fill="url(#nimbus-frost-edge-grad)" />
        </mask>
        <radialGradient id="nimbus-frost-sheen" cx="98%" cy="10%" r="32%">
          <stop offset="0%" stopColor={isDark ? 'rgba(214, 232, 255, 0.16)' : 'rgba(148, 178, 214, 0.14)'} />
          <stop offset="65%" stopColor={isDark ? 'rgba(195, 220, 250, 0.05)' : 'rgba(148, 178, 214, 0.04)'} />
          <stop offset="100%" stopColor="transparent" />
        </radialGradient>
      </defs>

      {/* Subtle icy sheen + random fractal crystal speckle masked to top-right & right edge */}
      <rect width="640" height="110" fill="url(#nimbus-frost-sheen)" />
      <rect width="640" height="110" filter="url(#nimbus-frost-grain)" mask="url(#nimbus-frost-mask)" />

      {/* Faint feathery frost ferns / crystalline streaks radiating inward from top-right & right border */}
      <g fill="none" strokeLinecap="round" mask="url(#nimbus-frost-mask)">
        <path d="M 638 8 C 622 14, 608 24, 592 31 M 618 17 L 609 12 M 612 22 L 602 26 M 626 13 L 624 5" stroke={strokeColor} strokeWidth="0.9" />
        <path d="M 639 22 C 626 28, 616 39, 603 48 M 625 30 L 615 28 M 617 38 L 612 46" stroke={softStroke} strokeWidth="0.8" />
        <path d="M 639 42 C 629 47, 622 56, 614 64 M 629 48 L 621 44 M 623 55 L 626 63" stroke={softStroke} strokeWidth="0.75" />
        <path d="M 639 68 C 631 73, 626 81, 619 88 M 631 74 L 623 73" stroke={softStroke} strokeWidth="0.7" />
        <path d="M 615 3 C 605 11, 594 15, 581 18 M 601 12 L 596 5" stroke={softStroke} strokeWidth="0.75" />
      </g>
    </svg>
  );
};

/**
 * Winter composer overlay (Section 60A pass 2):
 * - 140px falling snow strip directly above the composer
 * - Thick 8–12px solid lumpy snow mound with rounded corner overhangs & soft blue-grey shadow
 * - Irregular crystalline frost (fractalNoise speckle + feathery streaks) on top-right & right edge
 */
export const ComposerSnowCap: React.FC<{
  enabled: boolean;
  shakeKey?: number;
  paused?: boolean;
}> = ({ enabled, shakeKey = 0, paused = false }) => {
  const season = useSeason();
  const isDark = useIsDarkTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [growth, setGrowth] = useState<number>(() => (reducedMotion ? 1 : 0.55));
  const [shaking, setShaking] = useState(false);
  const prevShakeRef = useRef(shakeKey);

  // Build up slowly over ~60s after mount (or after a shake-off); static full mound under reduced motion.
  useEffect(() => {
    if (!enabled || season !== 'winter') return;
    if (reducedMotion) {
      setGrowth(1);
      return;
    }
    if (shaking) return;
    const BUILD_MS = 60_000;
    const startAt = Date.now();
    const startVal = growth;
    const id = window.setInterval(() => {
      const pct = Math.min(1, (Date.now() - startAt) / BUILD_MS);
      const next = startVal + (1 - startVal) * pct;
      setGrowth(next);
      if (pct >= 1) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, season, reducedMotion, shaking]);

  // Shake-off on send (~400ms), then rebuild slowly.
  useEffect(() => {
    if (shakeKey === prevShakeRef.current) return;
    prevShakeRef.current = shakeKey;
    if (!enabled || season !== 'winter' || reducedMotion) return;
    setShaking(true);
    const t = window.setTimeout(() => {
      setShaking(false);
      setGrowth(0.42);
    }, 420);
    return () => window.clearTimeout(t);
  }, [shakeKey, enabled, season, reducedMotion]);

  if (!enabled || season !== 'winter') return null;

  const scaleY = reducedMotion ? 1 : growth;

  return (
    <>
      {/* 1. Falling snow strip (140px above the composer, same width as composer) */}
      <ComposerSnowStrip active={!reducedMotion} paused={paused} isDark={isDark} />

      {/* 2. Irregular crystalline frost on top-right & right edge */}
      <ComposerFrostOverlay isDark={isDark} />

      {/* 3. Crusty jagged snow drift (4–13px asymmetric banks) with rounded corner overhangs, grain & blue-grey shadow */}
      <div
        aria-hidden
        data-snow-cap={shaking ? 'shaking' : 'resting'}
        className="pointer-events-none absolute -top-[16px] inset-x-[-6px] z-10 h-[34px] overflow-visible select-none"
      >
        <svg
          viewBox="0 0 660 36"
          preserveAspectRatio="none"
          style={{
            transformOrigin: '50% 62%',
            transform: `scaleY(${scaleY.toFixed(3)})`,
            transition: reducedMotion ? 'none' : 'transform 900ms ease-out',
            filter: isDark
              ? 'drop-shadow(0 3px 4px rgba(84, 118, 162, 0.44))'
              : 'drop-shadow(0 2.5px 3.5px rgba(96, 120, 152, 0.36))',
          }}
          className={`h-[34px] w-full ${shaking ? 'nimbus-snow-cap-shake' : ''}`}
        >
          <defs>
            <linearGradient id="nimbus-snow-mound-fill" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="58%" stopColor={isDark ? '#edf4fc' : '#f5faff'} />
              <stop offset="100%" stopColor={isDark ? '#cddcf0' : '#dae6f5'} />
            </linearGradient>
            <clipPath id="nimbus-snow-drift-clip">
              <path d={LUMPY_DRIFT_PATH} />
            </clipPath>
            <filter id="nimbus-snow-grain-tex" x="0%" y="0%" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves="3" seed="11" />
              <feColorMatrix
                type="matrix"
                values="0 0 0 0 0.50  0 0 0 0 0.62  0 0 0 0 0.78  0 0 0 0.42 -0.10"
              />
            </filter>
          </defs>
          {/* Soft blue-grey shadow directly under the drift where it meets the composer box */}
          <path
            d={LUMPY_SHADOW_PATH}
            fill={isDark ? 'rgba(104, 138, 184, 0.48)' : 'rgba(112, 136, 168, 0.38)'}
          />
          {/* Crusty jagged snow drift with subtle internal shading & grainy texture clipped inside */}
          <path
            d={LUMPY_DRIFT_PATH}
            fill="url(#nimbus-snow-mound-fill)"
            stroke={isDark ? 'rgba(215, 232, 252, 0.58)' : 'rgba(112, 136, 168, 0.80)'}
            strokeWidth={isDark ? '0.85' : '1.3'}
            strokeLinejoin="miter"
            strokeMiterlimit="3"
          />
          <g clipPath="url(#nimbus-snow-drift-clip)">
            {SNOW_CRUST_SHADING_PATHS.map((d, idx) => (
              <path
                key={idx}
                d={d}
                fill={isDark ? 'rgba(154, 182, 218, 0.28)' : 'rgba(148, 174, 206, 0.24)'}
              />
            ))}
            <rect width="660" height="36" filter="url(#nimbus-snow-grain-tex)" />
          </g>
          {/* Loose irregular snow crumbs & tiny icy specks sitting just above the crusty edge */}
          <g>
            {LOOSE_CLUMPS.map((c, idx) => (
              <polygon
                key={idx}
                points={c.points}
                fill={isDark ? `rgba(248, 252, 255, ${c.opacity})` : '#ffffff'}
                stroke={isDark ? 'none' : 'rgba(112, 136, 168, 0.72)'}
                strokeWidth={isDark ? 0 : 0.75}
                strokeLinejoin="miter"
              />
            ))}
          </g>
        </svg>

        {shaking && !reducedMotion && (
          <div className="pointer-events-none absolute inset-x-2 top-2 h-9 overflow-visible">
            {SHAKE_FLAKES.map((f, i) => (
              <span
                key={i}
                className="nimbus-snow-flake-drop absolute top-0 rounded-full"
                style={{
                  left: f.left,
                  width: `${f.size}px`,
                  height: `${f.size}px`,
                  animationDelay: f.delay,
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.92)' : 'rgba(120, 140, 170, 0.72)',
                  ['--flake-dx' as string]: f.dx,
                }}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
};
