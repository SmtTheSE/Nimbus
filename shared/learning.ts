/** Learning from corrections: spotting one, telling the bot what to do with it, and showing what it saved. Pure. */

const CORRECTION =
  /^(?:no[,.! ]|nope\b|wrong\b|incorrect\b|that'?s (?:not|wrong|incorrect)|that is (?:not|wrong)|not (?:that|this) one|not what i (?:asked|meant|wanted|said)|i (?:told|said|asked) (?:you|to|for)\b|i meant\b|you (?:missed|forgot|broke|got (?:it|that|this) wrong|didn'?t|should(?:n'?t)? have|used the wrong|picked the wrong)|(?:please )?(?:stop|quit) \w+ing\b|(?:please )?(?:don'?t|do not|never) (?:do|use|send|write|call|say|add|put|ask) |still (?:wrong|broken|not)|this is (?:wrong|not)|it'?s (?:wrong|still)|sai rồi|không đúng|không phải|làm lại)/i;
/** "No problem", "no thanks", "not that one of..." and answers to a yes/no question are not corrections. */
const NOT_ONE = /^(?:no[,.!]? ?(?:thanks|thank you|problem|worries|need|rush|idea)\b|no[.!]?$|nope[.!]?$|i (?:said|told|asked) (?:my|him|her|them|the)\b)/i;

export function isCorrection(text: string): boolean {
  const t = text.trim();
  return CORRECTION.test(t) && !NOT_ONE.test(t);
}

/** Told to the bot with the correcting message only, on every engine. */
export const CORRECTION_NOTE =
  'This message may correct you. If it does: find what you actually got wrong, fix that, and check the result at its source before you answer. If the same mistake could happen again, save it now with os_memory_write as one short general rule in your memory file, and replace any older rule it contradicts. Do not save one-off details. Say what is fixed in a line, without a long apology.';

/** The lines of a memory file that carry something learned: no headings, no dated work log. */
function lessons(text: string): string[] {
  const out: string[] = [];
  let log = false;
  for (const raw of text.split('\n')) {
    if (/^#{1,6}\s/.test(raw)) {
      log = /work log/i.test(raw);
      continue;
    }
    const line = raw.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s+/, '').replace(/[*_`]/g, '').trim();
    if (line && !log) out.push(line);
  }
  return out;
}

/** What a turn added to memory, as the user can read it. At most two, newest last. */
export function newLessons(before: string, after: string): string[] {
  const had = new Set(lessons(before).map((l) => l.toLowerCase()));
  return lessons(after)
    .filter((l) => !had.has(l.toLowerCase()))
    .map((l) => (l.length > 140 ? `${l.slice(0, 137).trimEnd()}...` : l))
    .slice(-2);
}
