/**
 * Standing permissions: the way a business owner delegates. "Support may answer customer email on its
 * own, up to 20 a day." Review mode (draft, then you approve) is the default for every bot; a standing
 * permission lifts the OK for one kind of outward action, for one bot, up to a daily limit. Everything
 * else still asks, and the limits are enforced by the approval hook, not by the model:
 *   - only what your settings would ask about is lifted; a Never setting, a locked file, a rule of
 *     your own, a command Nimbus cannot read ahead, and work outside the bot's job still ask or stop
 *   - each use is written to a log Studio shows as "Done on its own today"
 *   - over the day's limit, the bot asks again
 * Pure and deterministic: see tests/standing.test.ts.
 */

export type StandingKind = 'mail' | 'messages' | 'calendar';
export const STANDING_KINDS: readonly StandingKind[] = Object.freeze(['mail', 'messages', 'calendar']);
/** Daily limits a person can pick. */
export const STANDING_LIMITS: readonly number[] = Object.freeze([5, 20, 50]);
export const MAX_PER_DAY = 50;

export const KIND_LABEL: Readonly<Record<StandingKind, { name: string; verb: string; noun: string }>> = Object.freeze({
  mail: { name: 'Send email', verb: 'send email', noun: 'emails' },
  messages: { name: 'Send messages', verb: 'send messages', noun: 'messages' },
  calendar: { name: 'Calendar invites', verb: 'create and update calendar events', noun: 'calendar changes' },
});

/** Per bot (by name, as its conversations know it): the daily limit for each kind; absent means off. */
export type StandingOrders = Record<string, Partial<Record<StandingKind, number>>>;

/** Orders as read back from disk: unknown kinds, bad numbers and empty bots are dropped. */
export function normalizeOrders(raw: unknown): StandingOrders {
  const bots = (raw as { bots?: unknown } | null)?.bots;
  const out: StandingOrders = {};
  if (!bots || typeof bots !== 'object') return out;
  for (const [name, v] of Object.entries(bots as Record<string, unknown>)) {
    if (!name.trim() || name.length > 80 || !v || typeof v !== 'object') continue;
    const kinds: Partial<Record<StandingKind, number>> = {};
    for (const k of STANDING_KINDS) {
      const n = (v as Record<string, unknown>)[k];
      if (typeof n === 'number' && Number.isInteger(n) && n > 0) kinds[k] = Math.min(n, MAX_PER_DAY);
    }
    if (Object.keys(kinds).length) out[name] = kinds;
  }
  return out;
}

/**
 * The bot whose permission applies: its own name, or for a piece of a split job ("Support (step 2)")
 * the bot it belongs to. Null when the bot has none.
 */
export function standingOwner(orders: StandingOrders, bot: string | undefined): string | null {
  if (!bot) return null;
  if (orders[bot]) return bot;
  const base = bot.replace(/ \([^()]*\)$/, '');
  return base !== bot && orders[base] ? base : null;
}

/** Sets (or with 0, removes) one bot's limit for one kind. */
export function setOrder(orders: StandingOrders, bot: string, kind: StandingKind, perDay: number): StandingOrders {
  const next: StandingOrders = { ...orders, [bot]: { ...(orders[bot] || {}) } };
  if (perDay > 0) next[bot][kind] = Math.min(Math.floor(perDay), MAX_PER_DAY);
  else delete next[bot][kind];
  if (!Object.keys(next[bot]).length) delete next[bot];
  return next;
}

/** One use of a standing permission, as the log keeps it (never message text, only a short target). */
export interface StandingUse {
  at: string;
  bot: string;
  kind: StandingKind;
  target: string;
}

/** The local calendar day of a time, "2026-12-06". */
export function dayOf(when: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${when.getFullYear()}-${p(when.getMonth() + 1)}-${p(when.getDate())}`;
}

/** Uses today, per bot and kind. */
export function usedToday(log: readonly StandingUse[], now: Date): Record<string, Partial<Record<StandingKind, number>>> {
  const today = dayOf(now);
  const out: Record<string, Partial<Record<StandingKind, number>>> = {};
  for (const u of log) {
    const t = new Date(u.at);
    if (Number.isNaN(t.getTime()) || dayOf(t) !== today) continue;
    out[u.bot] ??= {};
    out[u.bot][u.kind] = (out[u.bot][u.kind] || 0) + 1;
  }
  return out;
}

/** Calendar actions the "Calendar invites" permission covers. Deleting events always asks. */
const CALENDAR_COVERED = /^gcalendar mutate (create|quick-add|recurring|update|rsvp)$/;
export function calendarCovered(builtinAsk: string | null | undefined): boolean {
  return Boolean(builtinAsk && CALENDAR_COVERED.test(builtinAsk));
}

/** Which permission setting each kind lifts. */
export const KIND_KEY: Readonly<Partial<Record<StandingKind, string>>> = Object.freeze({ mail: 'mail.send', messages: 'messages.send' });

/**
 * What the bot is told at the start of a turn, so a review-mode role does not hold back what the
 * user delegated. Empty when the bot has no standing permission.
 */
export function standingNote(bot: string, orders: StandingOrders, used: Record<string, Partial<Record<StandingKind, number>>> = {}): string {
  const mine = orders[bot];
  if (!mine) return '';
  const lines = STANDING_KINDS.filter((k) => mine[k]).map((k) => {
    const n = used[bot]?.[k] || 0;
    return `- ${KIND_LABEL[k].verb}: up to ${mine[k]} a day (${n} used today)`;
  });
  return [
    'Standing permission from the user (they set this in Nimbus; it overrides review mode for these only):',
    ...lines,
    'For these, act without waiting for an OK when it is clearly part of your job and what the user would want. Say in one line what you sent or changed. Anything else, anything unusual (money, refunds, complaints, legal, a new recipient you are unsure of), or past the limit: draft it and ask.',
  ].join('\n');
}
