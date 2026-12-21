import React from 'react';
import { CloudMascotAvatar, type CloudMascotMood } from './CloudMascotAvatar';
import { useMascotLook } from '../mascot/looks';
import type { handoffStatus } from '../lib/handoffLines';

export interface LineBot {
  id?: string;
  name: string;
  accent?: string;
  /** The chat on the other side; clicking the name opens it. */
  threadId: string | null;
  handoffId?: string;
  status?: ReturnType<typeof handoffStatus>;
}

function BotName({ bot, mood, onOpen }: { bot: LineBot; mood: CloudMascotMood; onOpen?: (threadId: string) => void }) {
  const look = useMascotLook(bot.id);
  const status = bot.status;
  const content = (
    <>
      <span aria-hidden className="inline-flex">
        <CloudMascotAvatar mood={mood} size={22} accent={bot.accent} look={look} bare seed={bot.id ?? bot.name} />
      </span>
      {bot.name}
      {status && (
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] leading-none ${status.tone === 'attention' ? 'bg-warning-tint text-warning-text' : 'bg-hover text-fg-muted'}`}>
          {status.label}
        </span>
      )}
    </>
  );
  if (!bot.threadId) return <span className="inline-flex items-center gap-1">{content}</span>;
  return (
    <button
      type="button"
      title={`Open ${bot.name}’s chat`}
      onClick={() => {
        if (onOpen) onOpen(bot.threadId!);
        else void window.nimbus?.setActive(undefined, bot.threadId!);
      }}
      className="inline-flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full px-1.5 py-0.5 transition-colors hover:bg-hover hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {content}
    </button>
  );
}

/** A hand-off, as one small centred line: "Messaged Jenny and Deal", "Message from Deal". */
export function HandoffLine({ before = '', bots, after = '', mood = 'idle', onOpen }: { before?: string; bots: LineBot[]; after?: string; mood?: CloudMascotMood; onOpen?: (threadId: string) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 py-4 text-[13px] text-fg-muted">
      {before && <span>{before}</span>}
      {bots.map((b, i) => (
        <React.Fragment key={b.handoffId ?? `${b.name}-${i}`}>
          {i > 0 && i === bots.length - 1 && <span>and</span>}
          <span className="inline-flex items-center">
            <BotName bot={b} mood={mood} onOpen={onOpen} />
            {i < bots.length - 2 && ','}
          </span>
        </React.Fragment>
      ))}
      {after && <span>{after}</span>}
    </div>
  );
}
