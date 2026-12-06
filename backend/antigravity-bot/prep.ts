/**
 * Prep check the bot reads before it acts.
 *
 * Same idea as Grok's own reminder of what is already done and what is still open:
 * the note is for the bot, not a list to read back. Each line is done or open.
 */

import { needsLookup } from '../../shared/lookup.ts';

export interface PrepChecklistLine {
  id: string;
  content: string;
  status: string;
}

export interface PrepInput {
  memory?: string;
  aboutMe?: string;
  integrations?: readonly string[];
  checklist?: readonly PrepChecklistLine[];
  pendingApproval?: boolean;
  pendingQuestion?: boolean;
  /** The user's message this turn: research stays open only when it asks for outside facts. */
  prompt?: string;
}

export interface PrepItem {
  id: 'memory' | 'about-you' | 'tools' | 'job-list' | 'hold' | 'research' | 'verify' | 'already-done';
  state: 'done' | 'open';
  detail: string;
}

function clip(text: string, max = 160): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** The last few dated lines under a "Work log" heading, if the memory has one. */
function workLog(memory: string): string[] {
  const match = memory.match(/##\s*work log\s*([\s\S]*?)(?:\n##\s|$)/i);
  if (!match) return [];
  return match[1]
    .split('\n')
    .map((line) => line.replace(/^[-*]\s*/, '').trim())
    .filter(Boolean)
    .slice(-3)
    .map((line) => clip(line, 80));
}

/** A checklist saved on a message, when the stored trace actually has one. */
export function checklistFrom(value: unknown): PrepChecklistLine[] | undefined {
  if (!value || typeof value !== 'object' || !('checklist' in value)) return undefined;
  const list = (value as { checklist?: unknown }).checklist;
  if (!Array.isArray(list)) return undefined;
  const rows = list.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as { id?: unknown; content?: unknown; status?: unknown };
    if (typeof row.id !== 'string' || typeof row.content !== 'string' || typeof row.status !== 'string') return [];
    return [{ id: row.id, content: row.content, status: row.status }];
  });
  return rows.length ? rows : undefined;
}

/** Important prep for this turn, each marked done or still open. */
export function buildPrep(input: PrepInput = {}): PrepItem[] {
  const lookup = needsLookup(input.prompt);
  const memory = (input.memory || '').trim();
  const about = (input.aboutMe || '').trim();
  const tools = (input.integrations || []).map((name) => name.trim()).filter(Boolean).slice(0, 8);
  const list = input.checklist || [];
  const openJobs = list.filter((item) => item.status === 'pending' || item.status === 'in_progress');
  const log = workLog(memory);

  let holdDetail = 'nothing is waiting on you';
  if (input.pendingApproval) holdDetail = 'an outward step is waiting on your OK. Do not try another way';
  else if (input.pendingQuestion) holdDetail = 'you already asked something. The next message is the answer';

  let jobState: PrepItem['state'] = 'done';
  let jobDetail = 'no multi-part list yet. Start one only if this job has 3 or more parts';
  if (list.length && openJobs.length === 0) {
    jobDetail = 'every part of the current list is finished or dropped';
  } else if (openJobs.length) {
    jobState = 'open';
    jobDetail = openJobs
      .slice(0, 4)
      .map((item) => `${item.id} ${item.status === 'in_progress' ? 'doing' : 'waiting'}`)
      .join(', ');
  }

  return [
    {
      id: 'memory',
      state: memory ? 'done' : 'open',
      detail: memory ? 'preferences are on file. Follow them' : 'no saved preferences yet',
    },
    {
      id: 'about-you',
      state: about ? 'done' : 'open',
      detail: about ? 'shared notes about the user are loaded' : 'shared memory is empty',
    },
    {
      id: 'tools',
      state: tools.length ? 'done' : 'open',
      detail: tools.length ? tools.join(', ') : 'no extra apps connected. Use nimbus-os-control',
    },
    { id: 'job-list', state: jobState, detail: jobDetail },
    { id: 'hold', state: input.pendingApproval || input.pendingQuestion ? 'open' : 'done', detail: holdDetail },
    lookup
      ? { id: 'research', state: 'open', detail: 'this asks for outside or recent facts: look them up first and answer only from what you read; if unconfirmed, say so' }
      : { id: 'research', state: 'done', detail: 'not needed for this job: work from what you have and what your tools return, and do not search the web unless the job turns out to need a fact you lack' },
    {
      id: 'verify',
      state: 'open',
      detail: 'still open until you have checked the file, event, or command yourself',
    },
    {
      id: 'already-done',
      state: log.length ? 'done' : 'open',
      detail: log.length ? `do not redo: ${log.join(' | ')}` : 'no finished jobs written down yet. After this job, add one work-log line',
    },
  ];
}

export interface PrepFormatOptions {
  /** One line, for a CLI rules string that has a tight length cap. */
  compact?: boolean;
  continuing?: boolean;
}

/** The note injected into the turn. Compact form stays short enough for the Grok CLI rules cap. */
export function formatPrepReminder(items: readonly PrepItem[], opts: PrepFormatOptions = {}): string {
  const head = opts.continuing ? 'This thread is continuing.' : 'This is a new thread.';
  const lines = items.map((item) => `${item.id}: ${item.state} — ${item.detail}`);
  if (opts.compact) {
    let text = `Prep (for you, do not read this back). ${head} Progress: plain words; at most 5 milestones for jobs with 3+ parts.`;
    // A large memory or tool list must never cut off an approval hold or the verification reminder.
    const ordered = [...items.filter((item) => item.id === 'hold' || item.id === 'verify'), ...items.filter((item) => item.id !== 'hold' && item.id !== 'verify')];
    for (const item of ordered) {
      const line = ` ${item.id}: ${item.state} — ${item.detail};`;
      if (text.length + line.length <= 700) text += line;
    }
    return text;
  }
  return [
    '<prep>',
    `${head} This is for you, before you act. Do not read this list back unless asked. A done line stays done. An open line that the job needs gets done first. verify stays open until you have checked the result. Progress labels use everyday words, no tool names or paths; at most 5 milestones for jobs with 3 or more parts.`,
    ...lines.map((line) => `- ${line}`),
    '</prep>',
  ].join('\n');
}
