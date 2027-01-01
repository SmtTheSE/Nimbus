import crypto from 'node:crypto';
import { tidy } from '../shared/memory-tidy.ts';
import { peopleIn } from '../shared/people.ts';
import type { MemoryBank, MemoryChange } from './memory-bank.ts';

const TIDY_EVERY_MS = 24 * 3600_000;

/** After a turn: who you mentioned is remembered, and once a day the bot's memories are read against each other. No model. */
export class MemoryCare {
  private bank: MemoryBank;
  private now: () => number;
  private tidiedAt = new Map<string, number>();

  constructor(bank: MemoryBank, now: () => number = () => Date.now()) {
    this.bank = bank;
    this.now = now;
  }

  async afterTurn(botId: string, text: string): Promise<MemoryChange[]> {
    const people = peopleIn(text);
    const due = this.now() - (this.tidiedAt.get(botId) ?? 0) > TIDY_EVERY_MS;
    if (!people.length && !due) return [];
    const snapshot = await this.bank.reviewSnapshot(botId);
    const gone = due ? tidy(snapshot.entries, new Date(this.now())) : [];
    this.tidiedAt.set(botId, due ? this.now() : this.tidiedAt.get(botId)!);
    return this.bank.applyReviewOperations(
      botId,
      snapshot,
      [
        ...gone.slice(0, 16).map((g) => ({ type: 'forget' as const, memoryId: g.id })),
        ...people.map((p) => ({ type: 'add' as const, text: p, inclusion: 'searchable' as const })),
      ],
      `care_${crypto.randomBytes(3).toString('hex')}`,
    );
  }
}
