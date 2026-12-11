import type { HandoffNote, ThreadMessage } from '../types.ts';

/** One small line between messages: who was messaged, or whose message just came in. */
export interface HandoffLineData {
  kind: 'sent' | 'from';
  notes: HandoffNote[];
}

/**
 * Where the hand-off lines of a chat go. "Messaged Jenny and Deal" sits above the reply that asked
 * them; "Message from Deal" sits above what this bot says about it. The notes themselves are hidden.
 *   lines  drawn above a message (`alone`: instead of it)
 *   names  bots a message talks about, so their names can be shown with their mascot
 */
export function handoffLines(messages: ThreadMessage[]): { lines: Map<string, HandoffLineData[]>; alone: Set<string>; hidden: Set<string>; names: Map<string, Set<string>> } {
  const lines = new Map<string, HandoffLineData[]>();
  const alone = new Set<string>();
  const hidden = new Set<string>();
  const names = new Map<string, Set<string>>();
  const last = new Map<string, number>(); // hand-off id to where its last word is
  messages.forEach((m, i) => m.handoff && last.set(m.handoff.id, i));
  const sent = new Set<string>();
  let open: { line: HandoffLineData; at: number } | null = null;
  let heard: string[] = [];
  const draw = (m: ThreadMessage, i: number, kind: HandoffLineData['kind'], note: HandoffNote): void => {
    if (open?.line.kind === kind && open.at === i - 1) {
      if (!open.line.notes.some((n) => n.to === note.to)) open.line.notes.push(note);
      open.at = i;
      hidden.add(m.id);
      return;
    }
    const before = messages[i - 1];
    const asker = kind === 'sent' && before?.role === 'assistant' && !before.handoff ? before : null;
    const line = { kind, notes: [note] };
    const home = asker ?? m;
    lines.set(home.id, [...(lines.get(home.id) ?? []), line]);
    if (asker) hidden.add(m.id);
    else alone.add(m.id);
    open = { line, at: i };
  };
  messages.forEach((m, i) => {
    const n = m.handoff;
    if (n?.event === 'sent') {
      sent.add(n.id);
      draw(m, i, 'sent', n);
    } else if (n?.relay) {
      heard.push(n.to);
      draw(m, i, 'from', n);
    } else if (n?.event === 'waiting' && sent.has(n.id) && (last.get(n.id) !== i || /is still working on it in the background\./.test(m.content))) {
      // "Still working" needs no line of its own; an old "waiting" is settled by the reply after it
      hidden.add(m.id);
      if (open) open.at = i;
    } else if (m.role === 'assistant' && !n) {
      names.set(m.id, new Set(heard));
      heard = [];
    }
  });
  for (const [id, above] of lines) {
    const known = names.get(id) ?? new Set<string>();
    for (const line of above) for (const note of line.notes) known.add(note.to);
    names.set(id, known);
  }
  return { lines, alone, hidden, names };
}

/** The words themselves, without the "Deal replied:" the saved text opens with: the name is drawn above. */
export function handoffWords(content: string, note: HandoffNote): string {
  if (note.event === 'received') return /<task>\n([\s\S]*?)\n<\/task>/.exec(content)?.[1].trim() ?? content;
  if (note.event === 'reply') {
    for (const lead of [`${note.to} replied:`, `${note.to}:`]) if (content.startsWith(lead)) return content.slice(lead.length).trim();
    return content;
  }
  if (note.event === 'failed') return content.replace(`${note.to} couldn't finish this: `, '').replace(`${note.to} was stopped: `, '');
  if (note.event === 'waiting') return content.includes('\n\n') ? content.slice(content.indexOf('\n\n') + 2) : content;
  return content;
}

export type MentionPart = { text: string } | { bot: string; text: string };

/** Splits text at bots' names: "@Deal" always, a bare "Deal" only for the bots this message is about. */
export function splitMentions(text: string, bots: readonly string[], about: ReadonlySet<string>): MentionPart[] {
  const longest = [...bots].filter((b) => b.trim()).sort((a, b) => b.length - a.length);
  if (!longest.length) return [{ text }];
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const any = longest.map(esc).join('|');
  const plain = longest.filter((b) => about.has(b)).map(esc).join('|');
  const re = new RegExp(`(?<![\\p{L}\\p{N}_.@])(?:@(?:${any})${plain ? `|(?:${plain})` : ''})(?![\\p{L}\\p{N}_])`, 'giu');
  const out: MentionPart[] = [];
  let at = 0;
  for (const m of text.matchAll(re)) {
    const named = m[0].startsWith('@') ? m[0].slice(1) : m[0];
    const bot = longest.find((b) => b.toLowerCase() === named.toLowerCase());
    // A bare name counts only as it is spelled: "deal" the word is not Deal the bot
    if (!bot || (!m[0].startsWith('@') && bot !== named)) continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ bot, text: named });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
