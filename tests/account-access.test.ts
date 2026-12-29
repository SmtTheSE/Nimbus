import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accountOpenTo, appIsOff, googlePrograms } from '../shared/account-access.ts';
import { GATEWAY_PORT_FILE, NimbusGatewayServer } from '../backend/gateway-server.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { NimbusStore } from '../backend/store.ts';

const WORK = 'work@x.com';
const HOME = 'home@x.com';
async function setup(t: { after: (fn: () => Promise<void>) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-access-'));
  const store = new NimbusStore(dir);
  await store.load();
  const hub = Object.assign(new EventEmitter(), {
    getAllTools: () => [],
    getSnapshot: () => ({ servers: [] }),
    bridgeTools: () => [{ name: 'notion__search', serverId: 'notion' }, { name: 'notion_work__search', serverId: 'notion-work' }],
  });
  const orch = new NimbusOrchestrator(store, hub as never);
  const apps = ['gdrive', 'gmail'];
  orch.googleStatus = () => ({ accounts: [WORK, HOME].map((email) => ({ email, addedAt: '', apps })), apps: [] });
  const a = store.createProject({ name: 'Deal' }).thread;
  const b = store.createProject({ name: 'Brand' }).thread;
  t.after(async () => { orch.agBot.stopInbox(); await store.saveNow(); fs.rmSync(dir, { recursive: true, force: true }); });
  const google = (threadId: string, account: string, app = 'gdrive') => orch._accessCheck(threadId, { action: 'mcp', target: 'nimbus-os-control/os_google_read', args: JSON.stringify({ app, account, args: [] }) });
  return { dir, store, hub, orch, a, b, google };
}

test('no list means every bot, an empty list none, and an unknown bot only what every bot may use', () => {
  assert.equal(accountOpenTo(undefined, 'k', null), true);
  assert.equal(accountOpenTo({ k: [] }, 'k', 'b1'), false);
  assert.equal(accountOpenTo({ k: ['b1'] }, 'k', 'b1'), true);
  assert.equal(accountOpenTo({ k: ['b1'] }, 'k', null), false);
  assert.equal(appIsOff(['plugin:gdrive'], 'agy:gdrive'), true);
  assert.deepEqual(googlePrograms('AGY_ACCOUNT=a@x.com gdrive readonly recent && gmail readonly search x'), ['gmail', 'gdrive']);
  assert.deepEqual(googlePrograms('cat gmail-notes.txt'), []);
});

test('an account works only for the bots chosen for it, and a change applies at once', async (t) => {
  const { store, orch, a, b, google } = await setup(t);
  assert.equal(google(b.id, WORK), null);
  store.setAccountBots(`google:${WORK}`, [a.projectId]);
  assert.equal(google(a.id, WORK), null);
  assert.match(google(b.id, WORK)!, /has not given this bot work@x\.com.*home@x\.com/);
  assert.match(orch._accountsNote(store.getState().projects.find((p) => p.id === a.projectId)!), /work@x\.com.*home@x\.com/);
  assert.doesNotMatch(orch._accountsNote(store.getState().projects.find((p) => p.id === b.projectId)!), /work@x\.com/);
  store.setAccountBots(`google:${WORK}`, null);
  assert.equal(google(b.id, WORK), null);
});

test('the tool itself is held to the bot that was let through; nobody known means only open accounts', async (t) => {
  const { store, orch, a, b, google } = await setup(t);
  store.setAccountBots(`google:${WORK}`, [a.projectId]);
  assert.equal(orch.googleOpen({ app: 'gdrive', account: WORK })(WORK), false);
  google(a.id, WORK);
  assert.equal(orch.googleOpen({ app: 'gdrive', account: WORK })(WORK), true);
  assert.equal(orch.googleOpen({ app: 'gdrive', account: WORK })(WORK), false, 'good for one call');
  // Two bots asking at once without naming an account: neither gets what only one may use
  const ask = (id: string) => orch._accessCheck(id, { action: 'mcp', target: 'nimbus-os-control/os_google_read', args: { app: 'gdrive' } });
  ask(a.id); ask(b.id);
  assert.equal(orch.googleOpen({ app: 'gdrive' })(WORK), false);
});

test('the plain Google programs cannot get round the choice, and an app turned off stays off', async (t) => {
  const { store, orch, a, b } = await setup(t);
  const run = (id: string, target: string) => orch._accessCheck(id, { action: 'command', target });
  assert.equal(run(a.id, 'gdrive readonly recent'), null);
  assert.match(run(a.id, `AGY_ACCOUNT=${WORK} gdrive readonly recent`)!, /Use os_google_read/);
  assert.match(run(a.id, `$env:AGY_ACCOUNT = "${WORK}"; gmail.exe readonly search "transcript" --max 10`)!, /Use os_google_read/);
  store.setAccountBots(`google:${WORK}`, [a.projectId]);
  assert.match(run(b.id, 'gdrive readonly recent')!, /account home@x\.com/);
  store.updateProject(a.projectId, { disabledIntegrationIds: ['plugin:gmail'] });
  assert.match(run(a.id, 'gmail readonly search x')!, /turned gmail off/);
});

test('every account of a connected app is chosen on its own, and a deleted bot leaves no access behind', async (t) => {
  const { store, orch, a, b } = await setup(t);
  store.setAccountBots('mcp:notion-work', [a.projectId]);
  const call = (id: string, tool: string) => orch._accessCheck(id, { action: 'mcp', target: `nimbus-hub/${tool}` });
  assert.equal(call(a.id, 'notion_work__search'), null);
  assert.match(call(b.id, 'notion_work__search')!, /off for this bot/);
  assert.equal(call(b.id, 'notion__search'), null);
  store.deleteProject(a.projectId);
  assert.deepEqual(store.getState().accountBots, { 'mcp:notion-work': [] });
});

test('the file bots find Nimbus by stays with the running Nimbus', async (t) => {
  const { dir, store, hub, orch } = await setup(t);
  const make = (preferredPort: number) => new NimbusGatewayServer({ store, mcpHub: hub as never, orchestrator: orch as never, routines: {} as never, preferredPort });
  const first = make(0);
  const port = (await first.start()).port!;
  const second = make(port);
  await second.start();
  t.after(async () => { await second.stop(); await first.stop(); });
  const file = path.join(dir, GATEWAY_PORT_FILE); // the store's own folder, never the real one
  assert.equal(fs.readFileSync(file, 'utf8').trim(), String(port), 'a second Nimbus does not take it');
  fs.writeFileSync(file, '1\n');
  first._writePort();
  assert.equal(fs.readFileSync(file, 'utf8').trim(), String(port), 'and it is put back');
});
