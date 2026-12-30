// The layers that make bots notice, learn and finish: habits, draft edits, parts left out, teammates' work,
// check-in wishes and a stand-in for a busy model. Pure checks first, then through the real orchestrator.
import { TestLsClient } from './helpers/ls-test-client.ts';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { startFakeAntigravity, type FakeAntigravity, type Scenario } from './helpers/fake-antigravity.ts';
import type { McpHub } from '../backend/mcp-hub.ts';
import { repeatedJob, type HabitThread } from '../shared/habits.ts';
import { parseRepeatTaskRequest } from '../shared/routine-words.ts';
import { draftChanges, draftLessonNote } from '../shared/draft-lessons.ts';
import { askedParts, missedParts } from '../shared/asked-parts.ts';
import { cleanQuote, splitQuote, withQuote } from '../shared/quote.ts';
import { isReaction, reactionNote } from '../shared/reactions.ts';
import { spokenLanguage, spokenPieces, spokenText } from '../shared/spoken-text.ts';
import type { NimbusStore } from '../backend/store.ts';
import { botsAskedAbout, botsWork } from '../shared/bots-work.ts';
import { Initiative, briefText, parseWish, scanPrompt } from '../backend/initiative.ts';
import { standInModel } from '../backend/antigravity-bot/model-router.ts';

/** Local time; Dec 23 2026 is a Wednesday. */
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime();
const chat = (...said: [string, number][]): HabitThread[] => [{ projectId: 'p', messages: said.map(([content, t]) => ({ role: 'user', content, createdAt: new Date(t).toISOString() })) }];
const habit = (threads: HabitThread[], routines: { projectId: string; prompt: string }[] = []) => repeatedJob(threads, 'p', routines, at(23, 12));

test('the same request on three weekdays around nine becomes one offer that really sets it up', () => {
  const h = habit(chat(['Summarize my inbox', at(21, 8, 50)], ['please summarize my inbox', at(22, 9, 10)], ['Can you summarize my inbox?', at(23, 9, 40)]));
  assert.equal(h?.title, 'Do this for you every weekday at 09:00?');
  assert.equal(h?.action, 'every weekday at 09:00, summarize my inbox');
  assert.equal(briefText([h!]), h!.why, 'said plainly, not as something that needs you');
  assert.deepEqual(parseRepeatTaskRequest(h!.action)?.schedule, { kind: 'weekly', days: [1, 2, 3, 4, 5], at: '09:00' });
});

test('three Mondays running is a weekly habit, and a weekend makes it every day', () => {
  assert.match(habit(chat(['Write the sales report', at(7, 10)], ['write the sales report', at(14, 10)], ['Write the sales report', at(21, 10, 5)]))!.action, /^every Monday at 10:00, /);
  assert.match(habit(chat(['Check my bank balance', at(19, 8)], ['Check my bank balance', at(20, 8)], ['Check my bank balance', at(21, 8)]))!.action, /^every day at 08:00, /);
});

test('no habit from two days, three times in one day, scattered hours, one-off words, or work already scheduled', () => {
  const days = (text: string, ...ts: number[]) => chat(...ts.map((t): [string, number] => [text, t]));
  assert.equal(habit(days('Summarize my inbox', at(22, 9), at(23, 9))), null);
  assert.equal(habit(days('Summarize my inbox', at(23, 9), at(23, 9, 20), at(23, 10))), null);
  assert.equal(habit(days('Summarize my inbox', at(21, 7), at(22, 13), at(23, 11))), null);
  assert.equal(habit(days('Send it to them again', at(21, 9), at(22, 9), at(23, 9))), null);
  assert.equal(habit(days('Go ahead', at(21, 9), at(22, 9), at(23, 9))), null);
  assert.equal(habit(days('Summarize my inbox', at(21, 9), at(22, 9), at(23, 9)), [{ projectId: 'p', prompt: 'Summarize my inbox' }]), null);
  assert.equal(repeatedJob(days('Summarize my inbox', at(21, 9), at(22, 9), at(23, 9)), 'other', [], at(23, 12)), null);
});

test('an edited draft says what changed, and small fixes teach nothing', () => {
  const long = 'Dear Ann,\n\nI hope this message finds you well! I am writing to let you know that the report is now ready for you to read whenever you have a moment.\n\nBest regards,\nChris';
  assert.deepEqual(draftChanges(long, 'Hi Ann,\n\nThe report is ready.\n\nThanks,\nChris'), [
    'greeting changed from "dear" to "hi"', 'sign-off changed from "best regards" to "thanks"', 'made shorter (34 to 8 words)', 'exclamation marks taken out',
  ]);
  assert.deepEqual(draftChanges('Hi Ann, Friday works.', 'Hi Ann, Monday works.'), []);
  assert.equal(draftLessonNote('Hi Ann, Friday works.', 'Hi Ann, Monday works.'), '');
});

test('parts a message lists are found, and one the answer skips is named', () => {
  const parts = askedParts('Please:\n1. Summarize the contract\n2. List the deadlines\n3. Draft an invoice');
  assert.equal(parts.length, 3);
  assert.deepEqual(missedParts(parts, 'Here is the contract summary. Deadlines: 5 May.', ''), ['Draft an invoice']);
  assert.deepEqual(missedParts(parts, 'Contract summary and deadlines are here.', '{"name":"create_invoice"}'), [], 'the work counts too');
  assert.deepEqual(missedParts(parts, '1. Done\n2. Done\n3. Done', ''), [], 'an answer numbered to match');
  assert.deepEqual(askedParts('First 1) check the flights 2) book a taxi'), ['check the flights', 'book a taxi']);
  assert.deepEqual(missedParts(parts, 'H\u1ee3p \u0111\u1ed3ng hai n\u0103m.', ''), [], 'an answer in another language is not a missed one');
  assert.deepEqual(askedParts('Reply to this mail:\n- blue shirts, size M\n- red shirts, size L'), [], 'a pasted list is not a list of jobs');
  assert.deepEqual(askedParts('It costs 1. 5 million and I have 2 dogs'), []);
  assert.deepEqual(askedParts('Fix this:\n```\n- a\n- b\n```'), []);
});

const TEAM = [{ id: 'r', name: 'Research' }, { id: 'i', name: 'Inbox Bot' }];
test('a bot asked about teammates gets their real work; a job that shares a name does not', () => {
  const who = (p: string) => botsAskedAbout(p, TEAM).map((b) => b.id);
  assert.deepEqual(who('What did Research find?'), ['r']);
  assert.deepEqual(who('Research the market and make a report'), []);
  assert.deepEqual(who('do some research and report'), []);
  for (const order of ['do parallel with your team', 'tell other bots to do faster they are slowing down', 'too busy? hand off to your bots', 'ask Research for the results, then report']) assert.deepEqual(who(order), [], order);
  assert.deepEqual(who('Hey, any update from Research?'), ['r']);
  assert.deepEqual(who('Inbox Bot, are you done?'), ['i']);
  assert.deepEqual(who("Research's latest results"), ['r']);
  assert.deepEqual(who('What is everyone working on?'), ['r', 'i']);
  const note = botsWork({
    prompt: 'What did Research find?', selfId: 'me', bots: TEAM, now: at(23, 12), isWorking: (id) => id === 't2',
    threads: [
      { id: 't1', projectId: 'r', messages: [{ role: 'user', content: 'Compare laptops', createdAt: new Date(at(22, 9)).toISOString() }, { role: 'assistant', content: 'The **Zen** wins.\n\nIt lasts 18 hours.', createdAt: new Date(at(22, 10)).toISOString() }] },
      { id: 't2', projectId: 'r', messages: [{ role: 'user', content: 'Find a monitor' }] },
      { id: 't3', projectId: 'i', messages: [{ role: 'assistant', content: 'private mail', createdAt: new Date(at(22, 10)).toISOString() }] },
    ],
  });
  assert.match(note, /Research: working now on "Find a monitor"\./);
  assert.match(note, /asked "Compare laptops": The Zen wins\. It lasts 18 hours\./);
  assert.doesNotMatch(note, /private mail/);
});

test('a busy model gets the nearest other one, never one already tried', () => {
  const have = ['gemini-helium-medium', 'gemini-4-neon-medium', 'gemini-4-neon-low'];
  assert.equal(standInModel('gemini-4-neon-medium', have), 'gemini-4-neon-low');
  assert.equal(standInModel('gemini-4-neon-medium', have, ['gemini-4-neon-low']), 'gemini-helium-medium');
  assert.equal(standInModel('gemini-4-neon-medium', ['gemini-4-neon-medium']), null);
});

test('wishes for check-ins: read from words, kept, and first in the next check with what was turned down', async () => {
  assert.equal(parseWish('Stop bringing up newsletters'), 'Leave alone: newsletters');
  assert.equal(parseWish("don't suggest gym classes again."), 'Leave alone: gym classes');
  assert.equal(parseWish('Only tell me about client emails'), 'Only raise: client emails');
  assert.equal(parseWish('Stop the build'), null);
  assert.equal(parseWish('Tell me about client emails'), null);
  const offers = [{ id: 'o1', projectId: 'p', key: 'k-1', title: 'Join the webinar?', action: 'a', why: 'w', createdAt: new Date(at(22, 9)).toISOString(), status: 'open', decidedAt: null }];
  const messages: { role: string; orchestration?: unknown }[] = [{ role: 'assistant', orchestration: { offers: ['o1'] } }, { role: 'user' }];
  const state = { projects: [{ id: 'p', name: 'p' }], settings: {}, offers, threads: [{ id: 't', projectId: 'p', messages }] };
  const asked: string[] = [];
  const ini = new Initiative({ store: { getState: () => state, scheduleSave() {}, createThread: () => ({ id: 'x' }) } as never, ask: async (i) => (asked.push(i.prompt), { text: '{"offers":[]}', tokens: 1 }), startRun: async () => {}, now: () => at(23, 9), log: () => {} });
  assert.match(ini.wishFromWords('Stop bringing up newsletters', 't') ?? '', /leave alone: newsletters/);
  ini.dismiss('o1');
  await ini.scan();
  assert.match(asked[0], /<wishes>\nLeave alone: newsletters\n<\/wishes>/);
  assert.match(asked[0], /- Join the webinar\?/);
  messages.push({ role: 'assistant' });
  assert.equal(ini.wishFromWords('Stop bringing up receipts', 't'), null, 'later in the chat it is a normal message');
  assert.throws(() => ini.setSettings({ wishes: 'x'.repeat(601) }), /600/);
  assert.doesNotMatch(scanPrompt(3), /<wishes>|not now/);
});

const say = (content: string): Scenario => [{ planner: { content } }, { idle: true }];
const SCENARIOS: Record<string, Scenario> = {
  skips: say('The contract is summarized: two years, no renewal.'),
  busy: [{ planner: { content: '', status: 'ERROR', error: '503 UNAVAILABLE: the model is overloaded' } }, { idle: true }],
  reply: ((text: string) => say(/says nothing about/.test(text) ? 'Contract: two years. The invoice is drafted.' : 'Okay.')) as unknown as Scenario,
  looked: say('Contract: two years. The invoice is drafted.'),
};
let busyLeft = 0;
SCENARIOS.recover = (() => (busyLeft-- > 0 ? SCENARIOS.busy : say('Here you go.'))) as unknown as Scenario;
const TIMINGS = { pollMs: 15, settleTicks: 3, startGraceMs: 400, backgroundIdleTicks: 8, inboxMs: 40, inboxQuietMs: 80, launchWaitMs: 0, retryDelayMs: 5 };
const hub = { on() {}, getAllTools: () => [], callTool: async () => ({}) } as unknown as McpHub;
class ListedClient extends TestLsClient {
  listedModels() { return ['gemini-helium-low', 'gemini-helium-medium', 'gemini-4-neon-low', 'gemini-4-neon-medium']; }
  override async canSetModel() { return true; }
  sent: { text: string; model?: string }[] = SENT;
  override async sendFollowUp(id: string, text: string, opts: { permissions?: unknown; model?: string } = {}) {
    this.sent.push({ text, model: opts.model });
    return super.sendFollowUp(id, text, opts);
  }
}
const SENT: { text: string; model?: string }[] = [];
let fake: FakeAntigravity;
const stops: (() => Promise<unknown>)[] = [];
before(async () => {
  fake = await startFakeAntigravity({ scenarios: SCENARIOS });
  process.env.NIMBUS_ANTIGRAVITY_HOME = fake.home;
  process.env.NIMBUS_BOT_DEBUG = '0';
});
after(async () => {
  for (const stop of stops) await stop();
  await fake.close();
});
async function run(prompt: string, prepare?: (store: import('../backend/store.ts').NimbusStore) => void) {
  const { NimbusOrchestrator } = await import('../backend/orchestrator.ts');
  const { NimbusStore } = await import('../backend/store.ts');
  const store = new NimbusStore(await fs.mkdtemp(path.join(os.tmpdir(), 'intelligence-')));
  await store.load();
  store.updateSettings({ provider: 'antigravity-pro', model: 'fast', mascotVoice: false });
  const lead = store.createProject({ name: 'Lead' });
  prepare?.(store);
  store.setActive(lead.project.id, lead.thread.id);
  const orch = new NimbusOrchestrator(store, hub, { timings: TIMINGS, connectClient: async () => new ListedClient({ address: fake.address, csrfToken: fake.csrfToken }), readBackRunner: async () => ({ code: 0, stdout: '{}', stderr: '' }) });
  (orch as unknown as { _isAutonomous: () => boolean })._isAutonomous = () => true;
  stops.push(() => orch.agBot.stopAll());
  SENT.length = 0;
  const res = await orch.runPrompt({ prompt, threadId: lead.thread.id, source: 'studio' });
  return res.assistantMsg?.content ?? '';
}

test('end to end: an answer that skips a part goes back once, and the user gets the whole one', async () => {
  const said = await run('Two things: #scenario:skips\n1. Summarize the contract\n2. Draft an invoice');
  assert.equal(said, 'Contract: two years. The invoice is drafted.');
  const notes = SENT.filter((s) => /says nothing about/.test(s.text));
  assert.equal(notes.length, 1);
  assert.match(notes[0].text, /- Draft an invoice/);
  assert.doesNotMatch(notes[0].text, /- Summarize/);
});

test('end to end: a model that stays busy hands the turn to another one', async () => {
  busyLeft = 1;
  assert.match(await run('Compare these two plans for me #scenario:busy'), /Here you go\./);
  const [first, ...again] = SENT;
  assert.equal(again.length, 2);
  assert.equal(again[0].model, first.model, 'the first retry keeps the model');
  assert.notEqual(again[1].model, first.model);
});

test('end to end: asked what a teammate did, the bot is given that teammate\u2019s real answer', async () => {
  await run('What did Scout find?', (store) => {
    const scout = store.createProject({ name: 'Scout' });
    store.appendMessage(scout.thread.id, { role: 'user', content: 'Compare laptops' });
    store.appendMessage(scout.thread.id, { role: 'assistant', content: 'The Zen wins.' });
  });
  assert.match(SENT[0].text, /<other_bots_work>[\s\S]*Scout:[\s\S]*The Zen wins\./);
});

test('a quote travels after the words, and comes apart again only when it is whole', () => {
  const sent = withQuote('No, make it shorter', 'Line one\n\nLine two');
  assert.ok(sent.startsWith('No, make it shorter\n\n'));
  assert.deepEqual(splitQuote(sent), { text: 'No, make it shorter', quote: 'Line one\n\nLine two' });
  assert.equal(withQuote('Hi', '  \n '), 'Hi');
  assert.deepEqual(splitQuote('Hi\n\nAbout this part of the chat:\nnot a quote'), { text: 'Hi\n\nAbout this part of the chat:\nnot a quote', quote: '' });
  assert.ok(cleanQuote('x'.repeat(5000)).length <= 2000);
  // Quoting a list does not ask for each of its lines
  assert.deepEqual(askedParts(withQuote('Why is this late?', '1. Summarize the contract\n2. List the deadlines\n3. Draft an invoice')), []);
});

test('replies are read as words, in short pieces, in the language they are written in', () => {
  const words = spokenText('## Done\n\n- **Two** mails, see [the _list_](https://x.com/a)\n\n| Name | Due |\n|---|---|\n| Ann | Friday |\n\n```js\nlet a_b = 1;\n```\nMore at https://www.example.com/x?y=1, snake_case stays.');
  assert.equal(words, 'Done\nTwo mails, see the list\nName, Due\nAnn, Friday\nThere is some code here.\nMore at example.com, snake_case stays.');
  const pieces = spokenPieces(`${'This is a sentence. '.repeat(40)}${'y'.repeat(500)}`);
  assert.ok(pieces.every((p) => p.length <= 220) && pieces.length > 4);
  assert.equal(pieces.join('').replace(/\s/g, '').length, 'Thisisasentence.'.length * 40 + 500, 'nothing is left out');
  assert.equal(spokenLanguage('Tôi đã gửi thư'), 'vi');
  assert.equal(spokenLanguage('All sent'), undefined);
});

test('a reaction is told to the bot once, in the next message, and taken back it is never told', async () => {
  assert.equal(reactionNote([]), '');
  assert.ok(isReaction('👎') && !isReaction('<b>') && !isReaction(null));
  const react = (takenBack: boolean) => (store: NimbusStore) => {
    const { threads } = store.getState();
    const chat = threads.find((t) => store.getState().projects.some((p) => p.id === t.projectId && p.name === 'Lead'))!;
    store.appendMessage(chat.id, { role: 'user', content: 'Plan my week' });
    const reply = store.appendMessage(chat.id, { role: 'assistant', content: 'Here is a very long plan.' })!;
    store.setReaction(chat.id, reply.id, '👎');
    if (takenBack) store.setReaction(chat.id, reply.id, null);
    told = () => store.takeReactions(chat.projectId);
  };
  let told = (): unknown[] => [];
  await run('Now plan next week', react(false));
  assert.match(SENT[0].text, /👎 \(this missed what they wanted\) on "Here is a very long plan\."/);
  assert.deepEqual(told(), [], 'told once');
  await run('Now plan next week', react(true));
  assert.doesNotMatch(SENT[0].text, /reacted to your replies/);
});
