/**
 * Pacing for a streaming reply: text arrives in uneven bursts, and the chat shows it at a steady,
 * readable pace instead, speeding up when it falls behind so it never lags more than a moment.
 */

/** Never slower than this, so a short reply still flows word by word. */
const MIN_CHARS_PER_SECOND = 45;
/** Each second, show this many times the text still waiting: a backlog clears in about 1/RATE s. */
const CATCH_UP_RATE = 5;

/** How many characters to show after `dtMs` more milliseconds, given `shown` of `total` shown now. */
export function nextRevealLength(shown: number, total: number, dtMs: number): number {
  if (shown >= total) return total;
  const backlog = total - shown;
  const perSecond = Math.max(MIN_CHARS_PER_SECOND, backlog * CATCH_UP_RATE);
  const step = Math.max(1, Math.round((perSecond * Math.max(0, dtMs)) / 1000));
  return Math.min(total, shown + step);
}

/**
 * Where to continue from when the reply text changes: the part already shown stays shown when the
 * new text still starts with it; when the reply was rewritten, only the shared start stays.
 */
export function keptLength(shownText: string, nextText: string): number {
  if (nextText.startsWith(shownText)) return shownText.length;
  let i = 0;
  const max = Math.min(shownText.length, nextText.length);
  while (i < max && shownText.charCodeAt(i) === nextText.charCodeAt(i)) i += 1;
  return i;
}

/**
 * Where to cut the shown text so a word appears whole rather than letter by letter: back to the end
 * of the last complete word. The full text is always shown once everything is revealed.
 */
export function wholeWordLength(text: string, shown: number): number {
  if (shown >= text.length) return text.length;
  if (shown <= 0) return 0;
  if (/\s/.test(text[shown])) return shown;
  const cut = text.slice(0, shown).search(/\s\S*$/);
  return cut < 0 ? 0 : cut;
}
