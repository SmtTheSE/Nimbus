import type { Thread, ThreadMessage } from '../types';

export interface SteerNote {
  text: string;
  at: string;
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

type NimbusTurnApi = {
  steerTurn?: (threadId: string, text: string) => Promise<{ ok?: boolean } | void>;
  forkThread?: (threadId: string, messageId: string) => Promise<string | { threadId?: string; id?: string; thread?: ThreadWithBranch }>;
};

function getTurnApi(): NimbusTurnApi | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.nimbus as unknown as NimbusTurnApi | undefined;
}

export function makeQueuedMessage(text: string): QueuedMessage {
  const id = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  return { id, text: text.trim(), createdAt: new Date().toISOString() };
}

/**
 * Calls Codex's `steerTurn(threadId, text)` IPC when available.
 * Falls back to a local stub until the backend lands so the UI can show
 * inline steer notes immediately.
 */
export async function steerTurn(
  threadId: string,
  text: string,
): Promise<{ ok: boolean; stubbed: boolean; note: SteerNote }> {
  const trimmed = text.trim();
  const note: SteerNote = { text: trimmed, at: new Date().toISOString() };
  const api = getTurnApi();
  if (api?.steerTurn) {
    await api.steerTurn(threadId, trimmed);
    return { ok: true, stubbed: false, note };
  }
  return { ok: true, stubbed: true, note };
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
