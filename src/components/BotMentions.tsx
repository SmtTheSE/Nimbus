import React from 'react';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { useMascotLook } from '../mascot/looks';
import { splitMentions } from '../lib/handoffLines';
import type { LineBot } from './HandoffLine';

const Bots = React.createContext<{ bots: LineBot[]; about: ReadonlySet<string> }>({ bots: [], about: new Set() });
export const BotMentions = Bots.Provider;

export const openBotChat = (bot: LineBot): void => void window.nimbus?.setActive(bot.threadId ? undefined : bot.id, bot.threadId ?? undefined);

function Mention({ bot }: { bot: LineBot }) {
  const look = useMascotLook(bot.id);
  const color = look?.color ?? bot.accent;
  return (
    <button
      type="button"
      title={`Open ${bot.name}’s chat`}
      onClick={() => openBotChat(bot)}
      className="inline whitespace-nowrap rounded font-medium text-fg hover:underline underline-offset-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      style={color ? { color: `color-mix(in oklab, ${color} 68%, var(--color-fg))` } : undefined}
    >
      <span aria-hidden className="mr-1 inline-flex align-[-0.2em]">
        <CloudMascotAvatar size={18} accent={bot.accent} look={look} bare seed={bot.id ?? bot.name} decorations={false} noBlink />
      </span>
      {bot.name}
    </button>
  );
}

/** Text with bots' names shown as the bots they are. `children` draws the plain parts. */
export function MentionText({ text, children }: { text: string; children: (plain: string) => React.ReactNode }) {
  const { bots, about } = React.useContext(Bots);
  const parts = splitMentions(text, bots.map((b) => b.name), about);
  return (
    <>
      {parts.map((p, i) => {
        const bot = 'bot' in p ? bots.find((b) => b.name === p.bot) : undefined;
        return bot ? <Mention key={i} bot={bot} /> : <React.Fragment key={i}>{children(p.text)}</React.Fragment>;
      })}
    </>
  );
}
