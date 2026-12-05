import React, { useEffect, useId, useRef, useState } from 'react';
import type { MascotMood } from '../types';
import { luminance, shade, type MascotLook } from '../mascot/looks';
import { FACE_ORIGIN, SHAPES_BY_ID } from '../mascot/shapes';

export type CloudMascotMood = MascotMood | 'searching' | 'waiting';

interface Props {
  mood?: CloudMascotMood;
  size?: number;
  className?: string;
  /** Enables playful cursor eye-tracking and click squish/blush reaction. */
  interactive?: boolean;
  /** Optional accent tint (e.g. active bot color) for subtle aura and sparkles. */
  accent?: string;
  /** Optional click callback when interactive. */
  onPet?: () => void;
  /** Per-bot custom look (shape, colour, uploaded image). Omit for the default cloud. */
  look?: MascotLook;
  /** Tiny-avatar mode: drops aura, shadow, floating decorations, and drop-shadow filter. */
  bare?: boolean;
  /** Floating mood decorations (thought puffs, sparkles, "?" badge). Defaults to true. */
  decorations?: boolean;
  /** External hover state (floating cloud): instant eye lock, quick blink on enter, softer shadow. */
  hovered?: boolean;
  /** Optional glancing-eyes animation for the slim thinking indicator. Defaults to false. */
  glance?: boolean;
  /** Optional explicit eye offset (in SVG units), overriding default mood gaze. */
  eyeOffset?: { x: number; y: number };
  /** Disables internal float animation when an outer wrapper controls motion. Defaults to false. */
  staticBody?: boolean;
  /** Triggers one quick 120ms blink when transitioning to true (e.g. settling into streaming or hover). */
  blink?: boolean;
  /** Disables idle periodic blinking (used for older finished reply avatars). Defaults to false. */
  noBlink?: boolean;
  /** Enables gentle CSS idle loop when mood is idle (e.g. sidebar rail, top bar, Bots pane). */
  idleLoop?: boolean;
  /** Slightly livelier idle motion (e.g. active bot in sidebar rail). */
  lively?: boolean;
  /** Deterministic seed (e.g. botId) so multiple mascots don't animate in lockstep. */
  seed?: string;
}

function seedDelay(seed?: string): string | undefined {
  if (!seed) return undefined;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const sec = ((h >>> 0) % 4500) / 1000;
  return `-${sec.toFixed(2)}s`;
}

interface MoodPalette {
  auraFrom: string;
  auraTo: string;
  cheek: string;
  spark: string;
  rim: string;
}

// Antigravity brand colours via CSS tokens (defined in src/index.css).
const BRAND_RING = ['var(--accent)', 'var(--success)', 'var(--warning)', 'var(--danger)'];

const MOOD_PALETTES: Record<CloudMascotMood, MoodPalette> = {
  idle: { auraFrom: 'var(--mascot-idle-from)', auraTo: 'var(--mascot-idle-to)', cheek: 'var(--danger)', spark: 'var(--accent)', rim: 'var(--mascot-idle-rim)' },
  listening: { auraFrom: 'var(--mascot-listening-from)', auraTo: 'var(--mascot-listening-to)', cheek: 'var(--danger)', spark: 'var(--accent-light)', rim: 'var(--mascot-listening-rim)' },
  thinking: { auraFrom: 'var(--mascot-thinking-from)', auraTo: 'var(--mascot-thinking-to)', cheek: 'var(--danger)', spark: 'var(--accent)', rim: 'var(--mascot-thinking-rim)' },
  searching: { auraFrom: 'var(--mascot-thinking-from)', auraTo: 'var(--mascot-thinking-to)', cheek: 'var(--danger)', spark: 'var(--accent)', rim: 'var(--mascot-thinking-rim)' },
  orchestrating: { auraFrom: 'var(--mascot-orchestrating-from)', auraTo: 'var(--mascot-orchestrating-to)', cheek: 'var(--danger)', spark: 'var(--success)', rim: 'var(--mascot-orchestrating-rim)' },
  approval: { auraFrom: 'var(--mascot-approval-from)', auraTo: 'var(--mascot-approval-to)', cheek: 'var(--warning)', spark: 'var(--warning)', rim: 'var(--mascot-approval-rim)' },
  waiting: { auraFrom: 'var(--mascot-approval-from)', auraTo: 'var(--mascot-approval-to)', cheek: 'var(--warning)', spark: 'var(--warning)', rim: 'var(--mascot-approval-rim)' },
  speaking: { auraFrom: 'var(--mascot-speaking-from)', auraTo: 'var(--mascot-speaking-to)', cheek: 'var(--danger)', spark: 'var(--success)', rim: 'var(--mascot-speaking-rim)' },
  success: { auraFrom: 'var(--mascot-success-from)', auraTo: 'var(--mascot-success-to)', cheek: 'var(--danger)', spark: 'var(--success)', rim: 'var(--mascot-success-rim)' },
  error: { auraFrom: 'var(--mascot-error-from)', auraTo: 'var(--mascot-error-to)', cheek: 'var(--danger)', spark: 'var(--danger)', rim: 'var(--mascot-error-rim)' },
};

/**
 * Plush, ultra-cute Nimbus Cloud Mascot with:
 * - Soft sculpted 3D marshmallow volume, top highlight sheen, and breathing shadow
 * - Big glossy kawaii eyes with dual specular catchlights & smooth cursor tracking
 * - Distinct expressive moods (idle, listening, thinking with floating thought puffs,
 *   orchestrating with twinkling star eyes, approval, speaking, success, gentle error)
 * - Tiny reactive cloud paws + playful squish & heart-blush when petted/clicked
 */
export const CloudMascotAvatar: React.FC<Props> = ({
  mood = 'idle',
  size = 82,
  className = '',
  interactive = false,
  accent,
  onPet,
  look,
  bare = false,
  decorations = true,
  hovered = false,
  glance = false,
  eyeOffset,
  staticBody = false,
  blink = false,
  noBlink = false,
  idleLoop = false,
  lively = false,
  seed,
}) => {
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const [gaze, setGaze] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [squishKey, setSquishKey] = useState(0);
  const [petted, setPetted] = useState(false);
  const [quickBlink, setQuickBlink] = useState(false);
  const petTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (petTimerRef.current !== null) window.clearTimeout(petTimerRef.current);
  }, []);

  useEffect(() => {
    if (!hovered && !blink) {
      setQuickBlink(false);
      return;
    }
    setQuickBlink(true);
    const t = window.setTimeout(() => setQuickBlink(false), 120);
    return () => window.clearTimeout(t);
  }, [hovered, blink]);

  const basePalette = MOOD_PALETTES[mood] || MOOD_PALETTES.idle;
  const sparkColor = accent && (mood === 'idle' || mood === 'listening') ? accent : basePalette.spark;
  const compact = bare || size <= 44;

  // Custom look: shape + colour. With no look (or classic without colour) everything below is unchanged.
  const shape = SHAPES_BY_ID[look?.shape ?? 'classic'] || SHAPES_BY_ID.classic;
  const isClassic = shape.id === 'classic';
  const bodyColor = look?.color;
  const hasImage = Boolean(look?.imageDataUrl);
  const lum = bodyColor ? luminance(bodyColor) : 1;
  const darkBody = Boolean(bodyColor) && lum < 0.16;
  // Light bodies (yellow, white) get a darker outline so they stay visible on light backgrounds.
  // Very dark bodies (black, brown) get a lighter outline so they stay visible on dark backgrounds.
  const bodyStroke = bodyColor
    ? shade(bodyColor, lum > 0.55 ? -0.48 : lum < 0.06 ? 0.32 : -0.3)
    : basePalette.rim;
  const bodyStops = bodyColor
    ? [shade(bodyColor, 0.42), shade(bodyColor, 0.14), bodyColor, shade(bodyColor, -0.1)]
    : ['var(--mascot-body-0)', 'var(--mascot-body-1)', 'var(--mascot-body-2)', 'var(--mascot-body-3)'];
  const faceTransform =
    shape.face.scale === 1 && shape.face.x === FACE_ORIGIN.x && shape.face.y === FACE_ORIGIN.y
      ? undefined
      : `translate(${shape.face.x} ${shape.face.y}) scale(${shape.face.scale}) translate(${-FACE_ORIGIN.x} ${-FACE_ORIGIN.y})`;
  // Dark bodies flip the face to light ink so the eyes and mouth stay visible.
  const faceVars = darkBody
    ? ({ '--m-ink': '#f4f3f1', '--m-iris-1': '#e6e5e3', '--m-iris-2': '#cfcfcc', '--m-glint': '#1e1d1d' } as React.CSSProperties)
    : undefined;

  const effectiveMood: CloudMascotMood = petted ? 'success' : mood;
  const isThinking = effectiveMood === 'thinking';
  const isSearching = effectiveMood === 'searching';
  const isOrchestrating = effectiveMood === 'orchestrating';
  const isBusy = isThinking || isSearching || isOrchestrating;
  const isAlert = effectiveMood === 'approval' || effectiveMood === 'waiting' || effectiveMood === 'error';
  const isHappy = effectiveMood === 'success' || effectiveMood === 'speaking';
  const shouldGlance = (glance || isSearching || isThinking) && !eyeOffset;
  const delay = seedDelay(seed);
  const idleClass = idleLoop && effectiveMood === 'idle'
    ? lively
      ? 'nimbus-mascot-idle nimbus-mascot-idle--lively'
      : 'nimbus-mascot-idle'
    : '';
  const svgStyle: React.CSSProperties | undefined =
    faceVars || delay
      ? ({ ...faceVars, ...(delay ? { '--mascot-delay': delay } : {}) } as React.CSSProperties)
      : undefined;

  // Compute eye offset: explicit eyeOffset > glance/scanning (CSS driven) > listening > cursor gaze
  const eyeX = eyeOffset ? eyeOffset.x : shouldGlance ? 0 : interactive ? gaze.x : 0;
  const eyeY = eyeOffset ? eyeOffset.y : shouldGlance ? 0 : effectiveMood === 'listening' ? -1.1 : interactive ? gaze.y : 0;

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    // Skip eye-tracking re-renders while a mouse button is held down (dragging) so drag stays 120fps smooth.
    if (!interactive || e.buttons !== 0 || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = (e.clientX - cx) / (rect.width / 2);
    const dy = (e.clientY - cy) / (rect.height / 2);
    const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));
    setGaze({ x: clamp(dx * 2.6, 2.6), y: clamp(dy * 2.1, 2.1) });
  };

  const handlePointerLeave = () => {
    if (interactive) setGaze({ x: 0, y: 0 });
  };

  const handleClick = () => {
    if (!interactive) return;
    setSquishKey((k) => k + 1);
    setPetted(true);
    onPet?.();
    if (petTimerRef.current !== null) window.clearTimeout(petTimerRef.current);
    petTimerRef.current = window.setTimeout(() => {
      setPetted(false);
      petTimerRef.current = null;
    }, 1100);
  };

  return (
    <svg
      ref={svgRef}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
      className={`select-none overflow-visible ${interactive ? 'cursor-pointer' : ''} ${idleClass} ${className}`}
      style={svgStyle}
      aria-label={`Nimbus cloud mascot (${effectiveMood})`}
    >
      <defs>
        {/* Soft plush cloud body gradient */}
        <radialGradient id={`body-${uid}`} cx="44%" cy="32%" r="68%" fx="40%" fy="26%">
          <stop offset="0%" stopColor={bodyStops[0]} />
          <stop offset="58%" stopColor={bodyStops[1]} />
          <stop offset="88%" stopColor={bodyStops[2]} />
          <stop offset="100%" stopColor={bodyStops[3]} />
        </radialGradient>

        {/* Warm ambient halo behind cloud */}
        <radialGradient id={`aura-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={basePalette.auraFrom} stopOpacity="0.95" />
          <stop offset="55%" stopColor={basePalette.auraTo} stopOpacity="0.45" />
          <stop offset="100%" stopColor={basePalette.auraTo} stopOpacity="0" />
        </radialGradient>

        {/* Brand-colour ring shown while thinking / orchestrating */}
        <linearGradient id={`ring-${uid}`} x1="0" y1="0" x2="1" y2="1">
          {BRAND_RING.map((c, i) => (
            <stop key={c} offset={`${(i / (BRAND_RING.length - 1)) * 100}%`} stopColor={c} />
          ))}
        </linearGradient>
        <filter id={`ringblur-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>

        {/* Soft glossy cheek blush gradient */}
        <radialGradient id={`cheek-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={basePalette.cheek} stopOpacity="0.62" />
          <stop offset="70%" stopColor={basePalette.cheek} stopOpacity="0.28" />
          <stop offset="100%" stopColor={basePalette.cheek} stopOpacity="0" />
        </radialGradient>

        {/* Subtle lower iris gleam */}
        <linearGradient id={`iris-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--m-ink, var(--mascot-ink))" />
          <stop offset="72%" stopColor="var(--m-iris-1, var(--mascot-iris-1))" />
          <stop offset="100%" stopColor="var(--m-iris-2, var(--mascot-iris-2))" />
        </linearGradient>

        {/* Uploaded avatar is clipped to a circle */}
        <clipPath id={`clip-${uid}`}>
          <circle cx="60" cy="63" r="34" />
        </clipPath>

        {/* Soft plush drop shadow */}
        <filter id={`shadow-${uid}`} x="-26%" y="-24%" width="152%" height="156%">
          <feDropShadow dx="0" dy="6" stdDeviation="5.5" floodColor="var(--mascot-iris-1)" floodOpacity="0.13" />
        </filter>
      </defs>

      {/* Soft ambient mood aura */}
      {!compact && (
        <circle
          cx="60"
          cy="64"
          r={isBusy || isAlert || petted ? 49 : 43}
          fill={`url(#aura-${uid})`}
          className={isBusy || isAlert ? 'animate-nimbus-aura' : ''}
          opacity={isBusy || isAlert || petted ? 0.92 : 0.55}
        />
      )}

      {/* Slowly rotating multicolour brand aura while busy (strength follows the theme, see index.css) */}
      {!compact && isBusy && (
        <g className="nimbus-brand-ring" style={{ transformOrigin: '60px 64px', transformBox: 'view-box' }}>
          <circle cx="60" cy="64" r="46" stroke={`url(#ring-${uid})`} strokeWidth="7" filter={`url(#ringblur-${uid})`} />
          <circle cx="60" cy="64" r="46" stroke={`url(#ring-${uid})`} strokeWidth="1.6" opacity="0.7" />
        </g>
      )}

      {/* Gentle alert pulse ring (approval / error) */}
      {!compact && isAlert && (
        <circle
          cx="60"
          cy="64"
          r="44"
          stroke={effectiveMood === 'error' ? 'var(--danger)' : 'var(--warning)'}
          strokeWidth="1.8"
          className="animate-nimbus-ping"
          opacity="0.55"
        />
      )}

      {/* Ground shadow ellipse that breathes opposite the float (softens & widens on hover) */}
      {!compact && (
        <ellipse
          cx="60"
          cy="104"
          rx="27"
          ry="4.8"
          fill="var(--mascot-shadow)"
          className={hovered ? undefined : 'animate-nimbus-shadow'}
          style={
            hovered
              ? {
                  transformOrigin: '60px 104px',
                  transform: 'scaleX(1.1)',
                  opacity: 0.15,
                  transition: 'transform 150ms ease-out, opacity 150ms ease-out',
                }
              : undefined
          }
        />
      )}

      {/* Squish wrapper (re-triggers cleanly on click/pet or success pop) */}
      <g key={squishKey} className={squishKey > 0 || effectiveMood === 'success' ? 'animate-nimbus-squish' : undefined}>
        {/* Floating Cloud Character */}
        <g
          className={
            staticBody
              ? undefined
              : isOrchestrating
                ? 'nimbus-working-bob'
                : isThinking || isSearching
                  ? 'nimbus-thinking-bob'
                  : 'animate-nimbus-float'
          }
          style={delay && !staticBody ? { animationDelay: delay } : undefined}
          filter={compact ? undefined : `url(#shadow-${uid})`}
        >
          {hasImage ? (
            <g>
              <circle cx="60" cy="63" r="34" fill="var(--mascot-body-1)" />
              <image
                href={look!.imageDataUrl}
                x="26"
                y="29"
                width="68"
                height="68"
                preserveAspectRatio="xMidYMid slice"
                clipPath={`url(#clip-${uid})`}
              />
              <circle cx="60" cy="63" r="34" stroke={basePalette.rim} strokeWidth={compact ? '2.2' : '1.6'} />
            </g>
          ) : (
          <>
          {/* Cute little plush arm nubs tucked at lower sides */}
          {!compact && isClassic && (
            <>
              <ellipse
                cx="22"
                cy={isThinking ? '69' : '73'}
                rx="6.2"
                ry="4.6"
                transform={isThinking ? 'rotate(-24 22 69)' : 'rotate(-16 22 73)'}
                fill={`url(#body-${uid})`}
                stroke={bodyStroke}
                strokeWidth="1.25"
                className={isHappy ? 'animate-nimbus-wave-left' : undefined}
              />
              <ellipse
                cx="98"
                cy={isThinking ? '69' : '73'}
                rx="6.2"
                ry="4.6"
                transform={isThinking ? 'rotate(24 98 69)' : 'rotate(16 98 73)'}
                fill={`url(#body-${uid})`}
                stroke={bodyStroke}
                strokeWidth="1.25"
                className={isHappy ? 'animate-nimbus-wave-right' : undefined}
              />
            </>
          )}

          {/* Body silhouette (classic cloud or chosen shape) */}
          <path
            d={shape.path}
            fill={`url(#body-${uid})`}
            stroke={bodyStroke}
            strokeWidth={compact ? '2.2' : bodyColor && lum > 0.55 ? '1.9' : '1.45'}
            strokeLinejoin="round"
          />

          {isClassic ? (
            <>
          {/* Soft glossy top-left cloud highlight crescent */}
          <path
            d="M44 37.5C48.5 32.5 55.5 30 62.5 30.8"
            stroke="var(--mascot-highlight)"
            strokeWidth="3.6"
            strokeLinecap="round"
            opacity="0.92"
          />
          <circle cx="38.5" cy="43.5" r="2.1" fill="var(--mascot-highlight)" opacity="0.85" />

          {/* Tiny cute hair-curl / cloud puff tuft on crown */}
          <path
            d="M58.5 25.5C58 20.5 62.8 18 65.8 20.8C67.5 22.3 66.8 25.4 64.2 26.1"
            stroke={bodyStroke}
            strokeWidth="1.5"
            strokeLinecap="round"
            fill="var(--mascot-highlight)"
          />
            </>
          ) : (
            <ellipse
              cx={shape.shine.x}
              cy={shape.shine.y}
              rx={shape.shine.r}
              ry={shape.shine.r * 0.7}
              transform={`rotate(-30 ${shape.shine.x} ${shape.shine.y})`}
              fill="var(--mascot-highlight)"
              opacity={bodyColor ? 0.45 : 0.85}
            />
          )}

          <g transform={faceTransform}>
          {/* Soft rosy cheeks (boosted when petted or happy) */}
          <ellipse
            cx="36.5"
            cy="71"
            rx={petted || isHappy ? '8.5' : '7.2'}
            ry={petted || isHappy ? '4.8' : '4.2'}
            fill={`url(#cheek-${uid})`}
          />
          <ellipse
            cx="83.5"
            cy="71"
            rx={petted || isHappy ? '8.5' : '7.2'}
            ry={petted || isHappy ? '4.8' : '4.2'}
            fill={`url(#cheek-${uid})`}
          />
          {!compact && (
            <>
              <circle cx="34.5" cy="70.2" r="0.9" fill="var(--mascot-highlight)" opacity="0.7" />
              <circle cx="85.5" cy="70.2" r="0.9" fill="var(--mascot-highlight)" opacity="0.7" />
            </>
          )}

          {/* EXPRESSIVE EYES */}
          {isHappy ? (
            /* Super joyful curved crescent eyes ^ ^ */
            <g stroke="var(--m-ink, var(--mascot-ink))" strokeWidth="3.3" strokeLinecap="round" fill="none">
              <path d="M40.5 63.5C42.6 58.2 49.4 58.2 51.5 63.5" />
              <path d="M68.5 63.5C70.6 58.2 77.4 58.2 79.5 63.5" />
            </g>
          ) : effectiveMood === 'error' ? (
            /* Cute apologetic > < eyes + tiny sweat drop */
            <g>
              <g stroke="var(--m-ink, var(--mascot-ink))" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none">
                <path d="M41.5 58.5L49 62.5L41.5 66.5" />
                <path d="M78.5 58.5L71 62.5L78.5 66.5" />
              </g>
              {!compact && (
                <path
                  d="M90.5 47C90.5 47 94 51.2 94 53.5C94 55.4 92.4 57 90.5 57C88.6 57 87 55.4 87 53.5C87 51.2 90.5 47 90.5 47Z"
                  fill="var(--mascot-sweat-fill)"
                  stroke="var(--mascot-sweat-stroke)"
                  strokeWidth="1"
                />
              )}
            </g>
          ) : (
            /* Glossy kawaii oval eyes with dual catchlights + gaze tracking */
            <g
              className={
                hovered || noBlink
                  ? undefined
                  : glance
                    ? 'animate-nimbus-blink-fast'
                    : isThinking
                      ? undefined
                      : 'animate-nimbus-blink'
              }
              style={
                quickBlink
                  ? { transformOrigin: '60px 63px', transform: 'scaleY(0.1)', transition: 'transform 60ms ease-in-out' }
                  : undefined
              }
            >
              {/* Left eye */}
              <g
                className={shouldGlance ? 'nimbus-eye-glance' : undefined}
                style={
                  shouldGlance
                    ? undefined
                    : { transform: `translate(${eyeX}px, ${eyeY}px)`, transition: hovered ? 'none' : 'transform 160ms ease-out' }
                }
              >
                <ellipse cx="46" cy="62" rx="5.5" ry={effectiveMood === 'listening' ? 6.5 : 6.1} fill={`url(#iris-${uid})`} />
                {isOrchestrating ? (
                  /* Twinkling 4-point star catchlight when orchestrating */
                  <path
                    d="M46 57.6L47.1 60.5L50 61.6L47.1 62.7L46 65.6L44.9 62.7L42 61.6L44.9 60.5Z"
                    fill="var(--m-glint, var(--mascot-highlight))"
                    className="animate-nimbus-sparkle"
                  />
                ) : (
                  <>
                    <circle cx="44.1" cy="59.6" r="2.2" fill="var(--m-glint, var(--mascot-highlight))" />
                    <circle cx="48.1" cy="64.6" r="1" fill="var(--m-glint, var(--mascot-highlight))" opacity="0.88" />
                  </>
                )}
              </g>

              {/* Right eye */}
              <g
                className={shouldGlance ? 'nimbus-eye-glance' : undefined}
                style={
                  shouldGlance
                    ? undefined
                    : { transform: `translate(${eyeX}px, ${eyeY}px)`, transition: hovered ? 'none' : 'transform 160ms ease-out' }
                }
              >
                <ellipse cx="74" cy="62" rx="5.5" ry={effectiveMood === 'listening' ? 6.5 : 6.1} fill={`url(#iris-${uid})`} />
                {isOrchestrating ? (
                  <path
                    d="M74 57.6L75.1 60.5L78 61.6L75.1 62.7L74 65.6L72.9 62.7L70 61.6L72.9 60.5Z"
                    fill="var(--m-glint, var(--mascot-highlight))"
                    className="animate-nimbus-sparkle"
                    style={{ animationDelay: '0.25s' }}
                  />
                ) : (
                  <>
                    <circle cx="72.1" cy="59.6" r="2.2" fill="var(--m-glint, var(--mascot-highlight))" />
                    <circle cx="76.1" cy="64.6" r="1" fill="var(--m-glint, var(--mascot-highlight))" opacity="0.88" />
                  </>
                )}
              </g>

              {/* Subtle curious tilted eyebrow accent while thinking */}
              {isThinking && !compact && (
                <g stroke="var(--mascot-shadow)" strokeWidth="1.9" strokeLinecap="round" opacity="0.72">
                  <path d="M41.5 52.5C44 50.8 47.5 50.8 49.5 52" />
                  <path d="M70.5 51.2C73 49.8 76.5 50.2 78.5 52" />
                </g>
              )}
            </g>
          )}

          {/* EXPRESSIVE MOUTH */}
          {effectiveMood === 'approval' ? (
            <ellipse cx="60" cy="72.5" rx="3.4" ry="4" fill="var(--m-ink, var(--mascot-ink))" />
          ) : effectiveMood === 'error' ? (
            <path
              d="M54.5 74C56.2 71.8 58.2 71.8 60 73.5C61.8 71.8 63.8 71.8 65.5 74"
              stroke="var(--m-ink, var(--mascot-ink))"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : isThinking ? (
            /* Tiny cute thoughtful side-curl mouth */
            <path
              d="M56.5 72.2C58.8 71 61.6 71.2 63.5 72.8"
              stroke="var(--m-ink, var(--mascot-ink))"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          ) : effectiveMood === 'speaking' ? (
            /* Animated little happy talking mouth */
            <ellipse
              cx="60"
              cy="72.5"
              rx="4.6"
              ry="3.6"
              fill="var(--m-ink, var(--mascot-ink))"
              className="animate-nimbus-talk"
            />
          ) : effectiveMood === 'success' ? (
            /* Big joyful open smile with warm rosy tongue hint */
            <g>
              <path
                d="M52.5 70.2C54.5 76.6 65.5 76.6 67.5 70.2Z"
                fill="var(--m-ink, var(--mascot-ink))"
                stroke="var(--m-ink, var(--mascot-ink))"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path d="M56.5 73.6C58.6 72.2 61.4 72.2 63.5 73.6C62 75 58 75 56.5 73.6Z" fill="var(--mascot-tongue)" />
            </g>
          ) : (
            /* Adorable soft cat-cloud smile :3 */
            <path
              d="M53.5 70.5C55.2 73.6 58.2 73.6 60 71.4C61.8 73.6 64.8 73.6 66.5 70.5"
              stroke="var(--m-ink, var(--mascot-ink))"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          </g>
          </>
          )}
        </g>

        {/* FLOATING MOOD DECORATIONS (outside main drop shadow so they stay airy) */}

        {/* 3 Cute Rising Thought Puffs when thinking (clearly visible at chat-responding sizes) */}
        {isThinking && !staticBody && decorations && (
          <g aria-hidden>
            <circle
              cx="86"
              cy="34"
              r={compact ? '5.2' : '4.0'}
              fill="var(--accent)"
              stroke="var(--mascot-highlight)"
              strokeWidth="1.5"
              className="animate-nimbus-puff"
              style={{ animationDelay: '0s' }}
            />
            <circle
              cx="96"
              cy="22"
              r={compact ? '6.8' : '5.5'}
              fill="var(--accent-light)"
              stroke="var(--mascot-highlight)"
              strokeWidth="1.5"
              className="animate-nimbus-puff"
              style={{ animationDelay: '0.26s' }}
            />
            <g className="animate-nimbus-puff" style={{ animationDelay: '0.52s' }}>
              <path
                d="M99 16H110.5C113.2 16 115 14 115 11.6C115 9.3 113.2 7.6 110.9 7.4C110.3 4.8 108 2.8 105.1 2.8C102.2 2.8 99.9 4.7 99.3 7.3C96.9 7.6 95 9.5 95 11.8C95 14.2 96.8 16 99 16Z"
                fill="var(--accent)"
                stroke="var(--mascot-highlight)"
                strokeWidth="1.4"
              />
            </g>
          </g>
        )}

        {/* Twinkling pastel sparkles while orchestrating or celebrating (visible at 28-36px too) */}
        {(isOrchestrating || effectiveMood === 'success' || petted) && !staticBody && decorations && (
          <g aria-hidden>
            <path
              d="M20 26L21.6 30.4L26 32L21.6 33.6L20 38L18.4 33.6L14 32L18.4 30.4Z"
              fill={sparkColor}
              className="animate-nimbus-sparkle"
              style={{ animationDelay: '0s' }}
            />
            <path
              d="M99 22L100.3 25.5L103.8 26.8L100.3 28.1L99 31.6L97.7 28.1L94.2 26.8L97.7 25.5Z"
              fill="var(--warning)"
              className="animate-nimbus-sparkle"
              style={{ animationDelay: '0.35s' }}
            />
            {!compact && (
              <circle
                cx="104"
                cy="43"
                r="2.4"
                fill="var(--accent)"
                className="animate-nimbus-sparkle"
                style={{ animationDelay: '0.65s' }}
              />
            )}
          </g>
        )}

        {/* Working rain drops below cloud (clearly visible at 28-36px chat & rail sizes) */}
        {isOrchestrating && !staticBody && decorations && (
          <g aria-hidden>
            <rect x="40" y="94" width="5.5" height="14" rx="2.75" fill="var(--accent)" className="nimbus-rain-drop" style={{ animationDelay: '0s' }} />
            <rect x="57.25" y="96" width="5.5" height="14" rx="2.75" fill="var(--success)" className="nimbus-rain-drop" style={{ animationDelay: '0.22s' }} />
            <rect x="74.5" y="94" width="5.5" height="14" rx="2.75" fill="var(--accent)" className="nimbus-rain-drop" style={{ animationDelay: '0.44s' }} />
          </g>
        )}

        {/* Cute floating "?" badge when awaiting approval */}
        {effectiveMood === 'approval' && !compact && decorations && (
          <g className="animate-nimbus-puff">
            <circle cx="96" cy="24" r="9.5" fill="var(--warning-tint)" stroke="var(--warning)" strokeWidth="1.4" />
            <text
              x="96"
              y="28.2"
              textAnchor="middle"
              fill="var(--warning-text)"
              fontSize="12"
              fontWeight="700"
              fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
            >
              ?
            </text>
          </g>
        )}
      </g>
    </svg>
  );
};
