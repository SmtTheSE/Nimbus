/**
 * What a bot says while it is still working ("I'll look at the failed runs first"), written between
 * <update> tags. The chat shows it at once; it is never taken for the answer, so a job that stops after
 * an update still counts as unanswered. Same on every engine.
 */

/** Asked for in the bot's standing rules and again on each follow-up. */
export const UPDATE_RULE =
  "When a message from me needs tools or will take more than a few seconds, do not leave me in silence: in the same step as your first tool calls, write one short sentence between <update> and </update> saying what you are about to do, about this job and in everyday words (\"I'll look at the failed runs and find out why they stop.\"). " +
  'If the job goes on for more than a minute, write another one when you learn something that matters. ' +
  'I see it at once, but it is not your answer: always finish with the answer itself, outside these tags. When you can answer straight away, just answer.';

const CLOSED = /<update>([\s\S]*?)<\/update>/gi;
// Not closed: still being written, or forgotten. It ends with its own paragraph, so an answer below it stays.
const OPEN = /<update>((?:(?!\n[ \t]*\n)[\s\S])*)/gi;
// A tag cut in the middle at the end of a reply still arriving
const HALF_TAG = /<\/?(?:u|up|upd|upda|updat|update)?$/i;

/** A reply without its updates, and the newest update ('' when there is none). */
export function splitUpdates(text: string): { text: string; update: string } {
  const source = String(text || '');
  if (!source.includes('<')) return { text: source, update: '' };
  let update = '';
  const keep = (_: string, words: string): string => {
    const said = words.replace(HALF_TAG, '').replace(/\s+/g, ' ').trim();
    if (said) update = said;
    return '\n\n';
  };
  const rest = source.replace(CLOSED, keep).replace(OPEN, keep).replace(/<\/update>/gi, '');
  return rest === source ? { text: source, update: '' } : { text: rest.replace(/\n{3,}/g, '\n\n').trim(), update };
}
