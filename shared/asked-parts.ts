/**
 * "Nothing left out": when a message lists its parts itself (1. 2. 3., or bullets), the answer has to
 * deal with each of them. Pure; a part counts as dealt with when its own words come up in the answer or the work.
 */
import { splitQuote } from './quote.ts';
import { VERBS } from './verbs.ts';

const ITEM = /^\s*(?:[-*\u2022]|\(?\d{1,2}[.)])\s+(\S.*)$/;
const INLINE = /(?:^|\s)\(?([1-9])[.)]\s+(.+?)(?=\s\(?[1-9][.)]\s|$)/g;
const COMMON = new Set(
  'the and for with from that this what when where which who how why are was were will would could should can have has had not but you your mine about into over then than them they there their also please make give tell show find write check send look need want like just some any all our out new one two'.split(' '),
);
const MAX = 10;
/** A job or a question, so a pasted list of things is left alone. */
const isJob = (s: string) => /\?\W*$/.test(s) || /^(?:who|what|when|where|which|how|why)\b/i.test(s) || VERBS.has((s.replace(/^(?:please|then|also|and|can you|could you)\s+/i, '').match(/^[a-z]+/i)?.[0] ?? '').toLowerCase());

export function askedParts(prompt: string): string[] {
  prompt = splitQuote(prompt).text;
  const text = prompt.replace(/```[\s\S]*?```/g, '');
  const lines = text.split('\n').map((l) => l.match(ITEM)?.[1]?.trim()).filter((l): l is string => Boolean(l));
  if (lines.length >= 2) return lines.length <= MAX && lines.every(isJob) ? lines : [];
  const inline = [...text.replace(/\s+/g, ' ').matchAll(INLINE)];
  return inline.length >= 2 && inline.length <= MAX && inline.every((m, i) => Number(m[1]) === i + 1 && isJob(m[2])) ? inline.map((m) => m[2].trim().replace(/[,;]$/, '')) : [];
}

const stem = (w: string) => (w.length > 5 ? w.slice(0, 5) : w);
const wordsOf = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !COMMON.has(w)).map(stem);

/** The parts that nothing in the answer or the work touches. An answer numbered to match covers its number. */
export function missedParts(parts: readonly string[], reply: string, work: string): string[] {
  if (parts.length < 2) return [];
  const seen = new Set(wordsOf(`${reply} ${work}`));
  const numbered = new Set([...reply.matchAll(/(?:^|\n)\W{0,4}(\d{1,2})[.):]/g)].map((m) => Number(m[1])));
  if (numbered.size >= parts.length) return [];
  const missed = parts.filter((p, i) => {
    const own = [...new Set(wordsOf(p))];
    return own.length > 0 && !numbered.has(i + 1) && !own.some((w) => seen.has(w));
  });
  // Not one part in sight: it answered in other words or another language, which this cannot judge
  return missed.length < parts.length ? missed : [];
}

export function missedNote(missed: readonly string[]): string {
  return [
    'My message had several parts, and your answer says nothing about:',
    ...missed.map((p) => `- ${p.length > 200 ? `${p.slice(0, 197)}...` : p}`),
    'If you already did them, just say so. If not, do them now, and do not repeat anything that is done. If one cannot be done, say in one line why.',
    'Then give me your whole answer again, complete on its own: I only read the last one. Do not mention this check.',
  ].join('\n');
}
