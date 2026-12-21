import type { Handoff, HandoffNote, ThreadMessage } from '../types.ts';
import { replyNeedsUser, STALE_PENDING_MS } from './botStatus.ts';

/** One small line between messages: who was messaged, or whose message just came in. */
export interface HandoffLineData {
  kind: 'sent' | 'from';
  notes: HandoffNote[];
}

/**
 * Where the hand-off lines of a chat go. "Messaged Jenny and Deal" sits above the reply that asked
 * them; "Message from Deal" sits above what this bot says about it. The notes themselves are hidden.
 *   lines  drawn above a message (`alone`: instead of it)
 *   names  bots a message talks about, so their names can be shown with their mascot
 */
export function handoffLines(messages: ThreadMessage[], messageThreadIds?: ReadonlyMap<string, string>): { lines: Map<string, HandoffLineData[]>; alone: Set<string>; hidden: Set<string>; names: Map<string, Set<string>> } {
  const lines = new Map<string, HandoffLineData[]>();
  const alone = new Set<string>();
  const hidden = new Set<string>();
  const names = new Map<string, Set<string>>();
  const last = new Map<string, number>(); // hand-off id to where its last word is
  messages.forEach((m, i) => m.handoff && last.set(m.handoff.id, i));
  const sent = new Set<string>();
  let open: { line: HandoffLineData; at: number; threadId: string | undefined } | null = null;
  const heard = new Map<string | undefined, Set<string>>();
  const draw = (m: ThreadMessage, i: number, kind: HandoffLineData['kind'], note: HandoffNote): void => {
    const threadId = messageThreadIds?.get(m.id);
    if (open?.line.kind === kind && open.threadId === threadId && open.at === i - 1) {
      if (!open.line.notes.some((n) => n.id === note.id)) open.line.notes.push(note);
      open.at = i;
      hidden.add(m.id);
      return;
    }
    const before = messages[i - 1];
    const asker = kind === 'sent' && before?.role === 'assistant' && !before.handoff &&
      messageThreadIds?.get(before.id) === threadId ? before : null;
    const line = { kind, notes: [note] };
    const home = asker ?? m;
    lines.set(home.id, [...(lines.get(home.id) ?? []), line]);
    if (asker) hidden.add(m.id);
    else alone.add(m.id);
    open = { line, at: i, threadId };
  };
  messages.forEach((m, i) => {
    const n = m.handoff;
    const threadId = messageThreadIds?.get(m.id);
    if (n?.event === 'sent') {
      sent.add(n.id);
      draw(m, i, 'sent', n);
    } else if (n?.relay) {
      const bots = heard.get(threadId) ?? new Set<string>();
      bots.add(n.to);
      heard.set(threadId, bots);
      draw(m, i, 'from', n);
    } else if (n?.event === 'waiting' && sent.has(n.id) && (last.get(n.id) !== i || /is still working on it in the background\./.test(m.content))) {
      // "Still working" needs no line of its own; an old "waiting" is settled by the reply after it
      hidden.add(m.id);
      if (open && open.at === i - 1 && open.threadId === threadId) open.at = i;
    } else if (m.role === 'assistant' && !n) {
      names.set(m.id, heard.get(threadId) ?? new Set<string>());
      heard.delete(threadId);
    }
  });
  for (const [id, above] of lines) {
    const known = names.get(id) ?? new Set<string>();
    for (const line of above) for (const note of line.notes) known.add(note.to);
    names.set(id, known);
  }
  return { lines, alone, hidden, names };
}

/** The state of a sent handoff, with the worker's exact request for input when available. */
export function handoffStatus(handoff: Handoff, workerMessage?: ThreadMessage, running = false, now = Date.now()): { label: string; tone: 'working' | 'attention' | 'finished' } | undefined {
  switch (handoff.status) {
    case 'running': return { label: 'Working', tone: 'working' };
    case 'waiting':
      if (running) return { label: 'Working', tone: 'working' };
      if (handoff.waitingOn === 'background') {
        return now - Date.parse(handoff.createdAt) < STALE_PENDING_MS
          ? { label: 'Working in background', tone: 'working' }
          : { label: 'Awaiting an update', tone: 'attention' };
      }
      return { label: replyNeedsUser(workerMessage) ?? (handoff.waitingOn === 'approval' ? 'Needs your approval' : 'Needs your reply'), tone: 'attention' };
    case 'done': return handoff.result !== null ? { label: 'Replied', tone: 'finished' } : undefined;
    case 'failed': return { label: handoff.reason === 'Stopped.' ? 'Stopped' : 'Couldn’t finish', tone: 'attention' };
  }
}

/** The words themselves, without the "Deal replied:" the saved text opens with: the name is drawn above. */
export function handoffWords(content: string, note: HandoffNote): string {
  if (note.event === 'received') return /<task>\n([\s\S]*?)\n<\/task>/.exec(content)?.[1].trim() ?? content;
  if (note.event === 'reply') {
    for (const lead of [`${note.to} replied:`, `${note.to}:`]) if (content.startsWith(lead)) return content.slice(lead.length).trim();
    return content;
  }
  if (note.event === 'failed') return content.replace(`${note.to} couldn't finish this: `, '').replace(`${note.to} was stopped: `, '');
  if (note.event === 'waiting') return content.includes('\n\n') ? content.slice(content.indexOf('\n\n') + 2) : content;
  return content;
}

export type MentionPart = { text: string } | { bot: string; text: string };

/** Splits text at bots' names: "@Deal" always, a bare "Deal" only for the bots this message is about. */
export function splitMentions(text: string, bots: readonly string[], about: ReadonlySet<string>): MentionPart[] {
  const longest = [...bots].filter((b) => b.trim()).sort((a, b) => b.length - a.length);
  if (!longest.length) return [{ text }];
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const any = longest.map(esc).join('|');
  const plain = longest.filter((b) => about.has(b)).map(esc).join('|');
  const re = new RegExp(`(?<![\\p{L}\\p{N}_.@])(?:@(?:${any})${plain ? `|(?:${plain})` : ''})(?![\\p{L}\\p{N}_])`, 'giu');
  const out: MentionPart[] = [];
  let at = 0;
  for (const m of text.matchAll(re)) {
    const named = m[0].startsWith('@') ? m[0].slice(1) : m[0];
    const bot = longest.find((b) => b.toLowerCase() === named.toLowerCase());
    // A bare name counts only as it is spelled: "deal" the word is not Deal the bot
    if (!bot || (!m[0].startsWith('@') && bot !== named)) continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ bot, text: named });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

export interface UnifiedBotStream {
  messages: ThreadMessage[];
  /** Maps each rendered message id to the actual thread id that owns it. */
  messageThreadIds: Map<string, string>;
  /** Thread id that should receive a typed reply from the bottom composer. */
  replyTargetThreadId: string | undefined;
  liveThreadId: string | undefined;
  isHandoffLive: boolean;
}

function isAwaitingUserAction(msg?: ThreadMessage): boolean {
  const ag = msg?.orchestration?.antigravity;
  if (!ag) return false;
  return Boolean(replyNeedsUser(msg) || ag.connect?.length || ag.plugins?.length);
}

/**
 * In single-stream mode, a bot's primary chat unifies its own conversation with any background
 * hand-off threads so clicking a helper bot shows the live work and replies it received.
 */
export function resolveUnifiedBotStream(input: {
  singleStreamMode: boolean;
  activeThread?: { id: string; messages?: ThreadMessage[]; handoffId?: string; updatedAt?: string };
  primaryThreadId?: string;
  botThreads: Array<{ id: string; messages?: ThreadMessage[]; handoffId?: string; updatedAt?: string }>;
  isThreadRunning: (threadId?: string | null) => boolean;
}): UnifiedBotStream {
  const { singleStreamMode, activeThread, primaryThreadId, botThreads, isThreadRunning } = input;
  const messageThreadIds = new Map<string, string>();
  if (!singleStreamMode || !activeThread || !primaryThreadId || activeThread.id !== primaryThreadId) {
    const msgs = activeThread?.messages || [];
    if (activeThread) for (const m of msgs) messageThreadIds.set(m.id, activeThread.id);
    return {
      messages: msgs,
      messageThreadIds,
      replyTargetThreadId: activeThread?.id,
      liveThreadId: activeThread?.id,
      isHandoffLive: false,
    };
  }
  const handoffThreads = botThreads.filter(
    (t) => t.id !== activeThread.id && (Boolean(t.handoffId) || (t.messages || []).some((m) => m.handoff?.event === 'received')),
  );
  if (handoffThreads.length === 0) {
    const msgs = activeThread.messages || [];
    for (const m of msgs) messageThreadIds.set(m.id, activeThread.id);
    return {
      messages: msgs,
      messageThreadIds,
      replyTargetThreadId: activeThread.id,
      liveThreadId: activeThread.id,
      isHandoffLive: false,
    };
  }
  const seen = new Set<string>();
  const combined: Array<{ msg: ThreadMessage; threadId: string; ts: number; seq: number }> = [];
  let seq = 0;
  for (const thread of [activeThread, ...handoffThreads]) {
    for (const msg of thread.messages || []) {
      if (seen.has(msg.id)) continue;
      seen.add(msg.id);
      messageThreadIds.set(msg.id, thread.id);
      const parsed = Date.parse(msg.createdAt || '');
      combined.push({ msg, threadId: thread.id, ts: Number.isFinite(parsed) ? parsed : 0, seq: seq++ });
    }
  }
  combined.sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.seq - b.seq));

  let liveThreadId: string | undefined = activeThread.id;
  let isHandoffLive = false;
  if (!isThreadRunning(activeThread.id)) {
    const runningHandoff = [...handoffThreads]
      .filter((t) => isThreadRunning(t.id))
      .sort((a, b) => Date.parse(b.updatedAt || '') - Date.parse(a.updatedAt || ''))[0];
    if (runningHandoff) {
      liveThreadId = runningHandoff.id;
      isHandoffLive = true;
    }
  }
  const lastEntry = combined[combined.length - 1];
  const replyTargetThreadId =
    lastEntry && lastEntry.threadId !== activeThread.id && isAwaitingUserAction(lastEntry.msg)
      ? lastEntry.threadId
      : activeThread.id;

  return {
    messages: combined.map((c) => c.msg),
    messageThreadIds,
    replyTargetThreadId,
    liveThreadId,
    isHandoffLive,
  };
}
