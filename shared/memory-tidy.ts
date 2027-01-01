/**
 * Keeps what a bot remembers true. Memories pile up: two cities, a deadline that passed, the same thing in
 * other words. Every so often they are read against each other and the newest wins. The idea of a regular
 * pass over the notes comes from Lauren Tan's brainmaxxing ("meditate", MIT,
 * https://github.com/poteto/brainmaxxing). No model is used, and nothing you wrote or pinned is touched. Pure.
 */
import { readWhen } from './reminders.ts';

export interface Remembered { id: string; text: string; origin: string; userControlled: boolean; createdAt: string; updatedAt: string }

/** Facts with one answer at a time: what they are, and how to read the answer. */
const ONE_ANSWER: { topic: string; re: RegExp }[] = [
  { topic: 'home', re: /^User (?:lives in|is based in|moved to) (.+?)\.?$/i },
  { topic: 'timezone', re: /^User['’]s time ?zone is (.+?)\.?$/i },
  { topic: 'name', re: /^User['’]s name is (.+?)\.?$/i },
  { topic: 'job', re: /^User (?:works at|works for) (.+?)\.?$/i },
];
const FILLER = new Set('a an the is are was be to of in on at for and or with that this user users user\'s prefers likes uses wants always please keep very really'.split(' '));
const words = (t: string): Set<string> => new Set(t.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, ' ').split(/\s+/).filter((w) => w && !FILLER.has(w)));
const NEGATIVE = /\b(?:not|never|no|don['’]?t|doesn['’]?t|without|avoid|stop)\b/i;
const stamp = (m: Remembered): number => Date.parse(m.updatedAt) || Date.parse(m.createdAt) || 0;

const topicOf = (text: string): string | null => ONE_ANSWER.find((t) => t.re.test(text))?.topic ?? null;

/** A day a dated fact was about, read as of when it was saved. Only whole-sentence dated facts count. */
function dayPassed(m: Remembered, now: Date): boolean {
  if (!/\b(?:deadline|launch date|due date|due|flight|trip|appointment|interview|exam|meeting)\b/i.test(m.text)) return false;
  const saved = new Date(Date.parse(m.createdAt));
  for (const at of m.text.matchAll(/(?<=^|\s)(?=\S)/g)) {
    const when = readWhen(m.text.slice(at.index), saved);
    if (when) return now.getTime() - when.atMs > 7 * 86400_000;
  }
  return false;
}

export interface Tidied { id: string; why: 'replaced' | 'passed' | 'double' }

/** What can go, and why. */
export function tidy(entries: readonly Remembered[], now: Date): Tidied[] {
  const out = new Map<string, Tidied>();
  const mayGo = (m: Remembered) => !m.userControlled && m.origin === 'automatic';
  // Yours first, then the newest: the first one on a topic stays
  const order = [...entries].sort((a, b) => Number(mayGo(a)) - Number(mayGo(b)) || stamp(b) - stamp(a));
  const topics = new Set<string>();
  const kept: { m: Remembered; w: Set<string> }[] = [];
  for (const m of order) {
    const topic = topicOf(m.text);
    const w = words(m.text);
    if (mayGo(m)) {
      if (dayPassed(m, now)) { out.set(m.id, { id: m.id, why: 'passed' }); continue; }
      if (topic && topics.has(topic)) { out.set(m.id, { id: m.id, why: 'replaced' }); continue; }
      const twin = !topic && w.size >= 2 && kept.some((k) => {
        if (NEGATIVE.test(k.m.text) !== NEGATIVE.test(m.text)) return false;
        const numbers = (s: Set<string>) => [...s].filter((x) => /\d/.test(x)).sort().join();
        return numbers(k.w) === numbers(w) && [...w].every((x) => k.w.has(x));
      });
      if (twin) { out.set(m.id, { id: m.id, why: 'double' }); continue; }
    }
    if (topic) topics.add(topic);
    kept.push({ m, w });
  }
  return [...out.values()];
}
