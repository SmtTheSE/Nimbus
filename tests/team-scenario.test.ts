// A team job end to end: the real orchestrator, store and Antigravity Bot, against the fake Antigravity.
import { TestLsClient } from './helpers/ls-test-client.ts';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { startFakeAntigravity } from './helpers/fake-antigravity.ts';
import type { FakeAntigravity, Scenario } from './helpers/fake-antigravity.ts';
import type { NimbusOrchestrator as Orchestrator, OrchestratorEvent } from '../backend/orchestrator.ts';
import type { NimbusStore as Store } from '../backend/store.ts';
import type { McpHub } from '../backend/mcp-hub.ts';

const say = (content: string) => [{ planner: { content } }, { idle: true as const }];
let slow = 0;
let leadReply = '';

/** Bots that answer what they are asked, like a model that follows the brief. */
const bots: Scenario = (text) => {
  // A new conversation starts with the recent chat; what is asked now comes last
  const prompt = text.slice(Math.max(0, text.lastIndexOf('The board now:')));
  if (/Your team finished "/.test(prompt)) return say(`Here is the launch plan in one piece. ${/<piece title="Budget"[^>]*>\n([^\n]*)/.exec(prompt)?.[1] ?? ''}`);
  if (/talk the plan through/.test(prompt)) return say('Got mine. @Writer I will send you the total.');
  const work = /Your turn: do (p\d+) "([^"]+)"/.exec(prompt);
  if (work) return [...(slow ? [{ wait: slow }] : []), ...say(`${work[2]} is ready.\n\n<result>The finished ${work[2].toLowerCase()}.</result>`)];
  const check = /finished (p\d+) "[^"]+" and you check it/.exec(prompt);
  if (check) return say(`Checked, it holds up.\n<approve piece="${check[1]}"/>`);
  if (/needs your decision now/.test(prompt)) return say('We keep going as planned.');
  if (/Plan the launch/.test(prompt)) return say(leadReply);
  return say('Hello.');
};

const TEAM = 'I am putting a team on this.\n\n<team name="Coffee launch" goal="Ready to launch in May">\n<say>@Numbers takes the budget, @Writer the emails.</say>\n<piece to="Numbers" title="Budget">Make a budget with monthly costs.</piece>\n<piece to="Writer" title="Emails" after="Budget">Write three launch emails.</piece>\n</team>';
const BIG = 'Plan the launch of my coffee app: a budget, launch emails and a landing page';
const TIMINGS = { pollMs: 15, settleTicks: 3, startGraceMs: 400, backgroundIdleTicks: 8, inboxMs: 40, inboxQuietMs: 80, launchWaitMs: 0, retryDelayMs: 5 };

let fake: FakeAntigravity;
let NimbusOrchestrator: typeof Orchestrator;
let NimbusStore: typeof Store;

before(async () => {
  fake = await startFakeAntigravity({ scenarios: { reply: bots } });
  process.env.NIMBUS_ANTIGRAVITY_HOME = fake.home;
  process.env.NIMBUS_BOT_DEBUG = '0';
  ({ NimbusOrchestrator } = await import('../backend/orchestrator.ts'));
  ({ NimbusStore } = await import('../backend/store.ts'));
});
const started: Orchestrator[] = [];
after(async () => {
  for (const orch of started) orch.cancelActiveRun();
  await fake.close();
});

const hub = { on() {}, getAllTools: () => [], callTool: async () => ({}) } as unknown as McpHub;
const orchestrate = (store: Store): Orchestrator => {
  const orch = new NimbusOrchestrator(store, hub, { timings: TIMINGS, connectClient: async () => new TestLsClient({ address: fake.address, csrfToken: fake.csrfToken }), readBackRunner: async () => ({ code: 0, stdout: '{}', stderr: '' }) });
  started.push(orch);
  return orch;
};

async function setup() {
  slow = 0;
  leadReply = TEAM;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'team-scenario-'));
  const store = new NimbusStore(dir);
  await store.load();
  store.updateSettings({ provider: 'antigravity-pro', model: 'auto', mascotVoice: false });
  const numbers = store.createProject({ name: 'Numbers' });
  const writer = store.createProject({ name: 'Writer' });
  const chief = store.createProject({ name: 'Chief of Staff' });
  store.updateProject(chief.project.id, { templateId: 'chief-of-staff' });
  store.setActive(chief.project.id, chief.thread.id);
  const orch = orchestrate(store);
  const events: OrchestratorEvent[] = [];
  orch.on('orchestrator:event', (e: OrchestratorEvent) => void events.push(e));
  const messages = (id: string, s = store) => s.getState().threads.find((t) => t.id === id)!.messages;
  return { dir, store, orch, chief, numbers, writer, events, messages };
}
async function until<T>(fn: () => T, ms = 15000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('timed out waiting');
}
const sent = (re: RegExp) => fake.callsTo('SendUserCascadeMessage').map((c) => c.body.items[0].text as string).filter((t) => re.test(t));

test('a big job: the lead opens the group, the bots do it, and one answer comes back to the chat', async () => {
  const { store, orch, chief, events, messages } = await setup();
  await orch.runPrompt({ prompt: BIG, threadId: chief.thread.id, source: 'studio' });
  const team = await until(() => orch.teams.list()[0]);
  await until(() => team.status === 'done');
  assert.ok(sent(/This looks like a job for several people/).length, 'the lead is told it may open a group');

  const origin = messages(chief.thread.id);
  assert.deepEqual(origin.map((m) => m.team?.event ?? m.role), ['user', 'assistant', 'opened', 'final']);
  assert.equal(origin[1].content, 'I am putting a team on this.');
  assert.match(origin[3].content, /launch plan in one piece\. The finished budget\./);
  assert.equal(origin[3].team!.threadId, team.threadId, 'the answer links to the group');

  const group = messages(team.threadId);
  const name = (id?: string) => store.getState().projects.find((p) => p.id === id)?.name;
  assert.deepEqual([...new Set(group.filter((m) => m.by).map((m) => name(m.by)))], ['Chief of Staff', 'Numbers', 'Writer']);
  assert.ok([...group, ...origin].every((m) => !/<(team|piece|result|approve)\b/.test(m.content)), 'no tags anywhere the user looks');
  const work = messages(team.workThreads[team.memberIds[0]]);
  assert.ok(work.filter((m) => m.role === 'user').every((m) => m.team?.event === 'brief' && m.team.label));
  assert.ok(work.every((m) => m.role === 'user' || !/</.test(m.content)));
  assert.equal(orch.handoffs.list().length, 0, 'no hand-offs next to it');

  // The bots' main chats stay their own
  for (const id of [...team.memberIds, team.leadId]) assert.equal(store.getOrCreatePrimaryThread(id).team, undefined);
  assert.equal(store.getState().activeThreadId, chief.thread.id, 'what you are looking at does not change');
  assert.ok(events.some((e) => e.type === 'team_message'));
  assert.equal(orch.activeRun, null);
});

test('models: thinking on Neon for splitting and checking, Helium for the pieces', async () => {
  const { orch, chief, store } = await setup();
  await orch.runPrompt({ prompt: BIG, threadId: chief.thread.id, source: 'studio' });
  const team = await until(() => orch.teams.list()[0]);
  await until(() => team.status === 'done');
  const model = (m: { orchestration?: unknown }) => (m.orchestration as { antigravity?: { model?: string; routing?: { route: string } } } | null)?.antigravity;
  const lead = store.getState().threads.find((t) => t.id === chief.thread.id)!.messages[1];
  assert.equal(model(lead)?.routing?.route, 'deep');
  const numbers = store.getState().threads.find((t) => t.id === team.workThreads[team.memberIds[0]])!.messages;
  const at = numbers.findIndex((m) => m.team?.label === 'Budget');
  assert.equal(model(numbers[at + 1])?.model, 'gemini-helium-high');
});

test('a small request stays an ordinary reply', async () => {
  const { orch, chief, messages } = await setup();
  await orch.runPrompt({ prompt: 'Write one line for the sign on my door', threadId: chief.thread.id, source: 'studio' });
  await until(() => messages(chief.thread.id).length === 2);
  assert.equal(messages(chief.thread.id)[1].content, 'Hello.');
  assert.equal(orch.teams.list().length, 0);
});

test('a big job split into hand-offs becomes a group, so the bots work together on it', async () => {
  const { orch, chief } = await setup();
  leadReply = 'On it.\n\n<handoff to="Numbers">Make a budget with monthly costs.</handoff>\n<handoff to="Writer">Write three launch emails.</handoff>';
  await orch.runPrompt({ prompt: BIG, threadId: chief.thread.id, source: 'studio' });
  const team = await until(() => orch.teams.list()[0]);
  await until(() => team.status === 'done');
  assert.equal(team.pieces.length, 2);
  assert.equal(orch.handoffs.list().length, 0);
});

test('a group that makes no sense falls back to a plain hand-off', async () => {
  const { orch, chief } = await setup();
  leadReply = 'On it.\n<team name="X"><piece to="Numbers" title="Budget">Make a budget with monthly costs.</piece></team>';
  await orch.runPrompt({ prompt: BIG, threadId: chief.thread.id, source: 'studio' });
  const h = await until(() => orch.handoffs.list()[0]);
  assert.equal(h.task, 'Make a budget with monthly costs.');
  assert.equal(orch.teams.list().length, 0);
  await until(() => h.status === 'done');
});

test('while the team works: progress, a message in the group, and stop from the chat', async () => {
  const { orch, chief, messages } = await setup();
  slow = 1500;
  await orch.runPrompt({ prompt: BIG, threadId: chief.thread.id, source: 'studio' });
  const team = await until(() => orch.teams.list()[0]);
  await until(() => team.pieces[0].status === 'working');
  await until(() => !orch.activeRuns.has(chief.thread.id));
  const how = await orch.runPrompt({ prompt: 'how is it going?', threadId: chief.thread.id, source: 'studio' });
  assert.match(how.assistantMsg!.content, /0 of 2 pieces done[\s\S]*Budget: Numbers, working/);
  const wrote = await orch.runPrompt({ prompt: 'Keep it under 5k', threadId: team.threadId, source: 'studio' });
  assert.equal(wrote.ok, true);
  await until(() => messages(team.threadId).some((m) => m.content === 'We keep going as planned.' && m.by === chief.project.id));
  const stop = await orch.runPrompt({ prompt: 'stop', threadId: chief.thread.id, source: 'studio' });
  assert.match(stop.assistantMsg!.content, /^Stopped the team/);
  assert.equal(team.status, 'stopped');
  await until(() => orch.activeRuns.size === 0);
  assert.equal(messages(chief.thread.id).filter((m) => /Stopped the team/.test(m.content)).length, 1, 'said once');
});

test('the Stop button in the group ends the job and every turn in it', async () => {
  const { orch, chief } = await setup();
  slow = 3000;
  await orch.runPrompt({ prompt: BIG, threadId: chief.thread.id, source: 'studio' });
  const team = await until(() => orch.teams.list()[0]);
  await until(() => team.pieces[0].status === 'working' && orch.activeRuns.has(team.workThreads[team.pieces[0].ownerId]));
  assert.equal(orch.cancelActiveRun(team.threadId).stopped, true);
  assert.equal(team.status, 'stopped');
  await until(() => orch.activeRuns.size === 0);
});

test('Nimbus closes in the middle: the next start finishes the job and answers', async () => {
  const { dir, store, orch, chief } = await setup();
  slow = 2000;
  await orch.runPrompt({ prompt: BIG, threadId: chief.thread.id, source: 'studio' });
  const cut = await until(() => orch.teams.list()[0]);
  await until(() => cut.pieces[0].status === 'working');
  await store.saveNow();
  const copy = await fs.mkdtemp(path.join(os.tmpdir(), 'team-restart-'));
  await fs.cp(dir, copy, { recursive: true, filter: (from) => !/tmp/i.test(path.basename(from)) });
  orch.cancelActiveRun();

  slow = 0;
  const next = new NimbusStore(copy);
  await next.load();
  const again = orchestrate(next);
  again.teams.resume();
  const team = again.teams.list()[0];
  await until(() => team.status === 'done');
  const origin = next.getState().threads.find((t) => t.id === chief.thread.id)!.messages;
  assert.equal(origin.at(-1)!.team?.event, 'final');
  assert.equal(origin.filter((m) => m.team?.event === 'final').length, 1);
});
