import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Initiative, OFFER_OPEN_DAYS, admitOffers, expireOffers, leftAlone, DEFAULT_INITIATIVE } from '../backend/initiative.ts';
import type { InitiativeStore, Offer } from '../backend/initiative.ts';
import { distillMessagesDeterministic } from '../backend/context-compactor.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { asksAfterJob, asksForProgress, isNudge, recentChat } from '../shared/chat-context.ts';
import { backgroundJob, botStatus, STALE_PENDING_MS } from '../src/lib/botStatus.ts';
import { openIdeas, waitingItems } from '../src/lib/forYou.ts';
import { sinceWords } from '../shared/since-words.ts';
import type { Message, Project } from '../backend/store.ts';
import type { Thread, ThreadMessage } from '../src/types.ts';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 23, 12).getTime();
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
const offer = (id: string, days: number, extra: Partial<Offer> = {}): Offer => ({ id, projectId: 'inbox', key: `k:${id}`, title: `Do ${id}?`, action: 'x', why: 'y', createdAt: ago(days), status: 'open', decidedAt: null, ...extra }) as Offer;

test('an offer nobody answered closes after a week, and its finding may come back later', () => {
  const offers = [offer('old', OFFER_OPEN_DAYS + 1), offer('new', 1), offer('yes', 20, { status: 'accepted', decidedAt: ago(19) })];
  assert.equal(expireOffers(offers, NOW), true);
  assert.deepEqual(offers.map((o) => o.status), ['expired', 'open', 'accepted']);
  assert.equal(expireOffers(offers, NOW), false, 'nothing left to close');
  const again = [{ key: 'k:old', title: 'Do old?', action: 'x', why: 'y' }];
  assert.equal(admitOffers(again, offers, 'inbox', DEFAULT_INITIATIVE, NOW).length, 0, 'not the same day');
  assert.equal(admitOffers(again, offers, 'inbox', DEFAULT_INITIATIVE, NOW + 31 * DAY).length, 1);
});

test('a bot counts as left alone only after six unanswered offers with time to answer', () => {
  const six = Array.from({ length: 6 }, (_, i) => offer(`o${i}`, 10 - i));
  assert.equal(leftAlone(six, 'inbox', NOW), true);
  assert.equal(leftAlone(six.slice(1), 'inbox', NOW), false);
  assert.equal(leftAlone([...six.slice(1), offer('fresh', 0.5)], 'inbox', NOW), false, 'the fresh one had no time yet');
  assert.equal(leftAlone([...six, offer('no', 3, { status: 'dismissed', decidedAt: ago(3) })], 'inbox', NOW), false, 'a "not now" is an answer');
  assert.equal(leftAlone(six, 'files', NOW), false);
});

test('a bot whose offers go unanswered looks weekly; the others and the lead stay daily', async () => {
  let clock = NOW;
  const ignored = (projectId: string) => Array.from({ length: 6 }, (_, i) => offer(`${projectId}${i}`, 9 - i, { projectId, key: `k:${projectId}${i}` }));
  const state: ReturnType<InitiativeStore['getState']> = { projects: ['lead', 'quiet', 'fresh'].map((id) => ({ id, name: id }) as Project), lastUserActivityAt: undefined, settings: {}, offers: [...ignored('lead'), ...ignored('quiet')] };
  const asked: string[] = [];
  const ini = new Initiative({
    store: { getState: () => state, scheduleSave() {}, createThread: () => ({ id: 't' }) },
    ask: async (i) => { asked.push(i.projectId); return { text: '{"offers":[]}', tokens: 1 }; },
    startRun: async () => {}, watcher: () => 'lead', now: () => clock, log: () => {},
  });
  await ini.scan();
  assert.deepEqual(asked.splice(0), ['lead', 'quiet', 'fresh'], 'the first time everyone looks');
  clock += DAY;
  await ini.scan();
  assert.deepEqual(asked.splice(0), ['lead', 'fresh']);
  clock += 6 * DAY;
  await ini.scan();
  assert.deepEqual(asked, ['lead', 'quiet', 'fresh'], 'a week later it looks again');
});

test('"go on" is never what a chat was about', () => {
  for (const p of ['go on', 'ok do it again', 'yes', 'Allow once', 'progress?', 'ok']) assert.ok(isNudge(p), p);
  for (const p of ['summarize my inbox', 'go on a trip to Da Nang', 'fix the login page']) assert.ok(!isNudge(p), p);
  const m = (role: 'user' | 'assistant', content: string) => ({ id: content, role, content, createdAt: ago(0) }) as Message;
  const d = distillMessagesDeterministic([m('user', 'go on'), m('assistant', 'On it.'), m('user', 'Plan the Da Nang trip'), m('assistant', 'Here is the plan.'), m('user', 'again')]);
  assert.match(d.topic, /Da Nang/);
  assert.match(d.summary, /Goal: Plan the Da Nang trip/);
});

test('right after a summary the bot still sees the last words themselves', () => {
  const chat = recentChat([
    { role: 'user', content: 'Which laptop?' }, { role: 'assistant', content: 'The 14 inch one.' },
    { role: 'system', content: 'Compacted', kind: 'compaction', topicMeta: { summary: 'Laptop choice' } },
    { role: 'user', content: 'order that one' },
  ]);
  assert.match(chat, /Laptop choice[\s\S]*The 14 inch one[\s\S]*order that one/);
});

test('impatient words during a job ask where it stands', () => {
  for (const p of ['taking so long', "it's taking too long", 'you stopped working?', 'what are you doing so long', 'why is it taking so long?', 'progress?']) assert.ok(asksForProgress(p), p);
  for (const p of ['go on', 'have you finished downloading', 'continue']) assert.ok(asksAfterJob(p), p);
  assert.ok(asksAfterJob('done?'));
  for (const p of ['done', 'Finished.', 'what are you doing tomorrow', 'you stopped the server, start it', 'have you finished the report for Maya and sent it to Jo']) assert.ok(!asksAfterJob(p), p);
});

const msg = (id: string, role: 'user' | 'assistant', ag?: Record<string, unknown>, at = Date.now()): ThreadMessage => ({ id, role, content: id, createdAt: new Date(at).toISOString(), ...(ag ? { orchestration: { antigravity: { conversationId: 'c', ...ag } } } : {}) }) as unknown as ThreadMessage;
const thread = (id: string, messages: ThreadMessage[]): Thread => ({ id, projectId: `p-${id}`, title: id, createdAt: '', updatedAt: '', messages });

test('a long job stays "working" after a status answer, and ends when the result lands', () => {
  const t = thread('a', [msg('build it', 'user'), msg('on it', 'assistant', { pending: true }), msg('progress?', 'user'), msg('Still on it.', 'assistant')]);
  assert.equal(backgroundJob(t)?.id, 'on it');
  assert.equal(botStatus('p-a', [t], new Set()).status, 'working');
  t.messages.push(msg('Done.', 'assistant', { pending: false }));
  assert.equal(backgroundJob(t), undefined);
  assert.equal(backgroundJob(thread('b', [msg('x', 'assistant', { pending: true }, Date.now() - STALE_PENDING_MS - 1)])), undefined);
});

test('For you lists approvals first and leaves out what is answered, busy or closed', () => {
  const threads = [
    thread('q', [msg('Which one?', 'user'), msg('q1', 'assistant', { question: true })]),
    thread('ok', [msg('Send it', 'user'), msg('a1', 'assistant', { approval: {} })]),
    thread('done', [msg('a2', 'assistant', { approval: {} }), msg('Allow once', 'user')]),
    thread('busy', [msg('a3', 'assistant', { question: true })]),
  ];
  assert.deepEqual(waitingItems(threads, new Set(['busy'])).map((w) => [w.threadId, w.need, w.about]), [['ok', 'Needs your approval', 'Send it'], ['q', 'Needs your reply', 'Which one?']]);
  const ideas = openIdeas([offer('a', 3), offer('b', 1), offer('c', 1, { status: 'expired' }), offer('d', 1, { projectId: 'gone' })], new Set(['inbox']));
  assert.deepEqual(ideas.map((o) => o.id), ['b', 'a']);
});

test('time spent reads plainly', () => {
  assert.deepEqual([5_000, 4 * 60_000, 60 * 60_000, 65 * 60_000].map(sinceWords), ['1 min', '4 min', '1 h', '1 h 5 min']);
});

test('progress of a long job is written into its own message, not into a new one', () => {
  const messages = [{ id: 'p', role: 'assistant', content: 'On it.', orchestration: { antigravity: { conversationId: 'c', pending: true } } }, { id: 's', role: 'assistant', content: 'Still on it.' }];
  let told = 0;
  const runner = Object.assign(Object.create(NimbusOrchestrator.prototype), {
    store: { getState: () => ({ threads: [{ id: 't', messages }] }), scheduleSave: () => {} },
    emit: () => { told++; return true; },
  }) as NimbusOrchestrator;
  const event = { threadKey: 't', conversationId: 'c', now: 'Read reviews', checklist: [{ id: 'b', content: 'Read reviews', status: 'in_progress' as const }] };
  runner._onWorkProgress(event);
  assert.equal(messages.length, 2);
  assert.equal((messages[0].orchestration!.antigravity as { now?: string }).now, 'Read reviews');
  messages[0].orchestration!.antigravity.pending = false;
  runner._onWorkProgress({ ...event, now: 'Too late' });
  assert.equal(told, 1, 'a finished job is left alone');
});

test('a limit saved by an older version moves to the new one; a chosen one stays', async () => {
  const { NimbusStore } = await import('../backend/store.ts');
  for (const [saved, now] of [[90_000, 250_000], [120_000, 120_000]]) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-limit-'));
    try {
      await fs.writeFile(path.join(dir, 'nimbus-state.json'), JSON.stringify({ settings: { antigravityMaxContextTokens: saved } }));
      const store = new NimbusStore(dir);
      await store.load();
      assert.equal(store.getState().settings.antigravityMaxContextTokens, now);
      await store.saveNow();
    } finally {
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  }
});
