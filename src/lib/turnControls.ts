import type { Thread, ThreadMessage } from '../types';

export type SteerKind = 'redirect' | 'add';

export type SteerNote = NonNullable<ThreadMessage['steers']>[number];

export type ThreadMessageWithSteers = ThreadMessage;

export type ThreadWithBranch = Thread;

type NimbusTurnApi = {
  forkThread?: (
    threadId: string,
    messageId: string,
  ) => Promise<string | { threadId?: string; id?: string; thread?: ThreadWithBranch }>;
};

function getTurnApi(): NimbusTurnApi | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.nimbus as unknown as NimbusTurnApi | undefined;
}

/**
 * Mirrors section 46 `classifySteer(text)` for UI fallback when a steer
 * does not yet carry a backend-assigned `kind`.
 */
export function classifySteerLocal(text: string): SteerKind {
  const trimmed = text.trim();
  if (!trimmed) return 'redirect';
  if (
    /\b(instead|scratch that|actually|stop|forget|never\s*mind|change)\b/i.test(trimmed) ||
    /^no\s*,/i.test(trimmed) ||
    /\bno\s*,/i.test(trimmed)
  ) {
    return 'redirect';
  }
  if (/^(also|and|plus|add)\b/i.test(trimmed)) {
    return 'add';
  }
  return 'redirect';
}

export function resolveSteerKind(steer: SteerNote): SteerKind {
  return steer.kind === 'add' || steer.kind === 'redirect'
    ? steer.kind
    : classifySteerLocal(steer.text);
}

export type ReplySegment =
  | { type: 'text'; content: string }
  | { type: 'steer'; steer: SteerNote };

/**
 * Splits reply text at each add-steer's character `offset` so the steer note
 * appears inline between the before and after parts.
 */
export function splitContentByAddSteers(content: string, addSteers: SteerNote[]): ReplySegment[] {
  if (!addSteers.length) {
    return content ? [{ type: 'text', content }] : [];
  }
  const len = content.length;
  const ordered = addSteers
    .map((steer, idx) => ({
      steer,
      idx,
      pos:
        typeof steer.offset === 'number' && Number.isFinite(steer.offset)
          ? Math.max(0, Math.min(len, Math.floor(steer.offset)))
          : len,
    }))
    .sort((a, b) => a.pos - b.pos || a.idx - b.idx);

  const segments: ReplySegment[] = [];
  let cursor = 0;
  for (const item of ordered) {
    if (item.pos > cursor) {
      const chunk = content.slice(cursor, item.pos);
      if (chunk) segments.push({ type: 'text', content: chunk });
      cursor = item.pos;
    }
    segments.push({ type: 'steer', steer: item.steer });
  }
  if (cursor < len) {
    const tail = content.slice(cursor);
    if (tail) segments.push({ type: 'text', content: tail });
  }
  return segments;
}

/**
 * Calls Codex's `forkThread(threadId, messageId)` IPC when available.
 * Falls back to a local in-memory branch stub until the backend lands.
 */
export async function forkThread(
  sourceThread: ThreadWithBranch,
  messageId: string,
  resolvedTitle: string,
): Promise<{ newThreadId: string; stubThread?: ThreadWithBranch }> {
  const api = getTurnApi();
  if (api?.forkThread) {
    const res = await api.forkThread(sourceThread.id, messageId);
    const newThreadId =
      typeof res === 'string'
        ? res
        : res?.threadId || res?.id || res?.thread?.id || '';
    if (newThreadId) {
      return { newThreadId };
    }
  }

  const idx = sourceThread.messages.findIndex((m) => m.id === messageId);
  const copiedMessages = (idx >= 0 ? sourceThread.messages.slice(0, idx + 1) : sourceThread.messages).map((m) => ({
    ...m,
  }));
  const now = new Date().toISOString();
  const baseTitle = resolvedTitle.replace(/\s*\(branch\)\s*$/i, '').trim() || 'Chat';
  const stubThread: ThreadWithBranch = {
    id: `branch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    projectId: sourceThread.projectId,
    title: `${baseTitle} (branch)`,
    createdAt: now,
    updatedAt: now,
    messages: copiedMessages,
    parentThreadId: sourceThread.id,
    forkedFromMessageId: messageId,
  };
  return { newThreadId: stubThread.id, stubThread };
}
