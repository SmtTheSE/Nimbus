import { StateMirror, type StatePatch } from '../../shared/state-sync';

type Fn = (...args: unknown[]) => unknown;
type Bridge = Record<string, unknown>;

/**
 * window.nimbus as the app uses it, over the raw bridge the desktop app exposes. The raw one sends only
 * what changed in the state, as text (the fast way across); here that becomes whole-state updates again.
 */
export function wrapBridge(raw: Bridge): Bridge {
  const mirror = new StateMirror();
  const listeners = new Set<(state: object) => void>();
  const arrivals = new Set<() => void>();
  let fetching: Promise<void> | null = null;

  const arrived = () => {
    for (const check of [...arrivals]) check();
  };
  const fetchAll = (): Promise<void> => {
    fetching ??= (raw.getWholeState as () => Promise<string>)()
      .then((text) => {
        const { seq, state } = JSON.parse(text) as { seq: number; state: object };
        mirror.reset(seq, state);
        arrived();
        for (const cb of listeners) cb(mirror.state!);
      })
      .catch(() => {})
      .finally(() => { fetching = null; });
    return fetching;
  };
  (raw.onStatePatch as (cb: (text: string) => void) => void)((text) => {
    const before = mirror.state;
    if (!mirror.apply(JSON.parse(text) as StatePatch)) return void fetchAll();
    if (!mirror.state || mirror.state === before) return;
    arrived();
    for (const cb of listeners) cb(mirror.state);
  });

  /** The state once it holds change `seq` (answers and changes travel separately). */
  const stateAt = async (seq: number): Promise<object> => {
    if (mirror.seq < seq) {
      await new Promise<void>((resolve) => {
        const done = () => { if (mirror.seq < seq) return; finish(); };
        const finish = () => { arrivals.delete(done); window.clearTimeout(timer); resolve(); };
        const timer = window.setTimeout(() => void fetchAll().then(finish), 400);
        arrivals.add(done);
      });
    }
    return mirror.state!;
  };

  const out: Bridge = {};
  for (const [name, value] of Object.entries(raw)) {
    out[name] = typeof value !== 'function' ? value : (...args: unknown[]) => {
      const res = (value as Fn)(...args);
      if (typeof (res as Promise<unknown> | undefined)?.then !== 'function') return res;
      return (res as Promise<unknown>).then((r: unknown) => {
        const at = (r as { stateAt?: unknown } | null)?.stateAt;
        return typeof at === 'number' ? stateAt(at) : r;
      });
    };
  }
  out.getBootstrap = async () => {
    const { wholeState, ...rest } = (await (raw.getBootstrap as () => Promise<Bridge>)()) as Bridge & { wholeState: string };
    const { seq, state } = JSON.parse(wholeState) as { seq: number; state: object };
    mirror.reset(seq, state);
    arrived();
    return { ...rest, state: mirror.state };
  };
  out.onStateUpdate = (cb: (state: object) => void) => {
    listeners.add(cb);
    return () => { listeners.delete(cb); };
  };
  return out;
}

const raw = (window as unknown as { nimbusBridge?: Bridge }).nimbusBridge;
if (raw && !window.nimbus) (window as unknown as { nimbus: Bridge }).nimbus = wrapBridge(raw);
