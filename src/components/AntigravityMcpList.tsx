import React from 'react';
import type { AntigravityMcpOption } from '../types';

interface Props {
  options: AntigravityMcpOption[];
  busyId: string | null;
  dense?: boolean;
  onToggle: (id: string, connected: boolean) => void;
}

/** Every Antigravity MCP server on this machine, connected and not. */
export const AntigravityMcpList: React.FC<Props> = ({ options, busyId, dense = false, onToggle }) => {
  if (!options.length) return null;
  const connected = options.filter((option) => option.connected).length;
  const waiting = options.length - connected;
  return (
    <section className="space-y-2" aria-label="Antigravity MCP servers">
      <div className={dense ? 'text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint' : 'text-xs font-semibold uppercase tracking-wider text-fg-muted'}>
        Antigravity MCP ({connected} connected, {waiting} not connected)
      </div>
      <p className={dense ? 'text-[10px] text-fg-faint leading-snug' : 'text-xs text-fg-muted'}>
        Turning one on here connects it for Nimbus. A running Antigravity app picks the change up after it restarts.
      </p>
      <div className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
        {options.map((option) => {
          const busy = busyId === option.id;
          const detail = [
            option.category,
            option.transport,
            option.installed ? '' : 'not installed',
            option.needsSignIn ? 'needs a sign-in' : '',
            option.manageable ? '' : 'use Sync OS MCP',
          ].filter(Boolean).join(' · ');
          return (
            <label
              key={option.id}
              className={`flex items-center justify-between gap-2 rounded-xl border border-hairline bg-raised ${dense ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}
            >
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-fg">{option.name}</div>
                <div className={`truncate ${dense ? 'text-[10px] text-fg-faint' : 'text-xs text-fg-muted'}`}>{detail}</div>
              </div>
              <input
                type="checkbox"
                role="switch"
                checked={option.connected}
                disabled={!option.manageable || busy}
                aria-label={`${option.connected ? 'Disconnect' : 'Connect'} ${option.name}`}
                onChange={(event) => onToggle(option.id, event.target.checked)}
                className="accent-accent shrink-0 cursor-pointer disabled:cursor-not-allowed"
              />
            </label>
          );
        })}
      </div>
    </section>
  );
};
