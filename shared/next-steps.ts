/**
 * Suggested next steps: after a finished answer a bot may offer two or three things it could do next
 * ("Book the cheapest one", "Add it to my calendar"). They arrive as a block at the end of its reply,
 *   <next>
 *   - Book the cheapest one
 *   - Add it to my calendar
 *   </next>
 * which is taken out of the answer and shown as buttons; a tap sends that line as your next message.
 * Pure and deterministic: see tests/next-steps.test.ts.
 */

export const MAX_NEXT_STEPS = 3;
/** A suggestion is a short request, not a paragraph. */
export const MAX_NEXT_STEP_CHARS = 80;

const BLOCK_RE = /<next>([\s\S]*?)<\/next>/gi;
/** A block the bot started but never closed (a cut-off reply) is dropped from the answer too. */
const OPEN_RE = /<next>[\s\S]*$/i;

/** The rule bots are given, so every bot writes the block the same way. */
export const NEXT_STEPS_RULE =
  '- After a finished answer that leads somewhere, you may end with up to 3 next steps you can really do for the user, as a block on its own lines: <next> then one line each starting with "- ", then </next>. Write each as the user would ask it, in their language, under 60 characters ("Book the cheapest one", "Add it to my calendar", "Make it a PDF"). Leave the block out for small talk, questions to the user, waiting for an OK, or when nothing useful follows. Never put anything else in the block.';

function cleanStep(raw: string): string | null {
  const s = raw
    .replace(/^\s*(?:[-*+•]|\d+[.)])\s*/, '')
    .replace(/^["'“‘]+|["'”’]+$/g, '')
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length < 2 || s.length > MAX_NEXT_STEP_CHARS) return null;
  // Not a link, a command or markup: one plain request the bot can do
  if (/<|>|https?:\/\/|^\//.test(s)) return null;
  return s;
}

/** Splits a reply into the answer (without any next-steps block) and the steps, at most 3, no repeats. */
export function splitNextSteps(text: string): { text: string; next: string[] } {
  const next: string[] = [];
  let answer = text.replace(BLOCK_RE, (_, body: string) => {
    for (const line of body.split('\n')) {
      const step = cleanStep(line);
      if (step && next.length < MAX_NEXT_STEPS && !next.some((n) => n.toLowerCase() === step.toLowerCase())) next.push(step);
    }
    return '';
  });
  answer = answer.replace(OPEN_RE, '');
  return { text: answer.replace(/\n{3,}/g, '\n\n').trim(), next };
}

/** The answer alone, for every place a reply is shown (streamed, landed, final). */
export function stripNextSteps(text: string): string {
  return /<next>/i.test(text) ? splitNextSteps(text).text : text;
}

/** Suggestions stored on a message (its run trace), checked again because the store is read back from disk. */
export function nextStepsOf(orchestration: unknown): string[] {
  const list = (orchestration as { antigravity?: { next?: unknown } } | null)?.antigravity?.next;
  if (!Array.isArray(list)) return [];
  return list
    .filter((s): s is string => typeof s === 'string')
    .map((s) => cleanStep(s))
    .filter((s): s is string => Boolean(s))
    .slice(0, MAX_NEXT_STEPS);
}
