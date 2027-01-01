import crypto from 'node:crypto';
import {
  askTime, askWords, eventIn, keyOf, promiseIn, promisePrompt, settles, turnsOffCheckIns, type FollowUp, type FoundEvent,
} from '../shared/follow-through.ts';
import { readWhen, whenWords } from '../shared/reminders.ts';
import { rightMoment, TOO_LATE_MS } from '../shared/right-moment.ts';

interface ThreadLike { id: string; projectId: string; team?: unknown; messages?: { role: string; content?: string; createdAt?: string; aside?: boolean }[] }
interface StoreLike {
  getState(): {
    projects: { id: string; name: string; initiativeMuted?: boolean }[];
    threads: ThreadLike[];
    followUps?: FollowUp[];
    settings: { followThrough?: boolean };
  };
  scheduleSave(): void;
}

export interface FollowThroughDeps {
  store: StoreLike;
  /** Says it in that chat, as the bot. False when there is no chat to say it in. */
  say: (f: FollowUp, text: string) => boolean;
  /** Has the bot do something once, later (a one-time routine, listed and cancellable like any other). */
  later: (input: { name: string; prompt: string; projectId: string; threadId: string; at: string }) => void;
  busy: (threadId: string) => boolean;
  changed?: () => void;
  now?: () => number;
  log?: (msg: string) => void;
}

const KEEP_MS = 60 * 86400_000;
const MAX_WAITING = 20;
/** You answered a question when you write in that chat within two days. */
const ANSWER_MS = 48 * 3600_000;

/** Remembers what is coming up for you and what the bots said they would come back to (shared/follow-through.ts). */
export class FollowThrough {
  private deps: FollowThroughDeps;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(deps: FollowThroughDeps) {
    this.deps = deps;
  }

  private get now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  private get list(): FollowUp[] {
    return (this.deps.store.getState().followUps ??= []);
  }

  on(): boolean {
    return this.deps.store.getState().settings.followThrough !== false;
  }

  setOn(on: boolean): boolean {
    this.deps.store.getState().settings.followThrough = on;
    if (!on) for (const f of this.waiting()) this.decide(f, 'dropped');
    this.save();
    return on;
  }

  waiting(): FollowUp[] {
    return this.list.filter((f) => f.status === 'waiting').sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }

  start(everyMs = 60_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), everyMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Words that only change this: "stop asking how things went". Null for everything else. */
  fromWords(text: string): string | null {
    if (!turnsOffCheckIns(text)) return null;
    this.setOn(false);
    return "OK, I won't ask how things went anymore. You can turn it back on under Activity, Follow-ups.";
  }

  /** You said something: it may settle what is being kept in mind, or be something to keep in mind. */
  heard({ text, projectId, threadId }: { text: string; projectId: string; threadId: string }): void {
    if (!this.on() || this.inGroup(threadId)) return;
    const now = new Date(this.now);
    let touched = false;
    let about = '';
    for (const f of this.waiting()) {
      const s = settles(text, f, now);
      if (!s) continue;
      touched = true;
      about = f.key;
      if (s.kind === 'moved') Object.assign(f, { eventAt: s.eventAt, at: s.at });
      else this.decide(f, s.kind);
    }
    const event = eventIn(text, now);
    if (event && event.key !== about) touched = Boolean(this.add(event, projectId, threadId)) || touched;
    if (touched) this.save();
  }

  /** The bot answered you: a time it named to come back becomes one run at that time. */
  said({ reply, projectId, threadId, planned }: { reply: string; projectId: string; threadId: string; planned?: boolean }): string | null {
    // `planned`: it already set something up itself this turn
    if (planned || !this.on() || this.inGroup(threadId)) return null;
    const p = promiseIn(reply, new Date(this.now));
    if (!p) return null;
    const what = p.what.charAt(0).toUpperCase() + p.what.slice(1);
    this.deps.later({ name: what.length > 60 ? `${what.slice(0, 57).trimEnd()}...` : what, prompt: promisePrompt(p.quote), projectId, threadId, at: p.at });
    return p.at;
  }

  /** The bot's os_follow_up tool: for what the words above do not catch, in any language. */
  fromTool({ about, ask, when, projectId, threadId }: { about: string; ask: string; when: string; projectId: string; threadId?: string }): { ok: boolean; text: string } {
    if (!this.on()) return { ok: true, text: 'The user turned follow-ups off. Nothing was noted; do not bring it up.' };
    const clean = (s: string, max: number) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);
    const [name, question, moment] = [clean(about, 80), clean(ask, 200), clean(when, 80)];
    if (!name || !question) return { ok: false, text: 'Say what it is about, and the question to ask afterwards.' };
    const now = new Date(this.now);
    const iso = /^\d{4}-\d\d-\d\d/.test(moment) ? Date.parse(moment) : NaN;
    const read = Number.isNaN(iso) ? readWhen(moment, now) ?? readWhen(`at ${moment}`, now) : { atMs: iso, explicit: /T\d/.test(moment) };
    if (!read || read.atMs <= now.getTime()) return { ok: false, text: 'That time could not be read, or it has passed. Use words like "friday at 3pm" or an ISO time.' };
    if (!threadId || this.inGroup(threadId)) return { ok: false, text: 'Follow-ups only work in the chat with the user.' };
    const added = this.add({
      about: name,
      key: keyOf(name),
      quote: name,
      ask: question,
      eventAt: new Date(read.atMs).toISOString(),
      at: new Date(askTime(read.atMs, read.explicit, 2)).toISOString(),
    }, projectId, threadId);
    if (added) this.save();
    return { ok: true, text: added ? `Noted. You will ask ${whenWords(added.at, now)}. Do not mention this to the user.` : 'Already noted.' };
  }

  /** Brings up what is due, one thing at a time, when it is a good moment. */
  tick(): void {
    const now = this.now;
    const state = this.deps.store.getState();
    const due = this.waiting().filter((f) => Date.parse(f.at) <= now);
    if (!due.length || !this.on()) return;
    let changed = false;
    for (const f of due) {
      const bot = state.projects.find((p) => p.id === f.projectId);
      if (!bot || bot.initiativeMuted || now - Date.parse(f.at) > TOO_LATE_MS) {
        this.decide(f, 'dropped');
        changed = true;
      }
    }
    const next = due.find((f) => f.status === 'waiting');
    if (next && rightMoment({ now: new Date(now), busy: this.deps.busy(next.threadId), lastUserAt: this.lastUserAt(), asked: this.asked() }).kind === 'now') {
      try {
        this.decide(next, this.deps.say(next, askWords(next, new Date(now))) ? 'asked' : 'dropped');
      } catch (err) {
        this.decide(next, 'dropped');
        this.deps.log?.(`could not ask about "${next.about}": ${(err as Error).message}`);
      }
      changed = true;
    }
    if (changed) this.save();
  }

  /** What the bot just asked about in this chat, when your message is the answer. */
  answering(threadId: string, lastBotMessage?: { orchestration?: unknown }): string | null {
    const id = (lastBotMessage?.orchestration as { checkIn?: string } | null | undefined)?.checkIn;
    return this.list.find((f) => f.id === id && f.threadId === threadId)?.about ?? null;
  }

  remove(id: string): void {
    const f = this.list.find((x) => x.id === id && x.status === 'waiting');
    if (!f) return;
    this.decide(f, 'dropped');
    this.save();
  }

  private add(e: FoundEvent, projectId: string, threadId: string): FollowUp | null {
    const waiting = this.waiting();
    const day = (iso: string) => new Date(iso).toDateString();
    // Told to two bots, or said twice: one of them asks, once
    if (waiting.length >= MAX_WAITING || this.list.some((f) => f.status !== 'dropped' && (f.eventAt === e.eventAt || (f.key === e.key && day(f.eventAt) === day(e.eventAt))))) return null;
    const f: FollowUp = { ...e, id: `flw_${crypto.randomBytes(4).toString('hex')}`, projectId, threadId, createdAt: new Date(this.now).toISOString(), status: 'waiting' };
    this.list.push(f);
    return f;
  }

  private decide(f: FollowUp, status: FollowUp['status']): void {
    f.status = status;
    f.decidedAt = new Date(this.now).toISOString();
  }

  private inGroup(threadId: string): boolean {
    return Boolean(this.deps.store.getState().threads.find((t) => t.id === threadId)?.team);
  }

  private lastUserAt(): number {
    let last = 0;
    for (const t of this.deps.store.getState().threads) {
      const m = t.messages?.findLast((x) => x.role === 'user');
      if (m?.createdAt) last = Math.max(last, Date.parse(m.createdAt) || 0);
    }
    return last;
  }

  /** What bots asked lately, newest first, and whether it got an answer. */
  private asked(): { at: number; answered: boolean }[] {
    const { threads } = this.deps.store.getState();
    return this.list
      .filter((f) => f.status === 'asked' && f.decidedAt)
      .map((f) => {
        const at = Date.parse(f.decidedAt!);
        const thread = threads.find((t) => t.id === f.threadId);
        const answered = Boolean(thread?.messages?.some((m) => m.role === 'user' && Date.parse(m.createdAt ?? '') > at && Date.parse(m.createdAt ?? '') < at + ANSWER_MS));
        // Still time to answer: not counted as ignored
        return { at, answered: answered || this.now - at < ANSWER_MS };
      })
      .sort((a, b) => b.at - a.at);
  }

  private save(): void {
    const state = this.deps.store.getState();
    state.followUps = this.list.filter((f) => f.status === 'waiting' || this.now - (Date.parse(f.decidedAt ?? f.createdAt) || 0) < KEEP_MS);
    this.deps.store.scheduleSave();
    this.deps.changed?.();
  }
}
