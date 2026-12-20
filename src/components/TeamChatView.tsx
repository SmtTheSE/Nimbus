import React, { useState } from 'react';
import { SentBubble } from './SentBubble';
import { LiveLine } from './WorkingRow';
import { ChevronDown, Pencil } from 'lucide-react';
import type { Project, ThreadMessage } from '../types';
import { pieceStatus, type TeamChat } from '../../shared/team-chat.ts';
import { sameSpeaker, teamLine, teamLinkLabel, teamLive, teamNow } from '../lib/teamView';
import { BotAvatar, BotMascot } from './BotAvatar';
import { BotMentions } from './BotMentions';
import { HandoffLine, type LineBot } from './HandoffLine';
import { MarkdownLite } from './MarkdownLite';
import { ReplyFiles } from './ReplyFile';

const NONE: ReadonlySet<string> = new Set();
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

type Bots = { bots: Project[]; nameOf: (bot: Project) => string };
const find = (bots: Project[], id?: string): Project | undefined => bots.find((b) => b.id === id);

/** A quiet link from a message to the chat it is about. */
export function TeamLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`rounded text-[13px] font-medium text-fg-muted underline decoration-hairline underline-offset-4 hover:text-fg cursor-pointer ${FOCUS}`}>
      {label}
    </button>
  );
}

/** In the chat the user asked in: the lead put a team on it. */
export function TeamOpenedLine({ team, fallback, bots, nameOf, onOpen }: Bots & { team?: TeamChat; fallback: string; onOpen: () => void }) {
  const members = (team?.memberIds ?? []).map((id) => find(bots, id)).filter((b): b is Project => Boolean(b));
  const line = members.map((b): LineBot => ({ id: b.id, name: nameOf(b), accent: b.accent, threadId: null }));
  return (
    <div className="flex flex-col items-center py-2">
      <HandoffLine before={line.length ? 'Working on this with' : fallback} bots={line} mood={teamLive(team) ? 'thinking' : 'idle'} />
      <button type="button" onClick={onOpen} className={`-mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-[13px] transition hover:bg-hover cursor-pointer ${FOCUS}`}>
        <span className="truncate font-medium text-fg">{team?.name ?? 'Open the group'}</span>
        {team && <span className="shrink-0 text-fg-muted">{teamLine(team)}</span>}
      </button>
    </div>
  );
}

/** The group in the bots list: up to four members, two by two, in the space one mascot takes. */
export function TeamCluster({ team, bots }: { team?: TeamChat; bots: Project[] }) {
  const members = team ? [team.leadId, ...team.memberIds].slice(0, 4) : [];
  const size = members.length > 1 ? 25 : 50;
  return (
    <span aria-hidden className="flex h-[50px] w-[50px] shrink-0 flex-wrap content-center items-center justify-center">
      {members.map((id) => <BotMascot key={id} botId={id} accent={find(bots, id)?.accent} size={size} />)}
    </span>
  );
}

/** The group's name at the top of its chat. Click it to change it. */
export function TeamTitle({ name, team, bots, onRename }: Bots & { name: string; team?: TeamChat; onRename: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const members = team ? [team.leadId, ...team.memberIds] : [];
  const save = () => {
    const next = draft?.trim();
    setDraft(null);
    if (next && next !== name) onRename(next);
  };
  return (
    <div className="flex min-w-0 items-center gap-2 px-2">
      {draft !== null ? (
        <input
          autoFocus
          aria-label="Group name"
          value={draft}
          maxLength={60}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); save(); }
            else if (e.key === 'Escape') { e.preventDefault(); setDraft(null); }
          }}
          onBlur={save}
          className="w-56 min-w-0 rounded-md border border-accent bg-surface px-2 py-1 text-[15px] font-semibold text-fg focus:outline-none"
        />
      ) : (
        <button type="button" onClick={() => setDraft(name)} title="Rename this group" aria-label={`${name}. Rename this group`} className="group/title nimbus-name-pill">
          <span aria-hidden className="flex shrink-0 -space-x-1.5">
            {members.slice(0, 4).map((id) => <BotMascot key={id} botId={id} accent={find(bots, id)?.accent} size={26} />)}
          </span>
          <span className="truncate">{name}</span>
          <Pencil aria-hidden className="h-3 w-3 shrink-0 text-fg-muted opacity-0 transition-opacity group-hover/title:opacity-100 group-focus-visible/title:opacity-100" />
        </button>
      )}
    </div>
  );
}

/** Who owns what and where it stands. One line when closed. */
export function TeamBoard({ team, bots, nameOf, onOpenThread }: Bots & { team: TeamChat; onOpenThread: (threadId: string) => void }) {
  const [open, setOpen] = useState(() => teamLive(team));
  return (
    <div className="relative z-10 shrink-0 px-6 sm:px-10">
      <div className="mx-auto w-full max-w-[760px] border-b border-hairline pb-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`flex w-full items-center gap-1.5 rounded-md py-1 text-left text-[13px] text-fg-muted hover:text-fg cursor-pointer ${FOCUS}`}>
          <span role="status">{teamLine(team)}</span>
          <ChevronDown aria-hidden className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (
          <ul aria-label="Who does what" className="max-h-[30vh] overflow-y-auto">
            {team.pieces.map((p) => {
              const owner = find(bots, p.ownerId);
              const chat = team.workThreads[p.ownerId];
              const status = pieceStatus(team, p);
              const needsYou = status.startsWith('needs your');
              return (
                <li key={p.id}>
                  <button type="button" disabled={!chat} onClick={() => onOpenThread(chat)} title={p.reason || (chat && owner ? `Open ${nameOf(owner)}’s work` : undefined)} className={`flex w-full items-center gap-2.5 rounded-md py-1.5 text-left text-[13.5px] enabled:hover:bg-hover enabled:cursor-pointer ${FOCUS}`}>
                    <BotMascot botId={p.ownerId} accent={owner?.accent} size={20} />
                    <span className={`min-w-0 flex-1 truncate ${p.status === 'dropped' ? 'text-fg-muted line-through' : 'text-fg'}`}>{p.title}</span>
                    <span className="max-w-[30%] shrink-0 truncate text-fg-muted">{owner ? nameOf(owner) : ''}</span>
                    <span className={`w-36 shrink-0 truncate text-right ${needsYou ? 'font-medium text-warning-text' : p.status === 'done' ? 'text-success-text' : 'text-fg-muted'}`}>{status}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/** The conversation between the bots. */
export function TeamMessages({ team, messages, bots, nameOf, onOpenThread, entranceFor }: Bots & { team?: TeamChat; messages: ThreadMessage[]; onOpenThread: (threadId: string) => void; entranceFor: (msg: ThreadMessage) => string }) {
  const mentions = bots.map((b): LineBot => ({ id: b.id, name: b.name, accent: b.accent, threadId: team?.workThreads[b.id] ?? null }));
  const now = team ? teamNow(team) : [];
  return (
    <BotMentions value={{ bots: mentions, about: NONE }}>
      {messages.map((msg, i) => {
        const note = msg.team;
        const enter = entranceFor(msg);
        if (note?.event === 'event') {
          return <div key={msg.id} id={`message-${msg.id}`} className={`py-3 text-center text-[12.5px] text-fg-muted [overflow-wrap:anywhere] ${enter}`}>{msg.content}</div>;
        }
        if (msg.role === 'user') {
          return (
            <div key={msg.id} id={`message-${msg.id}`} className={`mt-5 flex flex-col items-end ${enter}`}>
              <SentBubble text={msg.content} />
            </div>
          );
        }
        const bot = find(bots, msg.by);
        const more = sameSpeaker(messages[i - 1], msg);
        const link = note?.threadId;
        return (
          <div key={msg.id} id={`message-${msg.id}`} className={`flex gap-2.5 ${more ? 'mt-1.5' : 'mt-3.5'} ${enter}`}>
            <span className="w-10 shrink-0">{!more && <BotMascot botId={msg.by ?? ''} accent={bot?.accent} size={40} />}</span>
            <div className="min-w-0 flex-1 text-fg" style={{ fontSize: 'var(--d-text, 15px)', lineHeight: 'var(--d-leading, 1.52)' }}>
              {!more && (
                <div className="mb-1 pl-4 text-[13px] font-medium leading-5">
                  {bot ? nameOf(bot) : 'A bot that was deleted'}
                  {team?.leadId === msg.by && <span className="ml-1.5 font-normal text-fg-muted">leads</span>}
                </div>
              )}
              <div className="nimbus-bot-bubble"><MarkdownLite content={msg.content} /></div>
              {msg.attachments?.length ? <ReplyFiles files={msg.attachments} /> : null}
              {link && note && <div className="pl-4 pt-1"><TeamLink label={teamLinkLabel(note)} onClick={() => onOpenThread(link)} /></div>}
            </div>
          </div>
        );
      })}
      {now.length > 0 && (
        <div role="status" className="mt-5 space-y-2">
          {now.map((n) => {
            const bot = find(bots, n.botId);
            return (
              <div key={n.botId} data-working="" className="flex items-center gap-2.5 text-[14px] text-fg-muted">
                <span className="nimbus-mascot-in"><BotAvatar botId={n.botId} accent={bot?.accent} status="working" size={40} /></span>
                <span className="nimbus-line-in min-w-0"><LiveLine text={`${bot ? nameOf(bot) : 'A bot'} ${n.text}`} /></span>
              </div>
            );
          })}
        </div>
      )}
    </BotMentions>
  );
}
