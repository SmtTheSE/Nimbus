/** How a bot texts: short bubbles with a small pause between them, like a person typing. Pure. */

/** Sent when an answer takes more than a moment, so you know the bot has your text. */
export const SEEN = ['\u{1F440} Seen, on it', '\u{1F440} Got it, give me a sec', '\u{1F440} On it now'];

const MAX_BUBBLES = 4;

/** One bubble per paragraph. Lists stay with the line above them, code stays whole, and the rest joins the last bubble. */
export function bubbles(text: string): string[] {
  const body = text.trim();
  if (!body) return [];
  if (body.includes('```')) return [body];
  const parts: string[] = [];
  for (const p of body.split(/\n[ \t]*\n+/).map((x) => x.trim()).filter(Boolean)) {
    if (parts.length && /^(?:[-*\u2022]|\d+[.)])\s/.test(p)) parts[parts.length - 1] += `\n${p}`;
    else parts.push(p);
  }
  return parts.length <= MAX_BUBBLES ? parts : [...parts.slice(0, MAX_BUBBLES - 1), parts.slice(MAX_BUBBLES - 1).join('\n\n')];
}

/** About as long as a quick typist needs, never long enough to feel slow. */
export function pauseBefore(text: string): number {
  return Math.min(2500, 600 + text.length * 15);
}

/** Told to the bot with each text. The addresses keep it from mixing up its own with the user's. */
export function textingNote({ addresses, handle, self }: { addresses: string[]; handle?: string; self?: boolean }): string {
  return [
    'I am texting you from my iPhone (iMessage), and your answer goes back as text bubbles. Text like a person I know well: the answer first, usually one to three short sentences, warm and plain, matching my tone and language. No headings, tables or bold, and a list only when I ask for one.',
    'Put a blank line between separate thoughts; each becomes its own bubble, four at most. For a big result, text the main point and offer the rest. Never drop a fact, link, warning or question I need, and never claim to be a human.',
    self
      ? 'I am texting myself: this Mac and my iPhone use the same Apple Account.'
      : `In this chat you text from ${addresses.join(' or ') || 'the Apple Account of this Mac'} and I text from ${handle || 'my own'}. A contact named Nimbus must have your address, not mine. If I ask to show this chat as Nimbus, tell me to text /contact, which sends your contact card.`,
  ].join(' ');
}
