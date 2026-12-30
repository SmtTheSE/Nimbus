/**
 * What a bot is told about the chat, so a short follow-up ("yes", "do it again", "the second one")
 * lands on the right thing. Pure: see tests/chat-context.test.ts.
 */
interface ChatMessage {
  id?: string;
  role: string;
  content: string;
  attachments?: readonly unknown[];
  orchestration?: unknown;
  kind?: 'compaction' | 'topic-break';
  topicMeta?: {
    topicSlug?: string;
    topicTitle?: string;
    summary?: string;
    handoverFile?: string;
  };
}

/** How bots read a follow-up. It goes with every message, so conversations started before it know it too. */
export const FOLLOW_UP_RULE = [
  'Before replying, read my message as the next line of this chat.',
  '- Short messages ("yes", "do it", "that one", "again", "the second") point at what we just talked about, usually your last offer, draft or file. Work out which and do it. Do not ask me to repeat what is already in this chat; ask only when two readings would end very differently.',
  '- When I say I fixed, connected, opened or signed in to something, or ask you to try again: try again now with your tools. Never repeat an earlier failure without a fresh try.',
  '- When I correct you, fix exactly that and keep the rest. When I ask for several things, do and answer every one.',
  '- When I ask how it is going, say what is done, what you are on and what is left.',
  '- When I asked for something to read (a draft, plan, list, summary or answer), put it in the reply in full, however long it needs to be. Saying it is saved somewhere is not an answer.',
  '- You are answering me: never reply with only a checklist or a "nothing to report" marker.',
].join('\n');

/** Sent once when a message from the user came back with no answer. */
export const NO_ANSWER_NUDGE =
  'My last message was from me, the user, and I have seen no answer to it. Finish what I asked now (do any part still open yourself) and reply with the result, or say plainly what is in the way.';

/** What a message says, with the files it carried, cut in the middle when long. */
function line(m: ChatMessage, max: number): string {
  const text = String(m.content || '').trim();
  const cut = text.length <= max ? text : `${text.slice(0, Math.ceil(max * 0.7))} … ${text.slice(-Math.floor(max * 0.3))}`;
  const files = ((m.attachments || []) as { name?: string; path?: string }[]).map((f) => f?.path || f?.name).filter(Boolean).slice(0, 6);
  return `${m.role === 'user' ? 'User' : 'You'}: ${cut}${files.length ? `\n[files: ${files.join(', ')}]` : ''}`;
}

/** "go on", "again", "ok": moves the work along without saying what it is. */
export function isNudge(text: string): boolean {
  const s = String(text || '').trim().toLowerCase().replace(/[’`]/g, "'").replace(/[\s?!.]+$/, '');
  if (s.length > 60) return false;
  return s.length < 3 || /^(?:(?:ok|okay|yes|yep|yeah|no|sure|please|pls|bro|and|now|just) ?)*(?:go on|go ahead|go|continue|carry on|keep going|do (?:it|that|this)|(?:do |try )?(?:it )?again|next|more|done|thanks?|thank you|hi|hello|hey|allow once|always allow|deny)?(?: (?:again|now|please|bro))*$/.test(s) || asksForProgress(s);
}

const RECENT = 12;
const POST_COMPACT_RECENT = 8;

/**
 * The last messages of a chat for a bot starting fresh in it: the newest nearly whole, older ones shorter.
 * Respects single-stream topic-break boundaries (never leaks prior projects) and compaction checkpoints
 * (starts from the latest checkpoint summary + post-compaction turns).
 */
export function recentChat(messages: readonly ChatMessage[]): string {
  // 1. Hard boundary: never carry raw turns across a topic/project break
  let startIdx = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.kind === 'topic-break') {
      startIdx = i + 1;
      break;
    }
  }
  const activeSpan = messages.slice(startIdx);

  // 2. Compaction checkpoint within the active topic: keep summary + turns after it
  let compactIdx = -1;
  for (let i = activeSpan.length - 1; i >= 0; i--) {
    if (activeSpan[i]?.kind === 'compaction') {
      compactIdx = i;
      break;
    }
  }
  if (compactIdx >= 0) {
    const marker = activeSpan[compactIdx];
    const summary = String(marker.topicMeta?.summary || marker.content || '').trim();
    const after = activeSpan
      .slice(compactIdx + 1)
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-POST_COMPACT_RECENT);
    // Just compacted: the summary alone loses the words "it" and "that one" point at
    if (after.length < 4) after.unshift(...activeSpan.slice(0, compactIdx).filter((m) => m.role === 'user' || m.role === 'assistant').slice(after.length - 4));
    const parts: string[] = [];
    if (summary) parts.push(`[Earlier compacted checkpoint]: ${summary}`);
    for (let i = 0; i < after.length; i++) {
      parts.push(line(after[i], i >= after.length - 4 ? 2000 : 500));
    }
    return parts.join('\n');
  }

  const last = activeSpan.filter((m) => m.role === 'user' || m.role === 'assistant').slice(-RECENT);
  return last.map((m, i) => line(m, i >= last.length - 4 ? 2000 : 500)).join('\n');
}

const antigravityOf = (m: ChatMessage) =>
  (m.orchestration as { antigravity?: { conversationId?: string; pending?: boolean } | null } | null | undefined)?.antigravity;

/**
 * What appeared in the chat since this conversation last spoke there: another bot's reply, a reminder,
 * something Nimbus answered itself. The bot never saw those, but the user may be replying to one.
 */
export function missedChat(messages: readonly ChatMessage[], conversationId: string): string {
  // Never scan across a topic-break boundary
  let boundary = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.kind === 'topic-break') {
      boundary = i + 1;
      break;
    }
  }
  const active = messages.slice(boundary);
  const at = active.findLastIndex((m) => m.role === 'assistant' && antigravityOf(m)?.conversationId === conversationId);
  if (at < 0) return '';
  const since = active.slice(at + 1).filter((m) => m.role === 'user' || m.role === 'assistant');
  if (!since.some((m) => m.role === 'assistant')) return '';
  return since.slice(-6).map((m) => (m.role === 'user' ? line(m, 1000) : line(m, 1000).replace(/^You:/, 'Nimbus or another bot:'))).join('\n');
}

/** "progress?", "is it done yet?": asks where the running job stands, nothing else. */
export function asksForProgress(prompt: string): boolean {
  const p = String(prompt || '').trim().toLowerCase().replace(/[’`]/g, "'").replace(/[\s?!.]+$/, '');
  if (!p || p.length > 60) return false;
  // "done" without a question mark tells the bot something: a sign-in finished, a step taken
  if (/^(?:done|finished|ready)$/.test(p) && !String(prompt).includes('?')) return false;
  if (/^(?:why |is |it |it's |its |this |are |you |you're |still |what |what's |doing |taking )+(?:so |too |that )(?:long|slow)$|^taking (?:so |too )?long$|^what are you doing(?: (?:so long|now|right now))?$|^(?:have |did )?you (?:stop(?:ped)?|finish(?:ed)?|done|stuck)(?: (?:working|yet|it|now))*$|^(?:are you )?(?:stuck|still there|there)$/.test(p)) return true;
  return /^(?:(?:hey|so|and|ok|okay|bro|any|what'?s|what is|give me)[ ,]+)*(?:the |your |an? )?(?:progress|status|updates?|eta)(?: (?:now|yet|so far|please|update|report|bro))*$|^(?:are you |r u |is it |is that |you )?(?:done|finished|ready|still working|still on it)(?: (?:yet|now|bro|on it))*$|^how(?:'s| is|s) (?:it|that|this|everything) (?:going|coming(?: along)?|doing)(?: (?:so far|now|bro))*$|^how (?:far|long)(?: (?:along|more|left|are you|is it|until it's done))*$/.test(p);
}

/** While a job is running, these ask for it too: "go on", "have you finished downloading". */
export function asksAfterJob(prompt: string): boolean {
  const p = String(prompt || '').trim().toLowerCase().replace(/[\s?!.]+$/, '');
  return asksForProgress(prompt) || /^(?:go on|continue|carry on|keep going|(?:have|did) you (?:finish(?:ed)?|done)(?: \w+){0,3})$/.test(p);
}

/** The conversation still working on this chat's last job, if one is. */
export function pendingConversation(messages: readonly ChatMessage[]): string | null {
  const ag = messages.map(antigravityOf).findLast((a) => Boolean(a?.conversationId));
  return ag?.pending ? ag.conversationId ?? null : null;
}
