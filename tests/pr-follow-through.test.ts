import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { NimbusStore } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { PrFollowThrough, assessPrReadiness, readPrChecks } from '../backend/pr-follow-through.ts';

const url = 'https://github.com/org/repo/pull/10';
const head = 'a'.repeat(40);
const next = 'b'.repeat(40);
const snapshot = (statusCheckRollup: unknown[], headRefOid = head) => ({ state: 'OPEN', headRefOid, statusCheckRollup });
const success = { status: 'COMPLETED', conclusion: 'SUCCESS' };
const failure = { status: 'COMPLETED', conclusion: 'FAILURE' };
const minute = 60_000;

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'nimbus-pr-watch-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new NimbusStore(dir);
  await store.load();
  const thread = store.getState().threads[0];
  return { dir, store, thread };
}

test('CI classification fails closed on missing, unknown, and unfinished checks', () => {
  assert.deepEqual(readPrChecks(snapshot([])), { status: 'pending', head });
  assert.deepEqual(readPrChecks(snapshot([success, { status: 'IN_PROGRESS' }])), { status: 'pending', head });
  assert.deepEqual(readPrChecks(snapshot([success, { state: 'UNKNOWN' }])), { status: 'pending', head });
  assert.deepEqual(readPrChecks(snapshot([success, { state: 'PENDING' }, failure])), { status: 'failed', head, failingChecks: { count: 1, names: [] } });
  assert.deepEqual(readPrChecks(snapshot([success, { state: 'SUCCESS' }])), { status: 'green', head });
  assert.deepEqual(readPrChecks({ state: 'MERGED' }), { status: 'merged' });
  assert.throws(() => readPrChecks(snapshot([success], '')));
  assert.throws(() => readPrChecks({ state: 'OPEN', headRefOid: head, statusCheckRollup: null }));
});

test('real chat entry point accepts the watch without calling Antigravity or a tool', async (t) => {
  const { store, thread } = await fixture(t);
  const orch = new NimbusOrchestrator(store, new EventEmitter() as never);
  t.after(() => store.saveNow());
  const runTurn = t.mock.method(orch.agBot, 'runTurn', async () => { throw new Error('Antigravity should not run'); });
  const result = await orch.runPrompt({ prompt: `Tell me when ${url} is green.`, threadId: thread.id });
  assert.equal(result.ok, true);
  assert.match(result.assistantMsg?.content || '', /watch.*seven days/);
  assert.equal(store.getState().prWatches?.length, 1);
  assert.equal(runTurn.mock.callCount(), 0);
});

test('after a failed check, a new host resumes and delivers the green receipt once', async (t) => {
  const { dir, store, thread } = await fixture(t);
  const notes: string[] = [];
  let clock = 1000;
  let checks = 0;
  const first = new PrFollowThrough(store, (_, msg) => notes.push(msg.content), {
    now: () => clock, check: async () => { checks++; return snapshot([failure]); },
  });
  await first.fromChat(`/watch-pr ${url}`, thread.id);
  assert.match(await first.fromChat(`/watch-pr ${url}`, thread.id) ?? '', /already/);
  await Promise.all([first.tick(), first.tick()]);
  assert.equal(checks, 1);
  assert.match(notes[0], /CI failed.*aaaaaaaaaaaa/);
  assert.equal(store.getState().prWatches?.length, 1);
  await first.stop();

  const reopened = new NimbusStore(dir);
  await reopened.load();
  const second = new PrFollowThrough(reopened, (_, msg) => notes.push(msg.content), {
    now: () => clock, check: async () => ++checks < 3 ? snapshot([failure]) : snapshot([success], next),
  });
  clock += 2 * minute;
  await second.tick();
  assert.equal(notes.length, 1, 'same failed revision must not notify again after restart');
  clock += 2 * minute;
  await second.tick();
  assert.match(notes[1], /checks.*bbbbbbbbbbbb/);
  await second.stop();

  const finalStore = new NimbusStore(dir);
  await finalStore.load();
  assert.deepEqual(finalStore.getState().prWatches, []);
  const receipts = finalStore.getState().threads.find((x) => x.id === thread.id)!.messages.filter((m) => m.proactive && m.content.includes(url));
  assert.deepEqual(receipts.map((m) => m.content), notes);
  assert.equal(receipts[0].prWatch?.finished, false);
  assert.equal(receipts[1].prWatch?.finished, true);
  assert.equal(receipts[1].prWatch?.url, url);
  const third = new PrFollowThrough(finalStore, () => assert.fail('duplicate receipt'), {
    now: () => clock + 10 * minute, check: async () => assert.fail('completed watch must not poll'),
  });
  await third.tick();
});

test('a watch cancelled while a poll is in flight cannot notify', async (t) => {
  const { store, thread } = await fixture(t);
  let finish!: (raw: unknown) => void;
  const follow = new PrFollowThrough(store, () => assert.fail('cancelled watch posted'), {
    check: () => new Promise((resolve) => { finish = resolve; }),
  });
  await follow.fromChat(`/watch-pr ${url}`, thread.id);
  const inFlight = follow.tick();
  const other = store.getState().threads.find((candidate) => candidate.id !== thread.id)!;
  assert.match(await follow.fromChat(`/unwatch-pr ${url}`, other.id) ?? '', /not watching/);
  assert.match(await follow.fromChat(`/watch-pr https://evil.example/org/repo/pull/10`, thread.id) ?? '', /Use/);
  await follow.fromChat(`/unwatch-pr ${url}`, thread.id);
  finish(snapshot([success]));
  await inFlight;
  assert.deepEqual(store.getState().prWatches, []);
});

test('read errors back off, surface access help, and eventually expire without claiming success', async (t) => {
  const { store, thread } = await fixture(t);
  const notes: string[] = [];
  let clock = 1000;
  let checks = 0;
  const watch = new PrFollowThrough(store, (_, m) => notes.push(m.content), {
    now: () => clock, check: async () => { checks++; throw new Error('not signed in'); },
  });
  await watch.fromChat(`/watch-pr ${url}`, thread.id);
  await watch.tick();
  await watch.tick();
  assert.equal(checks, 1);
  clock += 2 * minute;
  await watch.tick();
  clock += 4 * minute;
  await watch.tick();
  assert.match(notes[0], /GitHub CLI is installed, signed in/);
  clock += 7 * 24 * 60 * minute;
  await watch.tick();
  assert.match(notes[1], /expired without a verified green result/);
  assert.equal(checks, 3);
  assert.deepEqual(store.getState().prWatches, []);
});

test('CI brief is scoped, survives restart and never copies logs, links or commands from check payloads', async (t) => {
  const { store, thread, dir } = await fixture(t);
  let now = 10_000;
  const watch = new PrFollowThrough(store, () => {}, { now: () => now, check: async () => snapshot([
    { ...failure, name: 'build (linux)\n`[x](https://untrusted.invalid) @someone`', detailsUrl: 'https://secret.invalid' },
    { state: 'ERROR', context: 'lint', description: 'DO NOT COPY THIS REMOTE DESCRIPTION' },
  ]) });
  await watch.fromChat(`/watch-pr ${url}`, thread.id);
  assert.match(await watch.fromChat(`/pr-brief ${url}`, thread.id) ?? '', /No verified check result yet/);
  await watch.tick();
  await watch.stop();
  const nextStore = new NimbusStore(dir);
  await nextStore.load();
  now += 11 * minute;
  const reopened = new PrFollowThrough(nextStore, () => {}, { now: () => now, check: async () => assert.fail('brief must not poll') });
  const brief = await reopened.fromChat(`/pr-brief ${url}`, thread.id) ?? '';
  assert.match(brief, /Observed commit: `a{40}`/);
  assert.match(brief, /Failing checks reported: 2/);
  assert.match(brief, /- `lint`/);
  assert.match(brief, /older snapshot/);
  assert.doesNotMatch(brief, /https:\/\/untrusted|secret\.invalid|DO NOT COPY|@someone/);
  assert.match(await reopened.fromChat(`/pr-brief ${url}`, 'elsewhere') ?? '', /no active watch/);
});


const readinessSnapshot = (override: Record<string, unknown> = {}) => ({
  ...snapshot([success]), isDraft: false, reviewDecision: 'APPROVED', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', ...override,
});

test('readiness needs explicit approval, a clean non-draft PR and successful CI', () => {
  assert.equal(assessPrReadiness(readinessSnapshot()), 'ready');
  assert.equal(assessPrReadiness({ state: 'MERGED' }), null);
  const negative = [
    [{ isDraft: true }, 'draft'],
    [{ isDraft: undefined }, 'draft_unknown'],
    [{ reviewDecision: null }, 'approval'],
    [{ reviewDecision: 'REVIEW_REQUIRED' }, 'approval'],
    [{ reviewDecision: 'CHANGES_REQUESTED' }, 'changes_requested'],
    [{ mergeable: 'CONFLICTING' }, 'conflict'],
    [{ mergeStateStatus: 'DIRTY' }, 'conflict'],
    [{ mergeStateStatus: 'BEHIND' }, 'merge_state'],
    [{ mergeStateStatus: 'BLOCKED' }, 'merge_state'],
    [{ mergeable: 'UNKNOWN' }, 'merge_state'],
    [{ statusCheckRollup: [success, failure] }, 'ci'],
    [{ statusCheckRollup: [success, { status: 'IN_PROGRESS' }] }, 'ci'],
    [{ statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SKIPPED' }] }, 'no_successful_check'],
    [{ statusCheckRollup: [] }, 'ci'],
  ] as const;
  for (const [patch, blocker] of negative) assert.equal(assessPrReadiness(readinessSnapshot(patch)), blocker, JSON.stringify(patch));
});

test('readiness watch uses the real chat entry, stays quiet on green CI alone, and resumes after restart', async (t) => {
  const { dir, store, thread } = await fixture(t);
  const orch = new NimbusOrchestrator(store, new EventEmitter() as never);
  const runTurn = t.mock.method(orch.agBot, 'runTurn', async () => assert.fail('No Antigravity turn allowed'));
  const result = await orch.runPrompt({ prompt: `Tell me when ${url} is ready for me to merge.`, threadId: thread.id });
  assert.equal(result.ok, true);
  assert.match(result.assistantMsg?.content || '', /passing checks, approval and a clean, non-draft PR/);
  assert.equal(store.getState().prWatches?.[0].mode, 'readiness');
  assert.equal(runTurn.mock.callCount(), 0);
  await store.saveNow();

  let now = Date.now();
  const notices: string[] = [];
  const first = new PrFollowThrough(store, (_, msg) => notices.push(msg.content), {
    now: () => now,
    check: async (watchedUrl, _signal, mode) => {
      assert.equal(watchedUrl, url);
      assert.equal(mode, 'readiness');
      return readinessSnapshot({ reviewDecision: 'REVIEW_REQUIRED' });
    },
  });
  assert.match(await first.fromChat(`/watch-pr ${url}`, thread.id) || '', /already watching.*merge readiness/);
  assert.match(await first.fromChat(`/watch-pr-ready ${url}`, thread.id) || '', /already watching/);
  await first.tick();
  assert.match(await first.fromChat('/pr-watches', thread.id) || '', /waiting for GitHub to report approval/);
  assert.equal(notices.length, 0, 'green CI without approval does not close the watch');
  await first.stop();

  const reloaded = new NimbusStore(dir);
  await reloaded.load();
  assert.equal(reloaded.getState().prWatches?.[0].lastCheck?.readiness, 'approval');
  let readCount = 0;
  const second = new PrFollowThrough(reloaded, (_, msg) => notices.push(msg.content), {
    now: () => now,
    check: async () => ++readCount === 1
      ? readinessSnapshot({ headRefOid: next, mergeStateStatus: 'BLOCKED' })
      : readinessSnapshot({ headRefOid: next }),
  });
  now += 2 * minute;
  await second.tick();
  assert.equal(notices.length, 0, 'approval on a blocked new head does not close the watch');
  now += 2 * minute;
  await second.tick();
  await second.tick();
  await second.stop();
  assert.equal(readCount, 2);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /ready to merge at commit `bbbbbbbbbbbb`/);
  assert.match(notices[0], /I didn’t merge it/);
  const final = new NimbusStore(dir);
  await final.load();
  assert.deepEqual(final.getState().prWatches, []);
  assert.equal(final.getState().threads.find((x) => x.id === thread.id)?.messages.filter((m) => m.proactive && m.content.includes('ready to merge')).length, 1);
});

test('readiness watch expires without claiming ready when review never arrives', async (t) => {
  const { store, thread } = await fixture(t);
  let now = 1000;
  const notices: string[] = [];
  const watch = new PrFollowThrough(store, (_, msg) => notices.push(msg.content), {
    now: () => now, check: async () => readinessSnapshot({ reviewDecision: null }),
  });
  assert.match(await watch.fromChat(`/watch-pr-ready ${url}`, thread.id) || '', /up to seven days/);
  await watch.tick();
  now += 7 * 24 * 60 * minute;
  await watch.tick();
  assert.equal(notices.length, 1);
  assert.match(notices[0], /expired without GitHub reporting.*waiting for GitHub to report approval/);
  assert.deepEqual(store.getState().prWatches, []);
});
