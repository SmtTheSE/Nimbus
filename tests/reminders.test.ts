import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOnceTaskRequest, parseReminderReply, parseReminderRequest, readWhen, reminderText, whenWords } from '../shared/reminders.ts';

/**
 * Reminders and one-time tasks read a moment from plain words, in local time. Built with the local
 * Date constructor here too, so these hold in any time zone (CI runs in UTC, the Mac in UTC+7).
 */

const NOW = new Date(2026, 11, 9, 10, 0); // Wednesday 9 December 2026, 10:00
const L = (d: number, h: number, m = 0, month = 11, y = 2026) => new Date(y, month, d, h, m).getTime();
const when = (text: string, now = NOW) => readWhen(text, now)?.atMs ?? null;

test('in N minutes, hours, days', () => {
  assert.equal(when('in 20 minutes'), L(9, 10, 20));
  assert.equal(when('in an hour'), L(9, 11));
  assert.equal(when('in half an hour'), L(9, 10, 30));
  assert.equal(when('in 2.5 hours'), L(9, 12, 30));
  assert.equal(when('in an hour and a half'), L(9, 11, 30));
  assert.equal(when('in 3 days'), L(12, 10));
  assert.equal(when('in a week'), L(16, 10));
  assert.equal(when('in 30 seconds'), null);
});

test('a time alone is today if still ahead, otherwise tomorrow; a bare hour is read the way people mean it', () => {
  assert.equal(when('at 5pm'), L(9, 17));
  assert.equal(when('at 17:30'), L(9, 17, 30));
  assert.equal(when('at 5'), L(9, 17), '"at 5" in the morning means 17:00');
  assert.equal(when('at 9'), L(9, 21), '"at 9" after 9 in the morning means 21:00');
  assert.equal(when('at 11'), L(9, 11));
  assert.equal(when('at 8am'), L(10, 8), 'passed today: tomorrow');
  assert.equal(when('at noon'), L(9, 12));
  assert.equal(when('5pm'), null, 'a time without "at" or a day is not read as a moment');
});

test('days, parts of the day, and both orders', () => {
  assert.equal(when('tomorrow'), L(10, 9));
  assert.equal(when('tomorrow morning'), L(10, 9));
  assert.equal(when('tomorrow at 8am'), L(10, 8));
  assert.equal(when('tomorrow at 5'), L(10, 17));
  assert.equal(when('tonight'), L(9, 20));
  assert.equal(when('tonight at 9'), L(9, 21));
  assert.equal(when('this evening'), L(9, 18));
  assert.equal(when('today at 4:30pm'), L(9, 16, 30));
  assert.equal(when('today at 8am'), null, 'a moment that has passed is not a reminder');
  assert.equal(when('on friday'), L(11, 9));
  assert.equal(when('friday at 3pm'), L(11, 15));
  assert.equal(when('on wednesday at 9am'), L(16, 9), 'today is Wednesday and 9am has passed: next week');
  assert.equal(when('wednesday at 3pm'), L(9, 15));
  assert.equal(when('next wednesday'), L(16, 9));
  assert.equal(when('on dec 24'), L(24, 9));
  assert.equal(when('on 24 december at 7pm'), L(24, 19));
  assert.equal(when('on jan 2'), L(2, 9, 0, 0, 2027), 'a date that has passed this year is next year');
  assert.equal(when('at 5pm tomorrow'), L(10, 17));
  assert.equal(when('at 9 on friday'), L(11, 9));
});

test('"remind me": either order, read back to you, with no model needed', () => {
  const a = parseReminderRequest('remind me to call my mom at 5pm', NOW)!;
  assert.equal(Date.parse(a.at), L(9, 17));
  assert.equal(a.prompt, 'Call your mom');
  assert.equal(a.remind, true);
  assert.equal(a.name, 'Remind: call your mom');
  assert.equal(parseReminderRequest('Remind me in 20 minutes to take the pasta out.', NOW)?.prompt, 'Take the pasta out');
  assert.equal(Date.parse(parseReminderRequest('remind me tomorrow morning about the dentist', NOW)!.at), L(10, 9));
  assert.equal(parseReminderRequest('remind me tomorrow morning about the dentist', NOW)?.prompt, 'The dentist');
  assert.equal(parseReminderRequest('can you remind me to check in on Sam on friday at 3pm?', NOW)?.prompt, 'Check in on Sam');
  assert.equal(Date.parse(parseReminderRequest('set a reminder for friday at 3pm to pay rent', NOW)!.at), L(11, 15));
  assert.equal(parseReminderRequest('set a reminder for friday at 3pm to pay rent', NOW)?.prompt, 'Pay rent');
  assert.equal(parseReminderRequest('remind me to call mom', NOW), null, 'no time: not a reminder (the bot asks)');
  assert.equal(parseReminderRequest('what did you remind me about?', NOW), null);
});

test('a one-time task needs a clear moment first and a separator, so ordinary messages stay messages', () => {
  const t = parseOnceTaskRequest('tomorrow at 8, brief me on my calendar and mail', NOW)!;
  assert.equal(Date.parse(t.at), L(10, 8));
  assert.equal(t.remind, false);
  assert.equal(t.prompt, 'brief me on my calendar and mail');
  assert.equal(t.name, 'Brief me on my calendar and mail');
  assert.equal(parseOnceTaskRequest('in 2 hours: check the build', NOW)?.prompt, 'check the build');
  assert.equal(parseOnceTaskRequest('tonight at 9 - summarise the news', NOW)?.prompt, 'summarise the news');
  for (const text of ['tomorrow, let us talk about the plan', 'in 2 hours I have a meeting, help me prep', 'at the end, add a summary', 'today was long', 'friday is fine']) {
    assert.equal(parseOnceTaskRequest(text, NOW), null, text);
  }
});

test('the words for when, and a late reminder says so', () => {
  assert.equal(whenWords(new Date(L(9, 10, 20)).toISOString(), NOW), 'in 20 minutes (10:20)');
  assert.equal(whenWords(new Date(L(9, 17)).toISOString(), NOW), 'today at 17:00');
  assert.equal(whenWords(new Date(L(10, 9)).toISOString(), NOW), 'tomorrow at 09:00');
  assert.equal(whenWords(new Date(L(11, 15)).toISOString(), NOW), 'Fri 11 Dec at 15:00');
  const due = new Date(L(9, 17)).toISOString();
  assert.equal(reminderText('Call your mom', due, L(9, 17, 1)), 'Reminder: Call your mom');
  assert.match(reminderText('Call your mom', due, L(10, 8)), /^Reminder: Call your mom\n\(It was due Wed 9 Dec at 17:00; this computer was asleep or Nimbus was closed\.\)$/);
});

// ---- The scheduler: reminders go off once, with no model; one-time tasks run the bot once ----
import { RoutineScheduler } from '../backend/routines.ts';
import type { RoutineRunPromptInput, RoutineStoreState } from '../backend/routines.ts';

function setup({ withRemind = true } = {}) {
  let clock = NOW.getTime();
  const state: RoutineStoreState = { routines: [], threads: [{ id: 'chat1' }], activeProjectId: 'p1', lastUserActivityAt: NOW.toISOString() };
  const runs: RoutineRunPromptInput[] = [];
  const said: { text: string; threadId: string | undefined; title: string }[] = [];
  const orchestrator = {
    async runPrompt(p: RoutineRunPromptInput) {
      runs.push(p);
      return { ok: true };
    },
    ...(withRemind ? { remind: (r: { text: string; projectId: string; threadId: string | undefined; title: string }) => (said.push(r), { ok: true, threadId: r.threadId }) } : {}),
  };
  const sched = new RoutineScheduler({ getState: () => state, scheduleSave() {}, createThread: () => ({ id: 'own' }) }, orchestrator, { now: () => clock });
  const tickAt = async (ms: number) => {
    clock = ms;
    sched._tick();
    await new Promise((r) => setTimeout(r, 10));
  };
  return { sched, runs, said, tickAt, state };
}

test('"remind me at 5pm" in chat: confirmed in words, said once at 17:00 in that chat, no model turn, then done', async () => {
  const { sched, runs, said, tickAt } = setup();
  const reply = await sched.fromWords('remind me to call my mom at 5pm', 'p1', 'chat1');
  assert.equal(reply, "OK, I'll remind you today at 17:00: call your mom.\nIt goes off here, as a notification, and on your phone if it's linked. It's in Routines if you want to move or cancel it.");
  const [r] = sched.list();
  assert.deepEqual(r.schedule, { kind: 'once', at: new Date(L(9, 17)).toISOString(), remind: true });
  assert.equal(r.threadId, 'chat1');
  await tickAt(L(9, 16, 59));
  assert.equal(said.length, 0);
  await tickAt(L(9, 17, 0));
  assert.deepEqual(said, [{ text: 'Reminder: Call your mom', projectId: 'p1', threadId: 'chat1', title: 'Reminder' }]);
  assert.equal(runs.length, 0, 'a reminder spends no tokens');
  assert.equal(r.enabled, false, 'done once it has gone off');
  assert.equal(r.lastStatus, 'succeeded');
  await tickAt(L(9, 17, 1));
  assert.equal(said.length, 1);
});

test('after sleep, a reminder goes off once on wake and says it is late; a long time away does not stop it', async () => {
  const { sched, said, tickAt, state } = setup();
  sched.create({ name: 'Remind: pay rent', prompt: 'Pay rent', projectId: 'p1', schedule: { kind: 'once', at: new Date(L(9, 17)).toISOString(), remind: true }, enabled: true });
  state.lastUserActivityAt = new Date(L(1, 9)).toISOString(); // away 8 days by tomorrow
  await tickAt(L(10, 8));
  assert.equal(said.length, 1);
  assert.match(said[0].text, /^Reminder: Pay rent\n\(It was due Wed 9 Dec at 17:00;/);
});

test('a one-time task runs the bot once, in a thread of its own, saying when it starts late', async () => {
  const { sched, runs, said, tickAt } = setup();
  const reply = await sched.fromWords('tomorrow at 8, brief me on my calendar and mail', 'p1', 'chat1');
  assert.match(reply ?? '', /^OK, tomorrow at 08:00 I'll do this once: brief me on my calendar and mail/);
  const [r] = sched.list();
  assert.equal(r.threadId, null);
  await tickAt(L(10, 8, 10));
  assert.equal(runs.length, 1);
  assert.match(runs[0].prompt, /^brief me on my calendar and mail\n\n\(This was set for Thu 10 Dec at 08:00 and starts late/);
  assert.equal(said.length, 0);
  assert.equal(r.enabled, false);
  await tickAt(L(11, 8));
  assert.equal(runs.length, 1, 'once means once');
});

test('ordinary words are not a reminder or a task', async () => {
  const { sched } = setup();
  for (const text of ['remind me what we said', 'tomorrow, let us plan', 'what time is it at 5pm in Tokyo?']) {
    assert.equal(await sched.fromWords(text, 'p1', 'chat1'), null, text);
  }
  assert.equal(sched.list().length, 0);
});

test('a short answer to a reminder is read the way a person means it', () => {
  assert.deepEqual(parseReminderReply('done'), { kind: 'done' });
  assert.deepEqual(parseReminderReply('Thanks!'), { kind: 'done' });
  assert.deepEqual(parseReminderReply('later'), { kind: 'again', moment: 'in 10 minutes' });
  assert.deepEqual(parseReminderReply('snooze'), { kind: 'again', moment: 'in 10 minutes' });
  assert.deepEqual(parseReminderReply('in 20 minutes'), { kind: 'again', moment: 'in 20 minutes' });
  assert.deepEqual(parseReminderReply('10 more minutes'), { kind: 'again', moment: 'in 10 minutes' });
  assert.deepEqual(parseReminderReply('remind me again at 5pm'), { kind: 'again', moment: 'at 5pm' });
  assert.deepEqual(parseReminderReply('not yet, tomorrow at 9'), { kind: 'again', moment: 'tomorrow at 9' });
  assert.equal(parseReminderReply('what is on my calendar today?'), null);
  assert.equal(parseReminderReply('done with the report, now email it to Sam and cc the team please'), null);
});

test('the bot comes back to ask after a reminder: "in 20 minutes" moves it, "done" closes it, and only right after it went off', async () => {
  const { sched, said, tickAt } = setup();
  await sched.fromWords('remind me to call my mom at 5pm', 'p1', 'chat1');
  await tickAt(L(9, 17, 0));
  assert.equal(said.length, 1);
  const moved = await sched.fromWords('in 20 minutes', 'p1', 'chat1');
  assert.equal(moved, "OK, I'll remind you in 20 minutes (17:20): call your mom.\nIt goes off here, as a notification, and on your phone if it's linked. It's in Routines if you want to move or cancel it.");
  await tickAt(L(9, 17, 20));
  assert.equal(said.length, 2);
  assert.equal(await sched.fromWords('done', 'p1', 'chat1'), 'Good. That one is done.');
  assert.equal(await sched.fromWords('done', 'p1', 'other chat'), null, 'a reminder from another chat is not answered here');
  await tickAt(L(9, 21, 0));
  assert.equal(await sched.fromWords('in 20 minutes', 'p1', 'chat1'), null, 'hours later the words are for the bot');
});

test('a reminder goes off on its second, not up to a tick later', async () => {
  const { sched } = setup();
  await sched.fromWords('remind me to call my mom at 5pm', 'p1', 'chat1');
  assert.equal(sched._nextDue(L(9, 16, 59) + 40_000), L(9, 17), 'due within the tick: woken exactly then');
  assert.equal(sched._nextDue(L(9, 16, 0)), null, 'further away: the tick wakes it');
});

test('a "yes" to some other message from the bot is never taken as an answer to the reminder', async () => {
  const { sched, tickAt, state } = setup();
  await sched.fromWords('remind me to call my mom at 5pm', 'p1', 'chat1');
  await tickAt(L(9, 17, 0));
  const offer = { role: 'assistant', content: 'Reminder: Call your mom\n\nDone, or should I nudge you again? Say "in 10 minutes", "at 5pm" or "tomorrow at 9".' };
  (state.threads as unknown as Array<{ id: string; messages: unknown[] }>)[0].messages = [offer, { role: 'user', content: 'done' }];
  assert.equal(await sched.fromWords('done', 'p1', 'chat1'), 'Good. That one is done.');
  (state.threads as unknown as Array<{ id: string; messages: unknown[] }>)[0].messages = [offer, { role: 'assistant', content: 'Want me to draft the weekly report?' }, { role: 'user', content: 'yes' }];
  assert.equal(await sched.fromWords('yes', 'p1', 'chat1'), null);
});
