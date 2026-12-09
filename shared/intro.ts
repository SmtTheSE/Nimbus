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
// "your name is X", "yourname is X", "ur name's X", "call you X", "you'll be called X", "name: X"...
const NAMED =
  /(?:(?:can i |i'?ll |i will |i want to |i'?d like to |let me |we'?ll )?call you|name you|name yourself|call yourself|(?:your|ur|you)\s*name(?:'s|\s+(?:is|will be|should be|can be|shall be|be))|(?:be|you'?re|you are|you will be|you'?ll be) called|you(?:'re| are| will be|'ll be| can be) (?:now |gonna be )?|let'?s go with|go with|how about|what about|^name(?:\s*:|\s+is)?)\s*[:\-]?\s*["'“]?([\p{L}][\p{L}\p{N}'-]{0,23}(?: [\p{L}][\p{L}\p{N}'-]{0,23})?)/iu;
const BARE = /^["'“]?([\p{L}][\p{L}\p{N}'-]{0,23}(?: [\p{L}][\p{L}\p{N}'-]{0,23}){0,2})["'”]?[.!]*$/u;
const NOT_A_NAME = /^(?:hi|hello|hey|thanks|thank you|help|what|why|how|who|when|where|maybe|hmm|idk|lol|cool|nice|great|good|test)$/i;
/** Words that make a reply a sentence, not a name: "yourname is TinkaBot" is not a three-word name. */
const SENTENCE_WORD = /^(?:is|are|was|were|be|been|will|shall|should|can|could|would|call|called|name|named|names|yourname|my|your|ur|you|i|me|it|its|it's|the|a|an|to|of|for|and|or|but|please|now|not|no|yes|let|let's)$/i;
const looksLikeName = (name: string) => !name.split(/\s+/).some((w) => SENTENCE_WORD.test(w.replace(/[^\p{L}']/gu, '')));

const tidy = (name: string) => name.trim().replace(/[.!?,]+$/, '').replace(/^\p{L}/u, (c) => c.toUpperCase());

/** null when the reply isn't about the name (a task, a question): it goes to the bot as usual. */
export function nameFromReply(reply: unknown): NamingAnswer | null {
  const text = String(reply || '').trim();
  if (!text || text.length > 80) return null;
  if (KEEP.test(text)) return { kind: 'keep' };
  if (YES.test(text)) return { kind: 'ask' };
  const named = NAMED.exec(text);
  if (named) {
    // "call you Mai please": keep only the name words
    const words = named[1].split(' ');
    while (words.length > 1 && SENTENCE_WORD.test(words[words.length - 1])) words.pop();
    if (looksLikeName(words.join(' '))) return { kind: 'name', name: tidy(words.join(' ')) };
    return { kind: 'ask' };
  }
  const bare = BARE.exec(text);
  if (bare && !NOT_A_NAME.test(bare[1]) && bare[1].split(' ').length <= 3 && looksLikeName(bare[1])) return { kind: 'name', name: tidy(bare[1]) };
  return null;
}

export function namingReply(answer: NamingAnswer, currentName: string): string {
  if (answer.kind === 'ask') return 'What would you like to call me?';
  if (answer.kind === 'keep') return `Okay, I'll stay ${currentName}. What should I start with?`;
  return `${answer.name} it is. What should I start with?`;
}
