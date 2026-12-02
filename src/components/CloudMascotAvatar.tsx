import React, { useId } from 'react';
import type { MascotMood } from '../types';

interface Props {
  mood?: MascotMood;
  size?: number;
  className?: string;
}

const MOOD_COLORS: Record<MascotMood, { glow: string; ring: string; cheek: string; spark: string }> = {
  idle: { glow: '#e4e4e7', ring: '#ffffff', cheek: '#f472b6', spark: '#38bdf8' },
  listening: { glow: '#38bdf8', ring: '#38bdf8', cheek: '#fb7185', spark: '#7dd3fc' },
  thinking: { glow: '#a1a1aa', ring: '#e4e4e7', cheek: '#f472b6', spark: '#ffffff' },
  orchestrating: { glow: '#38bdf8', ring: '#ffffff', cheek: '#34d399', spark: '#38bdf8' },
  approval: { glow: '#fbbf24', ring: '#f59e0b', cheek: '#fb923c', spark: '#fde68a' },
  speaking: { glow: '#34d399', ring: '#10b981', cheek: '#f472b6', spark: '#6ee7b7' },
  success: { glow: '#34d399', ring: '#10b981', cheek: '#f472b6', spark: '#a7f3d0' },
  error: { glow: '#fb7185', ring: '#f43f5e', cheek: '#fda4af', spark: '#fecdd3' },
};

/**
 * Expressive floating Nimbus Cloud Mascot — puffy luminous 3D cloud character
 * paired cleanly with the Grok obsidian interface.
 */
export const CloudMascotAvatar: React.FC<Props> = ({ mood = 'idle', size = 82, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const palette = MOOD_COLORS[mood] || MOOD_COLORS.idle;
  const isBusy = mood === 'thinking' || mood === 'orchestrating';
  const isAlert = mood === 'approval' || mood === 'error';
  const isHappy = mood === 'success' || mood === 'speaking';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`select-none ${className}`}
      aria-label={`Nimbus cloud mascot (${mood})`}
    >
      <defs>
        <radialGradient id={`glow-${uid}`} cx="50%" cy="52%" r="50%">
          <stop offset="0%" stopColor={palette.glow} stopOpacity="0.28" />
          <stop offset="70%" stopColor={palette.glow} stopOpacity="0.06" />
          <stop offset="100%" stopColor={palette.glow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`cloud-${uid}`} x1="22" y1="22" x2="96" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="58%" stopColor="#f4f4f5" />
          <stop offset="100%" stopColor="#d4d4d8" />
        </linearGradient>
        <filter id={`shadow-${uid}`} x="-22%" y="-22%" width="144%" height="144%">
          <feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#000000" floodOpacity="0.55" />
        </filter>
      </defs>

      {/* Soft ambient halo */}
      <circle cx="60" cy="62" r="54" fill={`url(#glow-${uid})`} />

      {/* Active telemetry ring when thinking/orchestrating/alert */}
      {(isBusy || isAlert) && (
        <circle
          cx="60"
          cy="62"
          r="46"
          stroke={palette.ring}
          strokeWidth="1.8"
          strokeDasharray={isBusy ? '12 10' : undefined}
          strokeLinecap="round"
          className={isAlert ? 'animate-nimbus-ping' : 'animate-nimbus-spin'}
          opacity="0.75"
        />
      )}

      {/* Orbiting MCP agent dots while orchestrating */}
      {isBusy && (
        <g className="animate-nimbus-spin">
          <circle cx="60" cy="14" r="3.6" fill="#ffffff" />
          <circle cx="106" cy="64" r="3" fill="#38bdf8" />
          <circle cx="18" cy="76" r="3" fill="#34d399" />
        </g>
      )}

      {/* Floating Puffy Cloud Character */}
      <g className="animate-nimbus-float" filter={`url(#shadow-${uid})`}>
        <path
          d="M34 86H87C97.4934 86 106 77.9411 106 68C106 58.8 98.8 51.2 89.6 50.1C87.4 36.4 75.5 26 61.2 26C48.6 26 37.9 34 34 45.2C23.8 46.2 16 54.6 16 65C16 76.598 24.0589 86 34 86Z"
          fill={`url(#cloud-${uid})`}
          stroke="rgba(255,255,255,0.95)"
          strokeWidth="1.5"
        />

        {/* Little spark bolt on top */}
        <path
          d="M62 16L58 24H63.5L60.5 31"
          stroke={palette.spark}
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Subtle rosy cheeks */}
        <ellipse cx="38" cy="68" rx="5.2" ry="3.1" fill={palette.cheek} opacity="0.4" />
        <ellipse cx="82" cy="68" rx="5.2" ry="3.1" fill={palette.cheek} opacity="0.4" />

        {/* Expressive Eyes */}
        {isHappy ? (
          <g stroke="#09090b" strokeWidth="3.2" strokeLinecap="round">
            <path d="M42 61C44 57 49 57 51 61" />
            <path d="M69 61C71 57 76 57 78 61" />
          </g>
        ) : mood === 'orchestrating' ? (
          <g>
            <rect x="40" y="55" width="13" height="8" rx="4" fill="#09090b" />
            <rect x="67" y="55" width="13" height="8" rx="4" fill="#09090b" />
            <rect x="43" y="57.5" width="7" height="3" rx="1.5" fill="#38bdf8" />
            <rect x="70" y="57.5" width="7" height="3" rx="1.5" fill="#34d399" />
          </g>
        ) : (
          <g className="animate-nimbus-blink">
            <circle cx="47" cy="59" r="5.2" fill="#09090b" />
            <circle cx="73" cy="59" r="5.2" fill="#09090b" />
            <circle cx="48.8" cy="57.2" r="1.9" fill="#ffffff" />
            <circle cx="74.8" cy="57.2" r="1.9" fill="#ffffff" />
          </g>
        )}

        {/* Expressive Mouth */}
        {mood === 'approval' ? (
          <circle cx="60" cy="70.5" r="3.4" fill="#09090b" />
        ) : mood === 'error' ? (
          <path d="M54 73C56.5 69.5 63.5 69.5 66 73" stroke="#09090b" strokeWidth="2.8" strokeLinecap="round" />
        ) : mood === 'thinking' ? (
          <path d="M55 70.5H65" stroke="#09090b" strokeWidth="2.8" strokeLinecap="round" />
        ) : (
          <path
            d="M53.5 68.5C55.5 73 64.5 73 66.5 68.5"
            stroke="#09090b"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        )}
      </g>
    </svg>
  );
};
