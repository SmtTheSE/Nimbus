/**
 * Crash-safe per-thread FIFO message queue persisted to <dataDir>/message-queue.json
 * via atomic fsync + .bak (backend/durable-file.ts).
 */
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { readDurable, writeDurable } from './durable-file.ts';
import {
  moveQueueItem,
  sortFifo,
  type QueueItem,
  type QueueItemState,
  type QueueMoveDirection,
  type QueueSnapshot,
} from '../shared/message-queue.ts';

export const MESSAGE_QUEUE_FILE = 'message-queue.json';

interface PersistedMessageQueue {
  version: 1;
  nextSeq: number;
  pausedThreads: string[];
  items: QueueItem[];
}

export interface EnqueueMessageInput {
  clientId?: string;
  threadId: string;
  projectId: string;
  text?: string;
  prompt?: string;
  files?: string[];
}

export interface QueueLoadResult {
  recoveredCount: number;
  recoveredThreads: string[];
  source: 'main' | 'backup' | 'none';
  problem: string | null;
}

const VALID_STATES = new Set<QueueItemState>(['queued', 'running', 'paused']);

function cloneItem(item: QueueItem): QueueItem {
  return {
    ...item,
    prompt: item.text,
    ...(item.files ? { files: [...item.files] } : {}),
  };
}

function sanitizeItem(raw: unknown): QueueItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const text = typeof r.text === 'string' ? r.text : typeof r.prompt === 'string' ? r.prompt : null;
  if (
    typeof r.id !== 'string' || !r.id.trim() ||
    typeof r.clientId !== 'string' || !r.clientId.trim() ||
    typeof r.threadId !== 'string' || !r.threadId.trim() ||
    typeof r.projectId !== 'string' || !r.projectId.trim() ||
    text === null ||
    typeof r.seq !== 'number' || !Number.isFinite(r.seq) ||
    typeof r.createdAt !== 'string' || !r.createdAt.trim() ||
    !VALID_STATES.has(r.state as QueueItemState)
  ) {
    return null;
  }
  const files = Array.isArray(r.files)
    ? r.files.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
    : undefined;
  return {
    id: r.id,
    clientId: r.clientId,
    threadId: r.threadId,
    projectId: r.projectId,
    text,
    prompt: text,
    ...(files && files.length ? { files } : {}),
    seq: r.seq,
    state: r.state as QueueItemState,
    createdAt: r.createdAt,
    ...(r.recoveredAfterRestart === true ? { recoveredAfterRestart: true } : {}),
  };
}

export class MessageQueueStore extends EventEmitter {
  readonly filePath: string;
  private items: QueueItem[] = [];
  private pausedThreads = new Set<string>();
  private nextSeq = 0;
  private writeChain: Promise<void> = Promise.resolve();
  private loaded = false;

  constructor(dataDir: string) {
    super();
    this.filePath = path.join(dataDir, MESSAGE_QUEUE_FILE);
  }

  /**
   * Loads persisted queue state. Any item left in state='running' after a crash or restart
   * is flipped to state='paused' with recoveredAfterRestart=true and its thread is marked paused
   * (never dropped, never auto-re-sent blindly).
   */
  async load(): Promise<QueueLoadResult> {
    const read = await readDurable<PersistedMessageQueue>(this.filePath);
    const data = read.data;
    const seenClientIds = new Set<string>();
    const parsedItems: QueueItem[] = [];
    if (data && Array.isArray(data.items)) {
      for (const raw of data.items) {
        const item = sanitizeItem(raw);
        if (!item || seenClientIds.has(item.clientId)) continue;
        seenClientIds.add(item.clientId);
        parsedItems.push(item);
      }
    }

    const paused = new Set<string>(
      data && Array.isArray(data.pausedThreads)
        ? data.pausedThreads.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : [],
    );

    const recoveredThreads = new Set<string>();
    let recoveredCount = 0;
    const recoveredItems = sortFifo(parsedItems).map((item) => {
      if (item.state === 'running') {
        recoveredCount++;
        recoveredThreads.add(item.threadId);
        paused.add(item.threadId);
        return {
          ...item,
          state: 'paused' as const,
          recoveredAfterRestart: true,
        };
      }
      return item;
    });

    const maxSeq = recoveredItems.reduce((max, item) => Math.max(max, item.seq), 0);
    const persistedSeq = typeof data?.nextSeq === 'number' && Number.isFinite(data.nextSeq) ? data.nextSeq : 0;

    this.items = recoveredItems;
    this.pausedThreads = paused;
    this.nextSeq = Math.max(maxSeq, persistedSeq);
    this.loaded = true;

    if (recoveredCount > 0) {
      await this._persist();
      for (const threadId of recoveredThreads) {
        this._emitUpdate(threadId);
      }
    }

    return {
      recoveredCount,
      recoveredThreads: [...recoveredThreads],
      source: read.source,
      problem: read.problem,
    };
  }

  /** Idempotent enqueue: dedupes by clientId and appends in strict FIFO seq order. */
  async enqueue(input: EnqueueMessageInput): Promise<QueueItem> {
    if (!this.loaded) await this.load();
    const threadId = String(input.threadId || '').trim();
    const projectId = String(input.projectId || '').trim();
    const text = String(input.text ?? input.prompt ?? '');
    if (!threadId) throw new Error('Queue item requires a threadId.');
    if (!projectId) throw new Error('Queue item requires a projectId.');
    if (!text.trim() && (!input.files || input.files.length === 0)) {
      throw new Error('Queue item requires message text or files.');
    }
    const clientId = (typeof input.clientId === 'string' && input.clientId.trim())
      ? input.clientId.trim()
      : `qclient_${crypto.randomUUID()}`;

    const existing = this.items.find((item) => item.clientId === clientId);
    if (existing) {
      return cloneItem(existing);
    }

    const files = Array.isArray(input.files)
      ? input.files.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : undefined;

    const item: QueueItem = {
      id: `q_${crypto.randomBytes(6).toString('hex')}`,
      clientId,
      threadId,
      projectId,
      text,
      prompt: text,
      ...(files && files.length ? { files } : {}),
      seq: ++this.nextSeq,
      state: 'queued',
      createdAt: new Date().toISOString(),
    };
    this.items.push(item);
    await this._persist();
    this._emitUpdate(threadId);
    return cloneItem(item);
  }

  /** Returns the next FIFO item eligible to run for `threadId`, or null if paused or empty. */
  peek(threadId: string): QueueItem | null {
    if (!threadId || this.pausedThreads.has(threadId)) return null;
    const head = sortFifo(this.items.filter((item) => item.threadId === threadId && item.state === 'queued'))[0];
    return head ? cloneItem(head) : null;
  }

  /** Looks up a queue item by id. */
  get(id: string): QueueItem | null {
    const found = this.items.find((item) => item.id === id);
    return found ? cloneItem(found) : null;
  }

  /** Marks an item as running and persists durably before execution begins. */
  async markRunning(id: string): Promise<QueueItem | null> {
    if (!this.loaded) await this.load();
    const index = this.items.findIndex((item) => item.id === id);
    if (index < 0) return null;
    const current = this.items[index];
    const updated: QueueItem = {
      ...current,
      state: 'running',
    };
    delete updated.recoveredAfterRestart;
    this.items[index] = updated;
    await this._persist();
    this._emitUpdate(updated.threadId);
    return cloneItem(updated);
  }

  /** Parks an in-flight item back in 'queued' state (e.g. when a turn pauses on an approval card). */
  async markQueued(id: string): Promise<QueueItem | null> {
    if (!this.loaded) await this.load();
    const index = this.items.findIndex((item) => item.id === id);
    if (index < 0) return null;
    const current = this.items[index];
    const updated: QueueItem = {
      ...current,
      state: 'queued',
    };
    delete updated.recoveredAfterRestart;
    this.items[index] = updated;
    await this._persist();
    this._emitUpdate(updated.threadId);
    return cloneItem(updated);
  }

  /** Removes a queue item by id (cancel or finished running). */
  async remove(id: string): Promise<QueueItem | null> {
    if (!this.loaded) await this.load();
    const index = this.items.findIndex((item) => item.id === id);
    if (index < 0) return null;
    const [removed] = this.items.splice(index, 1);
    await this._persist();
    this._emitUpdate(removed.threadId);
    return cloneItem(removed);
  }

  /** Moves a queued/paused item up or down within its thread's FIFO order. */
  async reorder(threadId: string, id: string, dir: QueueMoveDirection): Promise<QueueSnapshot> {
    if (!this.loaded) await this.load();
    const threadItems = this.items.filter((item) => item.threadId === threadId);
    const reordered = moveQueueItem(threadItems, id, dir);
    const otherItems = this.items.filter((item) => item.threadId !== threadId);
    this.items = sortFifo([...otherItems, ...reordered]);
    await this._persist();
    return this._emitUpdate(threadId);
  }

  /** Pauses or resumes a thread's queue. Resuming flips paused items back to queued. */
  async setPaused(threadId: string, paused: boolean): Promise<QueueSnapshot> {
    if (!this.loaded) await this.load();
    if (paused) {
      this.pausedThreads.add(threadId);
    } else {
      this.pausedThreads.delete(threadId);
      this.items = this.items.map((item) => {
        if (item.threadId === threadId && item.state === 'paused') {
          const next: QueueItem = { ...item, state: 'queued' };
          delete next.recoveredAfterRestart;
          return next;
        }
        return item;
      });
    }
    await this._persist();
    return this._emitUpdate(threadId);
  }

  /** Returns the current FIFO snapshot for a thread. */
  snapshot(threadId: string): QueueSnapshot {
    const items = sortFifo(this.items.filter((item) => item.threadId === threadId)).map(cloneItem);
    return {
      threadId,
      paused: this.pausedThreads.has(threadId),
      items,
    };
  }

  private _emitUpdate(threadId: string): QueueSnapshot {
    const snap = this.snapshot(threadId);
    this.emit('updated', snap);
    return snap;
  }

  private _persist(): Promise<void> {
    const payload: PersistedMessageQueue = {
      version: 1,
      nextSeq: this.nextSeq,
      pausedThreads: [...this.pausedThreads].sort(),
      items: sortFifo(this.items).map(cloneItem),
    };
    const serialized = `${JSON.stringify(payload, null, 2)}\n`;
    const next = this.writeChain
      .catch(() => {})
      .then(() => writeDurable(this.filePath, serialized));
    this.writeChain = next;
    return next;
  }
}
