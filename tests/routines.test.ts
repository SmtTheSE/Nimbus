import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoutineScheduler } from '../backend/routines.ts';
import type {
  RoutineOrchestrator,
  RoutineRun,
  RoutineRunPromptInput,
  RoutineRunPromptResult,
  RoutineStore,
  RoutineStoreState,
} from '../backend/routines.ts';

interface FakeThread {
  id: string;
  projectId: string;
  title: string;
  messages: unknown[];
}

interface SetupOptions {
  /** What the scripted orchestrator returns for each run, in order (an Error is thrown instead). */
  results?: (RoutineRunPromptResult | Error)[];
  lastUserActivityAt?: string;
  settings?: RoutineStoreState['settings'];
}

/** In-memory store + scripted orchestrator: routine behaviour without Antigravity or plan tokens. */
function setup({ results = [], lastUserActivityAt = new Date().toISOString(), settings = {} }: SetupOptions = {}) {
  let clock = Date.parse('2026-12-02T09:00:00Z');
  const state: RoutineStoreState = { routines: [], threads: [], activeProjectId: 'p1', lastUserActivityAt, settings };
  const store: RoutineStore = {
    getState: () => state,
    scheduleSave() {},
    createThread(projectId: string, title: string): FakeThread {
      const t: FakeThread = { id: `th${state.threads.length + 1}`, projectId, title, messages: [] };
      state.threads.push(t);
      return t;
    },
  };
  const calls: RoutineRunPromptInput[] = [];
  const orchestrator: RoutineOrchestrator = {
    async runPrompt(p: RoutineRunPromptInput) {
      calls.push(p);
      const r = results.shift() ?? { ok: true };
      if (r instanceof Error) throw r;
      return { threadId: p.threadId, ...r };
    },
  };
  const sched = new RoutineScheduler(store, orchestrator, { now: () => clock });
  return { sched, state, calls, orchestrator, store, now: () => clock, advance: (ms: number) => (clock += ms), settle: () => new Promise((r) => setTimeout(r, 10)) };
}

test('each run is recorded with an outcome the user can read', async () => {
  const { sched, orchestrator } = setup({
    results: [
      { ok: true, trace: { antigravity: { tokens: { input: 100, output: 20 } } } },
      { ok: true, trace: { antigravity: { silent: true, tokens: { input: 50, output: 1 } } } },
      { ok: true, trace: { antigravity: { approval: { description: 'Send an email to the team' }, tokens: { input: 1, output: 1 } } } },
      { ok: false, error: "I've used up your Antigravity plan's model quota for now." },
    ],
  });
  const r = sched.create({ name: 'Inbox sweep', prompt: 'Use your nimbus-inbox-sweep skill.' });
  for (let i = 0; i < 3; i++) await sched.runNow(r.id, 'studio');
  const approval = r.history![0];
  assert.equal(approval.status, 'needs_approval');
  assert.equal(approval.finishedAt, null);
  assert.match(approval.reason, /Send an email/);
  orchestrator.routineResult!(approval.id, { ok: true, threadId: r.threadId! });
  await sched.runNow(r.id, 'studio');
  const statuses = r.history!.map((h) => h.status);
  assert.deepEqual(statuses, ['failed', 'succeeded', 'quiet', 'succeeded'], 'newest first');
  assert.match(r.history![0].reason, /quota/);
  assert.equal(r.history![3].tokens, 120);
  assert.equal(r.lastStatus, 'failed');
});

test('a routine runs in its own thread, reused across runs', async () => {
  const { sched, calls } = setup();
  const r = sched.create({ name: 'Morning brief', prompt: 'brief me' });
  await sched.runNow(r.id);
  await sched.runNow(r.id);
  assert.ok(r.threadId);
  assert.equal(calls[0].threadId, r.threadId);
  assert.equal(calls[1].threadId, r.threadId);
});

test('a routine never runs twice at once', async () => {
  const { sched } = setup();
  const r = sched.create({ name: 'x', prompt: 'x' });
  const [a, b] = await Promise.all([sched.runNow(r.id), sched.runNow(r.id)]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, false);
  assert.match(b.error!, /already running/);
});

test('scheduled runs pause while the user has been away, test runs still work', async () => {
  const { sched, calls, settle } = setup({ lastUserActivityAt: '2026-11-20T09:00:00Z' });
  const r = sched.create({ name: 'Hourly check', prompt: 'check', schedule: { kind: 'every', minutes: 60 }, enabled: true });
  sched._tick();
  await settle();
  assert.equal(calls.length, 0, 'no tokens spent while nobody is reading');
  assert.match(r.pausedReason!, /haven't used Nimbus for 12 days/);
  await sched.runNow(r.id, 'test');
  assert.equal(calls.length, 1, 'Test button still runs');
  sched.update(r.id, { enabled: true });
  assert.equal(r.pausedReason, null, 'turning it on again resumes it');
});

test('after 3 failures in a row a routine pauses itself with the reason', async () => {
  const fail = { ok: false, error: 'Antigravity is not running.' };
  const { sched, advance, settle } = setup({ results: [fail, fail, fail, { ok: true }] });
  const r = sched.create({ name: 'Flaky', prompt: 'x', schedule: { kind: 'every', minutes: 1 }, enabled: true });
  for (let i = 0; i < 4; i++) {
    sched._tick();
    await settle();
    advance(61000);
  }
  assert.equal(r.history!.length, 3, 'stopped after the third failure');
  assert.match(r.pausedReason!, /Paused after 3 failed runs in a row.*not running/);
});

test('an unconfirmed run after a crash pauses the routine for review', async () => {
  const { sched } = setup();
  const r = sched.create({ name: 'x', prompt: 'x' });
  // A partial record, as left on disk by a crash mid-run.
  r.history = [{ id: 'run_1', status: 'running', startedAt: '2026-12-02T08:00:00Z' } as RoutineRun];
  sched.start();
  sched.stop();
  assert.equal(r.history![0].status, 'interrupted');
  assert.equal(r.lastStatus, 'interrupted');
  assert.match(r.history![0].reason, /Interrupted/);
});

test('a pending run survives restart and keeps its slot until matching evidence arrives', async () => {
  const { sched, store, calls, orchestrator, now, advance } = setup({
    results: [{ ok: true, pending: true, trace: { runId: 'initial', antigravity: { tokens: { input: 2, output: 3 } } } }],
  });
  const routine = sched.create({ name: 'Folder report', prompt: 'Check new files', schedule: { kind: 'every', minutes: 1 }, enabled: true });
  await sched.runNow(routine.id);
  const run = routine.history![0];
  assert.equal(run.id, calls[0].routineRunId);
  assert.equal(run.status, 'background');
  assert.equal(run.finishedAt, null);

  const restarted = new RoutineScheduler(store, orchestrator, { now });
  restarted._recoverInterrupted();
  advance(61_000);
  restarted._tick();
  assert.equal(calls.length, 1);
  assert.equal((await restarted.runNow(routine.id)).ok, false);
  orchestrator.routineResult!(run.id, { ok: true, threadId: 'wrong chat' });
  assert.equal(run.status, 'background');

  const question = { ok: true, threadId: routine.threadId!, trace: { runId: 'question', antigravity: { question: true, tokens: { input: 4 } } } };
  orchestrator.routineResult!(run.id, question);
  orchestrator.routineResult!(run.id, question);
  assert.equal(run.status, 'needs_input');
  assert.equal(run.finishedAt, null);
  assert.equal(run.tokens, 9);

  const receipt = { ok: true, threadId: routine.threadId!, assistantMsg: { id: 'receipt' }, trace: { runId: 'finish', antigravity: { tokens: { output: 2 } } } };
  orchestrator.routineResult!(run.id, receipt);
  orchestrator.routineResult!(run.id, receipt);
  assert.equal(run.status, 'succeeded');
  assert.equal(run.resultMessageId, 'receipt');
  assert.equal(run.finishedAt, new Date(now()).toISOString());
  assert.equal(run.tokens, 11);
  assert.equal(routine.runCount, 1);
  assert.equal(routine.history!.length, 1);
});

test('a routine cannot dispatch work while its run record cannot be persisted', async () => {
  const { sched, store, calls } = setup();
  store.saveNow = async () => { throw new Error('disk unavailable'); };
  const routine = sched.create({ name: 'Send report', prompt: 'Send the report' });
  await assert.rejects(sched.runNow(routine.id), /disk unavailable/);
  assert.equal(calls.length, 0);
  assert.equal(routine.history![0].status, 'failed');
});

test('a promoted skill starts off, runs its saved snapshot, and requires a new test after edits', async () => {
  const { sched, calls, advance, settle } = setup({
    results: [{ ok: true, assistantMsg: { id: 'tested-result' } }],
  });
  const routine = sched.create({
    name: 'Invoice summary',
    prompt: 'Return a CSV with vendor and amount.',
    schedule: { kind: 'every', minutes: 60 },
    enabled: true,
    skill: 'nimbus-invoices',
    pinnedSkill: {
      id: 'v001', version: 1, name: 'nimbus-invoices', createdAt: '2026-12-02T08:00:00Z',
      note: 'Initial version', description: 'Summarize a folder of incoming invoices', body: 'Compare invoice totals against the CSV.',
    },
  });
  assert.equal(routine.enabled, false);
  assert.throws(() => sched.update(routine.id, { enabled: true }), /successful test/);
  await sched.runNow(routine.id, 'test', 'Use fixture-invoice.pdf for this test.');
  assert.match(calls[0].prompt, /fixture-invoice\.pdf/);
  assert.match(calls[0].prompt, /Compare invoice totals against the CSV\./);
  assert.equal(routine.history![0].resultMessageId, 'tested-result');
  assert.equal(sched.update(routine.id, { enabled: true })?.enabled, true);
  sched._tick();
  assert.equal(calls.length, 1, 'enabling the routine does not repeat the test');
  advance(60 * 60_000);
  sched._tick();
  await settle();
  assert.equal(calls.length, 2, 'the pinned skill runs at the first scheduled time');
  sched.update(routine.id, { prompt: 'Add an invoice date column.' });
  assert.equal(routine.enabled, false);
  assert.throws(() => sched.update(routine.id, { enabled: true }), /successful test/);
});
