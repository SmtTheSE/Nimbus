/**
 * Keeps the windows' copy of the app state current by sending only what changed. The whole state (every
 * chat with every step a bot took) is megabytes; sending it on each change froze the windows for a moment.
 * The main process holds a StateFeed, each window a StateMirror. Parts that did not change stay the very
 * same objects in the window, so it does not redraw them.
 */

type Json = Record<string, unknown>;
interface Thread extends Json { id: string; messages: Json[] }
type State = Json & { threads: Thread[] };

interface ThreadPatch {
  id: string;
  /** The chat without its messages, when that changed. */
  head?: Json;
  /** Message ids in order, when one came, went or moved. */
  order?: string[];
  /** New and changed messages. */
  messages?: Json[];
}
export interface StatePatch {
  seq: number;
  set?: Json;
  drop?: string[];
  /** Chat ids in order, when one came, went or moved. */
  order?: string[];
  threads?: ThreadPatch[];
}

/** Longest text kept from what a tool was given or gave back: the windows only show its first line. */
const STEP_TEXT = 600;

function cut(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return value.length > STEP_TEXT ? `${value.slice(0, STEP_TEXT)}…` : value;
  if (!value || typeof value !== 'object') return value;
  if (depth > 3) return undefined;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => cut(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cut(v, depth + 1)]));
}

/** A run's record as the windows need it: every step, without the long text its tools passed around. */
export function slimTrace<T>(trace: T): T {
  const steps = (trace as { steps?: Json[] } | null | undefined)?.steps;
  if (!Array.isArray(steps) || !steps.length) return trace;
  return { ...trace, steps: steps.map((s) => ({ ...s, args: cut(s.args), outputPreview: cut(s.outputPreview) })) };
}

export function slimMessage<T>(message: T): T {
  const trace = (message as { orchestration?: unknown } | null | undefined)?.orchestration;
  const slim = slimTrace(trace);
  return slim === trace ? message : { ...message, orchestration: slim };
}

/** Ids a list can be matched by: every item has one, and no two share it. */
function idsOf(list: readonly Json[]): string[] {
  const seen = new Set<string>();
  return list.map((m, i) => {
    const id = typeof m.id === 'string' && !seen.has(m.id) ? m.id : `#${i}`;
    seen.add(id);
    return id;
  });
}

interface SeenThread { head: string; order: string; messages: Map<string, string> }

export class StateFeed {
  seq = 0;
  private keys = new Map<string, string>();
  private order = '';
  private threads = new Map<string, SeenThread>();

  /** What changed since the last call, or null. */
  next(state: object): StatePatch | null {
    const { threads, ...rest } = state as State;
    const patch: StatePatch = { seq: this.seq + 1 };
    for (const [key, value] of Object.entries(rest)) {
      const json = JSON.stringify(value);
      if (json === undefined || this.keys.get(key) === json) continue;
      this.keys.set(key, json);
      (patch.set ??= {})[key] = value;
    }
    for (const key of [...this.keys.keys()]) {
      if (rest[key] !== undefined) continue;
      this.keys.delete(key);
      (patch.drop ??= []).push(key);
    }
    const order = JSON.stringify(threads.map((t) => t.id));
    if (order !== this.order) {
      this.order = order;
      patch.order = threads.map((t) => t.id);
      const now = new Set(patch.order);
      for (const id of [...this.threads.keys()]) if (!now.has(id)) this.threads.delete(id);
    }
    for (const thread of threads) {
      const changed = this.thread(thread);
      if (changed) (patch.threads ??= []).push(changed);
    }
    if (!patch.set && !patch.drop && !patch.order && !patch.threads) return null;
    this.seq = patch.seq;
    return patch;
  }

  private thread(thread: Thread): ThreadPatch | null {
    const { messages, ...head } = thread;
    const before = this.threads.get(thread.id);
    const ids = idsOf(messages);
    const now: SeenThread = { head: JSON.stringify(head), order: JSON.stringify(ids), messages: new Map() };
    const changed: Json[] = [];
    messages.forEach((message, i) => {
      const slim = slimMessage(message);
      const json = JSON.stringify(slim);
      now.messages.set(ids[i], json);
      if (before?.messages.get(ids[i]) !== json) changed.push({ key: ids[i], message: slim });
    });
    this.threads.set(thread.id, now);
    const patch: ThreadPatch = { id: thread.id };
    if (before?.head !== now.head) patch.head = head;
    if (before?.order !== now.order) patch.order = ids;
    if (changed.length) patch.messages = changed;
    return patch.head || patch.order || patch.messages ? patch : null;
  }

  /** Everything a window that just opened needs. Call next() first, so nothing is left waiting. */
  full(state: object): { seq: number; state: object } {
    const s = state as State;
    return { seq: this.seq, state: { ...s, threads: s.threads.map((t) => ({ ...t, messages: t.messages.map(slimMessage) })) } };
  }
}

export class StateMirror {
  state: State | null = null;
  seq = -1;
  private waiting: StatePatch[] = [];

  reset(seq: number, state: object): void {
    if (seq < this.seq) return; // an older answer that arrived late
    this.seq = seq;
    this.state = state as State;
    const queued = this.waiting.sort((a, b) => a.seq - b.seq);
    this.waiting = [];
    for (const patch of queued) this.apply(patch);
  }

  /** Applies a change. False: one before it is missing, so the whole state is needed again. */
  apply(patch: StatePatch): boolean {
    if (!this.state) {
      this.waiting.push(patch);
      return true;
    }
    if (patch.seq <= this.seq) return true;
    if (patch.seq !== this.seq + 1) {
      this.waiting.push(patch);
      return false;
    }
    const next: State = { ...this.state, ...patch.set } as State;
    for (const key of patch.drop ?? []) delete next[key];
    if (patch.order || patch.threads) {
      const byId = new Map(this.state.threads.map((t) => [t.id, t]));
      for (const change of patch.threads ?? []) byId.set(change.id, patched(byId.get(change.id), change));
      const ids = patch.order ?? this.state.threads.map((t) => t.id);
      next.threads = ids.flatMap((id) => byId.get(id) ?? []);
    }
    this.state = next;
    this.seq = patch.seq;
    return true;
  }
}

function patched(thread: Thread | undefined, change: ThreadPatch): Thread {
  const old = thread?.messages ?? [];
  let messages = old;
  if (change.order || change.messages) {
    const oldIds = idsOf(old);
    const byKey = new Map(oldIds.map((id, i) => [id, old[i]]));
    for (const { key, message } of (change.messages ?? []) as { key: string; message: Json }[]) byKey.set(key, message);
    messages = (change.order ?? oldIds).flatMap((id): Json[] => { const m = byKey.get(id); return m ? [m] : []; });
  }
  return { ...(change.head ?? thread), messages } as Thread;
}
