import React, { useId } from 'react';
import type { MascotMood } from '../types';

interface Props {
  mood?: MascotMood;
  size?: number;
  className?: string;
}

/**
 * Grok / xAI-inspired geometric monochrome Nimbus Cloud mark.
 * Pure matte-black medallion + crisp architectural cloud contour + diagonal orbital slash.
 * Zero cartoon face or neon gradients.
 */
export const CloudMascotAvatar: React.FC<Props> = ({ mood = 'idle', size = 64, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const isBusy = mood === 'thinking' || mood === 'orchestrating';
  const isApproval = mood === 'approval';
  const isError = mood === 'error';
  const isSuccess = mood === 'success' || mood === 'speaking';

  const statusColor = isApproval
    ? '#f59e0b'
    : isError
      ? '#ef4444'
      : isSuccess
        ? '#10b981'
        : '#ffffff';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`select-none ${className}`}
      aria-label={`Nimbus emblem (${mood})`}
    >
      <defs>
        <linearGradient id={`disc-${uid}`} x1="12" y1="8" x2="84" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1c1c1f" />
          <stop offset="100%" stopColor="#070709" />
        </linearGradient>
        <filter id={`sh-${uid}`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#000000" floodOpacity="0.65" />
        </filter>
      </defs>

      {/* Outer precision telemetry ring */}
      {isBusy && (
        <circle
          cx="48"
          cy="48"
          r="44"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="1.25"
          strokeDasharray="18 12"
          strokeLinecap="round"
          className="animate-nimbus-spin"
        />
      )}

      {(isApproval || isError) && (
        <circle
          cx="48"
          cy="48"
          r="42"
          stroke={statusColor}
          strokeWidth="1.5"
          className="animate-nimbus-ping"
        />
      )}

      {/* Matte Obsidian Disc */}
      <g filter={`url(#sh-${uid})`}>
        <circle
          cx="48"
          cy="48"
          r="38"
          fill={`url(#disc-${uid})`}
          stroke="rgba(255,255,255,0.16)"
          strokeWidth="1.25"
        />

        {/* Crisp Geometric Cloud Silhouette (single clean architectural stroke) */}
        <path
          d="M31.5 60H64.5C70.299 60 75 55.411 75 49.75C75 44.5 71 40.2 65.9 39.6C64.4 31.8 57.6 26 49.4 26C42.1 26 36 30.8 34 37.4C27.9 38 23 43.1 23 49.4C23 55.254 26.805 60 31.5 60Z"
          stroke="#ffffff"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Signature xAI / Grok diagonal orbital slash cutting across the mark */}
        <path
          d="M30 67L68 25"
          stroke={statusColor}
          strokeWidth="2.6"
          strokeLinecap="round"
        />

        {/* Minimal status dot */}
        {(isBusy || isApproval || isError || isSuccess) && (
          <circle cx="71" cy="25" r="3" fill={statusColor} />
        )}
      </g>
    </svg>
  );
};
