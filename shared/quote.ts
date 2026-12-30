/** Asking about a part of the chat: the words the user picked travel after their message, on every engine. Pure. */

const MARK = 'About this part of the chat:';
const MAX = 2000;

/** The picked words, tidied and kept to a sensible size. */
export function cleanQuote(text: string): string {
  const t = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > MAX ? `${t.slice(0, MAX - 1).trimEnd()}…` : t;
}

/** The message as sent: the user's own words first, so a question, command or correction still reads as one. */
export function withQuote(text: string, quote: string | undefined): string {
  const q = cleanQuote(quote ?? '');
  if (!q) return text;
  return `${text}\n\n${MARK}\n${q.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')}`;
}

/** Back into the two parts, for showing. */
export function splitQuote(content: string): { text: string; quote: string } {
  const at = content.lastIndexOf(`\n\n${MARK}\n`);
  if (at < 0) return { text: content, quote: '' };
  const lines = content.slice(at + MARK.length + 3).split('\n');
  if (!lines.every((l) => l.startsWith('>'))) return { text: content, quote: '' };
  return { text: content.slice(0, at), quote: lines.map((l) => l.replace(/^> ?/, '')).join('\n') };
}
