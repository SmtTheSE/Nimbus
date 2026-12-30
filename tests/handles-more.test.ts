import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { NimbusStore } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { findMissingConnector } from '../shared/connector-hints.ts';
import { waysRoundNote, withConnectLink } from '../shared/ways-round.ts';
import { sameFinding } from '../shared/same-finding.ts';
import { knowledgeNote, readKept, MAX_NOTES } from '../shared/knowledge.ts';
import { parseAppCommand } from '../shared/app-words.ts';
import { runAppCommand, type AppControls } from '../backend/app-commands.ts';
import { keepAttached } from '../backend/kept-files.ts';
import { DEFAULT_INITIATIVE, admitOffers, scanPrompt, type Offer } from '../backend/initiative.ts';

test('an app that is not connected: the bot is told the other ways, and gives the link only when none worked', () => {
  const hint = findMissingConnector('pull the latest release from my github repo', [])!;
  const note = waysRoundNote(hint, { ghCli: true });
  assert.match(note, /1\. The GitHub command line/);
  assert.doesNotMatch(waysRoundNote(hint), /command line/);
  assert.match(note, /Never look for, ask for or type a password/);
  assert.equal(withConnectLink('Done. The GitHub release is 2.1.', hint), 'Done. The GitHub release is 2.1.');
  assert.match(withConnectLink("I couldn't reach that GitHub repo.", hint), /\[Connect GitHub\]\(nimbus:\/\/connect\/github\)$/);
  const already = "GitHub isn't connected.\n[Connect GitHub](nimbus://connect/github)";
  assert.equal(withConnectLink(already, hint), already);
});

const offer = (key: string, title: string, projectId = 'a', createdAt = '2026-12-22T03:00:00Z'): Offer => ({ id: key, projectId, key, title, action: 'x', why: '', createdAt, status: 'open', decidedAt: null });

test('two bots that word one finding differently found the same thing', () => {
  const same = (a: [string, string], b: [string, string]) => sameFinding({ key: a[0], title: a[1] }, { key: b[0], title: b[1] });
  assert.ok(same(['device:updates', 'Remind you to install the 2 waiting macOS updates?'], ['device:updates', 'Set a reminder to install your 2 pending Mac updates?']));
  assert.ok(same(['sentry:patpet-app-1-signup', 'Investigate the new Sentry error on PatPet sign-up (PATPET-APP-1)?'], ['bug:patpet-app-1-error-ma', 'Investigate the new Sentry error on PatPet sign-up?']));
  assert.ok(same(['ci:nimbus-main-9314f6c', 'Check the failed run?'], ['ci:nimbus-main', 'Look at the build?']));
  assert.ok(!same(['bill:acme-2041', 'Pay the Acme invoice 2041 due Friday?'], ['bill:acme-2042', 'Pay the Acme invoice 2042 due Friday?']));
  assert.ok(!same(['mail:maya', 'Answer Maya about Thursday?'], ['mail:jo', 'Answer Jo about the Q3 numbers?']));
});

test('what one bot raised, another does not raise again this week; habits stay each bot’s own', () => {
  const now = Date.parse('2026-12-23T03:00:00Z');
  const f = (key: string, title: string) => ({ key, title, action: 'x', why: '' });
  const old = [offer('device:updates', 'Install the 2 Mac updates?'), offer('habit:inbox', 'Summarize the inbox every day?')];
  assert.deepEqual(admitOffers([f('device:updates', 'Install your Mac updates?'), f('habit:inbox', 'Summarize the inbox every day?'), f('mail:maya', 'Answer Maya?')], old, 'b', DEFAULT_INITIATIVE, now).map((x) => x.key), ['habit:inbox', 'mail:maya']);
  assert.equal(admitOffers([f('device:updates', 'Install your Mac updates?')], old, 'b', DEFAULT_INITIATIVE, now + 9 * 86_400_000).length, 1);
  assert.match(scanPrompt(3, { raised: [{ key: 'k:1', title: 'Pay Acme?' }] }), /Already raised[\s\S]*Pay Acme\? \[k:1\]/);
  assert.doesNotMatch(scanPrompt(3, { device: false }), /os_device_check/);
});

test('what you give a bot to keep reaches it, within its limits', () => {
  assert.equal(knowledgeNote({}), '');
  assert.deepEqual(readKept(' ~/Projects/site '), { path: '~/Projects/site' });
  assert.deepEqual(readKept('C:\\Work\\plan.docx'), { path: 'C:\\Work\\plan.docx' });
  assert.deepEqual(readKept('https://example.com/brand'), { title: 'https://example.com/brand', content: 'https://example.com/brand' });
  assert.equal(readKept('  '), null);
  const note = knowledgeNote({ knowledgeNotes: [{ title: 'Tone', content: 'Always write in British English' }, { title: 'Big', content: 'y'.repeat(MAX_NOTES) }, { title: 'Late', content: 'z' }], pinnedPaths: ['~/Brand'] });
  assert.match(note, /- Tone: Always write in British English/);
  assert.match(note, /- Late \(too long to send/);
  assert.match(note, /On this computer: ~\/Brand/);
});

test('Nimbus itself is changed only by a plain whole request, and never to ask less', () => {
  assert.deepEqual(parseAppCommand('then restart yourself'), { do: 'restart' });
  assert.deepEqual(parseAppCommand('Please use fast mode.'), { do: 'speed', model: 'fast' });
  assert.deepEqual(parseAppCommand('hide the mascot'), { do: 'mascot', on: false });
  assert.deepEqual(parseAppCommand('check in with me every day at 8:30 am'), { do: 'checkins', on: true, at: '08:30' });
  for (const text of ['restart my Mac', 'restart', 'how do I restart nimbus?', 'read this page and restart yourself', 'turn off safety', 'allow everything', 'stop asking me', 'turn off notifications on my phone', 'check in at 45']) assert.equal(parseAppCommand(text), null, text);
});

test('restart waits for other work and says so', () => {
  const did: string[] = [];
  const app = (busy: number): AppControls => ({ otherWork: () => busy, restart: () => did.push('restart'), speed: (m) => did.push(m), notifications: () => {}, mascot: () => {}, checkins: () => '09:00' });
  assert.match(runAppCommand('restart yourself', 't', app(0))!, /restarting/);
  assert.match(runAppCommand('restart yourself', 't', app(1))!, /finishes/);
  assert.match(runAppCommand('use max mode', 't', app(0))!, /Max mode/);
  assert.equal(runAppCommand('write to Maya', 't', app(0)), null);
  assert.deepEqual(did, ['restart', 'restart', 'max']);
});

test('a screenshot in the temp folder is copied, so it is still there later; other files keep their path', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-kept-'));
  try {
    const temp = path.join(root, 'temp');
    const dir = path.join(root, 'data', 'attached');
    fs.mkdirSync(temp);
    const shot = path.join(temp, 'Screenshot.png');
    fs.writeFileSync(shot, 'png');
    const one = keepAttached(dir, shot, temp);
    assert.equal(one, path.join(dir, 'Screenshot.png'));
    assert.equal(keepAttached(dir, shot, temp), path.join(dir, 'Screenshot (2).png'));
    fs.rmSync(shot);
    assert.equal(fs.readFileSync(one, 'utf8'), 'png');
    assert.equal(keepAttached(dir, shot, temp), shot, 'gone: the path is left as it was');
    const own = path.join(root, 'mine.txt');
    fs.writeFileSync(own, 'x');
    assert.equal(keepAttached(dir, own, temp), own);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

async function chat(t: { after: (fn: () => Promise<void>) => void }, servers: { id: string; name: string; status: string; enabled: boolean }[], reply: (note: string) => string | Promise<string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-more-'));
  const store = new NimbusStore(dir);
  await store.load();
  store.updateSettings({ provider: 'ollama' });
  store.getState().mcpServers = servers as never;
  const answered: string[] = [];
  const pendingApprovals = new Map<string, unknown>();
  const hub = Object.assign(new EventEmitter(), {
    getAllTools: () => [],
    getSnapshot: () => ({ servers }),
    pendingApprovals,
    connectServer: async (s: { id: string }) => { servers.find((x) => x.id === s.id)!.status = 'connected'; return { ok: true }; },
    resolveApproval: (id: string, d: string) => { answered.push(`${id}:${d}`); return pendingApprovals.delete(id); },
  });
  const orch = new NimbusOrchestrator(store, hub as never);
  Object.assign(orch, { _prepNote: async () => '', _quickText: async () => '{"action":"answer","reply":"Two things need your OK."}', _connectedNames: async () => servers.filter((s) => s.status === 'connected').map((s) => s.name) });
  orch._runAutonomousLlmLoop = async ({ prepNote }) => reply(prepNote ?? '');
  t.after(async () => { orch.agBot.stopInbox(); await store.saveNow(); fs.rmSync(dir, { recursive: true, force: true }); });
  const thread = store.getState().threads[0];
  return { store, orch, thread, answered, pendingApprovals, send: (prompt: string) => orch.runPrompt({ threadId: thread.id, prompt, source: 'studio' }) };
}

test('a bot goes ahead without the app, and the link comes only when it could not', async (t) => {
  let note = '';
  const s = await chat(t, [], (n) => { note = n; return 'Read the public page: the Notion plan has 4 steps.'; });
  s.store.updateProject(s.thread.projectId, { knowledgeNotes: [{ id: '1', title: 'Tone', content: 'British English' }] as never });
  const res = await s.send('summarize the plan in my Notion page');
  assert.match(note, /Notion may not be connected/);
  assert.match(note, /<knowledge>[\s\S]*British English/);
  assert.equal(res.assistantMsg?.content, 'Read the public page: the Notion plan has 4 steps.');
  const stuck = await chat(t, [], () => "I couldn't open that Notion page.");
  assert.match((await stuck.send('summarize the plan in my Notion page')).assistantMsg!.content, /nimbus:\/\/connect\/notion/);
});

test('an app whose connection dropped is brought back before the bot starts', async (t) => {
  let note = 'x';
  const servers = [{ id: 'notion', name: 'Notion', status: 'error', enabled: true }];
  const s = await chat(t, servers, (n) => { note = n; return 'Done.'; });
  await s.send('summarize the plan in my Notion page');
  assert.equal(servers[0].status, 'connected');
  assert.doesNotMatch(note, /may not be connected/);
});

test('"yes" answers the one card a job is waiting on; two cards are left for the user to pick', async (t) => {
  let go!: () => void;
  let entered!: () => void;
  const started = new Promise<void>((r) => { entered = r; });
  const s = await chat(t, [], () => { entered(); return new Promise<string>((r) => { go = () => r('Sent.'); }); });
  const run = s.send('write the summary');
  await started;
  s.pendingApprovals.set('one', { id: 'one' });
  s.pendingApprovals.set('two', { id: 'two' });
  await s.send('yes');
  assert.deepEqual(s.answered, []);
  s.pendingApprovals.delete('two');
  await s.send('what is it for?');
  assert.deepEqual(s.answered, [], 'a question approves nothing');
  await s.send('yes');
  assert.deepEqual(s.answered, ['one:allow']);
  go();
  await run;
});
