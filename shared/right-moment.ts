/**
 * When a bot may speak up by itself. What to say and when to say it are two separate questions: the right
 * words at 2 am, or in the middle of your own sentence, are still the wrong moment. Pure.
 */
export interface Moment {
  now: Date;
  /** The bot is answering something in that chat. */
  busy: boolean;
  /** Your last message in any chat (ms); 0 when there is none. */
  lastUserAt: number;
  /** When bots last asked you something by themselves, newest first (ms), and whether you answered. */
  asked: readonly { at: number; answered: boolean }[];
}

export type Verdict = { kind: 'now' } | { kind: 'wait'; why: 'night' | 'busy' | 'talking' | 'enough' | 'resting' };

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
export const DAY_STARTS = 8.5;
export const DAY_ENDS = 21.5;
export const MAX_A_DAY = 2;
const APART = 3 * 60 * MIN;
/** Two in a row left unanswered: the bot takes the hint. */
const REST = 14 * DAY;

export function rightMoment({ now, busy, lastUserAt, asked }: Moment): Verdict {
  const ms = now.getTime();
  const hour = now.getHours() + now.getMinutes() / 60;
  if (hour < DAY_STARTS || hour >= DAY_ENDS) return { kind: 'wait', why: 'night' };
  if (busy) return { kind: 'wait', why: 'busy' };
  if (ms - lastUserAt < 4 * MIN) return { kind: 'wait', why: 'talking' };
  const [last, before] = asked;
  if (last && before && !last.answered && !before.answered && ms - last.at < REST) return { kind: 'wait', why: 'resting' };
  if (last && ms - last.at < APART) return { kind: 'wait', why: 'enough' };
  if (asked.filter((a) => new Date(a.at).toDateString() === now.toDateString()).length >= MAX_A_DAY) return { kind: 'wait', why: 'enough' };
  return { kind: 'now' };
}

/** Asking days later is odd: after this it is let go. */
export const TOO_LATE_MS = 4 * DAY;
