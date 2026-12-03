import { useSyncExternalStore } from 'react';
import type { Thread } from './types';

export interface ThreadMeta { title?: string; pinned?: boolean; archived?: boolean }
export type ThreadMetadata = Record<string, ThreadMeta>;
const KEY = 'nimbus.threadMeta';
const CHANGED = 'nimbus:thread-meta';
let cachedRaw: string | null | undefined;
let cached: ThreadMetadata = {};

export function readThreadMeta(): ThreadMetadata {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(KEY); } catch { /* Read-only storage still permits history. */ }
  if (raw === cachedRaw) return cached;
  cachedRaw = raw;
  cached = {};
  try {
    const value: unknown = JSON.parse(raw || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      cached = Object.fromEntries(Object.entries(value).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v)).map(([id, v]) => [id, {
        ...(typeof v.title === 'string' && v.title.trim() ? { title: v.title.trim().slice(0, 120) } : {}),
        ...(typeof v.pinned === 'boolean' ? { pinned: v.pinned } : {}),
        ...(typeof v.archived === 'boolean' ? { archived: v.archived } : {}),
      }]));
    }
  } catch { /* Invalid metadata must not hide the chats themselves. */ }
  return cached;
}

export function updateThreadMeta(id: string, patch: ThreadMeta): void {
  const all = readThreadMeta();
  const previous = Object.hasOwn(all, id) ? all[id] : {};
  window.localStorage.setItem(KEY, JSON.stringify({ ...all, [id]: { ...previous, ...patch } }));
  window.dispatchEvent(new Event(CHANGED));
}

export function removeThreadMeta(id: string): void {
  const next = { ...readThreadMeta() };
  delete next[id];
  window.localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(listener: () => void) {
  const storage = (event: StorageEvent) => { if (event.key === null || event.key === KEY) listener(); };
  window.addEventListener(CHANGED, listener);
  window.addEventListener('storage', storage);
  return () => { window.removeEventListener(CHANGED, listener); window.removeEventListener('storage', storage); };
}
export function useThreadMeta() { return useSyncExternalStore(subscribe, readThreadMeta); }

export function threadTitle(thread: Thread, meta: ThreadMeta = {}): string {
  if (meta.title?.trim()) return meta.title.trim();
  if (thread.messages.length === 0) return 'New chat';
  const first = thread.messages.find((message) => message.role === 'user');
  const text = first?.content.replace(/^\[Attached files:[\s\S]*?\]\s*/, '').replace(/\s+/g, ' ').trim()
    || first?.attachments?.map((file) => file.name).join(', ') || 'Chat';
  const characters = Array.from(text);
  return characters.length > 40 ? `${characters.slice(0, 39).join('')}…` : text;
}
export function threadPreview(thread: Thread): string {
  return thread.messages.at(-1)?.content.replace(/^\[Attached files:[\s\S]*?\]\s*/, '').replace(/\s+/g, ' ').trim() || 'No messages yet';
}
export function threadTime(thread: Thread) { return Date.parse(thread.updatedAt) || Date.parse(thread.createdAt) || 0; }

/** Shared by history and the command palette. Every search word must match. */
export function searchThreads(threads: Thread[], metadata: ThreadMetadata, query: string): Thread[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return threads.filter((thread) => {
    const text = `${threadTitle(thread, metadata[thread.id])} ${threadPreview(thread)}`.toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  }).sort((a, b) => threadTime(b) - threadTime(a));
}
export function threadGroup(thread: Thread, meta: ThreadMeta = {}, now = new Date()): string {
  if (meta.archived) return 'Archived';
  if (meta.pinned) return 'Pinned';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  const week = new Date(today); week.setDate(today.getDate() - 7);
  const time = threadTime(thread);
  return time >= +today ? 'Today' : time >= +yesterday ? 'Yesterday' : time >= +week ? 'Previous 7 days' : 'Older';
}
