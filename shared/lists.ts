/**
 * Lists in plain words, with no model: "add milk and eggs to my shopping list", "what's on my shopping
 * list?", "cross off milk from my shopping list", "clear my packing list", "what lists do I have?".
 * The same lists are kept for chat, the phone and the bot's os_list tool (backend/lists.ts).
 *
 * Pure and deterministic. Words either read as one clear list request, or not at all (and then go to
 * the bot as a normal message). See tests/lists.test.ts.
 */

export interface ListItem {
  text: string;
  addedAt: string;
}

export interface NamedList {
  /** As shown: "Shopping list". */
  name: string;
  items: ListItem[];
  updatedAt: string;
}

export interface ListsState {
  lists: Record<string, NamedList>;
}

export type ListCommand =
  | { kind: 'add'; list: string; items: string[] }
  | { kind: 'show'; list: string }
  | { kind: 'remove'; list: string; items: string[] }
  | { kind: 'clear'; list: string }
  | { kind: 'lists' };

export const MAX_LISTS = 50;
export const MAX_ITEMS = 200;
export const MAX_ITEM_CHARS = 200;

const SYNONYMS: Record<string, string> = {
  grocery: 'shopping',
  groceries: 'shopping',
  'grocery shopping': 'shopping',
  shop: 'shopping',
  todo: 'to-do',
  'to do': 'to-do',
  todos: 'to-do',
  'to-dos': 'to-do',
  'things to do': 'to-do',
};

/** "My Grocery" / "the to do" / "Packing" -> the key a list is kept under: "shopping", "to-do", "packing". */
export function listKey(raw: string): string {
  const k = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:my|the|our|a)\s+/, '')
    .replace(/\s+lists?$/, '')
    .trim();
  return SYNONYMS[k] ?? k;
}

/** "shopping" -> "Shopping list". */
export function listName(key: string): string {
  return `${key.charAt(0).toUpperCase()}${key.slice(1)} list`;
}

/** "milk, eggs and bread" -> ["milk", "eggs", "bread"]; "milk and eggs" too. Tidy, no repeats. */
export function splitItems(raw: string): string[] {
  const s = raw.replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '');
  const parts = s.includes(',') || s.includes(';') ? s.split(/\s*[,;]\s*(?:and\s+|&\s*)?|\s+(?:and|&)\s+(?=[^,;]*$)/i) : s.split(/\s+(?:and|&)\s+/i);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const t = p.replace(/^(?:some|a few|an?)\s+/i, '').trim().slice(0, MAX_ITEM_CHARS);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

const LEAD = '(?:(?:hey |ok |okay )?(?:please |pls |can you |could you |would you )?)';
const OWNER = '(?:my|the|our)';
const NAME = "([\\p{L}\\p{N}][\\p{L}\\p{N}' -]{0,30}?)";

/** One clear list request, or null. */
export function parseListCommand(text: string): ListCommand | null {
  const s = text.trim().replace(/\s+/g, ' ').replace(/[?!.]+$/, '');
  let m = new RegExp(`^${LEAD}(?:add|put|throw|stick|write(?: down)?|pop) (.+?) (?:to|on|onto|in|into) ${OWNER} ${NAME} list(?: please)?$`, 'iu').exec(s);
  if (m) return add(m[2], m[1]);
  m = new RegExp(`^${NAME} list: (.+)$`, 'iu').exec(s);
  if (m) return add(m[1], m[2]);
  m = new RegExp(`^${LEAD}(?:what(?:'s| is| are|s)(?: (?:on|in))?|show(?: me)?|read(?: me)?|open|check|see|view|get) ${OWNER} ${NAME} list(?: please)?$`, 'iu').exec(s);
  if (m) return { kind: 'show', list: listKey(m[1]) };
  m = new RegExp(`^${LEAD}(?:remove|delete|take|cross|tick|check|strike|scratch) (?:off )?(.+?) (?:off |from |on |in )?(?:of )?${OWNER} ${NAME} list$`, 'iu').exec(s);
  if (m && !/^(?:off|out)$/i.test(m[1])) return remove(m[2], m[1]);
  m = new RegExp(`^${LEAD}(?:clear|empty|reset|wipe|delete|erase)(?: out)? ${OWNER} ${NAME} list$`, 'iu').exec(s);
  if (m) return { kind: 'clear', list: listKey(m[1]) };
  if (/^(?:what|which) lists (?:do i have|have i got|are there)$|^(?:show|list)(?: me)? (?:all )?(?:of )?my lists$|^my lists$/i.test(s)) return { kind: 'lists' };
  return null;
}

function add(list: string, items: string): ListCommand | null {
  const key = listKey(list);
  const parts = splitItems(items);
  return key && parts.length ? { kind: 'add', list: key, items: parts } : null;
}

function remove(list: string, items: string): ListCommand | null {
  const key = listKey(list);
  const parts = splitItems(items);
  return key && parts.length ? { kind: 'remove', list: key, items: parts } : null;
}

const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

/** The item a removal means: its number in the list, the same text, or one whose words it all names. */
export function findItem(items: readonly ListItem[], said: string): number {
  const n = /^#?(\d{1,3})$/.exec(said.trim());
  if (n) return Number(n[1]) >= 1 && Number(n[1]) <= items.length ? Number(n[1]) - 1 : -1;
  const exact = items.findIndex((i) => i.text.toLowerCase() === said.toLowerCase());
  if (exact >= 0) return exact;
  const want = words(said);
  if (!want.length) return -1;
  const hits = items.map((it, i) => ({ i, have: words(it.text) })).filter(({ have }) => want.every((w) => have.some((h) => h === w || h.startsWith(w) || (w.length > 3 && w.startsWith(h) && h.length > 3))));
  return hits.length === 1 ? hits[0].i : -1;
}

export interface ListResult {
  state: ListsState;
  /** What to say back. */
  text: string;
  changed: boolean;
}

const joinWords = (xs: readonly string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** "Shopping list:\n1. milk\n2. eggs". */
export function showText(list: NamedList | undefined, key: string): string {
  const name = list?.name ?? listName(key);
  if (!list?.items.length) return `Your ${name.toLowerCase()} is empty.`;
  return [`${name} (${list.items.length}):`, ...list.items.map((it, i) => `${i + 1}. ${it.text}`)].join('\n');
}

/** Carries out a list request. Pure: returns the new state and the words to answer with. */
export function applyListCommand(state: ListsState, cmd: ListCommand, now: Date): ListResult {
  const lists = { ...state.lists };
  const at = now.toISOString();
  if (cmd.kind === 'lists') {
    const all = Object.entries(lists).filter(([, l]) => l.items.length);
    const text = all.length
      ? ['Your lists:', ...all.map(([, l]) => `- ${l.name} (${l.items.length} ${l.items.length === 1 ? 'item' : 'items'})`)].join('\n')
      : 'You have no lists yet. Try "add milk and eggs to my shopping list".';
    return { state, text, changed: false };
  }
  const key = cmd.list;
  const list = lists[key];
  if (cmd.kind === 'show') return { state, text: showText(list, key), changed: false };
  if (cmd.kind === 'clear') {
    if (!list?.items.length) return { state, text: `Your ${listName(key).toLowerCase()} is already empty.`, changed: false };
    delete lists[key];
    return { state: { lists }, text: `Cleared your ${list.name.toLowerCase()} (${joinWords(list.items.map((i) => i.text))}).`, changed: true };
  }
  if (cmd.kind === 'add') {
    if (!list && Object.keys(lists).length >= MAX_LISTS) return { state, text: `You already have ${MAX_LISTS} lists. Clear one first.`, changed: false };
    const next: NamedList = list ? { ...list, items: [...list.items] } : { name: listName(key), items: [], updatedAt: at };
    const added: string[] = [];
    const had: string[] = [];
    for (const item of cmd.items) {
      if (next.items.some((i) => i.text.toLowerCase() === item.toLowerCase())) had.push(item);
      else if (next.items.length < MAX_ITEMS) {
        next.items.push({ text: item, addedAt: at });
        added.push(item);
      }
    }
    if (!added.length) return { state, text: had.length ? `${cap(joinWords(had))} ${had.length === 1 ? 'is' : 'are'} already on your ${next.name.toLowerCase()}.` : `Your ${next.name.toLowerCase()} is full (${MAX_ITEMS} items).`, changed: false };
    next.updatedAt = at;
    lists[key] = next;
    const also = had.length ? ` (${joinWords(had)} ${had.length === 1 ? 'was' : 'were'} already there)` : '';
    return { state: { lists }, text: `Added ${joinWords(added)} to your ${next.name.toLowerCase()}${also}. ${next.items.length} ${next.items.length === 1 ? 'item' : 'items'} now.`, changed: true };
  }
  // remove
  if (!list?.items.length) return { state, text: `Your ${listName(key).toLowerCase()} is empty.`, changed: false };
  const items = [...list.items];
  const removed: string[] = [];
  const missing: string[] = [];
  // Numbers refer to the list as shown, so take them all before any goes
  const picks = cmd.items.map((said) => ({ said, i: findItem(items, said) }));
  for (const p of picks) (p.i >= 0 && !removed.includes(items[p.i].text) ? removed.push(items[p.i].text) : missing.push(p.said));
  if (!removed.length) return { state, text: `${cap(joinWords(missing))} ${missing.length === 1 ? "isn't" : "aren't"} on your ${list.name.toLowerCase()}.\n${showText(list, key)}`, changed: false };
  const left = items.filter((i) => !removed.includes(i.text));
  if (left.length) lists[key] = { ...list, items: left, updatedAt: at };
  else delete lists[key];
  const miss = missing.length ? ` ${cap(joinWords(missing))} ${missing.length === 1 ? "wasn't" : "weren't"} on it.` : '';
  const rest = left.length ? ` ${left.length} left.` : ` Your ${list.name.toLowerCase()} is empty now.`;
  return { state: { lists }, text: `Crossed off ${joinWords(removed)}.${rest}${miss}`, changed: true };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
