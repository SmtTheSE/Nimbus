// Hand-offs end to end through the real orchestrator and Antigravity Bot, against the fake Antigravity.
import { TestLsClient } from './helpers/ls-test-client.ts';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { startFakeAntigravity } from './helpers/fake-antigravity.ts';
import type { FakeAntigravity, Scenario } from './helpers/fake-antigravity.ts';
import type { NimbusOrchestrator as Orchestrator } from '../backend/orchestrator.ts';
import type { NimbusStore as Store } from '../backend/store.ts';
import type { McpHub } from '../backend/mcp-hub.ts';

const reply = (content: string): Scenario => [{ planner: { content } }, { idle: true }];

const SCENARIOS: Record<string, Scenario> = {
  filessummary: reply('The report has three findings: A, B and C.\n\n<handoff to="Inbox Bot">Email Ann the three findings (A, B and C) from report.pdf. #scenario:inboxdraft</handoff>'),
  passon: reply('@Inbox Bot drafted the email to Ann. Nothing is sent yet.'),
  inboxdraft: reply('I drafted the email to Ann with the three findings. It is ready for you to send.'),
  filesloop: reply('Found it.\n\n<handoff to="Inbox Bot">Email it to Ann. #scenario:inboxback</handoff>'),
  inboxback: reply('I need the file first.\n\n<handoff to="Files Bot">Find the file again. #scenario:filessummary</handoff>'),
};

const TIMINGS = { pollMs: 15, settleTicks: 3, startGraceMs: 400, backgroundIdleTicks: 8, inboxMs: 40, inboxQuietMs: 80, launchWaitMs: 0, retryDelayMs: 5 };

let fake: FakeAntigravity;
let NimbusOrchestrator: typeof Orchestrator;
let NimbusStore: typeof Store;
const running: Orchestrator[] = [];

before(async () => {
  fake = await startFakeAntigravity({ scenarios: SCENARIOS });
  process.env.NIMBUS_ANTIGRAVITY_HOME = fake.home;
  process.env.NIMBUS_BOT_DEBUG = '0';
  ({ NimbusOrchestrator } = await import('../backend/orchestrator.ts'));
  ({ NimbusStore } = await import('../backend/store.ts'));
});

after(async () => {
  // A bot may still be writing its last line: stop it first, or it waits minutes for an engine that is gone
  for (const orch of running) await orch.agBot.stopAll();
  await fake.close();
});

const hub = { on() {}, getAllTools: () => [], callTool: async () => ({}) } as unknown as McpHub;

async function setup() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'handoff-scenario-'));
  const store = new NimbusStore(dir);
  await store.load();
  store.updateSettings({ provider: 'antigravity-pro', model: 'fast', mascotVoice: false });
  const files = store.createProject({ name: 'Files Bot' });
  const inbox = store.createProject({ name: 'Inbox Bot' });
  store.setActive(files.project.id, files.thread.id); // the user is looking at the Files Bot
  const orch = new NimbusOrchestrator(store, hub, { timings: TIMINGS, connectClient: async () => new TestLsClient({ address: fake.address, csrfToken: fake.csrfToken }), readBackRunner: async () => ({ code: 0, stdout: '{}', stderr: '' }) });
  running.push(orch);
  const thread = (id: string) => store.getState().threads.find((t) => t.id === id)!;
  const waitFor = async <T,>(fn: () => T, ms = 8000): Promise<NonNullable<T>> => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const v = fn();
      if (v) return v;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('timed out waiting');
  };
  return { store, files, inbox, orch, thread, waitFor };
}

test('scenario: Files Bot hands the summary to Inbox Bot, which drafts the email and replies back', async () => {
  const { store, files, inbox, orch, thread, waitFor } = await setup();
  const res = await orch.runPrompt({ prompt: 'Summarise report.pdf and get it to Ann #scenario:filessummary', threadId: files.thread.id, source: 'studio' });
  assert.equal(res.ok, true);
  assert.equal(res.assistantMsg!.content, 'The report has three findings: A, B and C.', 'the block is not shown to the user');

  const opening = fake.callsTo('SendUserCascadeMessage').map((c) => c.body.items[0].text).find((t: string) => t.includes('#scenario:filessummary'));
  assert.match(opening, /Other bots you can hand work to: [^\n]*Inbox Bot\./);

  const replied = await waitFor(() => thread(files.thread.id).messages.find((m) => m.handoff?.event === 'reply'));
  assert.match(replied.content, /^Inbox Bot replied:\n\nI drafted the email/);
  const toldBy = await waitFor(() => (replied.handoff?.relay === 'done' ? thread(files.thread.id).messages.at(-1) : undefined));
  assert.equal(toldBy.content, '@Inbox Bot drafted the email to Ann. Nothing is sent yet.');
  assert.equal(toldBy.handoff, undefined, 'the asking bot says it in its own words');

  const h = orch.handoffs.list()[0];
  assert.equal(h.status, 'done');
  const inboxThread = thread(h.toThreadId!);
  assert.equal(inboxThread.projectId, inbox.project.id);
  assert.deepEqual(
    inboxThread.messages.map((m) => [m.role, m.handoff?.event ?? null]),
    [
      ['user', 'received'],
      ['assistant', null],
    ]
  );
  assert.match(inboxThread.messages[0].content, /Files Bot, one of my other bots, handed this to you/);
  assert.deepEqual(
    thread(files.thread.id).messages.map((m) => m.handoff?.event ?? m.role),
    ['user', 'assistant', 'sent', 'reply', 'assistant']
  );
  assert.equal(store.getState().activeThreadId, files.thread.id);
});

test('scenario: a cycle between Files Bot and Inbox Bot is stopped', async () => {
  const { files, orch, thread, waitFor } = await setup();
  const before = fake.callsTo('SendUserCascadeMessage').length;
  await orch.runPrompt({ prompt: 'Get report.pdf over to Ann #scenario:filesloop', threadId: files.thread.id, source: 'studio' });
  const h = await waitFor(() => orch.handoffs.list().find((x) => x.status === 'done'));
  const refused = await waitFor(() => orch.handoffs.list().find((x) => x.status === 'refused'));
  assert.equal(refused.fromThreadId, h.toThreadId);
  assert.match(refused.reason!, /Files Bot already worked on this/);
  assert.match(thread(h.toThreadId!).messages.at(-1)!.content, /^I didn't hand this to Files Bot/);
  await new Promise((r) => setTimeout(r, 300));
  const filesConversations = fake.callsTo('SendUserCascadeMessage').slice(before).filter((c) => /#scenario:filessummary/.test(c.body.items[0].text) && !/got back to you/.test(c.body.items[0].text));
  assert.equal(filesConversations.length, 0, 'Files Bot was never asked again');
});

test('scenario: "@Inbox Bot …" from the Files Bot thread goes to Inbox Bot; Files Bot does not answer', async () => {
  const { files, orch, thread, waitFor } = await setup();
  const before = fake.callsTo('SendUserCascadeMessage').length;
  const res = await orch.runPrompt({ prompt: '@Inbox Bot email Ann the findings #scenario:inboxdraft', threadId: files.thread.id, source: 'studio' });
  assert.equal(res.ok, true);
  assert.equal(res.assistantMsg!.handoff?.event, 'sent');
  await waitFor(() => thread(files.thread.id).messages.find((m) => m.handoff?.event === 'reply'));
  const sent = fake.callsTo('SendUserCascadeMessage').slice(before).map((c) => c.body.items[0].text as string).filter((x) => !/got back to you/.test(x));
  assert.equal(sent.length, 1, 'one turn, for Inbox Bot only');
  assert.match(sent[0], /You are Inbox Bot/);
  assert.match(sent[0], /I asked for this in my thread with Files Bot/);
});
