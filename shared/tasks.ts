/**
 * Goal, roadmap and work items for a bot or team. Pure data: statuses, parsing, and small helpers
 * the lead, Studio and the file store all share. Writing the file is backend/roadmap.ts.
 */

export const TASK_STATUSES = ['queued', 'in_progress', 'for_review', 'done', 'canceled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

const STATUS_SET = new Set<string>(TASK_STATUSES);

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && STATUS_SET.has(value);
}

/** A piece of work the lead tracks, in the shape a colleague would keep a note. */
export interface WorkTask {
  id: string;
  title: string;
  status: TaskStatus;
  /** One line: what just happened or what is happening now. */
  update: string;
  goal: string;
  plan: string;
  results: string;
  /** Bot name, when a worker owns it. */
  assignee: string | null;
  handoffId: string | null;
  milestoneId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Milestone {
  id: string;
  title: string;
  status: TaskStatus;
  update: string;
  createdAt: string;
  updatedAt: string;
}

export interface Roadmap {
  /** What this bot or team is for, in a few lines. */
  goal: string;
  updatedAt: string;
  milestones: Milestone[];
  tasks: WorkTask[];
}

export const emptyRoadmap = (now: string): Roadmap => ({ goal: '', updatedAt: now, milestones: [], tasks: [] });

export const ROADMAP_LIMIT = 100_000;

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v : '').slice(0, max);
const idOf = (v: unknown, fallback: string): string => {
  const s = str(v, 80).trim();
  return /^[a-z0-9_-]{1,80}$/i.test(s) ? s : fallback;
};

function stamp(v: unknown, now: string): string {
  return typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : now;
}

function parseTask(raw: unknown, now: string, index: number): WorkTask {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    id: idOf(r.id, `task_${index + 1}`),
    title: str(r.title, 160).trim() || `Task ${index + 1}`,
    status: isTaskStatus(r.status) ? r.status : 'queued',
    update: str(r.update, 240),
    goal: str(r.goal, 4000),
    plan: str(r.plan, 4000),
    results: str(r.results, 16_000),
    assignee: str(r.assignee, 80).trim() || null,
    handoffId: str(r.handoffId, 80).trim() || null,
    milestoneId: str(r.milestoneId, 80).trim() || null,
    createdAt: stamp(r.createdAt, now),
    updatedAt: stamp(r.updatedAt, now),
  };
}

function parseMilestone(raw: unknown, now: string, index: number): Milestone {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    id: idOf(r.id, `ms_${index + 1}`),
    title: str(r.title, 160).trim() || `Milestone ${index + 1}`,
    status: isTaskStatus(r.status) ? r.status : 'queued',
    update: str(r.update, 240),
    createdAt: stamp(r.createdAt, now),
    updatedAt: stamp(r.updatedAt, now),
  };
}

/** Accepts JSON text or an object; unknown fields are dropped; broken statuses become queued. */
export function parseRoadmap(raw: unknown, now: string = new Date().toISOString()): Roadmap {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    const t = raw.trim();
    if (!t) return emptyRoadmap(now);
    try {
      value = JSON.parse(t);
    } catch {
      throw new Error('Roadmap is not valid JSON.');
    }
  }
  if (!value || typeof value !== 'object') return emptyRoadmap(now);
  const r = value as Record<string, unknown>;
  const milestones = Array.isArray(r.milestones) ? r.milestones.map((m, i) => parseMilestone(m, now, i)) : [];
  const tasks = Array.isArray(r.tasks) ? r.tasks.map((t, i) => parseTask(t, now, i)) : [];
  return {
    goal: str(r.goal, 4000),
    updatedAt: stamp(r.updatedAt, now),
    milestones,
    tasks,
  };
}

export function stringifyRoadmap(roadmap: Roadmap): string {
  return `${JSON.stringify(roadmap, null, 2)}\n`;
}

const OPEN: ReadonlySet<TaskStatus> = new Set(['queued', 'in_progress', 'for_review']);
const TERMINAL: ReadonlySet<TaskStatus> = new Set(['done', 'canceled']);

export const isOpenStatus = (s: TaskStatus): boolean => OPEN.has(s);
export const isTerminalStatus = (s: TaskStatus): boolean => TERMINAL.has(s);

export function roadmapProgress(roadmap: Roadmap): { open: number; done: number; canceled: number; total: number } {
  const total = roadmap.tasks.length;
  const done = roadmap.tasks.filter((t) => t.status === 'done').length;
  const canceled = roadmap.tasks.filter((t) => t.status === 'canceled').length;
  return { open: total - done - canceled, done, canceled, total };
}

/** A one-line milestone for the lead thread: what changed, and how many are still running. */
export function milestoneLine(task: Pick<WorkTask, 'title' | 'status' | 'update' | 'assignee'>, stillRunning: number): string {
  const who = task.assignee ? `${task.assignee}: ` : '';
  const bit = task.update.trim() || statusLabel(task.status);
  const rest = stillRunning > 0 ? ` ${stillRunning} still running.` : '';
  return `${who}${task.title} — ${bit}.${rest}`;
}

export function statusLabel(status: TaskStatus): string {
  switch (status) {
    case 'queued':
      return 'queued';
    case 'in_progress':
      return 'in progress';
    case 'for_review':
      return 'for review';
    case 'done':
      return 'done';
    case 'canceled':
      return 'canceled';
  }
}

/**
 * Short, single-line questions get a normal turn. Anything else from a lead (or in Autonomous mode)
 * starts a lead run: acknowledge at once, then work in the background.
 */
export function isShortQuestion(prompt: string): boolean {
  const t = prompt.trim();
  if (!t || t.length > 120 || t.includes('\n')) return false;
  return /[?？]$/.test(t);
}

export function shouldStartLeadRun(opts: { isLead: boolean; autonomous: boolean; prompt: string; source?: string }): boolean {
  const source = opts.source || '';
  if (source === 'handoff' || source === 'collect') return false;
  // Only a team lead goes to the background. Autonomous is about not asking permission, not about where the
  // work runs: an ordinary bot works in the chat with its live progress line, like any assistant.
  if (!opts.isLead) return false;
  return !isShortQuestion(opts.prompt);
}

/** A team lead is a bot whose template is the lead of a known team (today: Chief of Staff). */
export function isLeadTemplate(templateId: string | undefined, leadIds: readonly string[]): boolean {
  return Boolean(templateId && leadIds.includes(templateId));
}
