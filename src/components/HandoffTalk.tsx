import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { plainPreview } from '../../shared/done-badge.ts';
import { characterOf, useMascotLook } from '../mascot/looks';
import { SHAPES_BY_ID } from '../mascot/shapes';
import { CloudMascotAvatar, type CloudMascotMood } from './CloudMascotAvatar';
import { HandoffLine, type LineBot } from './HandoffLine';
import { LiveLine } from './WorkingRow';
import { handoffStatus } from '../lib/handoffLines';
import { lastTurnMessage } from '../lib/botStatus';
import type { Handoff, HandoffNote, Thread } from '../types';
import '../mascot/handoff-talk.css';

export interface TalkBot extends LineBot {
  /** What it was asked, what it is doing now, and what it answered: always the real words. */
  task?: string;
  doing?: string;
  answer?: string;
  askedAt?: number;
}

/** How long the request, one helper's turn and an answer stay up. */
const ASK_MS = 2600;
const TURN_MS = 3400;
const ANSWER_MS = 4200;
/** More bots than this and the rest are a number. */
const CROWD = 3;

const idOf = (b: TalkBot) => b.handoffId ?? b.name;
const isFresh = (b: TalkBot) => Date.now() - (b.askedAt ?? 0) < 4000;
const isWorking = (b: TalkBot) => b.status?.label === 'Working';

function Talker({ bot, side, mood, talking, onOpen }: { bot: LineBot; side: 'left' | 'right'; mood: CloudMascotMood; talking: boolean; onOpen?: (threadId: string) => void }) {
  const look = useMascotLook(bot.id);
  const open = onOpen && bot.threadId ? () => onOpen(bot.threadId!) : undefined;
  const body = (
    <>
      <span aria-hidden className="ht-hop">
        <CloudMascotAvatar size={48} mood={mood} look={look} accent={bot.accent} seed={bot.id ?? bot.name} eyeOffset={{ x: side === 'left' ? 2.4 : -2.4, y: 0 }} bare />
      </span>
      <span className="w-full truncate px-0.5 text-center text-[11.5px] leading-[1.35] text-fg-muted">{bot.name}</span>
    </>
  );
  const cls = `ht-bot ht-${side}${talking ? ' ht-talking' : ''}`;
  return open ? (
    <button type="button" title={`Open ${bot.name}’s chat`} onClick={open} className={`${cls} cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}>{body}</button>
  ) : <span className={cls}>{body}</span>;
}

function Bubble({ bot, side, text, typing }: { bot: LineBot; side: 'left' | 'right'; text: string; typing: boolean }) {
  const look = useMascotLook(bot.id);
  const tint = look?.color ?? SHAPES_BY_ID[look?.shape ?? characterOf(bot.id ?? bot.name)].color;
  return (
    <span className={`ht-bubble ht-from-${side}`} style={{ '--ht-tint': tint } as CSSProperties}>
      {typing && <span aria-hidden className="ht-dots"><i /><i /><i /></span>}
      {text && (typing ? <LiveLine text={text} /> : <span className="line-clamp-2">{text}</span>)}
    </span>
  );
}

/** What a sent line is about, from the state and the live runs: used by the chat and the floating bar. */
export function talkBots(notes: readonly HandoffNote[], from: { handoffs: ReadonlyMap<string, Handoff>; threads: ReadonlyMap<string, Thread>; isBusy: (threadId: string) => boolean; bot: (note: HandoffNote) => LineBot; doing: (threadId: string) => string }): TalkBot[] {
  return notes.map((n) => {
    const handoff = from.handoffs.get(n.id);
    const worker = handoff?.toThreadId ? from.threads.get(handoff.toThreadId) : undefined;
    return {
      ...from.bot(n),
      handoffId: n.id,
      status: handoff ? handoffStatus(handoff, worker && lastTurnMessage(worker), Boolean(worker && from.isBusy(worker.id))) : undefined,
      task: handoff?.task,
      doing: worker ? from.doing(worker.id) : '',
      answer: handoff?.result ?? undefined,
      askedAt: handoff ? Date.parse(handoff.createdAt) : undefined,
    };
  });
}

interface Talk { said: 'ask' | 'work' | 'answer'; helper: TalkBot; answering?: TalkBot; toss: boolean }

/** Who talks now in a hand-off, or null when there is nothing to watch. */
export function useHandoffTalk(bots: TalkBot[]): Talk | null {
  const working = bots.filter(isWorking);
  // Which request is being told; null once they all have been
  const [asking, setAsking] = useState<number | null>(() => (working.some(isFresh) ? 0 : null));
  const [turn, setTurn] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  // Only an answer that came in while you were looking is played
  const seen = useRef(new Set<string>());
  const answered = useRef(false);
  const crowd = useRef(0);
  crowd.current = working.length;
  if (answers.length) answered.current = true;
  const now = bots.map((b) => `${idOf(b)}:${b.status?.label ?? ''}`).join('|');
  useLayoutEffect(() => {
    // A request that was just made is told first, also when this view was already here
    const asked = working.findIndex((b) => !seen.current.has(idOf(b)) && isFresh(b));
    if (asked >= 0) {
      if (!seen.current.size) {
        answered.current = false;
        setTurn(0);
      }
      setAsking((was) => was ?? asked);
    }
    const back: string[] = [];
    for (const b of bots) {
      if (isWorking(b)) seen.current.add(idOf(b));
      else if (seen.current.delete(idOf(b)) && b.status?.tone === 'finished' && b.answer) back.push(idOf(b));
    }
    if (back.length) setAnswers((q) => [...q, ...back]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);
  useEffect(() => {
    if (asking === null) return;
    const id = window.setTimeout(() => setAsking(asking + 1 < Math.min(crowd.current, CROWD) ? asking + 1 : null), ASK_MS);
    return () => window.clearTimeout(id);
  }, [asking]);
  useEffect(() => {
    if (!answers.length) return;
    const id = window.setTimeout(() => setAnswers((q) => q.slice(1)), ANSWER_MS);
    return () => window.clearTimeout(id);
  }, [answers]);
  const taking = asking === null && !answers.length && working.length > 1;
  useEffect(() => {
    if (!taking) return;
    const id = window.setInterval(() => setTurn((n) => n + 1), TURN_MS);
    return () => window.clearInterval(id);
  }, [taking]);

  // Something that waits for you is never hidden behind a show
  const stuck = bots.some((b) => b.status?.tone === 'attention');
  const answering = bots.find((b) => idOf(b) === answers[0]);
  const helper = answering ?? working[(asking ?? turn) % (working.length || 1)];
  if (stuck || !helper) return null;
  const said = answering ? 'answer' : asking !== null ? 'ask' : 'work';
  return { said, helper, answering, toss: said === 'answer' || (said === 'work' && !answered.current && turn === 0) };
}

/** The two bots themselves: the request going over, what the helper is doing, and its answer coming back. */
export function HandoffScene({ talk, from, bots, onOpen, small = false }: { talk: Talk; from: LineBot; bots: TalkBot[]; onOpen?: (threadId: string) => void; small?: boolean }) {
  const { said, helper, answering, toss } = talk;
  const speaker = said === 'ask' ? from : helper;
  const words = plainPreview((said === 'ask' ? helper.task : said === 'answer' ? helper.answer : helper.doing) ?? '', 110);
  // The one talking is always in view
  const room = small ? 2 : CROWD;
  const at = Math.max(0, bots.indexOf(helper) - room + 1);
  const shown = bots.slice(at, at + room);
  return (
    <div className={small ? 'ht ht-small' : 'ht'} data-handoff={said}>
      <Talker bot={from} side="left" talking={said === 'ask'} mood={said === 'ask' ? 'speaking' : said === 'answer' ? 'success' : 'listening'} />
      <span className="ht-stage">
        <Bubble key={`${said}-${idOf(helper)}`} bot={speaker} side={said === 'ask' ? 'left' : 'right'} text={words} typing={said === 'work'} />
        {toss && (
          <svg key={`note-${said}-${said === 'answer' ? idOf(helper) : ''}`} aria-hidden className={`ht-note ht-note-${said}`} width="20" height="20" viewBox="0 0 20 20" fill="none">
            <rect x="3" y="2" width="14" height="16" rx="3" />
            <path d={said === 'answer' ? 'M6.5 10.2l2.4 2.4 4.6-5' : 'M6.5 7h7M6.5 11h4.5'} />
          </svg>
        )}
      </span>
      <span className="ht-group">
        {shown.map((b) => (
          <Talker key={idOf(b)} bot={b} side="right" onOpen={onOpen} talking={said !== 'ask' && b === helper}
            mood={b === answering ? 'success' : said === 'ask' ? (b === helper ? 'listening' : 'idle') : isWorking(b) ? 'orchestrating' : 'idle'} />
        ))}
        {bots.length > shown.length && <span className="self-center pl-1 text-[12px] text-fg-muted">+{bots.length - shown.length}</span>}
      </span>
    </div>
  );
}

/** A hand-off in the chat: played while it happens, the usual small line before and after. */
export function HandoffTalk({ from, bots, onOpen }: { from: LineBot; bots: TalkBot[]; onOpen?: (threadId: string) => void }) {
  const talk = useHandoffTalk(bots);
  if (!talk) return <div className="ht-line"><HandoffLine before="Messaged" bots={bots} onOpen={onOpen} /></div>;
  return <HandoffScene talk={talk} from={from} bots={bots} onOpen={onOpen} />;
}
