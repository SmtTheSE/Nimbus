/**
 * What keeps a job going to its end: when the engine or the connection drops out under it, and when the
 * bot stops with parts of its own list still open. Everything happens in the same conversation, where the
 * bot can see what it already did, so nothing is done twice.
 */
import type { ChecklistItem } from './checklist.ts';

/** Waits before each new try, in units of `retryDelayMs` (1.5 s): about 8 minutes in all. */
export const CARRY_ON_WAITS = [1, 3, 8, 20, 40, 80, 160] as const;
/** A busy service is asked fewer times: more tries would only add to it. */
export const BUSY_TRIES = 4;
/** How often a bot is sent back to parts it left open. */
export const MAX_PUSHES = 2;

export const CONNECTION_NOTE = 'The last request failed with a temporary error. Please continue the task where you left off.';
export const ENGINE_NOTE =
  'You were cut off in the middle of this job by a technical fault and are running again. Look at what is already done (files, messages sent, events, changes) and do not do any of that twice. Then finish the rest and give me the whole result.';

/** The user's job after Nimbus itself was closed in the middle of it. */
export function resumeAfterRestart(request: string): string {
  return `Nimbus was closed while you were on this job and has just opened again. My request was:\n<request>\n${request.trim()}\n</request>\nFirst look at what is already done (files, messages sent, events, changes) and do not do any of that twice. Then finish the rest and give me the whole result.`;
}

/** Nimbus looked for what the bot says it did and did not find it: the bot sorts it out, not the user. */
export function checkNote(found: string): string {
  return `I looked for what you did, and something does not match:\n${found.replace(/⚠️ /g, '').replace(/\n(?:Check it before you count on it|Treat that work as not done until it is checked again)\./g, '').trim()}\nLook for yourself first: it may be there after all. Only if it is really missing or wrong, put it right, and never send or create the same thing twice. Then give me your whole answer again, complete on its own, saying only what is true now. Do not mention this check.`;
}

export function openParts(checklist: readonly ChecklistItem[] | undefined): ChecklistItem[] {
  return (checklist ?? []).filter((i) => i.status !== 'completed' && i.status !== 'cancelled');
}

/** The reply hands work over, asks the user something or waits for a sign-in: open parts are fine then. */
export function waitsOnOthers(reply: string): boolean {
  return /<(?:handoff|team|sign-?in|connect)\b/i.test(reply) || /\?["')*_\s]*$/.test(reply.replace(/<next[\s\S]*$/i, '').trim());
}

export function finishNote(open: readonly ChecklistItem[]): string {
  return [
    'Your own list still has open parts:',
    ...open.slice(0, 8).map((i) => `- ${i.content}`),
    'Finish them now. If one cannot be done, try another way first; if that fails too, mark it dropped (-) and say in one line what is in the way. If they are in fact done, only update the marks.',
    'Then give me your whole answer again, complete on its own: I only read the last one.',
  ].join('\n');
}
