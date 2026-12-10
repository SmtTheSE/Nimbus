export type SteerKind = 'redirect' | 'add';

/** Explicit corrections win, including inside an otherwise additive note. */
export function classifySteer(text: string): SteerKind {
  if (/\b(?:instead|actually|stop|forget|change)\b|\bscratch\s+that\b|\bnever\s+mind\b|\bno\s*,/i.test(text)) return 'redirect';
  return /^\s*(?:also|and|plus|add)\b/i.test(text) ? 'add' : 'redirect';
}

/** Private model context, never a saved user message or streamed reply. */
export function buildSteerPrompt(notes: readonly { text: string; kind?: SteerKind }[], original: string, preceding = '', draft?: string): string {
  const redirect = notes.findLastIndex((note) => (note.kind || classifySteer(note.text)) === 'redirect');
  if (redirect >= 0) {
    const request = notes.slice(redirect).map((note) => note.text).join('\n');
    return `The user changed their request to: ${request}. Answer only the new request. Do not include the earlier answer.\nOriginal question (context only, do not answer it): ${JSON.stringify(original)}`;
  }
  // A follow-up the bot already answered: the reply comes once, whole, with the addition in it
  if (draft !== undefined) {
    return `The user added: ${notes.map((note) => note.text).join('\n')}. Take it into the job you are on and finish it. Do not repeat actions you have completed. Then reply once, in full, with the addition worked in. Keep this instruction private.\nThe job (from the user): ${JSON.stringify(original)}${draft ? `\nYour unsent draft so far:\n${draft}` : ''}`;
  }
  return `The user added: ${notes.map((note) => note.text).join('\n')}. Adjust and continue the same reply. Do not repeat the preceding text or completed actions. Keep this continuation instruction private.\nPreceding text (context only):\n${preceding}`;
}
