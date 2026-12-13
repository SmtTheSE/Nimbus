/**
 * The job checklist a person sees during a long turn.
 *
 * The contract: the model keeps a short list of the parts of the job,
 * the user sees that list (not each tool call), and a status change does not throw away the wording.
 * Statuses are pending, in_progress, completed, cancelled. One in-progress line is the milestone.
 */

export type ChecklistStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

export interface ChecklistItem {
  id: string;
  content: string;
  status: ChecklistStatus;
}

interface ChecklistUpdate {
  id: string;
  /** Null when the line only changes status. The previous sentence stays. */
  content: string | null;
  status: ChecklistStatus;
}

const BLOCK_RE = /<checklist\b([^>]*)>([\s\S]*?)<\/checklist>/gi;
const LINE_RE = /^\s*[-*]\s+\[([^\]]*)\]\s+(.+?)\s*$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const CONTENT_MAX = 180;

const STATUS_WORDS: Record<string, ChecklistStatus> = {
  '': 'pending',
  pending: 'pending',
  '>': 'in_progress',
  in_progress: 'in_progress',
  x: 'completed',
  completed: 'completed',
  done: 'completed',
  '-': 'cancelled',
  cancelled: 'cancelled',
  canceled: 'cancelled',
};

function statusOf(mark: string): ChecklistStatus | null {
  return STATUS_WORDS[mark.trim().toLowerCase()] ?? null;
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

function cleanContent(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, CONTENT_MAX);
}

/** One checklist line. Returns null when the line is not a task. */
function parseLine(line: string): ChecklistUpdate | null {
  const match = LINE_RE.exec(line);
  if (!match) return null;
  const status = statusOf(match[1]);
  if (!status) return null;
  const rest = match[2].trim();
  const pipe = rest.indexOf('|');
  let id: string;
  let content: string | null;
  if (pipe >= 0) {
    id = rest.slice(0, pipe).trim();
    const words = cleanContent(rest.slice(pipe + 1));
    content = words || null;
  } else if (ID_RE.test(rest)) {
    id = rest;
    content = null;
  } else {
    content = cleanContent(rest);
    id = slug(content);
  }
  if (!ID_RE.test(id)) return null;
  return { id, content, status };
}

function parseBlock(attrs: string, body: string): { merge: boolean; updates: ChecklistUpdate[] } | null {
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  const updates: ChecklistUpdate[] = [];
  for (const line of lines) {
    const update = parseLine(line);
    if (!update) return null; // a garbled block is not a new plan
    updates.push(update);
  }
  const ids = new Set<string>();
  for (const update of updates) {
    if (ids.has(update.id)) return null;
    ids.add(update.id);
  }
  return { merge: /\bmerge\b/i.test(attrs), updates };
}

/**
 * Apply one block to the list.
 * A normal block replaces the list. A status-only block merges, so the sentences survive
 * when the model forgets to repeat them (otherwise a status update would wipe the wording).
 * A duplicate id or a line that is not a task leaves the previous list untouched.
 */
export function applyChecklist(state: readonly ChecklistItem[], attrs: string, body: string): ChecklistItem[] {
  const parsed = parseBlock(attrs, body);
  if (!parsed) return state.slice();
  const { updates } = parsed;
  const byId = new Map(state.map((item) => [item.id, item]));
  const statusOnly = updates.length > 0 && updates.every((u) => u.content === null && byId.has(u.id));
  const merge = parsed.merge || statusOnly;
  if (!merge) {
    return updates.map((u) => ({ id: u.id, content: u.content || u.id, status: u.status }));
  }
  const next = state.map((item) => ({ ...item }));
  for (const update of updates) {
    const existing = next.find((item) => item.id === update.id);
    if (existing) {
      if (update.content) existing.content = update.content;
      existing.status = update.status;
    } else {
      next.push({ id: update.id, content: update.content || update.id, status: update.status });
    }
  }
  return next;
}

/** Fold every checklist block in planner text, in order. Later blocks update earlier ones. */
export function foldChecklist(texts: readonly string[], initial: readonly ChecklistItem[] = []): ChecklistItem[] {
  let state: ChecklistItem[] = initial.map((item) => ({ ...item }));
  for (const text of texts) {
    BLOCK_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = BLOCK_RE.exec(text))) {
      state = applyChecklist(state, match[1] || '', match[2] || '');
    }
    // "- [x] setup" lines outside a block move the marks too, so the list keeps up with the words
    BLOCK_RE.lastIndex = 0;
    state = applyBareSteps(state, text.replace(BLOCK_RE, ''));
  }
  return state;
}

/** Remove checklist blocks from a reply. An unclosed block is cut off so the markup never shows. */
export function stripChecklist(text: string, known: readonly ChecklistItem[] = []): string {
  BLOCK_RE.lastIndex = 0;
  const closed = text.replace(BLOCK_RE, '');
  const open = closed.search(/<checklist\b/i);
  const cut = (open >= 0 ? closed.slice(0, open) : closed)
    // A checklist written as a code block instead of a <checklist> block is progress too, not the answer
    .replace(/```[a-z]*\n((?:[ \t]*[-*][ \t]+\[[^\]\n]*\][^\n]*\n?)+)```\n?/gi, '');
  return stripLooseChecklist(cut, new Set(known.map((i) => i.id))).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// A step written outside a <checklist> block: "- [x] setup | Set up the project", also several on one line
// ("• [x] setup | … • [>] assets | …"). The "id | words" shape is what tells it apart from a to-do list.
const LOOSE_ITEM_RE =
  /(?:^|[ \t])(?:[-*•][ \t]*)?\[(x|X| |>|-|done|pending|in_progress|completed|cancelled)?\][ \t]*([A-Za-z0-9][A-Za-z0-9_.:-]{0,63})[ \t]*\|[ \t]*(.*?)(?=[ \t]*(?:[-*•][ \t]*)?\[(?:x|X| |>|-|done|pending|in_progress|completed|cancelled)?\][ \t]*[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}[ \t]*\||\n|$)/g;

/** The steps a reply wrote as loose lines instead of a <checklist> block, in order. */
export function looseChecklist(text: string): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  for (const m of String(text || '').matchAll(LOOSE_ITEM_RE)) {
    const status = statusOf(m[1] ?? '') ?? 'pending';
    const content = cleanContent(m[3] || '') || m[2];
    if (!items.some((i) => i.id === m[2])) items.push({ id: m[2], content, status });
  }
  return items;
}

// A status-only step written outside a block: "- [x] heresy", "- [>] publications". One id, no words.
const BARE_STEP_RE = /^[ \t]*[-*•][ \t]*\[(x|X| |>|-)?\][ \t]*([A-Za-z0-9][A-Za-z0-9_.:-]{0,63})[ \t]*$/;
// The last line of a reply still streaming in, cut inside its mark: "- [", "- [>"
const HALF_STEP_RE = /\n?[ \t]*[-*•][ \t]*\[[^\]\n]{0,12}$/;

/**
 * Runs of status-only lines that are progress, not a to-do list the user asked for:
 * the run uses a progress-only mark (> doing, - dropped), or every id is already on the live list.
 */
function bareRuns(text: string, known: ReadonlySet<string>): { lines: Set<number>; steps: { id: string; status: ChecklistStatus }[] } {
  const all = String(text || '').split('\n');
  const lines = new Set<number>();
  const steps: { id: string; status: ChecklistStatus }[] = [];
  for (let i = 0; i < all.length; ) {
    const run: { at: number; mark: string; id: string }[] = [];
    let m: RegExpExecArray | null;
    while (i < all.length && (m = BARE_STEP_RE.exec(all[i]))) {
      run.push({ at: i, mark: m[1] ?? '', id: m[2] });
      i++;
    }
    if (!run.length) {
      i++;
      continue;
    }
    if (run.some((r) => r.mark === '>' || r.mark === '-') || run.every((r) => known.has(r.id))) {
      for (const r of run) {
        lines.add(r.at);
        steps.push({ id: r.id, status: statusOf(r.mark) ?? 'pending' });
      }
    }
  }
  return { lines, steps };
}

/** Apply loose status-only steps to the list. A new id joins the list under its own name. */
export function applyBareSteps(state: readonly ChecklistItem[], text: string): ChecklistItem[] {
  const next = state.map((item) => ({ ...item }));
  for (const step of bareRuns(text, new Set(state.map((i) => i.id))).steps) {
    const existing = next.find((item) => item.id === step.id);
    if (existing) existing.status = step.status;
    else next.push({ id: step.id, content: step.id.replace(/[-_.:]+/g, ' ').replace(/^\p{Ll}/u, (c) => c.toUpperCase()), status: step.status });
  }
  return next;
}

/** Remove loose step lines: the chat shows progress in words, never "[x] setup | …" or "- [>] setup". */
function stripLooseChecklist(text: string, known: ReadonlySet<string> = new Set()): string {
  const { lines } = bareRuns(text, known);
  text = text
    .split('\n')
    .filter((_, i) => !lines.has(i))
    .join('\n')
    .replace(HALF_STEP_RE, '');
  if (!looseChecklist(text).length) return text;
  return text
    .replace(LOOSE_ITEM_RE, '')
    .split('\n')
    // A bare "- [x] setup" beside them is a step of the same list
    .filter((line) => (!/^[ \t]*[-*•]?[ \t]*$/.test(line) || line === '') && !/^[ \t]*[-*•][ \t]*\[(?:x|X| |>|-)?\][ \t]*[\w.:-]+[ \t]*$/.test(line))
    .join('\n');
}

const lowerFirst = (s: string) => s.replace(/^\p{Lu}(?![\p{Lu}\d])/u, (c) => c.toLowerCase());
const joinSteps = (steps: string[]) =>
  steps.length <= 1 ? steps.join('') : `${steps.slice(0, -1).join(', ')}, then ${steps[steps.length - 1]}`;

/**
 * Where a long job stands, in plain words, as a person would say it:
 * "Done so far: set up the project. Now I'm on: extract the logos. After that: build the page, then test it."
 * Null when there is no list.
 */
export function progressReport(items: readonly ChecklistItem[]): string | null {
  const live = items.filter((i) => i.status !== 'cancelled');
  if (!live.length) return null;
  const words = (list: ChecklistItem[]) => list.map((i) => lowerFirst(i.content.replace(/[.!?]+$/, '')));
  const done = words(live.filter((i) => i.status === 'completed'));
  const now = words(live.filter((i) => i.status === 'in_progress'));
  const later = words(live.filter((i) => i.status === 'pending'));
  const parts: string[] = [];
  if (done.length) parts.push(`Done so far: ${joinSteps(done)}.`);
  if (now.length) parts.push(`Now I'm on: ${joinSteps(now)}.`);
  if (later.length) parts.push(`${now.length || done.length ? 'After that' : 'Next'}: ${joinSteps(later)}.`);
  if (!later.length && !now.length) return null; // all done: the reply is the news
  return parts.join(' ');
}

/**
 * The one line to show while the job is still going.
 * The in-progress part, or how many parts are done when none is current.
 * Null when the list is empty or every part has finished: the reply is the news.
 */
export function milestoneLine(items: readonly ChecklistItem[]): string | null {
  if (!items.length) return null;
  const current = items.find((item) => item.status === 'in_progress');
  if (current) return current.content;
  if (items.some((item) => item.status === 'pending')) {
    const done = items.filter((item) => item.status === 'completed').length;
    return `${done} of ${items.length} done`;
  }
  return null;
}

const MARK: Record<ChecklistStatus, string> = {
  pending: '○',
  in_progress: '▶',
  completed: '✓',
  cancelled: '–',
};

/** Plain checklist for a terminal, the same list the Studio card shows. */
export function formatChecklist(items: readonly ChecklistItem[]): string {
  return items.map((item) => `  ${MARK[item.status]} ${item.content}`).join('\n');
}

export function checklistKey(items: readonly ChecklistItem[]): string {
  return items.map((item) => `${item.id}\0${item.status}\0${item.content}`).join('\n');
}
