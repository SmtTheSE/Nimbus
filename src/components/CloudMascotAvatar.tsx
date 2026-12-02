import React, { useId } from 'react';
import type { MascotMood } from '../types';

interface Props {
  mood?: MascotMood;
  size?: number;
  className?: string;
}

const MOOD_COLORS: Record<MascotMood, { glow: string; ring: string; cheek: string; accent: string }> = {
  idle: { glow: '#38bdf8', ring: '#38bdf8', cheek: '#f472b6', accent: '#7dd3fc' },
  listening: { glow: '#22d3ee', ring: '#06b6d4', cheek: '#fb7185', accent: '#67e8f9' },
  thinking: { glow: '#818cf8', ring: '#a78bfa', cheek: '#c084fc', accent: '#c4b5fd' },
  orchestrating: { glow: '#38bdf8', ring: '#c084fc', cheek: '#34d399', accent: '#34d399' },
  approval: { glow: '#fbbf24', ring: '#f59e0b', cheek: '#fb923c', accent: '#fde68a' },
  speaking: { glow: '#34d399', ring: '#10b981', cheek: '#f472b6', accent: '#6ee7b7' },
  success: { glow: '#34d399', ring: '#10b981', cheek: '#f472b6', accent: '#a7f3d0' },
  error: { glow: '#fb7185', ring: '#f43f5e', cheek: '#fda4af', accent: '#fecdd3' },
};

export const CloudMascotAvatar: React.FC<Props> = ({ mood = 'idle', size = 84, className = '' }) => {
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
        <radialGradient id={`glow-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={palette.glow} stopOpacity="0.48" />
          <stop offset="70%" stopColor={palette.glow} stopOpacity="0.12" />
          <stop offset="100%" stopColor={palette.glow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`cloud-${uid}`} x1="20" y1="22" x2="98" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#e0f2fe" />
          <stop offset="100%" stopColor="#bae6fd" />
        </linearGradient>
        <filter id={`shadow-${uid}`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor={palette.glow} floodOpacity="0.42" />
        </filter>
      </defs>

      {/* Ambient halo */}
      <circle cx="60" cy="62" r="54" fill={`url(#glow-${uid})`} />

      {/* Pulse ring when busy or awaiting approval */}
      {(isBusy || isAlert) && (
        <circle
          cx="60"
          cy="62"
          r="44"
          stroke={palette.ring}
          strokeWidth="2.5"
          strokeDasharray={isBusy ? '10 8' : undefined}
          className={isAlert ? 'animate-nimbus-pulse' : 'animate-nimbus-orbit'}
          opacity="0.85"
        />
      )}

      {/* Orbiting MCP agent satellites when orchestrating */}
      {isBusy && (
        <g className="animate-nimbus-orbit">
          <circle cx="60" cy="14" r="4.2" fill="#38bdf8" />
          <circle cx="105" cy="64" r="3.6" fill="#c084fc" />
          <circle cx="18" cy="76" r="3.4" fill="#34d399" />
        </g>
      )}

      {/* Floating Cloud Body */}
      <g className="animate-nimbus-float" filter={`url(#shadow-${uid})`}>
        {/* Soft inner cloud silhouette */}
        <path
          d="M34 86H87C97.4934 86 106 77.9411 106 68C106 58.8 98.8 51.2 89.6 50.1C87.4 36.4 75.5 26 61.2 26C48.6 26 37.9 34 34 45.2C23.8 46.2 16 54.6 16 65C16 76.598 24.0589 86 34 86Z"
          fill={`url(#cloud-${uid})`}
          stroke="rgba(255,255,255,0.9)"
          strokeWidth="1.5"
        />

        {/* Little antenna / lightning spark on top */}
        <path
          d="M62 17L58 25H63.5L60.5 32"
          stroke={palette.accent}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Rosy cheeks */}
        <ellipse cx="38" cy="68" rx="5.2" ry="3.2" fill={palette.cheek} opacity="0.45" />
        <ellipse cx="82" cy="68" rx="5.2" ry="3.2" fill={palette.cheek} opacity="0.45" />

        {/* Expressive Eyes */}
        {isHappy ? (
          <g stroke="#0f172a" strokeWidth="3.2" strokeLinecap="round">
            <path d="M42 61C44 57 49 57 51 61" />
            <path d="M69 61C71 57 76 57 78 61" />
          </g>
        ) : mood === 'orchestrating' ? (
          <g>
            {/* Focused glowing visor eyes */}
            <rect x="40" y="55" width="13" height="8" rx="4" fill="#0f172a" />
            <rect x="67" y="55" width="13" height="8" rx="4" fill="#0f172a" />
            <rect x="43" y="57.5" width="7" height="3" rx="1.5" fill="#38bdf8" />
            <rect x="70" y="57.5" width="7" height="3" rx="1.5" fill="#c084fc" />
          </g>
        ) : (
          <g className="animate-nimbus-blink">
            <circle cx="47" cy="59" r="5.2" fill="#0f172a" />
            <circle cx="73" cy="59" r="5.2" fill="#0f172a" />
            <circle cx="48.8" cy="57.2" r="1.9" fill="#ffffff" />
            <circle cx="74.8" cy="57.2" r="1.9" fill="#ffffff" />
          </g>
        )}

        {/* Expressive Mouth */}
        {mood === 'approval' ? (
          <circle cx="60" cy="70.5" r="3.4" fill="#0f172a" />
        ) : mood === 'error' ? (
          <path d="M54 73C56.5 69.5 63.5 69.5 66 73" stroke="#0f172a" strokeWidth="2.8" strokeLinecap="round" />
        ) : mood === 'thinking' ? (
          <path d="M55 70.5H65" stroke="#0f172a" strokeWidth="2.8" strokeLinecap="round" />
        ) : (
          <path
            d="M53.5 68.5C55.5 73 64.5 73 66.5 68.5"
            stroke="#0f172a"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        )}
      </g>
    </svg>
  );
};
