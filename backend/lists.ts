/**
 * The user's lists (shopping, to-do, packing ...), kept in lists.json in the Nimbus data folder.
 * Changed from chat and the phone in words (shared/lists.ts) and by the bot's os_list tool through
 * the local gateway. Writes go to a temp file and are renamed into place, so a crash never leaves a
 * half-written file; the last good copy is kept as lists.json.bak.
 */
import fs from 'node:fs';
import path from 'node:path';
import { applyListCommand, listKey, parseListCommand, splitItems, type ListCommand, type ListsState } from '../shared/lists.ts';
import { renameRetryingSync } from './durable-file.ts';

export const LISTS_FILE = 'lists.json';

export class ListStore {
  private readonly file: string;
  private readonly now: () => number;

  constructor(dataDir: string, { now = () => Date.now() }: { now?: () => number } = {}) {
    this.file = path.join(dataDir, LISTS_FILE);
    this.now = now;
  }

  read(): ListsState {
    for (const f of [this.file, `${this.file}.bak`]) {
      try {
        const v = JSON.parse(fs.readFileSync(f, 'utf8')) as ListsState;
        if (v && typeof v.lists === 'object' && v.lists) return v;
      } catch {
        /* missing or unreadable: try the backup, then start empty */
      }
    }
    return { lists: {} };
  }

  private write(state: ListsState): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, `${this.file}.bak`);
    renameRetryingSync(tmp, this.file);
  }

  /** Carries out a request and saves; returns what to say. */
  apply(cmd: ListCommand): string {
    const r = applyListCommand(this.read(), cmd, new Date(this.now()));
    if (r.changed) this.write(r.state);
    return r.text;
  }

  /** "add milk to my shopping list" and the rest, answered with no model; null when the words are not about a list. */
  fromWords(text: string): string | null {
    const cmd = parseListCommand(text);
    return cmd ? this.apply(cmd) : null;
  }

  /**
   * The bot's os_list tool. `action`: show, add, remove, clear or lists; `items` one per entry (or one
   * string with commas). Returns the same words a person would get.
   */
  fromTool({ action, list, items }: { action: string; list?: string; items?: string[] | string }): { ok: boolean; text: string } {
    const key = listKey(String(list || ''));
    const parts = (Array.isArray(items) ? items : [String(items || '')]).flatMap((i) => splitItems(String(i)));
    if (action === 'lists') return { ok: true, text: this.apply({ kind: 'lists' }) };
    if (!key) return { ok: false, text: 'Say which list, e.g. "shopping" or "to-do".' };
    if (action === 'show') return { ok: true, text: this.apply({ kind: 'show', list: key }) };
    if (action === 'clear') return { ok: true, text: this.apply({ kind: 'clear', list: key }) };
    if (action === 'add' || action === 'remove') {
      if (!parts.length) return { ok: false, text: `Say which items to ${action}.` };
      return { ok: true, text: this.apply({ kind: action, list: key, items: parts }) };
    }
    return { ok: false, text: 'action must be show, add, remove, clear or lists.' };
  }
}
