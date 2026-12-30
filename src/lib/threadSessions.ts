import type { ChecklistItem, FileAttachment, OrchestrationTrace } from '../types.ts';

export interface ThreadDraft {
  text: string;
  files: FileAttachment[];
  /** Words picked from the chat that the message is about. */
  quote?: string;
}

export interface ThreadRunState {
  running: boolean;
  startedAt: number;
  trace: OrchestrationTrace | null;
  streamText: string;
  optimisticUserText: string | null;
  /** Files sent with that message, shown with it straight away. */
  optimisticFiles?: FileAttachment[];
}

const EMPTY_DRAFT: ThreadDraft = { text: '', files: [] };

export function draftKeyFor(threadId?: string | null, botId?: string | null): string {
  if (threadId) return `thread:${threadId}`;
  if (botId) return `bot:${botId}`;
  return 'default';
}

export function getDraft(drafts: Record<string, ThreadDraft>, key: string): ThreadDraft {
  return drafts[key] ?? EMPTY_DRAFT;
}

export function updateDraftText(
  drafts: Record<string, ThreadDraft>,
  key: string,
  next: string | ((current: string) => string),
): Record<string, ThreadDraft> {
  const cur = drafts[key] ?? EMPTY_DRAFT;
  const text = typeof next === 'function' ? next(cur.text) : next;
  if (text === cur.text) return drafts;
  if (!text && cur.files.length === 0 && !cur.quote) {
    if (!(key in drafts)) return drafts;
    const copy = { ...drafts };
    delete copy[key];
    return copy;
  }
  return { ...drafts, [key]: { ...cur, text } };
}

export function updateDraftFiles(
  drafts: Record<string, ThreadDraft>,
  key: string,
  next: FileAttachment[] | ((current: FileAttachment[]) => FileAttachment[]),
): Record<string, ThreadDraft> {
  const cur = drafts[key] ?? EMPTY_DRAFT;
  const files = typeof next === 'function' ? next(cur.files) : next;
  if (files === cur.files) return drafts;
  if (!cur.text && files.length === 0 && !cur.quote) {
    if (!(key in drafts)) return drafts;
    const copy = { ...drafts };
    delete copy[key];
    return copy;
  }
  return { ...drafts, [key]: { ...cur, files } };
}

export function updateDraftQuote(drafts: Record<string, ThreadDraft>, key: string, quote: string): Record<string, ThreadDraft> {
  const cur = drafts[key] ?? EMPTY_DRAFT;
  if ((cur.quote ?? '') === quote) return drafts;
  if (!quote && !cur.text && cur.files.length === 0) {
    const copy = { ...drafts };
    delete copy[key];
    return copy;
  }
  return { ...drafts, [key]: { text: cur.text, files: cur.files, ...(quote ? { quote } : {}) } };
}

export function startThreadRun(
  runs: Record<string, ThreadRunState>,
  threadId: string,
  optimisticUserText: string,
  now = Date.now(),
  optimisticFiles: FileAttachment[] = [],
): Record<string, ThreadRunState> {
  return {
    ...runs,
    [threadId]: {
      running: true,
      startedAt: now,
      trace: null,
      streamText: '',
      optimisticUserText,
      optimisticFiles,
    },
  };
}

export function finishThreadRun(
  runs: Record<string, ThreadRunState>,
  threadId: string,
): Record<string, ThreadRunState> {
  if (!(threadId in runs)) return runs;
  const copy = { ...runs };
  delete copy[threadId];
  return copy;
}

export function applyOrchestratorEventToRuns(
  runs: Record<string, ThreadRunState>,
  ev: {
    type?: string;
    threadId?: string;
    trace?: OrchestrationTrace;
    text?: string;
  },
  now = Date.now(),
): Record<string, ThreadRunState> {
  const threadId = ev?.threadId;
  if (!threadId) return runs;

  if (ev.type === 'run_start' || ev.type === 'step_start' || ev.type === 'step_complete' || ev.type === 'checklist') {
    const prev = runs[threadId];
    const trace = ev.trace
      ? {
          ...ev.trace,
          steps: [...(ev.trace.steps || [])],
          checklist: ev.trace.checklist?.map((item: ChecklistItem) => ({ ...item })),
        }
      : prev?.trace ?? null;
    return {
      ...runs,
      [threadId]: {
        running: true,
        // The job's own start, so every window shows the same time
        startedAt: ev.type === 'run_start' ? Date.parse(ev.trace?.startedAt ?? '') || now : prev?.startedAt ?? now,
        trace,
        streamText: prev?.streamText ?? '',
        optimisticUserText: prev?.optimisticUserText ?? null,
        optimisticFiles: prev?.optimisticFiles ?? [],
      },
    };
  }

  if (ev.type === 'stream') {
    const prev = runs[threadId];
    return {
      ...runs,
      [threadId]: {
        running: true,
        startedAt: prev?.startedAt ?? now,
        trace: prev?.trace ?? null,
        streamText: ev.text || '',
        optimisticUserText: prev?.optimisticUserText ?? null,
        optimisticFiles: prev?.optimisticFiles ?? [],
      },
    };
  }

  if (ev.type === 'run_complete' || ev.type === 'run_error') {
    return finishThreadRun(runs, threadId);
  }

  return runs;
}

/**
 * Runs of lead bots, which leave the chat free to type in while they work (lead_ack … lead_done). The chat
 * still shows them: their words, their step and the time, like any other run.
 */
export function applyBackgroundEvent(
  runs: Record<string, ThreadRunState>,
  ev: Parameters<typeof applyOrchestratorEventToRuns>[1],
  now = Date.now(),
): Record<string, ThreadRunState> {
  if (!ev.threadId) return runs;
  if (ev.type === 'lead_ack') return applyOrchestratorEventToRuns(finishThreadRun(runs, ev.threadId), { ...ev, type: 'run_start' }, now);
  if (ev.type === 'lead_done') return finishThreadRun(runs, ev.threadId);
  return applyOrchestratorEventToRuns(runs, ev, now);
}
