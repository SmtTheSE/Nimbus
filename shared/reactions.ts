/** Reactions on a bot's reply, and what the bot is told about them with the next message. Pure. */

export const REACTIONS = [
  { emoji: '👍', name: 'Good', means: 'good, more like this' },
  { emoji: '❤️', name: 'Love it', means: 'loved it, more like this' },
  { emoji: '😂', name: 'Funny', means: 'it made them laugh' },
  { emoji: '🎉', name: 'Celebrate', means: 'glad this is done' },
  { emoji: '👎', name: 'Not it', means: 'this missed what they wanted' },
] as const;

export function isReaction(value: unknown): value is string {
  return REACTIONS.some((r) => r.emoji === value);
}

/** Said to the bot once, in the turn after the reaction. */
export function reactionNote(reacted: { reaction: string; content: string }[]): string {
  if (!reacted.length) return '';
  const lines = reacted.slice(-4).map(({ reaction, content }) => {
    const words = content.replace(/\s+/g, ' ').trim();
    const start = words.length > 140 ? `${words.slice(0, 139).trimEnd()}…` : words;
    return `- ${reaction} (${REACTIONS.find((r) => r.emoji === reaction)?.means ?? 'a reaction'}) on "${start}"`;
  });
  return [
    'Since you last spoke, the user reacted to your replies:',
    ...lines,
    'Let this shape how you answer. If it clearly shows a lasting preference, save it as one short general rule with os_memory_write. Do not mention the reactions, and do not redo old work because of them.',
  ].join('\n');
}
