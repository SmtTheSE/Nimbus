import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RoutineScheduler } from '../backend/routines.ts';
import type { RoutineRunPromptInput, RoutineStore, RoutineStoreState } from '../backend/routines.ts';
import { readRoutine } from '../backend/store.ts';
import type { Routine } from '../backend/store.ts';
import { describeSchedule, parseSchedule, ScheduleError, WEEKDAYS } from '../shared/schedule.ts';
import type { Schedule } from '../shared/schedule.ts';

/** Local time, so the tests mean the same wall clock in any time zone. Dec 4 2026 is a Friday. */
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime();

function setup(startMs: number) {
  let clock = startMs;
  const state: RoutineStoreState = { routines: [], threads: [], activeProjectId: 'p1', lastUserActivityAt: new Date(startMs).toISOString() };
  const store: RoutineStore = { getState: () => state, scheduleSave() {} };
  const calls: RoutineRunPromptInput[] = [];
  const sched = new RoutineScheduler(store, { async runPrompt(p) { calls.push(p); return { ok: true }; } }, { now: () => clock, settleMs: 0 });
  /** One scheduler tick at `ms`, with the user active then, and its runs finished. */
  const tickAt = async (ms: number) => {
    clock = ms;
    state.lastUserActivityAt = new Date(ms).toISOString();
    sched._tick();
    await new Promise((r) => setTimeout(r, 10));
  };
  return { sched, calls, tickAt };
}

const friday5pm: Schedule = parseSchedule({ kind: 'weekly', days: [5], at: '17:00' });

test('"Every Friday 5 PM" runs at 5 PM on Friday, once, and not on other days', async () => {
  const { sched, calls, tickAt } = setup(at(2, 9)); // Wednesday
  sched.create({ name: 'Week wrap-up', prompt: 'wrap up my week', schedule: friday5pm, enabled: true });
  await tickAt(at(3, 17, 5)); // Thursday 5:05 PM
  await tickAt(at(4, 16, 59)); // Friday 4:59 PM
  assert.equal(calls.length, 0);
  await tickAt(at(4, 17, 0));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].prompt, 'wrap up my week');
  await tickAt(at(4, 17, 30));
  await tickAt(at(10, 12)); // next Thursday
  assert.equal(calls.length, 1, 'once per Friday');
  await tickAt(at(11, 17, 1));
  assert.equal(calls.length, 2, 'the next Friday');
});

test('a new clock routine does not fire for a slot that passed before it was switched on', async () => {
  const { sched, calls, tickAt } = setup(at(4, 18)); // Friday 6 PM, after today's 5 PM
  sched.create({ name: 'x', prompt: 'x', schedule: friday5pm, enabled: true });
  await tickAt(at(4, 18, 1));
  await tickAt(at(7, 9));
  assert.equal(calls.length, 0);
});

test('after a long sleep a clock routine catches up once, not once per missed slot', async () => {
  const { sched, calls, tickAt } = setup(at(1, 8));
  sched.create({ name: 'standup', prompt: 'x', schedule: parseSchedule({ kind: 'weekly', days: WEEKDAYS, at: '09:00' }), enabled: true });
  await tickAt(at(1, 9)); // Tuesday 9 AM
  assert.equal(calls.length, 1);
  await tickAt(at(4, 9, 30)); // Mac slept through Wed and Thu
  await tickAt(at(4, 9, 31));
  assert.equal(calls.length, 2);
  await tickAt(at(5, 9, 30)); // Saturday: not a weekday
  await tickAt(at(6, 9, 30)); // Sunday
  assert.equal(calls.length, 2);
});

function downloads() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-dl-'));
}

/** Files in these tests are dated by the test clock, not the real one, so they pass on any day. */
function stamp(file: string, ms: number) {
  fs.utimesSync(file, new Date(ms), new Date(ms));
}

test('"When a PDF lands in Downloads" runs once per new PDF, with its path in the prompt', async () => {
  const dir = downloads();
  fs.writeFileSync(path.join(dir, 'old.pdf'), 'already here');
  const { sched, calls, tickAt } = setup(at(4, 9));
  sched.create({ name: 'File PDFs', prompt: 'file this PDF', schedule: parseSchedule({ kind: 'folder', dir, extensions: ['.PDF'] }), enabled: true });
  await tickAt(at(4, 9, 1));
  assert.equal(calls.length, 0, 'files already there never fire');

  fs.writeFileSync(path.join(dir, 'invoice.pdf'), '%PDF');
  fs.writeFileSync(path.join(dir, 'photo.png'), 'png');
  fs.writeFileSync(path.join(dir, 'report.pdf.crdownload'), 'partial');
  for (const f of ['invoice.pdf', 'photo.png', 'report.pdf.crdownload']) stamp(path.join(dir, f), at(4, 9, 1));
  await tickAt(at(4, 9, 2));
  assert.equal(calls.length, 1);
  const paths = /<files>(.*)<\/files>/.exec(calls[0].prompt)?.[1];
  assert.deepEqual(JSON.parse(paths || '[]'), [path.join(dir, 'invoice.pdf')]);

  await tickAt(at(4, 9, 3));
  assert.equal(calls.length, 1, 'the same file never fires twice');

  fs.renameSync(path.join(dir, 'report.pdf.crdownload'), path.join(dir, 'report.pdf'));
  await tickAt(at(4, 9, 4));
  assert.equal(calls.length, 2, 'a finished download fires');
  assert.match(calls[1].prompt, /report\.pdf/);
  assert.doesNotMatch(calls[1].prompt, /invoice/);
});

test('a file still being written waits until it settles', async () => {
  const dir = downloads();
  const state: RoutineStoreState = { routines: [], threads: [], activeProjectId: 'p1', lastUserActivityAt: new Date().toISOString() };
  const calls: string[] = [];
  let clock = Date.now();
  const sched = new RoutineScheduler({ getState: () => state, scheduleSave() {} }, { async runPrompt(p) { calls.push(p.prompt); return { ok: true }; } }, { now: () => clock, settleMs: 60_000 });
  sched.create({ name: 'x', prompt: 'x', schedule: parseSchedule({ kind: 'folder', dir, extensions: [] }), enabled: true });
  sched._tick();
  fs.writeFileSync(path.join(dir, 'big.zip'), 'still downloading');
  sched._tick();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 0);
  clock += 61_000;
  sched._tick();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 1);
});

test('a missing watched folder pauses the routine with the reason', async () => {
  const { sched, calls, tickAt } = setup(at(4, 9));
  const r = sched.create({ name: 'x', prompt: 'x', schedule: parseSchedule({ kind: 'folder', dir: path.join(downloads(), 'gone'), extensions: [] }), enabled: true });
  await tickAt(at(4, 9, 1));
  assert.equal(calls.length, 0);
  assert.match(r.pausedReason!, /does not exist/);
});

test('malformed schedules are rejected at the boundary', () => {
  for (const bad of [null, {}, { kind: 'hourly' }, { kind: 'every', minutes: 0 }, { kind: 'weekly', days: [], at: '08:00' }, { kind: 'weekly', days: [7], at: '08:00' }, { kind: 'weekly', days: [1], at: '25:00' }, { kind: 'folder', dir: ' ' }]) {
    assert.throws(() => parseSchedule(bad), ScheduleError, JSON.stringify(bad));
  }
  assert.deepEqual(parseSchedule({ kind: 'weekly', days: [5, 1, 5], at: '8:05' }), { kind: 'weekly', days: [1, 5], at: '08:05' });
});

test('schedules read as plain English', () => {
  assert.equal(describeSchedule(friday5pm), 'Fri at 17:00');
  assert.equal(describeSchedule(parseSchedule({ kind: 'weekly', days: WEEKDAYS, at: '09:00' })), 'Weekdays at 09:00');
  assert.equal(describeSchedule(parseSchedule({ kind: 'every', minutes: 120 })), 'Every 2h');
  assert.equal(describeSchedule(parseSchedule({ kind: 'folder', dir: '~/Downloads', extensions: ['pdf'] })), 'When .pdf lands in ~/Downloads');
});

test('routines saved before schedules keep their timing', () => {
  const base = { id: 'r', name: 'r', prompt: 'p', projectId: 'p1', enabled: true, lastRunAt: null, lastStatus: null, runCount: 0, createdAt: '2026-01-01T00:00:00Z' };
  const old = (extra: object) => readRoutine({ ...base, ...extra } as unknown as Routine);
  assert.deepEqual(old({ intervalMinutes: 30, dailyAt: '' }).schedule, { kind: 'every', minutes: 30 });
  assert.deepEqual(old({ intervalMinutes: 0, dailyAt: '08:30' }).schedule, { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], at: '08:30' });
  assert.deepEqual(old({ intervalMinutes: 0 }).schedule, { kind: 'manual' });
  assert.equal('intervalMinutes' in old({ intervalMinutes: 30 }), false);
  const broken = old({ schedule: { kind: 'weekly', days: [], at: 'x' } });
  assert.deepEqual(broken.schedule, { kind: 'manual' });
  assert.match(broken.pausedReason!, /could not be read/);
});
