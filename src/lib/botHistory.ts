import type { Thread, ThreadMessage } from '../types.ts';
import { withoutUncheckedNote } from '../../shared/old-notes.ts';
import { fileKindOf, isResultType, stripFileTags } from '../../shared/output-files.ts';
import { replyNeedsUser, STALE_PENDING_MS } from './botStatus.ts';
import { wordsOf } from './exchange.ts';
import { handoffWords } from './handoffLines.ts';
import { pathsMadeBy } from './madeFiles.ts';

export type JobOutcome = 'done' | 'working' | 'waiting' | 'stopped' | 'failed' | 'unanswered';

/** One thing a bot was asked to do, and how it ended. */
export interface BotJob {
  /** The message that asked for it: opening it shows the request and the answer below. */
  messageId: string;
  threadId: string;
  title: string;
  result: string;
  at: string;
  outcome: JobOutcome;
  files: string[];
  /** How many times in a row the same request ran, for routines. */
  runs: number;
}

/** The first line with words in it, without Markdown marks. */
export function firstLine(text: string): string {
  for (const line of text.split('\n')) {
    const plain = line
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/, '')
      .replace(/\*\*|__|`/g, '')
      .trim();
    if (/[\p{L}\p{N}]/u.test(plain)) return plain;
  }
  return '';
}

/** "Want me to…?", posted on its own: not an answer to the request above it. */
function isOffer(message: ThreadMessage): boolean {
  return Boolean((message.orchestration as { offers?: unknown[] } | null | undefined)?.offers?.length);
}

function outcomeOf(replies: ThreadMessage[], latest: boolean, now: number): JobOutcome {
  const reply = replies.findLast((m) => !m.handoff && !isOffer(m)) ?? replies.at(-1);
  if (!reply) return 'unanswered';
  const turn = reply.orchestration?.antigravity;
  if (turn?.cancelled) return 'stopped';
  if (turn?.failed || reply.orchestration?.qc?.status === 'error') return 'failed';
  // Only the last request of a chat can still be waiting or running
  if (latest && replyNeedsUser(reply)) return 'waiting';
  // Still marked as running long after, or when the chat moved on: its result never came
  if (turn?.pending) return latest && now - Date.parse(reply.createdAt) < STALE_PENDING_MS ? 'working' : 'unanswered';
  return 'done';
}

/** Everything one bot was asked, newest first, read from its saved chats. */
export function botJobs(threads: Thread[], botId: string, now = Date.now()): BotJob[] {
  const jobs: (BotJob & { routine: boolean })[] = [];
  for (const thread of threads) {
    if (thread.projectId !== botId) continue;
    const turns: { ask: ThreadMessage; replies: ThreadMessage[] }[] = [];
    for (const message of thread.messages) {
      if (message.role === 'user' && !message.aside) turns.push({ ask: message, replies: [] });
      else if (message.role === 'assistant' && message.kind !== 'compaction') turns.at(-1)?.replies.push(message);
    }
    turns.forEach(({ ask, replies }, i) => {
      const words = ask.handoff ? handoffWords(ask.content, ask.handoff) : wordsOf(ask.content);
      // The last word is the result: long work is first answered with "on it", and the result lands later
      const said = replies.findLast((m) => !m.handoff && !isOffer(m) && m.content.trim()) ?? replies.findLast((m) => m.content.trim());
      jobs.push({
        messageId: ask.id,
        threadId: thread.id,
        title: firstLine(words).replace(/^Goal:\s*(?=\S)/, '') || ask.attachments?.map((file) => file.name).join(', ') || thread.title,
        result: firstLine(stripFileTags(withoutUncheckedNote(said?.content ?? ''))),
        at: ask.createdAt,
        outcome: outcomeOf(replies, i === turns.length - 1, now),
        files: [...new Set(replies.flatMap(pathsMadeBy))],
        runs: 1,
        routine: replies.some((m) => Boolean((m.orchestration as { routineRunId?: string } | null | undefined)?.routineRunId)),
      });
    });
  }
  jobs.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const rows: typeof jobs = [];
  for (const job of jobs) {
    const newer = rows.at(-1);
    // A routine that ran again with nothing to show is one row, so it does not bury the other work
    if (newer?.routine && job.routine && newer.threadId === job.threadId && newer.title === job.title && newer.outcome === job.outcome && dayOf(newer.at) === dayOf(job.at) && !job.files.length) newer.runs++;
    else rows.push(job);
  }
  return rows.map(({ routine: _, ...job }) => job);
}

function dayOf(at: string | number): number {
  return new Date(at).setHours(0, 0, 0, 0);
}

/** Jobs under the day they were asked, in the order given. */
export function byDay(jobs: BotJob[], now = Date.now()): { label: string; jobs: BotJob[] }[] {
  const today = dayOf(now);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const days: { day: number; label: string; jobs: BotJob[] }[] = [];
  for (const job of jobs) {
    const day = dayOf(job.at);
    if (days.at(-1)?.day !== day) {
      const label = day === today ? 'Today' : day === yesterday.getTime() ? 'Yesterday' : Number.isNaN(day) ? 'Earlier'
        : new Date(day).toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(new Date(day).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) });
      days.push({ day, label, jobs: [] });
    }
    days.at(-1)!.jobs.push(job);
  }
  return days;
}

export type LibraryGroup = 'pictures' | 'documents' | 'other';

export function libraryGroupOf(name: string): LibraryGroup {
  const kind = fileKindOf(name);
  if (kind === 'image') return 'pictures';
  // Code is text too, but nobody looks for it under documents
  return kind === 'document' || (kind === 'text' && isResultType(name)) ? 'documents' : 'other';
}

/** Every word typed is somewhere in the texts. */
export function matches(query: string, ...texts: string[]): boolean {
  const all = texts.join('\n').toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => all.includes(word));
}
