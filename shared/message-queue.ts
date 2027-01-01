/**
 * Shared types and pure FIFO helpers for Nimbus's crash-safe per-thread message queue.
 * Zero Node/DOM dependencies so backend, Electron, and renderer share one contract.
 */

export type QueueItemState = 'queued' | 'running' | 'paused';

export type QueueReorderDirection = 'up' | 'down';
export type QueueMoveDirection = QueueReorderDirection;

export interface QueueItem {
  id: string;
  clientId: string;
  threadId: string;
  projectId: string;
  text: string;
  /** Alias of `text` for renderer components that read `item.prompt`. */
  prompt?: string;
  files?: string[];
  seq: number;
  state: QueueItemState;
  createdAt: string;
  recoveredAfterRestart?: boolean;
}

export interface QueueSnapshot {
  threadId: string;
  paused: boolean;
  items: QueueItem[];
}

export type QueueActionResult =
  | QueueSnapshot
  | { ok: boolean; snapshot?: QueueSnapshot; item?: QueueItem; error?: string };

export interface QueueBridgeApi {
  queueList?: (threadId: string) => Promise<QueueSnapshot>;
  queueEnqueue?: (payload: {
    clientId?: string;
    threadId: string;
    projectId?: string;
    text?: string;
    prompt?: string;
    files?: string[];
    source?: string;
  }) => Promise<QueueActionResult>;
  queueCancel?: (idOrPayload: string | { id: string }) => Promise<QueueActionResult>;
  queueReorder?: (threadId: string, id: string, direction: QueueReorderDirection) => Promise<QueueActionResult>;
  queueSetPaused?: (threadId: string, paused: boolean) => Promise<QueueActionResult>;
  queueSendNow?: (idOrPayload: string | { threadId?: string; id: string }) => Promise<QueueActionResult>;
  onQueueUpdated?: (cb: (snapshot: QueueSnapshot) => void) => () => void;
}

/** Returns a new array sorted in strict FIFO order (ascending seq, then createdAt, then id). */
export function sortFifo(items: readonly QueueItem[]): QueueItem[] {
  return [...items].sort((a, b) => {
    if (a.seq !== b.seq) return a.seq - b.seq;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * Moves a non-running queue item one slot up or down in FIFO order within its thread.
 * Running items stay pinned at the head; returns a new sorted array with updated `seq` numbers.
 */
export function moveQueueItem(items: readonly QueueItem[], id: string, dir: QueueMoveDirection): QueueItem[] {
  const sorted = sortFifo(items).map((item) => ({ ...item, ...(item.files ? { files: [...item.files] } : {}) }));
  const index = sorted.findIndex((item) => item.id === id);
  if (index < 0) return sorted;
  const current = sorted[index];
  if (current.state === 'running') return sorted;

  const targetIndex = dir === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= sorted.length) return sorted;
  const neighbor = sorted[targetIndex];
  if (neighbor.state === 'running' || neighbor.threadId !== current.threadId) return sorted;

  // Swap positions and exchange seq values so FIFO ordering persists cleanly.
  const currentSeq = current.seq;
  const neighborSeq = neighbor.seq;
  if (currentSeq === neighborSeq) {
    sorted[index] = neighbor;
    sorted[targetIndex] = current;
    const minSeq = Math.min(...sorted.map((x) => x.seq));
    return sorted.map((item, i) => ({ ...item, seq: minSeq + i }));
  }
  sorted[index] = { ...neighbor, seq: currentSeq };
  sorted[targetIndex] = { ...current, seq: neighborSeq };
  return sortFifo(sorted);
}
