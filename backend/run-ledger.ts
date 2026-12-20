import fs from 'node:fs';
import path from 'node:path';
import { renameRetryingSync } from './durable-file.ts';

/**
 * Which chat runs are in flight, written to disk as each one starts and ends, so a run cut off by a crash,
 * a force quit or a restart is not lost: on the next start the bot picks it up in the same conversation,
 * after looking at what is already done. A job cut off twice, or long ago, is only reported; the user
 * says "continue" if it still matters.
 */
export interface LedgerEntry {
  threadId: string;
  prompt: string;
  source: string;
  startedAt: string;
  /** How many times it was already picked up again after a restart. */
  resumes?: number;
}

const MAX_PROMPT = 300;

export class RunLedger {
  readonly file: string;
  private open = new Map<string, LedgerEntry>();
  private kept = new Set<string>();
  /** Runs that were in flight when Nimbus last stopped, read once at start. */
  readonly leftovers: LedgerEntry[];

  constructor(file: string) {
    this.file = file;
    this.leftovers = RunLedger.read(file);
    if (this.leftovers.length) this.save();
  }

  static read(file: string): LedgerEntry[] {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { runs?: unknown };
      if (!Array.isArray(data.runs)) return [];
      return data.runs.filter((r): r is LedgerEntry => Boolean(r && typeof r.threadId === 'string' && typeof r.prompt === 'string'));
    } catch {
      return [];
    }
  }

  start(entry: Omit<LedgerEntry, 'startedAt'> & { startedAt?: string }): void {
    this.open.set(entry.threadId, { ...entry, prompt: entry.prompt.slice(0, MAX_PROMPT), startedAt: entry.startedAt ?? new Date().toISOString() });
    this.save();
  }

  /** How many jobs are running now. */
  activeCount(): number {
    return this.open.size;
  }

  /** This run was cut off by Nimbus closing: it stays on disk for the next start. */
  keep(threadId: string): void {
    this.kept.add(threadId);
  }

  finish(threadId: string): void {
    if (this.kept.has(threadId)) return;
    if (this.open.delete(threadId)) this.save();
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ runs: [...this.open.values()] }), { mode: 0o600 });
      renameRetryingSync(tmp, this.file);
    } catch {
      // A ledger that cannot be written only costs the after-crash note, never the run
    }
  }
}

/** A job is picked up by itself once, and only while it is still fresh. */
export const RESUME_WITHIN_MS = 12 * 60 * 60_000;
export function resumable(entry: LedgerEntry, now = Date.now()): boolean {
  const age = now - Date.parse(entry.startedAt);
  return (entry.resumes ?? 0) < 1 && age >= 0 && age < RESUME_WITHIN_MS;
}

/** What the chat says when a job goes on after a restart. */
export const RESUMED_NOTE = 'Nimbus was closed while I was on this. I’m picking up where I left off.';

/** The note left in a thread whose run was cut off. */
export function interruptedNote(entry: LedgerEntry): string {
  const asked = entry.prompt.replace(/\s+/g, ' ').trim();
  const short = asked.length > 120 ? `${asked.slice(0, 117)}...` : asked;
  return `Nimbus closed before it finished this: "${short}". I did not redo it on my own, in case part of it already happened. Say "continue" and I'll pick up where it stopped.`;
}
