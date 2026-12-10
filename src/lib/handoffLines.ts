import type { HandoffNote, ThreadMessage } from '../types.ts';

/** Hand-offs sent one after another are one line, drawn where the first was sent: first message id to all its notes. */
export function handoffGroups(messages: ThreadMessage[]): { scenes: Map<string, ThreadMessage[]>; hidden: Set<string> } {
  const scenes = new Map<string, ThreadMessage[]>();
  const hidden = new Set<string>();
  const closed = new Map<string, number>(); // hand-off id to where its last word is
  messages.forEach((m, i) => m.handoff && closed.set(m.handoff.id, i));
  const drawn = new Set<string>();
  let first: string | null = null;
  messages.forEach((m, i) => {
    const n = m.handoff;
    if (n && n.event === 'sent') {
      if (first) {
        scenes.get(first)!.push(m);
        hidden.add(m.id);
      } else {
        first = m.id;
        scenes.set(m.id, [m]);
      }
      drawn.add(n.id);
      return;
    }
    first = null;
    // "Still working" needs no line of its own; an old "waiting" is settled by the reply after it
    if (n?.event === 'waiting' && drawn.has(n.id) && (closed.get(n.id) !== i || /is still working on it in the background\./.test(m.content))) hidden.add(m.id);
  });
  return { scenes, hidden };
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
