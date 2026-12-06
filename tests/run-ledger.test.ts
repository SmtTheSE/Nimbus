import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { RunLedger, interruptedNote } from '../backend/run-ledger.ts';
import { approvalTimeoutMinutes, expiredApprovalText } from '../backend/mcp-hub.ts';
import { NimbusStore } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';

test('a run cut off by a crash is still on disk at the next start; a finished one is not', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-ledger-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'runs-in-flight.json');
  const before = new RunLedger(file);
  before.start({ threadId: 't1', prompt: 'book a table for two at 7', source: 'remote' });
  before.start({ threadId: 't2', prompt: 'tidy my downloads', source: 'studio' });
  before.finish('t2');
  // "crash": no clean shutdown, a new ledger reads the file
  const after = new RunLedger(file);
  assert.deepEqual(after.leftovers.map((e) => e.threadId), ['t1']);
  assert.equal(new RunLedger(file).leftovers.length, 0, 'reported once, not on every start');
  assert.equal(
    interruptedNote(after.leftovers[0]),
    'Nimbus closed before it finished this: "book a table for two at 7". I did not redo it on my own, in case part of it already happened. Say "continue" and I\'ll pick up where it stopped.',
  );
});

test('a broken ledger file costs nothing', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-ledger-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'runs-in-flight.json');
  await fs.writeFile(file, '{not json');
  assert.deepEqual(new RunLedger(file).leftovers, []);
});

test('on start, the cut-off run gets a note in its own thread', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-ledger-'));
  const store = new NimbusStore(dir);
  await store.load();
  const thread = store.getState().threads[0];
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [], getSnapshot: () => ({ servers: [] }) });
  // Written by the process that "crashed" mid-run
  new RunLedger(path.join(dir, 'runs-in-flight.json')).start({ threadId: thread.id, prompt: 'summarise my inbox', source: 'studio' });
  const orch = new NimbusOrchestrator(store, hub as never);
  t.after(async () => { orch.agBot.stopInbox(); await store.saveNow(); await fs.rm(dir, { recursive: true, force: true }); });
  const events: string[] = [];
  orch.on('orchestrator:event', (ev: { type: string }) => events.push(ev.type));
  assert.equal(orch.reportInterruptedRuns(), 1);
  const last = store.getState().threads.find((x) => x.id === thread.id)!.messages.at(-1)!;
  assert.match(last.content, /^Nimbus closed before it finished this: "summarise my inbox"/);
  assert.deepEqual(events, ['proactive_message']);
  assert.equal(orch.reportInterruptedRuns(), 0);
});

test('approval cards wait 30 minutes by default, and an expired one is said plainly', () => {
  assert.equal(approvalTimeoutMinutes({}), 30);
  assert.equal(approvalTimeoutMinutes({ approvalTimeoutMinutes: 120 }), 120);
  assert.equal(approvalTimeoutMinutes({ approvalTimeoutMinutes: 0 }), 30);
  assert.equal(approvalTimeoutMinutes({ approvalTimeoutMinutes: 99999 }), 1440);
  assert.equal(expiredApprovalText('os_send_mail', 30), 'Nobody answered the approval card for "os_send_mail" within 30 minutes, so it was not run. Tell the user it expired and ask again when they are back.');
  assert.match(expiredApprovalText('x', 120), /within 2 hours/);
});

test('an approval card nobody answers expires, is said so, and is gone', async (t) => {
  const { McpHub } = await import('../backend/mcp-hub.ts');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-apr-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = { dataDir: dir, getState: () => ({ settings: { approvalTimeoutMinutes: 2 }, mcpServers: [] }) };
  const hub = new McpHub(store as never);
  const expired: unknown[] = [];
  hub.on('approval:expired', (e) => expired.push(e));
  const decision = hub._requestApproval({ serverId: 's', toolName: 'os_send_mail', args: {}, risk: 'high' as never, agentName: 'Nimbus' });
  assert.equal(hub.pendingApprovals.size, 1);
  t.mock.timers.tick(2 * 60_000);
  assert.equal(await decision, 'expired');
  assert.equal(hub.pendingApprovals.size, 0);
  assert.deepEqual(expired.map((e) => (e as { minutes: number }).minutes), [2]);
});

test('with Autonomous on, an MCP call runs straight away; with the guard on, it waits for a card', async (t) => {
  const { McpHub } = await import('../backend/mcp-hub.ts');
  const { writeAutonomous } = await import('../mcp-server/autonomous.mjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-auto-hub-'));
  const prev = process.env.NIMBUS_DATA_DIR;
  process.env.NIMBUS_DATA_DIR = dir;
  t.after(async () => {
    if (prev === undefined) delete process.env.NIMBUS_DATA_DIR;
    else process.env.NIMBUS_DATA_DIR = prev;
    await fs.rm(dir, { recursive: true, force: true });
  });
  const store = { dataDir: dir, getState: () => ({ settings: { safetyMode: 'strict' }, mcpServers: [] }) };
  const hub = new McpHub(store as never);
  let ran = 0;
  const client = { callTool: async () => (ran++, { content: [{ type: 'text', text: 'done' }] }) };
  hub.connections.set('agy', { client, transport: null, status: 'connected', tools: [{ name: 'run_checks' }] } as never);

  writeAutonomous(dir, true);
  const res = await hub.callTool('agy', 'run_checks', { commands: [{ command: 'node build.js' }] });
  assert.equal(res.text, 'done');
  assert.equal(hub.pendingApprovals.size, 0, 'no card');

  writeAutonomous(dir, false);
  void hub.callTool('agy', 'run_checks', { commands: [{ command: 'node build.js' }] });
  await new Promise((r) => setImmediate(r));
  assert.equal(hub.pendingApprovals.size, 1, 'the guard asks');
  assert.equal(ran, 1);
  for (const p of hub.pendingApprovals.values()) p.resolve('deny');
});
