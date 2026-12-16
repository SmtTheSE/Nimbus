import React from 'react';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { moodFor, type BotStatus } from '../lib/botStatus';
import { useMascotLook } from '../mascot/looks';

interface Props {
  botId?: string;
  accent?: string;
  status: BotStatus;
  size?: number;
  active?: boolean;
  header?: boolean;
  /** Draws an inset accent ring when active. Defaults to true; pass false in the rail where an outer ring is used. */
  ring?: boolean;
  /** Enables gentle idle motion when status is idle. */
  idleLoop?: boolean;
}

/** Hex colour to rgba with alpha (falls back to a neutral tint). */
export function tint(hex: string | undefined, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return `rgba(113,113,122,${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

const DOT: Record<BotStatus, string> = { waiting: 'bg-warning', working: 'bg-accent', idle: '' };

/** A bot's own mascot, on nothing: how bots are shown in lists. */
export const BotMascot = React.memo(function BotMascot({ botId, accent, size = 36 }: { botId: string; accent?: string; size?: number }) {
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <CloudMascotAvatar bare staticBody size={size} accent={accent} look={useMascotLook(botId)} seed={botId} noBlink />
    </span>
  );
});

/** A bot's face: the mascot on its own colour, wearing its status. */
export const BotAvatar = React.memo(function BotAvatar({ botId, accent, status, size = 40, active = false, ring = true, header = false, idleLoop = false }: Props) {
  const look = useMascotLook(botId);
  const compactIdle = size <= 48 && status === 'idle' && !active;

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-2xl transition"
      style={{
        width: size,
        height: size,
        backgroundColor: tint(accent, active ? 0.22 : 0.13),
        boxShadow: ring && active ? `inset 0 0 0 2px ${tint(accent, 0.75)}` : undefined,
      }}
    >
      <CloudMascotAvatar
        mood={moodFor(status)}
        size={Math.round(size * 0.86)}
        accent={accent}
        look={look}
        bare={size <= 48}
        staticBody={compactIdle}
        noBlink={compactIdle}
        idleLoop={idleLoop && status === 'idle' && active}
        lively={active}
        seed={botId}
      />
      {status !== 'idle' && (
        <span className={`absolute z-20 flex pointer-events-none ${header ? '-right-0.5 -bottom-0.5 h-[9px] w-[9px]' : '-right-1 -top-1 h-3 w-3'}`}>
          {status === 'working' && <span className={`absolute inset-0 rounded-full ${DOT[status]} animate-ping opacity-60`} />}
          <span className={`relative h-full w-full rounded-full border-2 ${header ? 'border-canvas' : 'border-rail'} ${DOT[status]}`} />
        </span>
      )}
    </span>
  );
});
