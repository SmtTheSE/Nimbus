import React from 'react';
import { CloudMascotAvatar, type CloudMascotMood } from './CloudMascotAvatar';
import { moodFor, type BotStatus } from '../lib/botStatus';
import { useMascotLook } from '../mascot/looks';

interface Props {
  botId?: string;
  accent?: string;
  status: BotStatus;
  size?: number;
  /** Nothing to do for a good while: it naps. */
  resting?: boolean;
  /** Override the computed mood (e.g. while dragging to pin). */
  moodOverride?: CloudMascotMood;
}

/** Hex colour to rgba with alpha (falls back to a neutral tint). */
export function tint(hex: string | undefined, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return `rgba(113,113,122,${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** A bot's own mascot, on nothing: how bots are shown in lists. */
export const BotMascot = React.memo(function BotMascot({ botId, accent, size = 36 }: { botId: string; accent?: string; size?: number }) {
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <CloudMascotAvatar bare size={size} accent={accent} look={useMascotLook(botId)} seed={botId} noBlink />
    </span>
  );
});

/** A bot's face: its living mascot, wearing its status. */
export const BotAvatar = React.memo(function BotAvatar({ botId, accent, status, size = 40, resting = false, moodOverride }: Props) {
  const look = useMascotLook(botId);
  const dot = Math.max(9, Math.round(size * 0.26));

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <CloudMascotAvatar
        mood={moodOverride ?? (resting && status === 'idle' ? 'resting' : moodFor(status))}
        size={size}
        accent={accent}
        look={look}
        bare
        seed={botId}
      />
      {status === 'waiting' && (
        <span className="pointer-events-none absolute bottom-0 right-0 z-20 rounded-full border-2 border-rail bg-warning" style={{ width: dot, height: dot }} />
      )}
    </span>
  );
});
