import test from 'node:test';
import assert from 'node:assert/strict';
import { quickAnswer, formatNumber } from '../shared/quick-answers.ts';

// Sunday, December 6, 2026, 15:30 local time
const NOW = new Date(2026, 11, 6, 15, 30);
const qa = (s: string) => quickAnswer(s, NOW);

test('math in symbols and words', () => {
  assert.equal(qa('12*7'), '12×7 = **84**');
  assert.equal(qa("what's 15% of 240?"), '15% of 240 = **36**');
  assert.equal(qa('what is (3 + 4) x 2'), '(3 + 4) x 2 = **14**');
  assert.equal(qa('sqrt 144'), 'sqrt 144 = **12**');
  assert.equal(qa('what is 2 to the power of 10'), '2 to the power of 10 = **1,024**');
  assert.equal(qa('calculate 1,200 / 3'), '1,200 / 3 = **400**');
  assert.equal(qa('what is 7 times 6'), '7 times 6 = **42**');
  assert.equal(qa('80 + 15%'), '80 + 15% = **92**');
  assert.equal(qa('5!'), '5! = **120**');
  assert.equal(qa('what is 1/3'), '1/3 = **0.3333333333**');
  assert.equal(qa('2^0.5 ='), '2^0.5 = **1.4142135624**');
  assert.equal(qa('what is 10 / 0'), "That divides by zero, so there's no answer.");
});

test('discounts and tips', () => {
  assert.equal(qa('20% off 85'), '20% off 85 is 68 (you save 17).');
  assert.equal(qa('what is 18% tip on 64.50'), 'A 18% tip on 64.5 is 11.61, 76.11 in all.');
});

test('things that are not sums are left to the bot', () => {
  for (const s of ['555-1234', '2026-12-06', '10/4', 'hello', '2024', '-5', 'what is the capital of France', 'what is love', 'add milk and eggs to my shopping list', 'remind me in 10 minutes to stretch', 'what time is it in Atlantis', 'how many days until my exam']) {
    assert.equal(qa(s), null, s);
  }
  assert.equal(qa('what is 10/4'), '10/4 = **2.5**');
});

test('unit conversions', () => {
  assert.equal(qa('5 km in miles'), '5 kilometers is **3.11 miles**.');
  assert.equal(qa('convert 70 f to c'), '70°F is **21.11°C**.');
  assert.equal(qa('100 c to f'), '100°C is **212°F**.');
  assert.equal(qa('how many cups in a liter?'), '1 liter is **4.23 cups**.');
  assert.equal(qa('2.5 lb to grams'), '2.5 pounds is **1,134 grams**.');
  assert.equal(qa('6 feet in cm'), '6 feet is **182.9 centimeters**.');
  assert.equal(qa('how many ounces in 2 pounds'), '2 pounds is **32 ounces**.');
  assert.equal(qa('8 oz to ml'), '8 fluid ounces is **236.6 milliliters**.');
  assert.equal(qa('60 mph to km/h'), '60 mph is **96.56 km/h**.');
  assert.equal(qa('how many seconds in a day'), '1 day is **86,400 seconds**.');
  assert.equal(qa('1 acre in square meters'), '1 acre is **4,046.9 square meters**.');
  assert.equal(qa('5 km in kg'), null);
});

test('time in another place, with how far ahead it is', () => {
  const at = new Date(Date.UTC(2026, 11, 6, 8, 0));
  const here = -at.getTimezoneOffset();
  const tokyo = quickAnswer('what time is it in Tokyo?', at)!;
  assert.match(tokyo, /^In Tokyo it's \*\*5:00 PM\*\*, Sunday, Dec 6 \(/);
  const diff = 540 - here;
  if (diff === 0) assert.match(tokyo, /same time as you/);
  else assert.match(tokyo, new RegExp(`${Math.floor(Math.abs(diff) / 60)} hours?.* ${diff > 0 ? 'ahead of' : 'behind'} you`));
  assert.match(quickAnswer('time in london', at)!, /^In London it's \*\*8:00 AM\*\*/);
  assert.match(quickAnswer('what time is it in yangon', at)!, /^In Yangon it's \*\*2:30 PM\*\*/);
  assert.match(quickAnswer('current time in Ho Chi Minh', at)!, /^In Ho Chi Minh it's \*\*3:00 PM\*\*/);
  assert.match(quickAnswer("what's the time in NYC", at)!, /^In NYC it's \*\*3:00 AM\*\*/);
});

test('counting days', () => {
  assert.equal(qa('how many days until christmas?'), 'Christmas is in **19 days**, about 3 weeks (Friday, December 25).');
  assert.equal(qa('days until dec 8'), 'Dec 8 is in **2 days** (Tuesday, December 8).');
  assert.equal(qa('how long until new year'), "New Year's Day is in **26 days**, about 4 weeks (Friday, January 1, 2027).");
  assert.equal(qa('how many days until halloween'), 'Halloween is in **329 days**, about 47 weeks (Sunday, October 31, 2027).');
  assert.equal(qa('days until friday'), 'Friday is in **5 days** (Friday, December 11).');
  assert.equal(qa('how many days since jan 1'), "It's been **339 days** since Thursday, January 1.");
  assert.equal(qa('how many days until 2027-03-01'), '2027-03-01 is in **85 days**, about 12 weeks (Monday, March 1, 2027).');
  assert.equal(qa('days until today'), 'Today is today.');
});

test('what day a date falls on, and the date some time from now', () => {
  assert.equal(qa('what day is christmas'), 'Christmas is a **Friday** (Friday, December 25).');
  assert.equal(qa('what day of the week is 4 july 2027'), '4 July 2027 is a **Sunday** (Sunday, July 4, 2027).');
  assert.equal(qa('what day was nov 1'), 'Nov 1 was a **Sunday** (Sunday, November 1).');
  assert.equal(qa('what day is tomorrow'), 'Tomorrow is **Monday, December 7**.');
  assert.equal(qa("what's the date in 10 days"), 'In 10 days it will be **Wednesday, December 16**.');
  assert.equal(qa('what date is 3 weeks from now'), 'In 3 weeks it will be **Sunday, December 27**.');
  assert.equal(qa('what date is it in 2 months'), 'In 2 months it will be **Saturday, February 6, 2027**.');
  assert.equal(qa('what day is feb 30'), null);
});

test('numbers read cleanly', () => {
  assert.equal(formatNumber(1234567.5), '1,234,567.5');
  assert.equal(formatNumber(0.1 + 0.2), '0.3');
  assert.equal(formatNumber(1e21), '1e+21');
});

test('in chat the answer comes straight back, with no model turn', async (t) => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { EventEmitter } = await import('node:events');
  const { NimbusStore } = await import('../backend/store.ts');
  const { NimbusOrchestrator } = await import('../backend/orchestrator.ts');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-quick-'));
  const store = new NimbusStore(dir);
  await store.load();
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [], getSnapshot: () => ({ servers: [] }) });
  const orch = new NimbusOrchestrator(store, hub as never);
  t.after(async () => { orch.agBot.stopInbox(); await store.saveNow(); await fs.rm(dir, { recursive: true, force: true }); });
  const thread = store.getState().threads[0];
  const started = Date.now();
  const r = await orch.runPrompt({ prompt: '5 km in miles', projectId: thread.projectId, threadId: thread.id, source: 'studio' });
  assert.equal(r.assistantMsg?.content, '5 kilometers is **3.11 miles**.');
  assert.ok(Date.now() - started < 500, 'answered at once');
});
