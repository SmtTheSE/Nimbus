import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Initiative, admitOffers, parseOffers, briefText, scanPrompt, updateCheckDue, DEFAULT_INITIATIVE, InitiativeSettingsError } from '../backend/initiative.ts';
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

test('new offers are posted in the bot\'s Updates chat, and Yes runs the job there', async () => {
  const state = { projects: [project('lead')], lastUserActivityAt: undefined, settings: {}, offers: [] as Offer[], threads: [] as { id: string; projectId: string; title: string }[] };
  const posted: { threadId: string; content: string; orchestration: unknown }[] = [];
  const runs: { threadId: string | undefined }[] = [];
  const ini = new Initiative({
    store: {
      getState: () => state,
      scheduleSave() {},
      createThread: (projectId, title) => {
        const t = { id: `th${state.threads.length + 1}`, projectId, title };
        state.threads.push(t);
        return t;
      },
      appendMessage: (threadId, m) => void posted.push({ threadId, content: m.content, orchestration: m.orchestration }),
    },
    ask: async () => ({ text: reply('github:issue-9', 'jira:kan-32'), tokens: 1 }),
    startRun: async (input) => void runs.push(input),
    now: () => at(3, 9),
    log: () => {},
  });
  await ini.scan();
  await ini.scan(); // a second scan reuses the same chat
  assert.equal(state.threads.length, 1);
  assert.equal(state.threads[0].title, 'Updates');
  assert.equal(posted.length, 1, 'repeats are not posted again');
  assert.match(posted[0].content, /^Two things need you\./);
  const ids = (posted[0].orchestration as { offers: string[] }).offers;
  assert.deepEqual(ids, ini.offers().map((o) => o.id));
  await ini.accept(ids[0]);
  assert.deepEqual(runs.map((r) => r.threadId), ['th1']);
});

test('between daily scans one bot checks for updates every few hours, in the daytime only', async () => {
  const { ini, asked, setClock } = setup({}, [project('inbox'), project('lead')]);
  await ini.tick(); // 08:00 on day 3: starts counting
  setClock(at(3, 9));
  await ini.tick(); // daily scan, both bots
  assert.equal(asked.length, 2);
  setClock(at(3, 11, 59));
  await ini.tick();
  assert.equal(asked.length, 2, 'not yet three hours');
  setClock(at(3, 12));
  await ini.tick();
  assert.equal(asked.length, 3, 'one bot, not all of them');
  assert.match(asked[2].prompt, /new or changed since/);
  assert.match(asked[2].prompt, /do not go through folders or files/, 'update checks stay quick');
  setClock(at(3, 22));
  await ini.tick();
  assert.equal(asked.length, 3, 'no checks at night');
});

test('the scan asks about each connected app in plain terms', () => {
  const p = scanPrompt(3, { apps: ['GitHub', 'Atlassian Jira'] });
  assert.match(p, /GitHub: issues and pull requests that mention me/);
  assert.match(p, /task trackers: items assigned to me that are overdue/);
  assert.doesNotMatch(scanPrompt(3), /connected apps/);
  assert.match(scanPrompt(3), /os_device_check/, 'the daily check looks at the computer too');
  assert.doesNotMatch(scanPrompt(3, { since: 'noon' }), /os_device_check/, 'quick update checks skip it');
  assert.equal(briefText([{ title: 'x', why: 'Ann tagged you on issue 9.' }]), 'One thing needs you.\n\n- Ann tagged you on issue 9.');
  assert.equal(updateCheckDue(at(3, 9), at(3, 12), 0), false, '0 means daily only');
});

test('the scan names every allowed Nimbus Google account so multi-account checks pass "account" to os_google_read', () => {
  const p = scanPrompt(3, {
    googleAccounts: [
      { email: 'personal@gmail.com', apps: ['gmail'] },
      { email: 'club@uni.edu', apps: ['gmail', 'gcalendar'] },
    ],
  });
  assert.match(p, /os_google_read \(always pass "account"\)/);
  assert.match(p, /personal@gmail\.com \(gmail\)/);
  assert.match(p, /club@uni\.edu \(gmail, gcalendar\)/);
});

test('a check still running when its turn ends is not a failure: its late answer makes the offers', async () => {
  let clock = at(3, 8);
  const state: ReturnType<InitiativeStore['getState']> = { projects: [project('inbox')], lastUserActivityAt: undefined, settings: {}, offers: [] };
  const asked: string[] = [];
  const answers = [{ text: 'I am checking your mail.', tokens: 0, pending: true }, { text: 'Still looking.', tokens: 0, pending: true }, { text: '{"offers":[]}', tokens: 1 }];
  const make = () => new Initiative({
    store: { getState: () => state, scheduleSave() {}, createThread: () => ({ id: 'th' }) },
    ask: async ({ prompt }) => (asked.push(prompt), answers.shift()!),
    startRun: async () => {}, now: () => clock, log: () => {},
  });
  const ini = make();
  await ini.tick();
  clock = at(3, 9);
  await ini.tick();
  assert.equal(state.initiative!.lastResults[0].status, 'waiting');

  // Nimbus was opened again meanwhile; other chats, and a step held for an OK, are not its answer
  clock = at(3, 11);
  const later = make();
  assert.equal(later.landed({ threadKey: 'th1', text: reply('mail:x') }), 0);
  assert.equal(later.landed({ threadKey: 'initiative:inbox', text: 'May I?', approval: {} }), 0);
  assert.equal(later.landed({ threadKey: 'initiative:gone', text: reply('mail:x') }), 0);
  assert.equal(later.landed({ threadKey: 'initiative:inbox', text: 'tidied words', work: { reply: reply('renewal:domain') } }), 1);
  assert.equal(later.landed({ threadKey: 'initiative:inbox', text: reply('renewal:domain') }), 0, 'the same answer twice offers once');
  assert.deepEqual(state.offers!.map((o) => o.key), ['renewal:domain']);
  assert.equal(state.initiative!.lastResults[0].status, 'ok');
  assert.equal(state.initiative!.lastResults[0].added, 1);

  // An update check that never got its answer: the next one looks back to the last check that was read
  const read = state.initiative!.lastRead!.inbox;
  clock = at(3, 13);
  await later.tick();
  clock = at(3, 17);
  await later.tick();
  assert.equal(asked.length, 3);
  assert.ok(asked[2].includes(read), 'looks back past the unanswered check');

  state.projects[0].initiativeMuted = true;
  assert.equal(later.landed({ threadKey: 'initiative:inbox', text: reply('mail:y') }), 0, 'a muted bot raises nothing');
});

test('a late answer that cannot be read is recorded as failed', async () => {
  const { ini, state, setClock } = setup({});
  setClock(at(3, 10));
  state.initiative = { lastScanAt: null, lastResults: [{ projectId: 'inbox', at: '', status: 'waiting', added: 0, reason: '', tokens: 0 }], waiting: { inbox: new Date(at(3, 9)).toISOString() } };
  assert.equal(ini.landed({ threadKey: 'initiative:inbox', text: 'I could not finish that.' }), 0);
  assert.equal(state.initiative.lastResults[0].status, 'failed');
  assert.deepEqual(state.initiative.waiting, {});
});
