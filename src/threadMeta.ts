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

/** Worked out once per message: the bots list asks for every chat's title each time it is drawn. */
const titles = new WeakMap<object, { content: string; title: string }>();
export function threadTitle(thread: Thread, meta: ThreadMeta = {}): string {
  if (meta.title?.trim()) return meta.title.trim();
  if (thread.team) return thread.title;
  if (thread.messages.length === 0) return 'New chat';
  const first = thread.messages.find((message) => message.role === 'user');
  const known = first && titles.get(first);
  if (known && known.content === first.content) return known.title;
  const text = first?.content.replace(/^\[Attached files:[\s\S]*?\]\s*/, '').replace(/\s+/g, ' ').trim()
    || first?.attachments?.map((file) => file.name).join(', ') || 'Chat';
  const characters = Array.from(text);
  const title = characters.length > 40 ? `${characters.slice(0, 39).join('')}…` : text;
  if (first) titles.set(first, { content: first.content, title });
  return title;
}
export function threadPreview(thread: Thread): string {
  return thread.messages.at(-1)?.content.replace(/^\[Attached files:[\s\S]*?\]\s*/, '').replace(/\s+/g, ' ').trim() || 'No messages yet';
}
export function threadTime(thread: Thread) { return Date.parse(thread.updatedAt) || Date.parse(thread.createdAt) || 0; }

interface ThreadIndexEntry {
  msgCount: number;
  updatedAt: string;
  title: string;
  cleanMessages: string[];
  lowerMessages: string[];
  fullLower: string;
}

const searchIndexCache = new Map<string, ThreadIndexEntry>();

function cleanMessageForSearch(raw: string): string {
  return raw
    .replace(/^\[Attached files:[\s\S]*?\]\s*/, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/\*\*|__|~~/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getThreadSearchIndex(thread: Thread, meta: ThreadMeta = {}): ThreadIndexEntry {
  const title = threadTitle(thread, meta);
  const updatedAt = thread.updatedAt || thread.createdAt || '';
  const msgCount = thread.messages.length;
  const cachedEntry = searchIndexCache.get(thread.id);
  if (
    cachedEntry &&
    cachedEntry.msgCount === msgCount &&
    cachedEntry.updatedAt === updatedAt &&
    cachedEntry.title === title
  ) {
    return cachedEntry;
  }

  const cleanMessages = thread.messages
    .map((m) => cleanMessageForSearch(m.content || ''))
    .filter(Boolean);
  const lowerMessages = cleanMessages.map((m) => m.toLocaleLowerCase());
  const fullLower = `${title.toLocaleLowerCase()} ${lowerMessages.join(' ')}`;

  const entry: ThreadIndexEntry = {
    msgCount,
    updatedAt,
    title,
    cleanMessages,
    lowerMessages,
    fullLower,
  };
  searchIndexCache.set(thread.id, entry);
  return entry;
}

export interface SearchSnippet {
  before: string;
  match: string;
  after: string;
}

/**
 * Returns a one-line snippet centered around the first full-text match in a thread's messages,
 * with exact before / match / after slices for safe highlighting.
 */
export function findThreadMatchSnippet(
  thread: Thread,
  query: string,
  meta: ThreadMeta = {},
): SearchSnippet | null {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;

  const index = getThreadSearchIndex(thread, meta);
  // Prefer a single message containing all query words; otherwise the first message matching any word
  let msgIdx = index.lowerMessages.findIndex((text) => words.every((w) => text.includes(w)));
  if (msgIdx < 0) {
    msgIdx = index.lowerMessages.findIndex((text) => words.some((w) => text.includes(w)));
  }
  if (msgIdx < 0) return null;

  const clean = index.cleanMessages[msgIdx];
  const lower = index.lowerMessages[msgIdx];

  // Find earliest matching word occurrence in that message
  let hitPos = -1;
  let hitLen = 0;
  for (const w of words) {
    const pos = lower.indexOf(w);
    if (pos >= 0 && (hitPos < 0 || pos < hitPos)) {
      hitPos = pos;
      hitLen = w.length;
    }
  }
  if (hitPos < 0) return null;

  const radiusBefore = 24;
  const radiusAfter = 48;
  let start = Math.max(0, hitPos - radiusBefore);
  let end = Math.min(clean.length, hitPos + hitLen + radiusAfter);

  // Snap to word boundaries when trimming
  if (start > 0) {
    const nextSpace = clean.indexOf(' ', start);
    if (nextSpace > 0 && nextSpace < hitPos) start = nextSpace + 1;
  }
  if (end < clean.length) {
    const prevSpace = clean.lastIndexOf(' ', end);
    if (prevSpace > hitPos + hitLen) end = prevSpace;
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return {
    before: `${prefix}${clean.slice(start, hitPos)}`,
    match: clean.slice(hitPos, hitPos + hitLen),
    after: `${clean.slice(hitPos + hitLen, end)}${suffix}`,
  };
}

/** Shared by history and the command palette. Matches title and all messages; every search word must match. */
export function searchThreads(threads: Thread[], metadata: ThreadMetadata, query: string): Thread[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [...threads].sort((a, b) => threadTime(b) - threadTime(a));
  }
  return threads
    .filter((thread) => {
      const idx = getThreadSearchIndex(thread, metadata[thread.id]);
      return words.every((word) => idx.fullLower.includes(word));
    })
    .sort((a, b) => threadTime(b) - threadTime(a));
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
