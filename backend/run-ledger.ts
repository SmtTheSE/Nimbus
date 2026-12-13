import fs from 'node:fs';
import path from 'node:path';
import { renameRetryingSync } from './durable-file.ts';

/**
 * Which chat runs are in flight, written to disk as each one starts and ends, so a run cut off by a crash,
 * a force quit or a restart is not lost in silence: on the next start Nimbus says what was stopped.
 * It does not redo the run by itself (part of it may already have happened, like a sent mail); the user
 * says "continue" and the bot picks up in the same conversation.
 */
export interface LedgerEntry {
  threadId: string;
  prompt: string;
  source: string;
  startedAt: string;
}

const MAX_PROMPT = 300;

export class RunLedger {
  readonly file: string;
  private open = new Map<string, LedgerEntry>();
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

  finish(threadId: string): void {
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

/** The note left in a thread whose run was cut off. */
export function interruptedNote(entry: LedgerEntry): string {
  const asked = entry.prompt.replace(/\s+/g, ' ').trim();
  const short = asked.length > 120 ? `${asked.slice(0, 117)}...` : asked;
  return `Nimbus closed before it finished this: "${short}". I did not redo it on my own, in case part of it already happened. Say "continue" and I'll pick up where it stopped.`;
}
