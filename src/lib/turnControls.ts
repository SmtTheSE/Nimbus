import type { Thread, ThreadMessage } from '../types';

export type SteerKind = 'redirect' | 'add';

export interface SteerNote {
  text: string;
  at: string;
  clientId?: string;
  kind?: SteerKind;
  offset?: number;
}

export interface QueuedMessage {
  id: string;
  text: string;
  createdAt: string;
}

export type ThreadMessageWithSteers = ThreadMessage & {
  steers?: SteerNote[];
};

export type ThreadWithBranch = Thread & {
  parentThreadId?: string | null;
  forkedFromMessageId?: string | null;
};

export type SteerTurnResult =
  | { ok: true; stubbed: boolean; messageId?: string; note: SteerNote }
  | { ok: false; stubbed: false; reason: 'not_running' | 'finishing' | 'unsupported' | string };

type RawSteerResponse =
  | { ok: true; messageId?: string; steer: SteerNote }
  | { ok: false; reason?: string }
  | void;

type NimbusTurnApi = {
  steerTurn?: (
    threadId: string,
    text: string,
    options?: { clientId?: string; offset?: number },
  ) => Promise<RawSteerResponse>;
  forkThread?: (
    threadId: string,
    messageId: string,
  ) => Promise<string | { threadId?: string; id?: string; thread?: ThreadWithBranch }>;
};

function getTurnApi(): NimbusTurnApi | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.nimbus as unknown as NimbusTurnApi | undefined;
}

export function makeClientId(): string {
  return `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function makeQueuedMessage(text: string): QueuedMessage {
  const id = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  return { id, text: text.trim(), createdAt: new Date().toISOString() };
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

/**
 * Returns only those local/live steer notes that have NOT yet appeared in `persisted`.
 * Matches by `clientId` first, then by trimmed text (allowing timestamp differences).
 */
export function filterUnpersistedSteers(local: SteerNote[], persisted: SteerNote[]): SteerNote[] {
  if (!local.length || !persisted.length) return local;
  const persistedIds = new Set(persisted.map((s) => s.clientId).filter(Boolean));
  const persistedTextCounts = new Map<string, number>();
  for (const s of persisted) {
    const key = s.text.trim();
    persistedTextCounts.set(key, (persistedTextCounts.get(key) || 0) + 1);
  }
  const out: SteerNote[] = [];
  for (const note of local) {
    if (note.clientId && persistedIds.has(note.clientId)) continue;
    const key = note.text.trim();
    const remaining = persistedTextCounts.get(key) || 0;
    if (remaining > 0) {
      persistedTextCounts.set(key, remaining - 1);
      continue;
    }
    out.push(note);
  }
  return out;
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
 * Calls Codex's `steerTurn(threadId, text)` IPC when available.
 * Honors `{ ok: false, reason }` and uses backend-returned `messageId` and `steer.at`.
 */
export async function steerTurn(
  threadId: string,
  text: string,
  opts?: { clientId?: string; offset?: number },
): Promise<SteerTurnResult> {
  const trimmed = text.trim();
  const clientId = opts?.clientId || makeClientId();
  const fallbackKind = classifySteerLocal(trimmed);
  const api = getTurnApi();

  if (api?.steerTurn) {
    const offset = typeof opts?.offset === 'number' && Number.isSafeInteger(opts.offset) && opts.offset >= 0 ? opts.offset : undefined;
    const res = await api.steerTurn(threadId, trimmed, { clientId, offset });
    if (res && typeof res === 'object' && 'ok' in res) {
      if (!res.ok) {
        return { ok: false, stubbed: false, reason: res.reason || 'unsupported' };
      }
      const s = res.steer;
      return {
        ok: true,
        stubbed: false,
        messageId: res.messageId,
        note: {
          text: s?.text ?? trimmed,
          at: s?.at ?? new Date().toISOString(),
          clientId: s?.clientId ?? clientId,
          kind: s?.kind ?? fallbackKind,
          offset: typeof s?.offset === 'number' ? s.offset : opts?.offset,
        },
      };
    }
    return {
      ok: true,
      stubbed: false,
      note: {
        text: trimmed,
        at: new Date().toISOString(),
        clientId,
        kind: fallbackKind,
        offset: opts?.offset,
      },
    };
  }

  return {
    ok: true,
    stubbed: true,
    note: {
      text: trimmed,
      at: new Date().toISOString(),
      clientId,
      kind: fallbackKind,
      offset: fallbackKind === 'redirect' ? 0 : opts?.offset,
    },
  };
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
