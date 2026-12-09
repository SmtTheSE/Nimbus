/**
 * "While you were away": one card, built on this computer with no model and no tokens, when you
 * come back after a while. What each bot posted, what is waiting for you, and which routines failed.
 * Pure: the main process passes the saved state; Studio shows the result.
 */

export interface RecapMessage {
  id: string;
  role: string;
  content: string;
  createdAt: string;
}

export interface RecapThread {
  id: string;
  projectId: string;
  title: string;
  messages: readonly RecapMessage[];
}

export interface RecapRoutine {
  id: string;
  name: string;
  history?: readonly { status: string; startedAt: string; finishedAt: string | null; reason?: string; threadId?: string }[];
}

export interface RecapInput {
  since: number;
  now: number;
  projects: readonly { id: string; name: string }[];
  threads: readonly RecapThread[];
  routines: readonly RecapRoutine[];
  /** Approval cards still open (tool asks), by thread when known. */
  pendingApprovals?: readonly { threadId?: string; label: string }[];
}

export interface RecapBotLine {
  projectId: string;
  name: string;
  threadId: string;
  threadTitle: string;
  replies: number;
  preview: string;
}

export interface RecapNeed {
  kind: 'approval' | 'routine';
  label: string;
  threadId?: string;
}

export interface RecapFailure {
  routineId: string;
  name: string;
  reason: string;
  threadId?: string;
}

export interface AwayRecap {
  since: string;
  until: string;
  awayMs: number;
  headline: string;
  bots: RecapBotLine[];
  needsYou: RecapNeed[];
  failed: RecapFailure[];
  routinesDone: number;
}

export const DEFAULT_RECAP_AFTER_MINUTES = 30;
const MAX_BOTS = 6;
const MAX_NEEDS = 5;

/** "2h 10m", "45m", "1d 3h". */
export function awayWords(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? `${h}h ${min % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

/** First readable line of a reply: no markdown marks, no report blocks, at most `max` characters. */
export function previewLine(content: string, max = 120): string {
  const text = String(content || '')
    .replace(/<([a-z-]+)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[#>*-]+|\d+\.)\s*/, '').replace(/[*_`~]+/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim())
    .find((l) => l.length > 0) ?? '';
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

const after = (iso: string | null | undefined, since: number) => {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) && t > since;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function buildAwayRecap(input: RecapInput): AwayRecap | null {
  const { since, now } = input;
  const names = new Map(input.projects.map((p) => [p.id, p.name]));

  // Per bot: its replies since you left, and the thread with the latest one
  const byBot = new Map<string, RecapBotLine & { latestAt: number }>();
  for (const t of input.threads) {
    const fresh = t.messages.filter((m) => m.role === 'assistant' && after(m.createdAt, since) && m.content.trim());
    if (!fresh.length) continue;
    const last = fresh[fresh.length - 1];
    const at = Date.parse(last.createdAt);
    const cur = byBot.get(t.projectId);
    const replies = (cur?.replies ?? 0) + fresh.length;
    if (!cur || at > cur.latestAt) {
      byBot.set(t.projectId, {
        projectId: t.projectId,
        name: names.get(t.projectId) || 'A bot',
        threadId: t.id,
        threadTitle: t.title,
        replies,
        preview: previewLine(last.content),
        latestAt: at,
      });
    } else cur.replies = replies;
  }
  const bots = [...byBot.values()]
    .sort((a, b) => b.latestAt - a.latestAt)
    .slice(0, MAX_BOTS)
    .map(({ latestAt: _l, ...rest }) => rest);

  const needsYou: RecapNeed[] = (input.pendingApprovals ?? []).map((a) => ({ kind: 'approval' as const, label: a.label, ...(a.threadId ? { threadId: a.threadId } : {}) }));
  const failed: RecapFailure[] = [];
  let routinesDone = 0;
  for (const r of input.routines) {
    // Latest run per routine that started while you were away
    const run = (r.history ?? []).find((h) => after(h.startedAt, since));
    if (!run) continue;
    if (run.status === 'succeeded') routinesDone++;
    else if (run.status === 'failed' || run.status === 'interrupted') {
      failed.push({ routineId: r.id, name: r.name, reason: previewLine(run.reason || 'It stopped without saying why.', 140), ...(run.threadId ? { threadId: run.threadId } : {}) });
    } else if (run.status === 'needs_approval' || run.status === 'needs_input') {
      needsYou.push({ kind: 'routine', label: `${r.name} ${run.status === 'needs_approval' ? 'needs your OK' : 'has a question'}`, ...(run.threadId ? { threadId: run.threadId } : {}) });
    }
  }

  if (!bots.length && !needsYou.length && !failed.length && !routinesDone) return null;

  const parts: string[] = [];
  if (bots.length) parts.push(`${plural(bots.length, 'bot')} posted results`);
  if (routinesDone && !bots.length) parts.push(`${plural(routinesDone, 'routine')} ran`);
  if (needsYou.length) parts.push(`${needsYou.length} ${needsYou.length === 1 ? 'thing needs' : 'things need'} you`);
  if (failed.length) parts.push(`${plural(failed.length, 'routine')} failed`);

  return {
    since: new Date(since).toISOString(),
    until: new Date(now).toISOString(),
    awayMs: now - since,
    headline: parts.join(', ').replace(/^./, (c) => c.toUpperCase()),
    bots,
    needsYou: needsYou.slice(0, MAX_NEEDS),
    failed: failed.slice(0, MAX_NEEDS),
    routinesDone,
  };
}
