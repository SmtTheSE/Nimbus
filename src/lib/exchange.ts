import type { Thread } from '../types.ts';
import { withoutUncheckedNote } from '../../shared/old-notes.ts';
import type { ThreadRunState } from './threadSessions.ts';

type Message = Thread['messages'][number];

/** How long the last exchange of a chat still shows when the floating bar opens. */
export const RECENT_MS = 10 * 60_000;

/** What the user wrote, without the lines Nimbus adds for the bot. */
export function wordsOf(content: string): string {
  return content
    .replace(/^\[Attached files:[^\]]*\]\s*/, '')
    .replace(/^What I was looking at when I asked[^\n]*\n<desktop-context>[\s\S]*?<\/desktop-context>\s*/, '')
    .trim();
}

export interface Exchange {
  asked: string;
  answer: string;
}

/**
 * The last thing said in a chat, as the floating bar shows it: your words and the answer to them. Read
 * from the chat itself, so it is the same conversation wherever you wrote it.
 */
export function lastExchange(
  thread: Pick<Thread, 'messages'> | undefined,
  run: ThreadRunState | undefined,
  { now = Date.now(), sent }: { now?: number; /** How a message sent from the bar reads there. */ sent?: { label: string; at: number } } = {},
): Exchange {
  const messages = thread?.messages ?? [];
  let at = messages.length - 1;
  while (at >= 0 && !(messages[at].role === 'user' && !messages[at].handoff && !messages[at].team)) at--;
  const asked: Message | undefined = messages[at];
  const when = (m?: Message): number => (m ? Date.parse(m.createdAt) || 0 : 0);
  const waiting = run?.optimisticUserText;
  // Just sent, and not in the chat yet
  if (waiting && (!asked || when(asked) < run.startedAt - 50)) return { asked: waiting, answer: run.streamText };
  const last = messages.at(-1);
  if (!run && now - when(last) > RECENT_MS) return { asked: '', answer: '' };
  const said = messages.slice(at + 1).filter((m) => m.role === 'assistant' && m.content.trim() && m.handoff?.relay !== 'pending');
  const label = asked && sent && Math.abs(when(asked) - sent.at) < 5000 ? sent.label : asked ? wordsOf(asked.content) : '';
  return { asked: label, answer: run?.streamText || withoutUncheckedNote(said.at(-1)?.content || '') };
}
