/**
 * A new bot's first words: it greets the user by name, says what it can do, and asks for a name.
 * The user's answer is read here, so naming the bot needs no model turn.
 *
 *   introMessages  the greeting and the naming question, as two chat bubbles
 *   firstNameOf    the user's first name from their About me notes ("Name: Sitt Min Thar")
 *   nameFromReply  what the user's answer means: a name, keep the current one, or "yes" with no name yet
 *   namingReply    the bot's answer to that
 *
 * Pure and deterministic: see tests/intro.test.ts.
 */

export type NamingAnswer = { kind: 'name'; name: string } | { kind: 'keep' } | { kind: 'ask' };

function firstSentence(text: string, max = 140): string {
  const s = String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/)[0] || '';
  return s.length > max ? '' : s.replace(/[.!?]?$/, '.');
}

export function introMessages({ userName, botName, job }: { userName?: string | null; botName: string; job?: string | null }): [string, string] {
  const hi = userName ? `Hi ${userName}!` : 'Hi!';
  const what = job ? firstSentence(job) : '';
  return [
    `${hi} I'm ${botName}, your AI assistant.${what ? ` ${what}` : ''} I can spot ways to help before you ask, and I learn to get work done your way.`,
    'Want to give me a name?',
  ];
}

/** "Name: Sitt Min Thar" or "My name is Alex" in the About me notes. */
export function firstNameOf(aboutMe: unknown): string | null {
  const text = String(aboutMe || '');
  const m = /^\s*[-*]?\s*(?:name|my name is|i am|i'm)\s*[:\-]?\s*([\p{L}][\p{L}'-]{0,30})/imu.exec(text);
  return m ? m[1] : null;
}

const KEEP = /^(?:no|nope|nah|keep(?: it| that| yours| the name)?|(?:it'?s|that'?s|you'?re) (?:fine|good|ok|okay)|no thanks?|not now|maybe later|later|skip|i like it)\b/i;
const YES = /^(?:yes|yeah|yep|sure|ok|okay|of course|why not|definitely|y)\b[\s.!]*$/i;
const NAMED = /(?:call you|name you|your name (?:is|will be|should be|can be)|you(?:'re| are) (?:now |gonna be )?|let'?s go with|go with|how about|what about|i'?ll call you|name:)\s*["'“]?([\p{L}][\p{L}\p{N}'-]{0,23}(?: [\p{L}][\p{L}\p{N}'-]{0,23})?)/iu;
const BARE = /^["'“]?([\p{L}][\p{L}\p{N}'-]{0,23}(?: [\p{L}][\p{L}\p{N}'-]{0,23}){0,2})["'”]?[.!]*$/u;
const NOT_A_NAME = /^(?:hi|hello|hey|thanks|thank you|help|what|why|how|who|when|where|maybe|hmm|idk|lol|cool|nice|great|good|test)$/i;

const tidy = (name: string) => name.trim().replace(/[.!?,]+$/, '').replace(/^\p{L}/u, (c) => c.toUpperCase());

/** null when the reply isn't about the name (a task, a question): it goes to the bot as usual. */
export function nameFromReply(reply: unknown): NamingAnswer | null {
  const text = String(reply || '').trim();
  if (!text || text.length > 80) return null;
  if (KEEP.test(text)) return { kind: 'keep' };
  if (YES.test(text)) return { kind: 'ask' };
  const named = NAMED.exec(text);
  if (named) return { kind: 'name', name: tidy(named[1]) };
  const bare = BARE.exec(text);
  if (bare && !NOT_A_NAME.test(bare[1]) && bare[1].split(' ').length <= 3) return { kind: 'name', name: tidy(bare[1]) };
  return null;
}

export function namingReply(answer: NamingAnswer, currentName: string): string {
  if (answer.kind === 'ask') return 'What would you like to call me?';
  if (answer.kind === 'keep') return `Okay, I'll stay ${currentName}. What should I start with?`;
  return `${answer.name} it is. What should I start with?`;
}
