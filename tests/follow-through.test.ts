import test from 'node:test';
import assert from 'node:assert/strict';
import { askWords, eventIn, promiseIn, settles, turnsOffCheckIns, type FollowUp } from '../shared/follow-through.ts';
import { rightMoment } from '../shared/right-moment.ts';
import { FollowThrough } from '../backend/follow-through.ts';

// Wednesday 6 January 2027, 10:00 local
const NOW = new Date(2027, 0, 6, 10, 0);
const local = (iso: string) => { const d = new Date(iso); return [d.getDate(), d.getHours(), d.getMinutes()]; };

test('something coming up is heard, and asked about once it is over', () => {
  const interview = eventIn('I have a job interview on Friday at 2pm, can you help me get ready.', NOW)!;
  assert.equal(interview.ask, 'How did the job interview go?');
  assert.deepEqual(local(interview.eventAt), [8, 14, 0]);
  assert.deepEqual(local(interview.at), [8, 16, 0]);
  // No time said: that evening. Late in the evening: the next morning
  assert.deepEqual(local(eventIn('My exam is tomorrow.', NOW)!.at), [7, 18, 0]);
  assert.deepEqual(local(eventIn("I've got a presentation tonight at 9pm", NOW)!.at), [7, 9, 30]);
  assert.equal(eventIn('I have a meeting with Minh tomorrow at 3pm', NOW)!.ask, 'How did the meeting with Minh go?');
  assert.equal(eventIn('my sister has an exam on Friday', NOW)!.ask, "How did your sister's exam go?");
  assert.match(eventIn("I'm having surgery on Monday", NOW)!.ask, /^I was thinking of you/);
});

test('what is not yours, not coming up or not said by you is left alone', () => {
  for (const text of [
    'Write an email saying I have an interview on Friday', 'Remind me about my interview on Friday', 'What is a good interview question?',
    'I had an interview on Monday', "I don't have an exam on Friday", 'If I have a meeting with Ann tomorrow, move it', 'I have a test run tomorrow at 9',
    'I have an interview', 'check my calendar tomorrow', '> I have an interview on Friday', 'my interview got cancelled, it was on friday',
  ]) assert.equal(eventIn(text, NOW), null, text);
});

test('a time the bot names is a promise; offers and conditions are not', () => {
  const p = promiseIn("The page is still down. I'll check again tomorrow at 9am.", NOW)!;
  assert.deepEqual(local(p.at), [7, 9, 0]);
  assert.ok(promiseIn('I will look again in 2 hours.', NOW));
  for (const text of ["I'll check again later.", "Once you sign in, I'll check again tomorrow.", "Want me to check again tomorrow?", "I'll remind you tomorrow at 9.", 'I checked it yesterday.', "If you like, I'll look again tomorrow."])
    assert.equal(promiseIn(text, NOW), null, text);
});

test('already told, called off or moved', () => {
  const f = { key: 'interview', eventAt: new Date(2027, 0, 8, 14).toISOString() };
  const after = new Date(2027, 0, 8, 17);
  assert.equal(settles('The interview went great!', f, after)?.kind, 'settled');
  assert.equal(settles('my interview got cancelled', f, NOW)?.kind, 'dropped');
  const moved = settles('the interview is moved to monday at 10am', f, NOW);
  assert.ok(moved?.kind === 'moved' && new Date(moved.eventAt).getDate() === 11);
  assert.equal(settles('the build went fine', f, after), null);
  assert.equal(settles('what was that interview question again?', f, after), null);
});

test('the right moment', () => {
  const at = (h: number, m = 0) => new Date(2027, 0, 8, h, m);
  const base = { busy: false, lastUserAt: 0, asked: [] as { at: number; answered: boolean }[] };
  assert.equal(rightMoment({ ...base, now: at(16) }).kind, 'now');
  const why = (v: ReturnType<typeof rightMoment>) => (v.kind === 'wait' ? v.why : 'now');
  assert.equal(why(rightMoment({ ...base, now: at(23) })), 'night');
  assert.equal(why(rightMoment({ ...base, now: at(7) })), 'night');
  assert.equal(why(rightMoment({ ...base, now: at(16), busy: true })), 'busy');
  assert.equal(why(rightMoment({ ...base, now: at(16), lastUserAt: +at(15, 58) })), 'talking');
  assert.equal(why(rightMoment({ ...base, now: at(16), asked: [{ at: +at(15), answered: true }] })), 'enough');
  const ignored = [{ at: +at(16) - 3 * 86400_000, answered: false }, { at: +at(16) - 5 * 86400_000, answered: false }];
  assert.equal(why(rightMoment({ ...base, now: at(16), asked: ignored })), 'resting');
});

test('words that turn it off', () => {
  assert.ok(turnsOffCheckIns('stop asking me how things went'));
  assert.ok(turnsOffCheckIns("Don't check in on me"));
  for (const t of ["don't check in the code", 'stop asking for approval', 'check how it went', "don't ask"]) assert.ok(!turnsOffCheckIns(t), t);
});

function world() {
  let now = NOW.getTime();
  const said: string[] = [];
  const later: { prompt: string; at: string }[] = [];
  const thread = { id: 't1', projectId: 'b1', messages: [] as { role: string; content?: string; createdAt?: string }[] };
  const state = { projects: [{ id: 'b1', name: 'Nimbus' }], threads: [thread, { id: 'g1', projectId: 'b1', team: { id: 'x' }, messages: [] }], followUps: [] as FollowUp[], settings: {} as { followThrough?: boolean } };
  const keeper = new FollowThrough({ store: { getState: () => state, scheduleSave() {} }, say: (_f, text) => { said.push(text); return true; }, later: (x) => later.push(x), busy: () => false, now: () => now });
  const say = (text: string) => { thread.messages.push({ role: 'user', content: text, createdAt: new Date(now).toISOString() }); keeper.heard({ text, projectId: 'b1', threadId: 't1' }); };
  return { keeper, state, said, later, say, to: (d: Date) => { now = d.getTime(); keeper.tick(); } };
}

test('asked once, at the right moment, and remembered as the thing you then answer', () => {
  const w = world();
  w.say('I have an interview on Friday at 2pm');
  w.say('My interview is on Friday at 2pm');
  assert.equal(w.keeper.waiting().length, 1);
  w.to(new Date(2027, 0, 8, 15));
  assert.deepEqual(w.said, []);
  w.to(new Date(2027, 0, 8, 16, 1));
  w.to(new Date(2027, 0, 8, 20));
  assert.deepEqual(w.said, ['How did the interview go?']);
  assert.equal(w.keeper.answering('t1', { orchestration: { checkIn: w.state.followUps[0].id } }), 'the interview');
});

test('told before it was asked: never asked. The computer was off for a week: let go', () => {
  const w = world();
  w.say('I have an interview on Friday at 2pm');
  w.to(new Date(2027, 0, 8, 15));
  w.say('the interview went well');
  w.to(new Date(2027, 0, 8, 18));
  assert.deepEqual(w.said, []);
  const late = world();
  late.say('I have an interview on Friday at 2pm');
  late.to(new Date(2027, 0, 20, 12));
  assert.deepEqual(late.said, []);
  assert.equal(late.keeper.waiting().length, 0);
});

test('a promise becomes one job at that time; not when the bot set one up itself, and never in a group', () => {
  const w = world();
  const reply = "Still down. I'll check again tomorrow at 9am.";
  w.keeper.said({ reply, projectId: 'b1', threadId: 't1', planned: true });
  w.keeper.said({ reply, projectId: 'b1', threadId: 'g1' });
  assert.equal(w.later.length, 0);
  w.keeper.said({ reply, projectId: 'b1', threadId: 't1' });
  assert.equal(w.later.length, 1);
  assert.match(w.later[0].prompt, /I'll check again tomorrow at 9am/);
});

test('the tool takes any language, and off means off', () => {
  const w = world();
  const note = { about: 'buổi phỏng vấn', ask: 'Buổi phỏng vấn thế nào rồi?', when: 'friday at 2pm', projectId: 'b1', threadId: 't1' };
  assert.ok(w.keeper.fromTool(note).ok);
  assert.equal(w.keeper.fromTool(note).text, 'Already noted.');
  assert.equal(w.keeper.fromTool({ ...note, when: 'whenever' }).ok, false);
  assert.match(w.keeper.fromWords('stop asking how things went')!, /won't ask/);
  assert.equal(w.keeper.waiting().length, 0);
  w.say('I have an exam tomorrow');
  assert.equal(w.keeper.waiting().length, 0);
});

test('two days later it says which day', () => {
  const f = { ask: 'How did the interview go?', eventAt: new Date(2027, 0, 8, 14).toISOString() };
  assert.equal(askWords(f, new Date(2027, 0, 11, 10)), 'How did the interview on Friday go?');
});
