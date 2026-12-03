import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Initiative, admitOffers, parseOffers, DEFAULT_INITIATIVE, InitiativeSettingsError } from '../backend/initiative.ts';
import type { Finding, InitiativeStore, Offer } from '../backend/initiative.ts';
import type { AskInput } from '../backend/ask.ts';
import type { Project } from '../backend/store.ts';

/** Local wall-clock times; Dec 3 2026 is a Thursday. */
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime();
const project = (id: string, extra: Partial<Project> = {}) => ({ id, name: id, ...extra }) as Project;
const reply = (...keys: string[]) => JSON.stringify({ offers: keys.map((k) => ({ key: k, title: `Do ${k}`, action: `Handle ${k}`, why: `Found ${k}` })) });

function setup(replies: Record<string, string[]>, projects = [project('inbox'), project('files')]) {
  let clock = at(3, 8);
  const state: ReturnType<InitiativeStore['getState']> = { projects, lastUserActivityAt: undefined, settings: {}, offers: [] };
  const asked: AskInput[] = [];
  const runs: { prompt: string; projectId: string; threadId: string | undefined }[] = [];
  let threads = 0;
  const ini = new Initiative({
    store: { getState: () => state, scheduleSave() {}, createThread: () => ({ id: `th${++threads}` }) },
    ask: async (input) => {
      asked.push(input);
      return { text: replies[input.projectId]?.shift() ?? '{"offers":[]}', tokens: 500 };
    },
    startRun: async (input) => void runs.push(input),
    now: () => clock,
    log: () => {},
  });
  return { ini, state, asked, runs, setClock: (ms: number) => (clock = ms) };
}

test('the daily scan runs at 09:00, once, for every bot that is not muted', async () => {
  const { ini, asked, setClock } = setup({}, [project('inbox'), project('files', { initiativeMuted: true })]);
  await ini.tick(); // first run: counts from now (08:00), no surprise scan
  setClock(at(3, 8, 59));
  await ini.tick();
  assert.equal(asked.length, 0);
  setClock(at(3, 9));
  await ini.tick();
  await ini.tick();
  assert.deepEqual(asked.map((a) => a.projectId), ['inbox'], 'once, and the muted bot is skipped');
  assert.match(asked[0].prompt, /Read only: do not send, change, delete or book anything/);
});

test('after a long sleep the scan catches up once', async () => {
  const { ini, asked, setClock } = setup({});
  await ini.tick();
  setClock(at(6, 14)); // three days later
  await ini.tick();
  await ini.tick();
  assert.equal(asked.length, 2, 'one catch-up scan (two bots)');
});

test('findings become open offers; accept starts a normal run, dismiss runs nothing', async () => {
  const { ini, runs } = setup({ inbox: [reply('reply:alice-contract', 'renewal:example-com')] });
  await ini.scan();
  const open = ini.offers('open');
  assert.deepEqual(open.map((o) => o.title), ['Do reply:alice-contract', 'Do renewal:example-com']);
  assert.equal(runs.length, 0, 'nothing runs without a click');
  await ini.accept(open[0].id);
  assert.deepEqual(runs, [{ prompt: 'Handle reply:alice-contract', projectId: 'inbox', threadId: 'th1' }]);
  ini.dismiss(open[1].id);
  assert.equal(runs.length, 1);
  assert.equal(ini.offers('open').length, 0);
  await assert.rejects(ini.accept(open[1].id), /already dismissed/);
});

test('at most 3 new offers per bot per day', async () => {
  const { ini, setClock } = setup({ inbox: [reply('a-1', 'a-2', 'a-3', 'a-4'), reply('a-5')] });
  await ini.scan();
  assert.equal(ini.offers().length, 3);
  await ini.scan(); // same day
  assert.equal(ini.offers().length, 3);
  setClock(at(4, 9));
  await ini.scan();
  assert.equal(ini.offers().length, 3, 'the reply queue is empty the next day');
});

test('the same finding is not offered again; a dismissed one stays away for 30 days', async () => {
  const { ini, setClock } = setup({ inbox: [reply('renewal:x'), reply('renewal:x'), reply('renewal:x'), reply('renewal:x')] });
  await ini.scan();
  setClock(at(4, 9));
  await ini.scan();
  assert.equal(ini.offers().length, 1, 'still open: not offered twice');
  ini.dismiss(ini.offers()[0].id);
  setClock(at(20, 9));
  await ini.scan();
  assert.equal(ini.offers('open').length, 0, '16 days after dismissing');
  setClock(at(4, 9) + 31 * 86_400_000);
  await ini.scan();
  assert.equal(ini.offers('open').length, 1, 'back after 30 days');
});

test('a malformed reply makes no offers and records why', async () => {
  const { ini, state } = setup({ inbox: ['Sure! You should renew your domain.'], files: [JSON.stringify({ offers: [{ key: 'BAD KEY', title: 't', action: 'a', why: 'w' }] })] });
  const results = await ini.scan();
  assert.equal(ini.offers().length, 0);
  assert.deepEqual(results.map((r) => r.status), ['failed', 'failed']);
  assert.match(state.initiative!.lastResults[0].reason, /not JSON/);
  assert.match(state.initiative!.lastResults[1].reason, /Offer 1/);
});

test('nothing new means no offers event', async () => {
  const { ini } = setup({});
  let events = 0;
  ini.on('offers', () => events++);
  await ini.scan();
  assert.equal(events, 0);
});

test('settings are validated; switching on or moving the time counts from now', async () => {
  const { ini, asked, setClock } = setup({});
  assert.throws(() => ini.setSettings({ at: '9am' }), InitiativeSettingsError);
  assert.throws(() => ini.setSettings({ maxPerBotPerDay: 0 }), InitiativeSettingsError);
  setClock(at(3, 10));
  ini.setSettings({ at: '07:30' });
  await ini.tick();
  assert.equal(asked.length, 0, '07:30 today already passed when it was set');
  setClock(at(4, 7, 30));
  await ini.tick();
  assert.equal(asked.length, 2);
  ini.setSettings({ enabled: false });
  setClock(at(5, 8));
  await ini.tick();
  assert.equal(asked.length, 2);
});

test('admitOffers is pure: same input, same output, keys de-duplicated within one reply', () => {
  const f = (key: string): Finding => ({ key, title: key, action: key, why: key });
  const existing: Offer[] = [];
  const now = at(3, 9);
  assert.deepEqual(admitOffers([f('k-1'), f('k-1'), f('k-2')], existing, 'p', DEFAULT_INITIATIVE, now).map((x) => x.key), ['k-1', 'k-2']);
  assert.equal(parseOffers('{"offers": []}').ok, true);
});
