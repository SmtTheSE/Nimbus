/** Learning from the drafts a user edits before they go out: what changed, in plain words. Pure. */

const GREETING = /^\s*(dear|hi|hello|hey|good (?:morning|afternoon|evening)|xin chào|chào)\b[^\n]{0,60}/i;
const SIGN_OFF = /^\s*(best regards|kind regards|warm regards|regards|best|sincerely|yours sincerely|thanks|thank you|many thanks|cheers|trân trọng)\s*[,.!]?\s*$/im;
const first = (s: string, re: RegExp) => s.match(re)?.[1]?.toLowerCase() ?? '';
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
const wordCount = (s: string) => count(s, /\S+/g);

/** What the user did to the draft, at most four things. Empty when only small wording changed. */
export function draftChanges(original: string, edited: string): string[] {
  const out: string[] = [];
  const swap = (what: string, a: string, b: string) => {
    if (a === b) return;
    out.push(a && b ? `${what} changed from "${a}" to "${b}"` : a ? `${what} "${a}" taken out` : `${what} "${b}" added`);
  };
  swap('greeting', first(original, GREETING), first(edited, GREETING));
  swap('sign-off', first(original, SIGN_OFF), first(edited, SIGN_OFF));
  const [a, b] = [wordCount(original), wordCount(edited)];
  if (a >= 20 && b <= a * 0.7) out.push(`made shorter (${a} to ${b} words)`);
  else if (b >= 20 && b >= a * 1.5) out.push(`made longer (${a} to ${b} words)`);
  const marks = /\p{Extended_Pictographic}/gu;
  if (count(original, marks) && !count(edited, marks)) out.push('emoji taken out');
  if (count(original, /!/g) && !count(edited, /!/g)) out.push('exclamation marks taken out');
  return out.slice(0, 4);
}

/** Added to what the bot is told after an edit, once the message itself is dealt with. */
export function draftLessonNote(original: string, edited: string): string {
  const changes = draftChanges(original, edited);
  if (!changes.length) return '';
  return [
    `What the user changed in your draft: ${changes.join('; ')}.`,
    'After the action has gone through: if this shows how they like such messages written, save it with os_memory_write as one short general rule in your memory file (update a rule that already covers it), so the next draft is right the first time. Do not save names, facts or one-off details, and do not mention this note.',
  ].join('\n');
}
