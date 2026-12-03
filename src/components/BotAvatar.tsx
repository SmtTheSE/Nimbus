import React from 'react';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { moodFor, type BotStatus } from '../lib/botStatus';

interface Props {
  accent?: string;
  status: BotStatus;
  size?: number;
  active?: boolean;
}

/** Hex colour to rgba with alpha (falls back to a neutral tint). */
export function tint(hex: string | undefined, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return `rgba(113,113,122,${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

const DOT: Record<BotStatus, string> = { waiting: 'bg-amber-500', working: 'bg-sky-500', idle: '' };

/** A bot's face: the mascot on its own colour, wearing its status. */
export function BotAvatar({ accent, status, size = 40, active = false }: Props) {
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-2xl transition"
      style={{
        width: size,
        height: size,
        backgroundColor: tint(accent, active ? 0.22 : 0.13),
        boxShadow: active ? `inset 0 0 0 2px ${tint(accent, 0.75)}` : undefined,
      }}
    >
      <CloudMascotAvatar mood={moodFor(status)} size={Math.round(size * 0.86)} accent={accent} />
      {status !== 'idle' && (
        <span className="absolute -right-0.5 -top-0.5 flex h-3 w-3">
          {status === 'working' && <span className={`absolute inset-0 rounded-full ${DOT[status]} animate-ping opacity-60`} />}
          <span className={`relative h-3 w-3 rounded-full border-2 border-white ${DOT[status]}`} />
        </span>
      )}
    </span>
  );
}
