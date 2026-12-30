import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { niceTop, repeatWords, scheduleView, upcomingRuns, usageView } from '../src/lib/overview.ts';
import { NimbusStore } from '../backend/store.ts';
import type { Routine, Thread } from '../src/types.ts';

const NOW = new Date(2026, 11, 23, 12).getTime(); // a Wednesday
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const routine = (id: string, schedule: unknown, extra: Partial<Routine> = {}): Routine =>
  ({ id, name: id, prompt: 'x', projectId: 'nimbus', schedule, enabled: true, lastRunAt: null, lastStatus: null, runCount: 0, createdAt: iso(NOW - 48 * HOUR), ...extra }) as Routine;

test('upcoming runs: the next turn of each routine, soonest first', () => {
  const runs = upcomingRuns([
    routine('daily', { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], at: '08:30' }),
    routine('hourly', { kind: 'every', minutes: 60 }, { lastRunAt: iso(NOW - HOUR / 2) }),
    routine('never-ran', { kind: 'every', minutes: 60 }),
    routine('water', { kind: 'every', minutes: 90, remind: true }, { enabledAt: iso(NOW - HOUR) }),
    routine('call', { kind: 'once', at: iso(NOW + 2 * HOUR), remind: true }),
    routine('gone', { kind: 'once', at: iso(NOW - HOUR), remind: true }),
    routine('paused', { kind: 'every', minutes: 5 }, { pausedReason: 'Failed 3 times' }),
    routine('off', { kind: 'every', minutes: 5 }, { enabled: false }),
  ], NOW);
  assert.deepEqual(runs.slice(0, 4).map((r) => [r.routine.id, (r.at - NOW) / 60_000]), [['never-ran', 0], ['hourly', 30], ['water', 30], ['call', 120]]);
  // Today's 8:30 has passed, so it is tomorrow's
  assert.equal(runs.length, 5);
  assert.equal(runs[4].at, new Date(2026, 11, 24, 8, 30).getTime());
  assert.deepEqual(runs.map((r) => repeatWords(r.routine)), ['then every 1h', 'then every 1h', 'then every 90m', '', 'every day']);
});

test('the schedule puts triggers and far-off ones apart, and leaves finished reminders out', () => {
  const view = scheduleView([
    routine('brief', { kind: 'weekly', days: [3, 4], at: '18:00' }),
    routine('notes', { kind: 'weekly', days: [4], at: '09:00' }),
    routine('mail', { kind: 'mail', query: 'from:maya', everyMinutes: 15 }),
    routine('new year', { kind: 'once', at: iso(NOW + 20 * 24 * HOUR), remind: true }),
    routine('by hand', { kind: 'manual' }),
    routine('stopped', { kind: 'every', minutes: 5 }, { pausedReason: 'Failed 3 times' }),
    routine('done', { kind: 'once', at: iso(NOW - HOUR), remind: true }, { enabled: false }),
  ], NOW);
  assert.deepEqual(view.days.map((d) => [d.label, d.runs.map((r) => r.routine.id)]), [['Today', ['brief']], ['Tomorrow', ['notes']]]);
  assert.deepEqual(view.later.map((r) => r.routine.id), ['mail', 'new year']);
  assert.deepEqual(view.off.map((r) => [r.routine.id, r.when]), [['by hand', 'Manual'], ['stopped', 'Failed 3 times']]);
});

test('usage adds up by day and by bot, and says how many replies had no count', () => {
  const reply = (at: number, input: number, output: number) => ({ id: String(at), role: 'assistant', content: 'x', createdAt: iso(at), orchestration: { steps: [], antigravity: { conversationId: 'c', tokens: { input, output, cacheRead: 9999 } } } });
  const threads = [
    { id: 'a', projectId: 'inbox', messages: [reply(NOW, 100, 20), reply(NOW - 24 * HOUR, 50, 0), reply(NOW - 30 * 24 * HOUR, 5000, 0), { id: 'u', role: 'user', content: 'hi', createdAt: iso(NOW) }] },
    { id: 'b', projectId: 'research', messages: [reply(NOW, 900, 100)] },
    { id: 'c', projectId: 'code', messages: [reply(NOW, 0, 0)] },
  ] as unknown as Thread[];
  const view = usageView(threads, NOW);
  assert.equal(view.days.length, 14);
  assert.deepEqual([view.days[13].replies, view.days[13].tokens, view.days[12].tokens], [3, 1120, 50]);
  assert.deepEqual(view.bots, [{ projectId: 'research', replies: 1, tokens: 1000 }, { projectId: 'inbox', replies: 2, tokens: 170 }, { projectId: 'code', replies: 1, tokens: 0 }]);
  assert.deepEqual([view.replies, view.tokens, view.checks, view.uncounted], [4, 1170, 0, 1]);

  // A bot's own checks are in no chat, but they are used all the same
  const all = usageView(threads, NOW, { '2026-12-23': { inbox: 2000 }, '2026-11-01': { inbox: 7 } });
  assert.deepEqual([all.replies, all.tokens, all.checks, all.days[13].tokens], [4, 3170, 2000, 3120]);
  assert.deepEqual(all.bots[0], { projectId: 'inbox', replies: 2, tokens: 2170 });
});

test('the chart scale ends on a round number at or above the largest day', () => {
  assert.deepEqual([0, 1, 3, 1120, 5000, 7_300_000].map(niceTop), [1, 1, 4, 2000, 5000, 10_000_000]);
});

test('unread replies remember the first one not seen, until they are read', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-unread-'));
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const thread = store.state.threads[0];
    const add = (content: string) => store.appendMessage(thread.id, { role: 'assistant', content })!;
    const first = add('one');
    add('two');
    const third = add('three');
    assert.deepEqual(thread.unread, { kind: 'reply', messageId: third.id, firstId: first.id });
    store.setThreadUnread(thread.id, false, third.id);
    assert.equal(thread.unread, undefined);
    const next = add('four');
    assert.deepEqual(thread.unread, { kind: 'reply', messageId: next.id, firstId: next.id });
    await store.saveNow();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
