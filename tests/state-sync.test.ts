import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StateFeed, StateMirror, slimTrace, type StatePatch } from '../shared/state-sync.ts';

const message = (id: string, content = id, extra = {}) => ({ id, role: 'assistant', content, ...extra });
const start = () => ({
  activeThreadId: 'a',
  settings: { theme: 'dark' },
  threads: [
    { id: 'a', title: 'A', messages: [message('1'), message('2')] },
    { id: 'b', title: 'B', messages: [message('3')] },
  ],
});
type S = ReturnType<typeof start> & Record<string, unknown>;

/** One window following a state, over the same text the app sends. */
function linked(state: S) {
  const feed = new StateFeed();
  const mirror = new StateMirror();
  feed.next(state);
  const whole = JSON.parse(JSON.stringify(feed.full(state)));
  mirror.reset(whole.seq, whole.state);
  return { feed, mirror, send: () => {
    const patch = feed.next(state);
    const text = patch && JSON.stringify(patch);
    if (text) assert.equal(mirror.apply(JSON.parse(text)), true);
    return text ?? '';
  } };
}

test('a window follows every kind of change and ends with the same state', () => {
  const s = start() as S;
  const { mirror, send } = linked(s);
  const changes: (() => void)[] = [
    () => { s.threads[0].messages.push(message('4')); },
    () => { s.threads[0].messages[1].content = 'edited'; },
    () => { s.threads[1].messages.splice(0, 1); },
    () => { s.threads[0].messages.reverse(); },
    () => { s.threads.unshift({ id: 'c', title: 'C', messages: [message('5')] }); },
    () => { s.threads.splice(1, 1); },
    () => { s.threads.reverse(); s.threads[0].title = 'Renamed'; },
    () => { s.settings.theme = 'light'; s.extra = [1]; },
    () => { delete s.extra; s.activeThreadId = 'b'; },
    () => { s.threads[0].messages.push({ role: 'user', content: 'no id' } as never, message('5'), message('5', 'same id')); },
    () => { s.threads = []; },
  ];
  for (const change of changes) {
    change();
    send();
    assert.deepEqual(mirror.state, JSON.parse(JSON.stringify(s)));
  }
});

test('only what changed is sent, and the rest keeps its identity', () => {
  const s = start() as S;
  s.threads[1].messages[0].content = 'x'.repeat(100_000);
  const { mirror, send } = linked(s);
  const before = mirror.state!;
  s.threads[0].messages.push(message('4'));
  assert.ok(send().length < 300);
  const after = mirror.state!;
  assert.notEqual(after, before);
  assert.equal(after.threads[1], before.threads[1]);
  assert.equal(after.settings, before.settings);
  assert.equal(after.threads[0].messages[0], before.threads[0].messages[0]);
  assert.equal(send(), '');
});

test('a missed change is noticed, and the whole state puts it right', () => {
  const s = start() as S;
  const { feed, mirror } = linked(s);
  s.threads[0].title = 'One';
  feed.next(s);
  s.threads[0].title = 'Two';
  assert.equal(mirror.apply(JSON.parse(JSON.stringify(feed.next(s)))), false);
  const whole = JSON.parse(JSON.stringify(feed.full(s)));
  mirror.reset(whole.seq, whole.state);
  assert.equal(mirror.state!.threads[0].title, 'Two');
  s.threads[0].title = 'Three';
  assert.equal(mirror.apply(feed.next(s) as StatePatch), true);
  assert.equal(mirror.state!.threads[0].title, 'Three');
});

test('changes that arrive before the first state wait for it, and an older answer is ignored', () => {
  const s = start() as S;
  const feed = new StateFeed();
  feed.next(s);
  const whole = JSON.parse(JSON.stringify(feed.full(s)));
  s.threads[0].title = 'Later';
  const mirror = new StateMirror();
  mirror.apply(JSON.parse(JSON.stringify(feed.next(s))));
  mirror.reset(whole.seq, whole.state);
  assert.equal(mirror.state!.threads[0].title, 'Later');
  mirror.reset(whole.seq, whole.state);
  assert.equal(mirror.state!.threads[0].title, 'Later');
});

test('windows get short step text, while the saved run keeps all of it', () => {
  const long = 'y'.repeat(50_000);
  const trace = { steps: [{ id: 's', status: 'error', args: { path: '/tmp/a.txt', content: long, deep: { list: [long] } }, outputPreview: long }] };
  const slim = slimTrace(trace);
  assert.ok(JSON.stringify(slim).length < 2500);
  assert.equal(slim.steps[0].args.path, '/tmp/a.txt');
  assert.equal(slim.steps[0].status, 'error');
  assert.equal(trace.steps[0].outputPreview.length, 50_000);
});
