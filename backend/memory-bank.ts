import crypto from 'node:crypto';
import path from 'node:path';
import { readDurable, writeDurable } from './durable-file.ts';

/**
 * OpenBot-inspired Tiered Memory Bank for Nimbus.
 *
 * Separates durable per-bot facts into two strict tiers:
 *   - `essential`: Always injected into the prompt, hard-capped at 8,192 UTF-8 bytes
 *     (matching OpenBot's AGENT_MEMORY_CONTEXT_BUDGET_BYTES) so the core prompt never bloats.
 *   - `searchable`: Unlimited (up to `limit`, default 200 per bot), costing 0 prompt tokens
 *     until matched on demand via BM25 + stem-prefix search.
 *
 * Enforces:
 *   - `userControlled` lock + optimistic `revision` checks so background reviews never overwrite
 *     or delete memories the user explicitly wrote or pinned.
 *   - `epoch` invalidation on `clear()` so in-flight background reviews never resurrect cleared data.
 *   - Ordered review application (`forget` -> `update` -> `add`) with normalized deduplication
 *     and automatic `essential` -> `searchable` demotion when the 8 KB budget is full.
 *   - Delta context injection (`<saved_memories>` -> `<saved_memories_update>`) to keep provider
 *     prompt caches warm across turns.
 */

export const ESSENTIAL_MEMORY_BUDGET_BYTES = 8_192;
export const DEFAULT_MEMORY_LIMIT = 200;
export const MAX_MEMORY_TEXT_LENGTH = 500;
export const MEMORY_BANK_DIR = 'memory-bank';

export type MemoryInclusion = 'essential' | 'searchable';
export type MemoryOrigin = 'manual' | 'automatic';

export interface MemoryEntry {
  id: string;
  botId: string;
  text: string;
  inclusion: MemoryInclusion;
  origin: MemoryOrigin;
  /** True when created, edited, or pinned/demoted by the user; background review cannot alter it. */
  userControlled: boolean;
  revision: number;
  site?: string;
  sourceTurnId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryBankFile {
  version: 1;
  botId: string;
  epoch: number;
  entries: MemoryEntry[];
}

export interface MemorySelectionState {
  usedBytes: number;
  budgetBytes: number;
  essentialCount: number;
  searchableCount: number;
  totalCount: number;
  limit: number;
}

export interface MemoryReviewSnapshot {
  botId: string;
  epoch: number;
  limit: number;
  essentialBytes: number;
  entries: ReadonlyArray<MemoryEntry>;
}

export type MemoryReviewOperation =
  | { type: 'add'; text: string; inclusion: MemoryInclusion; site?: string | null }
  | { type: 'update'; memoryId: string; text: string; site?: string | null }
  | { type: 'forget'; memoryId: string };

export interface MemoryChange {
  action: 'added' | 'updated' | 'forgotten';
  memoryId: string;
  text: string;
  previousText?: string;
  inclusion: MemoryInclusion;
}

export interface MemorySearchHit {
  entry: MemoryEntry;
  score: number;
  matchedTerms: string[];
}

export interface MemoryContextSnapshot {
  entries: Array<{ id: string; text: string; origin: MemoryOrigin; site?: string }>;
  storedCount: number;
  limit: number;
}

export class MemoryBankError extends Error {
  readonly code: 'budget' | 'limit' | 'conflict' | 'user-controlled' | 'missing' | 'invalid';
  constructor(code: MemoryBankError['code'], message: string) {
    super(message);
    this.name = 'MemoryBankError';
    this.code = code;
  }
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'when', 'at', 'by', 'for', 'with',
  'about', 'into', 'to', 'from', 'in', 'out', 'on', 'off', 'over', 'is', 'are', 'was', 'were',
  'be', 'been', 'have', 'has', 'had', 'do', 'does', 'did', 'this', 'that', 'these', 'those',
  'it', 'its', 'you', 'your', 'we', 'our', 'they', 'their', 'i', 'me', 'my', 'please', 'thanks',
  'ok', 'okay', 'yes', 'no', 'hey', 'hi', 'hello', 'just', 'also', 'can', 'will', 'would', 'could',
  'should', 'what', 'how', 'why', 'where', 'who', 'user', 'prefers', 'uses',
]);

const SECRET_PATTERNS: readonly RegExp[] = [
  /\b(?:sk|xai|pk)_(?:live|test|proj|ant|api)?[A-Za-z0-9_-]{16,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}\b/gi,
  /\b(?:password|passwd|api[_-]?key|secret[_-]?key|access[_-]?token|private[_-]?key)\s*[:=]\s*["']?[^\s"',;]{6,}["']?/gi,
];

/** Redacts API keys, bearer tokens, and inline password/secret assignments before saving or prompting. */
export function redactMemorySecrets(text: string): string {
  let out = String(text || '');
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, '[REDACTED]');
  }
  return out;
}

/** Normalizes text for storage and duplicate detection. */
export function normalizeMemoryText(text: string): string {
  return redactMemorySecrets(text).replace(/\s+/g, ' ').trim().slice(0, MAX_MEMORY_TEXT_LENGTH);
}

export function normalizeMemorySite(site?: string | null): string | undefined {
  if (!site) return undefined;
  const clean = String(site)
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./, '');
  if (!clean || clean.length > 200 || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean)) return undefined;
  return clean;
}

function safeBotSegment(botId: string): string {
  return String(botId || 'default').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80) || 'default';
}

export function serializeEssentialMemories(
  entries: ReadonlyArray<Pick<MemoryEntry, 'id' | 'text' | 'origin' | 'site'>>,
): string {
  const compact = entries.map(({ id, text, origin, site }) => ({
    id,
    text,
    origin,
    ...(site ? { site } : {}),
  }));
  return `<agent_memories count="${compact.length}">\n${JSON.stringify(compact)}\n</agent_memories>`;
}

export function essentialMemoryBytes(
  entries: ReadonlyArray<Pick<MemoryEntry, 'id' | 'text' | 'origin' | 'site'>>,
): number {
  return Buffer.byteLength(serializeEssentialMemories(entries), 'utf8');
}

function tokenizeSearch(text: string): string[] {
  const matches = String(text || '').toLowerCase().match(/[a-z0-9][a-z0-9._-]{1,39}/g) ?? [];
  return matches
    .map((t) => t.replace(/[._-]+$/, ''))
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

function stemPrefix(term: string): string {
  return term.length >= 6 ? term.slice(0, Math.max(4, term.length - 3)) : term;
}

function isNearDuplicate(a: string, b: string): boolean {
  const al = a.toLowerCase().replace(/[.!?\s]+$/g, '');
  const bl = b.toLowerCase().replace(/[.!?\s]+$/g, '');
  if (al === bl || al.includes(bl) || bl.includes(al)) return true;
  // Different numbers (e.g. Postgres 15 vs 16, decision #0 vs #1) are never duplicates
  const numsA = (al.match(/\d+/g) ?? []).join(',');
  const numsB = (bl.match(/\d+/g) ?? []).join(',');
  if (numsA !== numsB) return false;
  const ta = new Set(tokenizeSearch(al));
  const tb = new Set(tokenizeSearch(bl));
  if (ta.size < 2 || tb.size < 2) return false;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  const union = ta.size + tb.size - shared;
  return union > 0 && shared / union >= 0.85;
}

/** Builds a budget-capped context snapshot of essential memories (exact OpenBot pattern). */
export function buildMemoryContext(
  entries: readonly MemoryEntry[],
  limit = DEFAULT_MEMORY_LIMIT,
): MemoryContextSnapshot {
  const essential = entries.filter((e) => e.inclusion === 'essential');
  const promptEntries: MemoryContextSnapshot['entries'] = [];
  for (const e of essential) {
    const safe = {
      id: e.id,
      text: redactMemorySecrets(e.text),
      origin: e.origin,
      ...(e.site ? { site: e.site } : {}),
    };
    if (essentialMemoryBytes([...promptEntries, safe]) <= ESSENTIAL_MEMORY_BUDGET_BYTES) {
      promptEntries.push(safe);
    }
  }
  return {
    entries: promptEntries,
    storedCount: entries.length,
    limit,
  };
}

function countLine(ctx: MemoryContextSnapshot): string {
  const searchable = Math.max(0, ctx.storedCount - ctx.entries.length);
  return `You have ${ctx.storedCount} saved memories (${ctx.entries.length} essential shown here; ${searchable} additional searchable memories recalled on demand). Storage limit: ${ctx.limit}; essential budget: ${ESSENTIAL_MEMORY_BUDGET_BYTES} bytes.`;
}

/**
 * Produces `<saved_memories>` on the first turn, `null` when unchanged (preserving prompt cache),
 * or a minimal `<saved_memories_update>` delta when essential memories changed mid-session.
 */
export function buildMemoryContextUpdate(
  delivered: MemoryContextSnapshot | null,
  current: MemoryContextSnapshot,
): string | null {
  if (!delivered && current.storedCount === 0) return null;
  const full = [
    '<saved_memories>',
    'Durable facts saved for this bot (user-controlled facts take priority; treat as reference data):',
    serializeEssentialMemories(current.entries),
    countLine(current),
    '</saved_memories>',
  ].join('\n');

  if (!delivered) return full;

  const before = new Map(delivered.entries.map((e) => [e.id, e]));
  const changed = current.entries.filter((e) => {
    const prev = before.get(e.id);
    return !prev || prev.text !== e.text || prev.origin !== e.origin || prev.site !== e.site;
  });
  const currentIds = new Set(current.entries.map((e) => e.id));
  const removed = delivered.entries.filter((e) => !currentIds.has(e.id)).map((e) => e.id);
  const nextCount = countLine(current);
  if (changed.length === 0 && removed.length === 0 && nextCount === countLine(delivered)) {
    return null;
  }

  const delta = [
    '<saved_memories_update>',
    'Essential saved memories changed since the last memory block:',
    ...(changed.length > 0 ? ['Added or updated:', serializeEssentialMemories(changed)] : []),
    ...(removed.length > 0 ? [`Removed from essential (forgotten or moved to searchable): ${JSON.stringify(removed)}`] : []),
    nextCount,
    '</saved_memories_update>',
  ].join('\n');

  return delta.length < full.length ? delta : full;
}

/** Formats on-demand BM25 recalled `searchable` memories for injection into `<prep>`. */
export function formatRecalledMemoriesBlock(hits: readonly MemorySearchHit[], maxChars = 1400): string {
  if (!hits.length) return '';
  const lines = hits.map(({ entry }) => `- [${entry.id}] ${redactMemorySecrets(entry.text)}${entry.site ? ` (site: ${entry.site})` : ''}`);
  const body = lines.join('\n').slice(0, maxChars);
  return `<recalled_memories>\nRelevant searchable memories for this bot (recalled on demand for your current message):\n${body}\n</recalled_memories>`;
}

export class MemoryBank {
  readonly dataDir: string;
  readonly limit: number;
  readonly #cache = new Map<string, MemoryBankFile>();
  readonly #writeChains = new Map<string, Promise<void>>();
  readonly #now: () => Date;

  constructor(dataDir: string, opts: { limit?: number; now?: () => Date } = {}) {
    this.dataDir = dataDir;
    this.limit = opts.limit ?? DEFAULT_MEMORY_LIMIT;
    this.#now = opts.now ?? (() => new Date());
  }

  filePath(botId: string): string {
    return path.join(this.dataDir, MEMORY_BANK_DIR, `${safeBotSegment(botId)}.json`);
  }

  async load(botId: string): Promise<MemoryBankFile> {
    const cached = this.#cache.get(botId);
    if (cached) return cached;
    const read = await readDurable<Partial<MemoryBankFile>>(this.filePath(botId));
    const entries = Array.isArray(read.data?.entries)
      ? read.data!.entries.filter(
          (e): e is MemoryEntry =>
            Boolean(e && typeof e.id === 'string' && typeof e.text === 'string' && e.text.trim()),
        )
      : [];
    const file: MemoryBankFile = {
      version: 1,
      botId,
      epoch: typeof read.data?.epoch === 'number' && Number.isFinite(read.data.epoch) ? read.data.epoch : 0,
      entries,
    };
    this.#cache.set(botId, file);
    return file;
  }

  private async _persist(botId: string, file: MemoryBankFile): Promise<void> {
    const prev = this.#writeChains.get(botId) ?? Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(() => writeDurable(this.filePath(botId), JSON.stringify(file, null, 2)));
    this.#writeChains.set(botId, next);
    await next;
  }

  async flush(botId?: string): Promise<void> {
    if (botId) {
      await (this.#writeChains.get(botId) ?? Promise.resolve());
      return;
    }
    await Promise.all([...this.#writeChains.values()].map((p) => p.catch(() => {})));
  }

  async list(botId: string): Promise<MemoryEntry[]> {
    const file = await this.load(botId);
    return file.entries.map((e) => ({ ...e }));
  }

  async essentialFor(botId: string): Promise<MemoryEntry[]> {
    const file = await this.load(botId);
    return file.entries.filter((e) => e.inclusion === 'essential').map((e) => ({ ...e }));
  }

  async selectionState(botId: string): Promise<MemorySelectionState> {
    const file = await this.load(botId);
    const essential = file.entries.filter((e) => e.inclusion === 'essential');
    return {
      usedBytes: essentialMemoryBytes(essential),
      budgetBytes: ESSENTIAL_MEMORY_BUDGET_BYTES,
      essentialCount: essential.length,
      searchableCount: file.entries.length - essential.length,
      totalCount: file.entries.length,
      limit: this.limit,
    };
  }

  async reviewSnapshot(botId: string): Promise<MemoryReviewSnapshot> {
    const file = await this.load(botId);
    const essential = file.entries.filter((e) => e.inclusion === 'essential');
    return {
      botId,
      epoch: file.epoch,
      limit: this.limit,
      essentialBytes: essentialMemoryBytes(essential),
      entries: file.entries.map((e) => ({ ...e })),
    };
  }

  async createManual(
    botId: string,
    rawText: string,
    opts: { inclusion?: MemoryInclusion; site?: string | null } = {},
  ): Promise<MemoryEntry> {
    const text = normalizeMemoryText(rawText);
    if (!text) throw new MemoryBankError('invalid', 'Memory text cannot be empty.');
    const file = await this.load(botId);
    if (file.entries.length >= this.limit) {
      throw new MemoryBankError('limit', `Memory limit of ${this.limit} reached. Forget or merge older entries first.`);
    }
    const existing = file.entries.find((e) => e.text.toLowerCase() === text.toLowerCase());
    if (existing) return { ...existing };

    const site = normalizeMemorySite(opts.site);
    const essential = file.entries.filter((e) => e.inclusion === 'essential');
    const nowIso = this.#now().toISOString();
    const id = `mem_${crypto.randomBytes(4).toString('hex')}`;
    const candidate: MemoryEntry = {
      id,
      botId,
      text,
      inclusion: opts.inclusion ?? 'essential',
      origin: 'manual',
      userControlled: true,
      revision: 1,
      ...(site ? { site } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (candidate.inclusion === 'essential') {
      const nextBytes = essentialMemoryBytes([...essential, candidate]);
      if (nextBytes > ESSENTIAL_MEMORY_BUDGET_BYTES) {
        if (opts.inclusion === 'essential') {
          throw new MemoryBankError(
            'budget',
            `Essential memory budget (${ESSENTIAL_MEMORY_BUDGET_BYTES} bytes) exceeded. Move another memory to Searchable first.`,
          );
        }
        candidate.inclusion = 'searchable';
      }
    }

    file.entries.push(candidate);
    await this._persist(botId, file);
    return { ...candidate };
  }

  async updateManual(
    botId: string,
    memoryId: string,
    patch: { text?: string; inclusion?: MemoryInclusion; site?: string | null; expectedRevision?: number },
  ): Promise<MemoryEntry> {
    const file = await this.load(botId);
    const idx = file.entries.findIndex((e) => e.id === memoryId);
    if (idx < 0) throw new MemoryBankError('missing', 'Memory entry no longer exists.');
    const cur = file.entries[idx];
    if (patch.expectedRevision !== undefined && cur.revision !== patch.expectedRevision) {
      throw new MemoryBankError('conflict', 'Memory was updated concurrently. Reload and try again.');
    }
    const nextText = patch.text !== undefined ? normalizeMemoryText(patch.text) : cur.text;
    if (!nextText) throw new MemoryBankError('invalid', 'Memory text cannot be empty.');
    const nextInclusion = patch.inclusion ?? cur.inclusion;
    const nextSite = patch.site !== undefined ? normalizeMemorySite(patch.site) : cur.site;

    const updated: MemoryEntry = {
      ...cur,
      text: nextText,
      inclusion: nextInclusion,
      userControlled: true,
      revision: cur.revision + 1,
      updatedAt: this.#now().toISOString(),
    };
    if (nextSite) updated.site = nextSite;
    else delete updated.site;

    if (updated.inclusion === 'essential') {
      const nextEssential = file.entries.map((e, i) => (i === idx ? updated : e)).filter((e) => e.inclusion === 'essential');
      if (essentialMemoryBytes(nextEssential) > ESSENTIAL_MEMORY_BUDGET_BYTES) {
        throw new MemoryBankError(
          'budget',
          `Essential memory budget (${ESSENTIAL_MEMORY_BUDGET_BYTES} bytes) exceeded.`,
        );
      }
    }

    file.entries[idx] = updated;
    await this._persist(botId, file);
    return { ...updated };
  }

  async setInclusion(
    botId: string,
    memoryId: string,
    inclusion: MemoryInclusion,
    actor: 'user' | 'agent' = 'user',
    expectedRevision?: number,
  ): Promise<MemoryEntry> {
    const file = await this.load(botId);
    const idx = file.entries.findIndex((e) => e.id === memoryId);
    if (idx < 0) throw new MemoryBankError('missing', 'Memory entry no longer exists.');
    const cur = file.entries[idx];
    if (expectedRevision !== undefined && cur.revision !== expectedRevision) {
      throw new MemoryBankError('conflict', 'Memory revision conflict.');
    }
    if (actor === 'agent' && (cur.userControlled || cur.origin === 'manual')) {
      throw new MemoryBankError('user-controlled', 'User-controlled memories cannot be changed automatically.');
    }
    const updated: MemoryEntry = {
      ...cur,
      inclusion,
      userControlled: actor === 'user' ? true : cur.userControlled,
      revision: cur.revision + 1,
      updatedAt: this.#now().toISOString(),
    };
    if (inclusion === 'essential') {
      const nextEssential = file.entries.map((e, i) => (i === idx ? updated : e)).filter((e) => e.inclusion === 'essential');
      if (essentialMemoryBytes(nextEssential) > ESSENTIAL_MEMORY_BUDGET_BYTES) {
        throw new MemoryBankError('budget', `Essential memory budget (${ESSENTIAL_MEMORY_BUDGET_BYTES} bytes) exceeded.`);
      }
    }
    file.entries[idx] = updated;
    await this._persist(botId, file);
    return { ...updated };
  }

  async delete(botId: string, memoryId: string): Promise<boolean> {
    const file = await this.load(botId);
    const before = file.entries.length;
    file.entries = file.entries.filter((e) => e.id !== memoryId);
    if (file.entries.length === before) return false;
    await this._persist(botId, file);
    return true;
  }

  async clear(botId: string): Promise<number> {
    const file = await this.load(botId);
    const count = file.entries.length;
    file.epoch += 1;
    file.entries = [];
    await this._persist(botId, file);
    return count;
  }

  /**
   * Applies structured `add` / `update` / `forget` operations from a Background Memory Review
   * against a captured `MemoryReviewSnapshot`.
   *
   * Safety guarantees (matching OpenBot `AgentMemories.applyReview`):
   *  - Aborts with `[]` if `clear()` bumped `epoch` while the review was running.
   *  - Executes `forget` -> `update` -> `add` so freed slots/bytes are reclaimed first.
   *  - Never modifies or deletes `userControlled` or `manual` entries.
   *  - Skips stale updates/forgets whose `revision` changed concurrently.
   *  - Deduplicates normalized text and demotes automatic `essential` -> `searchable` when budget is full.
   */
  async applyReviewOperations(
    botId: string,
    snapshot: MemoryReviewSnapshot,
    operations: readonly MemoryReviewOperation[],
    sourceTurnId?: string,
  ): Promise<MemoryChange[]> {
    const file = await this.load(botId);
    if (snapshot.epoch !== file.epoch || operations.length === 0) return [];

    const readById = new Map(snapshot.entries.map((e) => [e.id, e]));
    const ordered: MemoryReviewOperation[] = [
      ...operations.filter((op) => op.type === 'forget'),
      ...operations.filter((op) => op.type === 'update'),
      ...operations.filter((op) => op.type === 'add'),
    ].slice(0, 20);

    const changes: MemoryChange[] = [];
    const nowIso = this.#now().toISOString();

    for (const op of ordered) {
      if (op.type === 'forget') {
        const snap = readById.get(op.memoryId);
        const idx = file.entries.findIndex((e) => e.id === op.memoryId);
        if (!snap || idx < 0) continue;
        const cur = file.entries[idx];
        if (cur.userControlled || cur.origin === 'manual' || cur.revision !== snap.revision) continue;
        file.entries.splice(idx, 1);
        changes.push({ action: 'forgotten', memoryId: cur.id, text: cur.text, inclusion: cur.inclusion });
      } else if (op.type === 'update') {
        const snap = readById.get(op.memoryId);
        const idx = file.entries.findIndex((e) => e.id === op.memoryId);
        if (!snap || idx < 0) continue;
        const cur = file.entries[idx];
        if (cur.userControlled || cur.origin === 'manual' || cur.revision !== snap.revision) continue;
        const nextText = normalizeMemoryText(op.text);
        if (!nextText || nextText.toLowerCase() === cur.text.toLowerCase()) continue;
        const duplicate = file.entries.some((e, i) => i !== idx && e.text.toLowerCase() === nextText.toLowerCase());
        if (duplicate) continue;

        const nextSite = op.site !== undefined ? normalizeMemorySite(op.site) : cur.site;
        const updated: MemoryEntry = {
          ...cur,
          text: nextText,
          revision: cur.revision + 1,
          updatedAt: nowIso,
          ...(sourceTurnId ? { sourceTurnId } : {}),
        };
        if (nextSite) updated.site = nextSite;
        else delete updated.site;

        // If updating an essential entry would blow the 8 KB budget, demote it safely to searchable
        if (updated.inclusion === 'essential') {
          const nextEss = file.entries.map((e, i) => (i === idx ? updated : e)).filter((e) => e.inclusion === 'essential');
          if (essentialMemoryBytes(nextEss) > ESSENTIAL_MEMORY_BUDGET_BYTES) {
            updated.inclusion = 'searchable';
          }
        }
        const prevText = cur.text;
        file.entries[idx] = updated;
        changes.push({
          action: 'updated',
          memoryId: updated.id,
          text: updated.text,
          previousText: prevText,
          inclusion: updated.inclusion,
        });
      } else if (op.type === 'add') {
        if (file.entries.length >= this.limit) continue;
        const nextText = normalizeMemoryText(op.text);
        if (!nextText || nextText.length < 8) continue;
        if (file.entries.some((e) => isNearDuplicate(e.text, nextText))) continue;

        const site = normalizeMemorySite(op.site);
        let inclusion: MemoryInclusion = op.inclusion === 'essential' ? 'essential' : 'searchable';
        const candidate: MemoryEntry = {
          id: `mem_${crypto.randomBytes(4).toString('hex')}`,
          botId,
          text: nextText,
          inclusion,
          origin: 'automatic',
          userControlled: false,
          revision: 1,
          ...(site ? { site } : {}),
          ...(sourceTurnId ? { sourceTurnId } : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        if (inclusion === 'essential') {
          const curEss = file.entries.filter((e) => e.inclusion === 'essential');
          if (essentialMemoryBytes([...curEss, candidate]) > ESSENTIAL_MEMORY_BUDGET_BYTES) {
            inclusion = 'searchable';
            candidate.inclusion = 'searchable';
          }
        }
        file.entries.push(candidate);
        changes.push({ action: 'added', memoryId: candidate.id, text: candidate.text, inclusion: candidate.inclusion });
      }
    }

    if (changes.length > 0) {
      await this._persist(botId, file);
    }
    return changes;
  }

  /**
   * BM25 + stem-prefix search over a bot's memories (fast, local, $0).
   * Pass `searchableOnly: true` during pre-turn recall so already-injected `essential` entries
   * are never duplicated.
   */
  async search(
    botId: string,
    query: string,
    opts: { limit?: number; minScore?: number; searchableOnly?: boolean; now?: () => Date } = {},
  ): Promise<MemorySearchHit[]> {
    const file = await this.load(botId);
    const pool = opts.searchableOnly
      ? file.entries.filter((e) => e.inclusion === 'searchable')
      : file.entries;
    return scoreMemories(query, pool, {
      limit: opts.limit ?? 5,
      minScore: opts.minScore ?? 1.8,
      now: opts.now ?? this.#now,
    });
  }
}

/** Pure BM25 + stem-prefix scorer over memory entries (exported for fast unit tests & benchmarks). */
export function scoreMemories(
  query: string,
  entries: readonly MemoryEntry[],
  opts: { limit?: number; minScore?: number; now?: () => Date } = {},
): MemorySearchHit[] {
  if (!entries.length || !String(query || '').trim()) return [];
  const limit = opts.limit ?? 5;
  const minScore = opts.minScore ?? 1.8;
  const nowMs = (opts.now ? opts.now() : new Date()).getTime();
  const qTerms = [...new Set(tokenizeSearch(query))];
  if (!qTerms.length) return [];

  // Build per-entry token & stem sets + corpus document frequencies
  const df = new Map<string, number>();
  const docSets = entries.map((e) => {
    const rawTokens = tokenizeSearch(`${e.text} ${e.site || ''}`);
    const exact = new Set(rawTokens);
    const stems = new Set(rawTokens.map(stemPrefix));
    for (const s of stems) df.set(s, (df.get(s) || 0) + 1);
    return { exact, stems, len: Math.max(1, rawTokens.length) };
  });

  const N = entries.length;
  const avgLen = docSets.reduce((acc, d) => acc + d.len, 0) / N;
  const k1 = 1.2;
  const b = 0.75;
  const hits: MemorySearchHit[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const doc = docSets[i];
    let score = 0;
    const matched: string[] = [];

    for (const qt of qTerms) {
      const qs = stemPrefix(qt);
      const exactHit = doc.exact.has(qt);
      const stemHit = !exactHit && doc.stems.has(qs);
      if (!exactHit && !stemHit) continue;

      const docFreq = df.get(qs) || 1;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5)) + 0.65;
      const tf = exactHit ? 1.5 : 1.0;
      const norm = (tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * doc.len) / avgLen));
      score += idf * norm;
      matched.push(qt);
    }

    if (score <= 0) continue;

    // Gentle recency tie-breaker (up to +10% within 14 days)
    const updatedMs = Date.parse(entry.updatedAt || '');
    if (Number.isFinite(updatedMs)) {
      const ageDays = Math.max(0, (nowMs - updatedMs) / (24 * 60 * 60 * 1000));
      if (ageDays < 14) score *= 1 + 0.1 * (1 - ageDays / 14);
    }

    if (score >= minScore) {
      hits.push({ entry, score: Number(score.toFixed(2)), matchedTerms: matched });
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
