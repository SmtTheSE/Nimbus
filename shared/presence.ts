/**
 * Whether you are at the computer, from the OS's own signals: lock / unlock, sleep / wake, and how
 * long since the last key or mouse input. Pure: the main process feeds it events and idle seconds
 * (Electron powerMonitor on macOS and Windows) and acts on what it returns.
 *
 * "Away" starts when the screen locks, the computer sleeps, or input has been idle for `idleAwayMs`
 * (backdated to the last input). "Back" is the first unlock, wake-with-input, or fresh input after that.
 */

export const DEFAULT_IDLE_AWAY_MS = 10 * 60_000;

export interface Returned {
  /** When you left (last input, lock or sleep). */
  awaySince: number;
  backAt: number;
  awayMs: number;
}

export class PresenceTracker {
  private awaySince: number | null = null;
  private readonly idleAwayMs: number;

  constructor(idleAwayMs = DEFAULT_IDLE_AWAY_MS) {
    this.idleAwayMs = idleAwayMs;
  }

  get isAway(): boolean {
    return this.awaySince !== null;
  }

  /** Screen locked or the computer went to sleep. */
  left(at: number): void {
    if (this.awaySince === null) this.awaySince = at;
  }

  /**
   * Unlock or wake. Counts as back only when input is fresh (a wake with the lid closed, a
   * scheduled wake, or a dark-wake has no input, so it waits for the next poll).
   */
  unlocked(now: number, idleSeconds: number): Returned | null {
    return this.poll(now, idleSeconds, true);
  }

  /** Called every so often with the OS idle time. Returns the moment you come back, once. */
  poll(now: number, idleSeconds: number, explicit = false): Returned | null {
    const idleMs = Math.max(0, idleSeconds) * 1000;
    if (this.awaySince === null) {
      if (idleMs >= this.idleAwayMs) this.awaySince = now - idleMs;
      return null;
    }
    // Back: input in the last minute (or right now, on unlock)
    if (idleMs < (explicit ? 120_000 : 60_000)) {
      const awaySince = this.awaySince;
      this.awaySince = null;
      return { awaySince, backAt: now, awayMs: Math.max(0, now - awaySince) };
    }
    return null;
  }
}

/**
 * Apps that just started: in `now` but not in `before`, by normalized name. The first look (no
 * `before`) only records what is running, so apps already open never count as opened.
 */
export function newlyOpened(before: readonly string[] | null, now: readonly string[], normalize: (s: string) => string): string[] {
  if (!before) return [];
  const had = new Set(before.map(normalize));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of now) {
    const n = normalize(name);
    if (!n || had.has(n) || seen.has(n)) continue;
    seen.add(n);
    out.push(name);
  }
  return out;
}
