import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listText, listed, parseRepeatReminderRequest, parseRepeatTaskRequest, parseRoutineCommand, pickRoutines } from '../shared/routine-words.ts';
import { describeSchedule, parseSchedule } from '../shared/schedule.ts';

test('a repeating reminder: schedule first or last, read back to you', () => {
  const a = parseRepeatReminderRequest('remind me every friday at 5pm to submit my timesheet')!;
  assert.deepEqual(a.schedule, { kind: 'weekly', days: [5], at: '17:00', remind: true });
  assert.equal(a.prompt, 'Submit your timesheet');
  assert.equal(a.name, 'Remind: submit your timesheet');
  const b = parseRepeatReminderRequest('Remind me to drink water every 2 hours.')!;
  assert.deepEqual(b.schedule, { kind: 'every', minutes: 120, remind: true });
  assert.equal(b.prompt, 'Drink water');
  assert.deepEqual(parseRepeatReminderRequest('can you remind me to stretch on weekdays at 3pm?')?.schedule, { kind: 'weekly', days: [1, 2, 3, 4, 5], at: '15:00', remind: true });
  assert.deepEqual(parseRepeatReminderRequest('remind me every morning to take my pills')?.schedule, { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], at: '08:00', remind: true });
  assert.equal(parseRepeatReminderRequest('remind me every morning to take my pills')?.prompt, 'Take your pills');
  assert.deepEqual(parseRepeatReminderRequest('remind me to call grandma every sunday at 11am')?.schedule, { kind: 'weekly', days: [0], at: '11:00', remind: true });
  const c = parseRepeatReminderRequest('every day at 8, remind me to water the plants')!;
  assert.deepEqual(c.schedule, { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], at: '08:00', remind: true });
  assert.equal(c.prompt, 'Water the plants');
});

test('not a repeating reminder: one-off, too often, or no schedule', () => {
  assert.equal(parseRepeatReminderRequest('remind me at 5pm to call mom'), null, 'once: handled by parseReminderRequest');
  assert.equal(parseRepeatReminderRequest('remind me to check every email at 5pm'), null);
  assert.equal(parseRepeatReminderRequest('remind me to blink every 5 minutes'), null, 'at most every 15 minutes');
  assert.equal(parseRepeatReminderRequest('every day at 8, brief me on my mail'), null, 'a task, not a reminder');
  assert.equal(parseRepeatReminderRequest('what did you remind me about every day?'), null);
});

test('a repeating task in chat needs the schedule first and a separator', () => {
  const t = parseRepeatTaskRequest('every weekday at 9, brief me on my mail')!;
  assert.deepEqual(t.schedule, { kind: 'weekly', days: [1, 2, 3, 4, 5], at: '09:00' });
  assert.equal(t.prompt, 'brief me on my mail');
  assert.equal(parseRepeatTaskRequest('every 2 hours: check flight prices to Tokyo')?.prompt, 'check flight prices to Tokyo');
  assert.equal(parseRepeatTaskRequest('every monday at 7pm - then summarise the week')?.prompt, 'summarise the week');
  for (const text of ['every day at 8 I go to the gym, any tips?', 'every morning I feel tired', 'every time I open it, it crashes']) {
    assert.equal(parseRepeatTaskRequest(text), null, text);
  }
});

test('list and cancel in words', () => {
  assert.deepEqual(parseRoutineCommand('What are my reminders?'), { kind: 'list', reminders: true });
  assert.deepEqual(parseRoutineCommand('show me my routines'), { kind: 'list', reminders: false });
  assert.deepEqual(parseRoutineCommand('list reminders'), { kind: 'list', reminders: true });
  assert.deepEqual(parseRoutineCommand('which are my tasks'), { kind: 'list', reminders: false });
  assert.deepEqual(parseRoutineCommand('stop reminding me to drink water'), { kind: 'cancel', reminders: true, words: 'drink water' });
  assert.deepEqual(parseRoutineCommand('cancel the reminder about rent'), { kind: 'cancel', reminders: true, words: 'rent' });
  assert.deepEqual(parseRoutineCommand('cancel reminder 2'), { kind: 'cancel', reminders: true, words: '2' });
  assert.deepEqual(parseRoutineCommand('turn off the routine called morning brief'), { kind: 'cancel', reminders: false, words: 'morning brief' });
  for (const text of ['what are my options for reminders', 'stop', 'cancel my flight', 'show me the reminders app on my phone', 'my reminders app is broken']) {
    assert.equal(parseRoutineCommand(text), null, text);
  }
});

const R = (id: string, name: string, prompt: string, schedule: unknown, enabled = true) => ({ id, name, prompt, schedule: parseSchedule(schedule), enabled });

test('finding a routine by number or by words; a list shows what is on', () => {
  const all = [
    R('a', 'Remind: drink water', 'Drink water', { kind: 'every', minutes: 120, remind: true }),
    R('b', 'Morning brief', 'brief me on my mail', { kind: 'weekly', days: [1, 2, 3, 4, 5], at: '09:00' }),
    R('c', 'Remind: submit your timesheet', 'Submit your timesheet', { kind: 'weekly', days: [5], at: '17:00', remind: true }),
    R('d', 'Remind: pay rent', 'Pay rent', { kind: 'once', at: '2026-12-24T09:00:00.000Z', remind: true }, false),
  ];
  const reminders = listed(all, true);
  assert.deepEqual(reminders.map((r) => r.id), ['a', 'c']);
  assert.deepEqual(pickRoutines(reminders, '2').map((r) => r.id), ['c']);
  assert.deepEqual(pickRoutines(reminders, '#1').map((r) => r.id), ['a']);
  assert.deepEqual(pickRoutines(reminders, '9'), []);
  assert.deepEqual(pickRoutines(reminders, 'submit my timesheets').map((r) => r.id), ['c']);
  assert.deepEqual(pickRoutines(reminders, 'water').map((r) => r.id), ['a']);
  assert.deepEqual(pickRoutines(listed(all, false), 'rent'), [], 'a routine that is off is not listed');
  assert.deepEqual(pickRoutines(listed(all, false), 'the'), []);
  assert.equal(describeSchedule(all[0].schedule), 'Reminder, every 2h');
  assert.equal(describeSchedule(all[2].schedule), 'Reminder, Fri at 17:00');
  assert.equal(listText(reminders, true), 'Your reminders:\n1. Remind: drink water\n   Reminder, every 2 hours\n2. Remind: submit your timesheet\n   Reminder, every Friday at 17:00\nSay "cancel reminder 1" (or what it\'s about) to stop one.');
  assert.match(listText([], true), /^No reminders on\./);
});

test('a repeating schedule keeps remind only when it is true', () => {
  assert.deepEqual(parseSchedule({ kind: 'every', minutes: 30, remind: false }), { kind: 'every', minutes: 30 });
  assert.deepEqual(parseSchedule({ kind: 'weekly', days: [1], at: '9:00', remind: true }), { kind: 'weekly', days: [1], at: '09:00', remind: true });
});

// ---- In the scheduler: said each time with no model; listed and stopped in words ----
import { RoutineScheduler } from '../backend/routines.ts';
import type { RoutineRunPromptInput, RoutineStoreState } from '../backend/routines.ts';

const NOW = new Date(2026, 11, 9, 10, 0); // Wednesday 9 December 2026, 10:00
const L = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

function setup() {
  let clock = NOW.getTime();
  const state: RoutineStoreState = { routines: [], threads: [{ id: 'chat1' }], activeProjectId: 'p1', lastUserActivityAt: NOW.toISOString() };
  const runs: RoutineRunPromptInput[] = [];
  const said: { text: string; threadId: string | undefined }[] = [];
  const rung: { title: string; alarm?: { routineId: string } }[] = [];
  const orchestrator = {
    async runPrompt(p: RoutineRunPromptInput) {
      runs.push(p);
      return { ok: true };
    },
    remind: (r: { text: string; projectId: string; threadId: string | undefined; title: string; alarm?: { routineId: string } }) => (said.push({ text: r.text, threadId: r.threadId }), rung.push({ title: r.title, alarm: r.alarm }), { ok: true, threadId: r.threadId }),
  };
  const sched = new RoutineScheduler({ getState: () => state, scheduleSave() {}, createThread: () => ({ id: 'own' }) }, orchestrator, { now: () => clock });
  const tickAt = async (ms: number) => {
    clock = ms;
    sched._tick();
    await new Promise((r) => setTimeout(r, 10));
  };
  return { sched, runs, said, rung, tickAt, state };
}

test('"remind me every friday at 5pm": confirmed in words, said each Friday in that chat, never a model turn, even after a long time away', async () => {
  const { sched, runs, said, tickAt, state } = setup();
  const reply = await sched.fromWords('remind me every friday at 5pm to submit my timesheet', 'p1', 'chat1');
  assert.equal(reply, 'OK, I\'ll remind you every Friday at 17:00: submit your timesheet.\nIt goes off here, as a notification, and on your phone if it\'s linked, with no tokens spent. Say "what are my reminders?" to see them, or "stop reminding me to submit your timesheet" to stop it.');
  assert.equal(await sched.fromWords('remind me every friday at 5pm to submit my timesheet', 'p1', 'chat1'), 'That\'s already set: "Remind: submit your timesheet", every Friday at 17:00.');
  const [r] = sched.list();
  assert.equal(r.threadId, 'chat1');
  await tickAt(L(11, 16, 59));
  assert.equal(said.length, 0);
  await tickAt(L(11, 17, 0));
  assert.deepEqual(said, [{ text: 'Reminder: Submit your timesheet', threadId: 'chat1' }]);
  assert.equal(r.enabled, true, 'a repeating reminder stays on');
  await tickAt(L(11, 17, 1));
  assert.equal(said.length, 1);
  state.lastUserActivityAt = new Date(L(1, 9)).toISOString(); // away for weeks: still reminded
  await tickAt(L(18, 17, 0));
  assert.equal(said.length, 2);
  assert.equal(r.pausedReason, null);
  assert.equal(runs.length, 0, 'no tokens');
});

test('"every 2 hours" first goes off two hours after it was set', async () => {
  const { sched, said, tickAt } = setup();
  await sched.fromWords('remind me to drink water every 2 hours', 'p1', 'chat1');
  await tickAt(L(9, 10, 1));
  assert.equal(said.length, 0);
  await tickAt(L(9, 12, 0));
  assert.equal(said.length, 1);
  await tickAt(L(9, 13, 0));
  assert.equal(said.length, 1);
  await tickAt(L(9, 14, 0));
  assert.equal(said.length, 2);
});

test('a repeating task typed in chat runs the bot each time, in a thread of its own', async () => {
  const { sched, runs, tickAt } = setup();
  const reply = await sched.fromWords('every weekday at 9, brief me on my mail', 'p1', 'chat1');
  assert.equal(reply, 'OK, every weekday at 09:00 I\'ll do this: brief me on my mail\nEach result lands in its own thread. It\'s "Brief me on my mail" in Routines if you want to change or stop it.');
  assert.equal(sched.list()[0].threadId, null);
  await tickAt(L(10, 9, 0));
  assert.equal(runs.length, 1);
  assert.equal(runs[0].prompt, 'brief me on my mail');
});

test('"what are my reminders?" and "stop reminding me to ..." answer with no model', async () => {
  const { sched } = setup();
  await sched.fromWords('remind me to drink water every 2 hours', 'p1', 'chat1');
  await sched.fromWords('remind me every friday at 5pm to submit my timesheet', 'p1', 'chat1');
  await sched.fromWords('remind me at 5pm to call my mom', 'p1', 'chat1');
  await sched.fromWords('every weekday at 9, brief me on my mail', 'p1', 'chat1');
  const list = await sched.fromWords('what are my reminders?', 'p1', 'chat1');
  assert.match(list ?? '', /^Your reminders:\n1\. Remind: drink water\n   Reminder, every 2 hours\n2\. Remind: submit your timesheet\n   Reminder, every Friday at 17:00\n3\. Remind: call your mom\n   Reminder, Wed 9 Dec at 17:00\n/);
  assert.match((await sched.fromWords('show my routines', 'p1', 'chat1')) ?? '', /4\. Brief me on my mail/);
  assert.equal(await sched.fromWords('stop reminding me to drink water', 'p1', 'chat1'), 'Stopped: Remind: drink water. It stays in Routines, switched off, if you want it back.');
  assert.equal(sched.list()[0].enabled, false);
  assert.equal(await sched.fromWords('cancel reminder 2', 'p1', 'chat1'), 'Stopped: Remind: call your mom. It stays in Routines, switched off, if you want it back.', 'numbers follow the list as it is now');
  assert.equal(await sched.fromWords('cancel the reminder about the dentist', 'p1', 'chat1'), null, 'no match: the bot gets the words');
  await sched.fromWords('remind me every monday at 9 to submit the report', 'p1', 'chat1');
  assert.match((await sched.fromWords('stop reminding me to submit', 'p1', 'chat1')) ?? '', /^More than one matches "submit":\n1\. Remind: submit your timesheet\n2\. Remind: submit the report\n/);
});

// ---- Alarms, timers and wake-ups read like reminders, with no model ----
import { parseReminderRequest } from '../shared/reminders.ts';

test('alarms, timers and wake-ups in everyday words', () => {
  const at = (t: string) => {
    const r = parseReminderRequest(t, NOW);
    return r && { at: new Date(r.at).getTime(), prompt: r.prompt, name: r.name };
  };
  assert.deepEqual(at('set alarm for business meeting in the next 5 minutes'), { at: L(9, 10, 5), prompt: 'Business meeting', name: 'Alarm: business meeting' });
  assert.deepEqual(at('set an alarm in 5 minutes for business meeting'), { at: L(9, 10, 5), prompt: 'Business meeting', name: 'Alarm: business meeting' });
  assert.deepEqual(at('set an alarm for 7am tomorrow'), { at: L(10, 7), prompt: 'Your alarm', name: 'Alarm' });
  assert.deepEqual(at('set a timer for 10 minutes'), { at: L(9, 10, 10), prompt: "Time's up", name: 'Timer' });
  assert.deepEqual(at('timer 25 minutes for the pasta'), { at: L(9, 10, 25), prompt: 'The pasta', name: 'Timer: the pasta' });
  assert.deepEqual(at('wake me up at 7'), { at: L(10, 7), prompt: 'Time to wake up', name: 'Wake up' }, 'a wake-up is the morning');
  assert.deepEqual(at('set alarm for 5pm called standup'), { at: L(9, 17), prompt: 'Standup', name: 'Alarm: standup' });
  assert.deepEqual(at('ping me in an hour to check the oven'), { at: L(9, 11), prompt: 'Check the oven', name: 'Remind: check the oven' });
  assert.equal(at('remind me within 10 minutes to leave')?.at, L(9, 10, 10));
  assert.deepEqual(parseRepeatReminderRequest('set an alarm every weekday at 7am'), { schedule: { kind: 'weekly', days: [1, 2, 3, 4, 5], at: '07:00', remind: true }, prompt: 'Your alarm', name: 'Alarm' });
  for (const t of ['set the alarm for 30 seconds', 'alarm clock app is broken', 'set alarm sound to loud', 'the alarm went off at 7', 'timer is broken']) assert.equal(at(t), null, t);
});

test('"set alarm for business meeting in the next 5 minutes" in chat: set in words, goes off with no model', async () => {
  const { sched, runs, said, tickAt } = setup();
  assert.equal(await sched.fromWords('set alarm for business meeting in the next 5 minutes', 'p1', 'chat1'), "OK, alarm set, in 5 minutes (10:05): business meeting.\nIt goes off here, as a notification, and on your phone if it's linked. It's in Routines if you want to move or cancel it.");
  await tickAt(L(9, 10, 5));
  assert.deepEqual(said, [{ text: 'Reminder: Business meeting', threadId: 'chat1' }]);
  assert.equal(runs.length, 0);
});

test('the bot\'s os_reminder_set tool: plain words or an ISO time, once or repeating, or a clear error', () => {
  const { sched } = setup();
  assert.match(sched.reminderFromTool({ when: 'in 5 minutes', text: 'Business meeting', projectId: 'p1', threadId: 'chat1' }).text, /^OK, I'll remind you in 5 minutes \(10:05\): business meeting\./);
  assert.match(sched.reminderFromTool({ when: '17:00', text: 'Call mom', projectId: 'p1', threadId: 'chat1' }).text, /^OK, I'll remind you today at 17:00: call mom\./);
  assert.match(sched.reminderFromTool({ when: 'every weekday at 8:00', text: 'Stand-up', projectId: 'p1', threadId: 'chat1' }).text, /^OK, I'll remind you every weekday at 08:00: stand-up\./);
  const iso = new Date(L(9, 18, 30)).toISOString();
  assert.match(sched.reminderFromTool({ when: iso, text: 'Dinner', projectId: 'p1', threadId: 'chat1' }).text, /^OK, I'll remind you today at 18:30: dinner\./);
  assert.deepEqual(sched.list().map((r) => [r.name, r.threadId]), [['Remind: Business meeting', 'chat1'], ['Remind: Call mom', 'chat1'], ['Remind: Stand-up', 'chat1'], ['Remind: Dinner', 'chat1']]);
  const bad = sched.reminderFromTool({ when: 'whenever', text: 'x', projectId: 'p1' });
  assert.equal(bad.ok, false);
  assert.match(bad.text, /^Could not read "whenever" as a moment\./);
  assert.equal(sched.reminderFromTool({ when: new Date(L(9, 9)).toISOString(), text: 'x', projectId: 'p1' }).ok, false, 'a moment that has passed');
});

import { asksForReminder } from '../shared/reminders.ts';

test('quick messages with typos and filler still read as alarms', () => {
  const at = (t: string) => {
    const r = parseReminderRequest(t, NOW);
    return r && [new Date(r.at).getTime(), r.prompt];
  };
  assert.deepEqual(at('set alarm forr next 3 minutes now'), [L(9, 10, 3), 'Your alarm']);
  assert.deepEqual(at('set alrm for 10 minuts'), [L(9, 10, 10), 'Your alarm']);
  assert.deepEqual(at('set alarm now for 5 minutes'), [L(9, 10, 5), 'Your alarm']);
  assert.deepEqual(at('set alarm for 2 minutes please'), [L(9, 10, 2), 'Your alarm']);
  assert.deepEqual(at('alarm in 3 minutes thanks'), [L(9, 10, 3), 'Your alarm']);
  assert.deepEqual(at('set an allarm for 7am tomorow'), [L(10, 7), 'Your alarm']);
  assert.deepEqual(at('rmind me in 20 mins to stretch'), [L(9, 10, 20), 'Stretch']);
  assert.deepEqual(at('remind me to call mom 10 minutes from now'), [L(9, 10, 10), 'Call mom']);
  assert.deepEqual(at('set a timer 3 min'), [L(9, 10, 3), "Time's up"]);
});

test('a reminder Nimbus cannot read itself is still recognised, so the bot uses its tool instead of waiting', () => {
  for (const t of ['set an alarm for when the build ends', 'remind me after lunch to call Sam', 'set a timer for 30 seconds', 'wake me up early tomorrow', 'set alrm for later']) assert.equal(asksForReminder(t), true, t);
  for (const t of ['what are my reminders?', 'cancel the alarm', 'summarise my inbox', 'the timer app crashed?'.replace('timer', 'stopwatch')]) assert.equal(asksForReminder(t), false, t);
});

test('an alarm rings with its own title and can be snoozed; a plain reminder does not ring', async () => {
  const { sched, said, rung, tickAt } = setup();
  await sched.fromWords('set an alarm in 5 minutes for business meeting', 'p1', 'chat1');
  await sched.fromWords('remind me in 5 minutes to stretch', 'p1', 'chat1');
  await tickAt(L(9, 10, 5));
  const alarm = sched.list()[0];
  assert.deepEqual(rung, [{ title: 'Alarm', alarm: { routineId: alarm.id } }, { title: 'Reminder', alarm: undefined }]);
  const again = sched.snooze(alarm.id)!;
  assert.deepEqual(again.schedule, { kind: 'once', at: new Date(L(9, 10, 10)).toISOString(), remind: true });
  assert.equal(again.name, 'Alarm: business meeting');
  assert.equal(again.threadId, 'chat1');
  await tickAt(L(9, 10, 10));
  assert.equal(said.at(-1)!.text, 'Reminder: Business meeting');
  assert.equal(rung.at(-1)!.title, 'Alarm');
});
