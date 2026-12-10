import React from 'react';
import { CloudMascotAvatar, type CloudMascotMood } from './CloudMascotAvatar';
import { useMascotLook } from '../mascot/looks';

export interface LineBot {
  id?: string;
  name: string;
  accent?: string;
  /** The chat on the other side; clicking the name opens it. */
  threadId: string | null;
}

function BotName({ bot, mood }: { bot: LineBot; mood: CloudMascotMood }) {
  const look = useMascotLook(bot.id);
  const content = (
    <>
      <span aria-hidden className="inline-flex">
        <CloudMascotAvatar mood={mood} size={22} accent={bot.accent} look={look} bare seed={bot.id ?? bot.name} decorations={false} />
      </span>
      {bot.name}
    </>
  );
  if (!bot.threadId) return <span className="inline-flex items-center gap-1">{content}</span>;
  return (
    <button
      type="button"
      title={`Open ${bot.name}’s chat`}
      onClick={() => void window.nimbus?.setActive(undefined, bot.threadId!)}
      className="inline-flex items-center gap-1 rounded-full transition hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {content}
    </button>
  );
}

/** A hand-off, as one small centred line: "Asked Jenny, Deal and Brand", "Deal needs you". */
export function HandoffLine({ before = '', bots, after = '', mood = 'idle' }: { before?: string; bots: LineBot[]; after?: string; mood?: CloudMascotMood }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 py-4 text-[13px] text-fg-muted">
      {before && <span>{before}</span>}
      {bots.map((b, i) => (
        <React.Fragment key={`${b.name}-${i}`}>
          {i > 0 && i === bots.length - 1 && <span>and</span>}
          <span className="inline-flex items-center">
            <BotName bot={b} mood={mood} />
            {i < bots.length - 2 && ','}
          </span>
        </React.Fragment>
      ))}
      {after && <span>{after}</span>}
    </div>
  );
}
