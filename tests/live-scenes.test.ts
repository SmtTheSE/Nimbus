// What the live views show (the mascot's scenes and two bots talking), checked against what the real
// orchestrator sends, after the trimming the windows get.
import { TestLsClient } from './helpers/ls-test-client.ts';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { startFakeAntigravity } from './helpers/fake-antigravity.ts';
import type { FakeAntigravity, Scenario, ScenarioStep } from './helpers/fake-antigravity.ts';
import type { McpHub } from '../backend/mcp-hub.ts';
import { StateFeed, StateMirror, slimTrace } from '../shared/state-sync.ts';
import { workScene } from '../shared/work-scene.ts';
import { handoffLines, handoffStatus } from '../src/lib/handoffLines.ts';
import type { NimbusState } from '../src/types.ts';

const call = (name: string, args: Record<string, unknown>, content: string, status?: string): ScenarioStep[] => [
  { planner: { content: '', tools: [{ name, args }] } },
  { wait: 120 },
  { tool: { content, status } },
  { wait: 120 },
];
const ran = (CommandLine: string, content: string, status?: string) => call('run_command', { CommandLine }, content, status);
const OK = 'The command completed successfully.\nOutput:\n';
const FAILED = 'The command failed with exit code: 1\nOutput:\n';

const SCENARIOS: Record<string, Scenario> = {
  coding: [
    ...ran('npm test', `${FAILED}1 test did not pass`),
    ...call('replace_file_content', { TargetFile: '/a/login.ts' }, 'ok'),
    ...ran('npm test', `${OK}all good`),
    ...ran('git push origin main', 'Tool is running as a background task with task id: abc/task-1', 'RUNNING'),
    ...ran('git push origin main', `${FAILED}could not read from remote`),
    ...ran('git push origin main', `${OK}main -> main`),
    { planner: { content: 'Pushed.' } },
    { idle: true },
  ],
  background: [
    ...ran('git push origin main', 'Tool is running as a background task with task id: abc/task-1', 'RUNNING'),
    { system: 'sender=x content=Task id "abc/task-1" finished with result:\nThe command completed successfully.\nmain -> main' },
    { wait: 120 },
    { planner: { content: 'All done.' } },
    { idle: true },
  ],
  together: [
    { planner: { content: '', tools: [{ name: 'run_command', args: { CommandLine: 'npm test' } }, { name: 'view_file', args: { AbsolutePath: '/a/b.ts' } }, { name: 'run_command', args: { CommandLine: 'git push' } }] } },
    { tool: { content: `${OK}42 passed` } },
    { tool: { content: 'the file' } },
    { tool: { content: `${FAILED}fetch first` } },
    { planner: { content: 'The push did not work.' } },
    { idle: true },
  ],
  reply: [{ planner: { content: 'Okay.' } }, { idle: true }],
  looked: [{ planner: { content: 'Checked: it is as I said.' } }, { idle: true }],
  ask: [{ planner: { content: 'Let me ask.\n\n<handoff to="Engineer">Run the tests. #scenario:help</handoff>' } }, { idle: true }],
  help: [...ran('npm test', `${OK}42 passed`), { planner: { content: 'All 42 tests pass.' } }, { idle: true }],
  passon: [{ planner: { content: '@Engineer says all tests pass.' } }, { idle: true }],
};
const TIMINGS = { pollMs: 15, settleTicks: 3, startGraceMs: 400, backgroundIdleTicks: 8, inboxMs: 40, inboxQuietMs: 80, launchWaitMs: 0, retryDelayMs: 5 };
const hub = { on() {}, getAllTools: () => [], callTool: async () => ({}) } as unknown as McpHub;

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

async function setup() {
  const { NimbusOrchestrator } = await import('../backend/orchestrator.ts');
  const { NimbusStore } = await import('../backend/store.ts');
  const store = new NimbusStore(await fs.mkdtemp(path.join(os.tmpdir(), 'live-scenes-')));
  await store.load();
  store.updateSettings({ provider: 'antigravity-pro', model: 'fast', mascotVoice: false });
  const lead = store.createProject({ name: 'Lead' });
  const engineer = store.createProject({ name: 'Engineer' });
  store.setActive(lead.project.id, lead.thread.id);
  const orch = new NimbusOrchestrator(store, hub, { timings: TIMINGS, connectClient: async () => new TestLsClient({ address: fake.address, csrfToken: fake.csrfToken }), readBackRunner: async () => ({ code: 0, stdout: '{}', stderr: '' }) });
  stops.push(() => orch.agBot.stopAll());
  return { store, lead, engineer, orch };
}

/** The scenes the window would show, one after another. */
async function scenesOf(prompt: string): Promise<string[]> {
  const { lead, orch } = await setup();
  const seen: string[] = [];
  orch.on('orchestrator:event', (ev: { type: string; trace?: unknown }) => {
    if (!['run_start', 'step_start', 'step_complete'].includes(ev.type)) return;
    const { steps } = JSON.parse(JSON.stringify(slimTrace(ev.trace))) as { steps: never[] };
    const scene = workScene({ steps, prompt });
    if (seen.at(-1) !== scene) seen.push(scene);
  });
  await orch.runPrompt({ prompt, threadId: lead.thread.id, source: 'studio' });
  return seen;
}

test('coding: a failed test is a bug, and the rocket waits for the push that worked', async () => {
  assert.deepEqual(await scenesOf('Fix the login bug #scenario:coding'), ['bug', 'test', 'bug', 'code', 'test', 'push', 'think', 'push', 'shipped']);
});

test('a push in the background lifts off when it has ended', async () => {
  assert.deepEqual(await scenesOf('Push it #scenario:background'), ['push', 'shipped']);
});

test('calls made together each get their own result', async () => {
  const { lead, orch } = await setup();
  const res = await orch.runPrompt({ prompt: 'Test and push #scenario:together', threadId: lead.thread.id, source: 'studio' });
  const steps = (res.assistantMsg!.orchestration as unknown as { steps: { toolName: string; status: string; outputPreview: string }[] }).steps.map((s) => [s.toolName, s.status, s.outputPreview.split('\n').at(-1)]);
  assert.deepEqual(steps, [['run_command', 'done', '42 passed'], ['view_file', 'done', 'the file'], ['run_command', 'done', 'fetch first']]);
});

test('a hand-off, as the window gets it: the request, the work and the answer are all there in their own words', async () => {
  const { store, lead, engineer, orch } = await setup();
  const feed = new StateFeed();
  const mirror = new StateMirror();
  feed.next(store.getState());
  const whole = JSON.parse(JSON.stringify(feed.full(store.getState())));
  mirror.reset(whole.seq, whole.state);
  const seen: string[] = [];
  const doing: string[] = [];
  const look = () => {
    const patch = feed.next(store.getState());
    if (patch) assert.equal(mirror.apply(JSON.parse(JSON.stringify(patch))), true);
    const state = mirror.state as unknown as NimbusState;
    const messages = state.threads.find((t) => t.id === lead.thread.id)?.messages ?? [];
    const line = [...handoffLines(messages).lines.values()].flat().find((l) => l.kind === 'sent');
    const handoff = state.handoffs?.find((h) => h.id === line?.notes[0].id);
    if (!line || !handoff) return;
    assert.equal(line.notes[0].from, 'Lead');
    assert.equal(line.notes[0].to, 'Engineer');
    assert.match(handoff.task, /^Run the tests\./);
    assert.ok(Number.isFinite(Date.parse(handoff.createdAt)));
    assert.equal(state.threads.find((t) => t.id === handoff.toThreadId)?.projectId, engineer.project.id);
    const label = handoffStatus(handoff)?.label ?? '';
    const now = label === 'Replied' ? `${label}: ${handoff.result}` : label;
    if (seen.at(-1) !== now) seen.push(now);
  };
  orch.on('orchestrator:event', (ev: { type: string; threadId: string; trace?: { steps: never[] } }) => {
    look();
    if (ev.type === 'step_start' && ev.threadId !== lead.thread.id) doing.push(workScene({ steps: ev.trace!.steps }));
  });
  const timer = setInterval(look, 10);
  try {
    await orch.runPrompt({ prompt: 'Are the tests fine? #scenario:ask', threadId: lead.thread.id, source: 'studio' });
    for (const until = Date.now() + 8000; Date.now() < until && !seen.at(-1)?.startsWith('Replied'); ) await new Promise((r) => setTimeout(r, 20));
  } finally {
    clearInterval(timer);
  }
  assert.deepEqual(seen, ['Working', 'Replied: All 42 tests pass.']);
  assert.deepEqual(doing, ['test']);
});
