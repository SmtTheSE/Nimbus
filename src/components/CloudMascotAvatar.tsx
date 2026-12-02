import React, { useId } from 'react';
import type { MascotMood } from '../types';

interface Props {
  mood?: MascotMood;
  size?: number;
  className?: string;
}

const MOOD_COLORS: Record<MascotMood, { ring: string; cheek: string; spark: string }> = {
  idle: { ring: '#09090b', cheek: '#f472b6', spark: '#0ea5e9' },
  listening: { ring: '#0ea5e9', cheek: '#fb7185', spark: '#0284c7' },
  thinking: { ring: '#18181b', cheek: '#f472b6', spark: '#6366f1' },
  orchestrating: { ring: '#0ea5e9', cheek: '#10b981', spark: '#0ea5e9' },
  approval: { ring: '#d97706', cheek: '#fb923c', spark: '#f59e0b' },
  speaking: { ring: '#059669', cheek: '#f472b6', spark: '#10b981' },
  success: { ring: '#059669', cheek: '#f472b6', spark: '#10b981' },
  error: { ring: '#e11d48', cheek: '#fda4af', spark: '#f43f5e' },
};

/**
 * Expressive puffy Nimbus Cloud Mascot — crisp soft sky-alabaster volume & defined rim
 * so it looks great on BOTH pure white Studio UI and any macOS/Windows wallpaper.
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
        <linearGradient id={`cloud-${uid}`} x1="26" y1="24" x2="94" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="60%" stopColor="#f4f8fc" />
          <stop offset="100%" stopColor="#dde8f4" />
        </linearGradient>
        <filter id={`shadow-${uid}`} x="-24%" y="-24%" width="148%" height="148%">
          <feDropShadow dx="0" dy="7" stdDeviation="6.5" floodColor="#0f172a" floodOpacity="0.16" />
        </filter>
      </defs>

      {/* Active ring when busy/alert */}
      {(isBusy || isAlert) && (
        <circle
          cx="60"
          cy="62"
          r="46"
          stroke={palette.ring}
          strokeWidth="1.75"
          strokeDasharray={isBusy ? '12 10' : undefined}
          strokeLinecap="round"
          className={isAlert ? 'animate-nimbus-ping' : 'animate-nimbus-spin'}
          opacity="0.65"
        />
      )}

      {/* Orbiting satellites while orchestrating */}
      {isBusy && (
        <g className="animate-nimbus-spin">
          <circle cx="60" cy="14" r="3.4" fill="#09090b" />
          <circle cx="106" cy="64" r="2.8" fill="#0ea5e9" />
          <circle cx="18" cy="76" r="2.8" fill="#10b981" />
        </g>
      )}

      {/* Floating Puffy Cloud Character */}
      <g className="animate-nimbus-float" filter={`url(#shadow-${uid})`}>
        <path
          d="M34 86H87C97.4934 86 106 77.9411 106 68C106 58.8 98.8 51.2 89.6 50.1C87.4 36.4 75.5 26 61.2 26C48.6 26 37.9 34 34 45.2C23.8 46.2 16 54.6 16 65C16 76.598 24.0589 86 34 86Z"
          fill={`url(#cloud-${uid})`}
          stroke="#cbd5e1"
          strokeWidth="1.6"
        />

        {/* Subtle spark bolt */}
        <path
          d="M62 16L58 24H63.5L60.5 31"
          stroke={palette.spark}
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Soft cheeks */}
        <ellipse cx="38" cy="68" rx="5.2" ry="3.1" fill={palette.cheek} opacity="0.34" />
        <ellipse cx="82" cy="68" rx="5.2" ry="3.1" fill={palette.cheek} opacity="0.34" />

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
