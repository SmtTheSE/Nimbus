import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Initiative, parseOffers, unreadFinding, scanPrompt, type InitiativeStore } from '../backend/initiative.ts';
import type { Project } from '../backend/store.ts';
import { unfinishedJob } from '../shared/unfinished.ts';

const NOW = new Date(2026, 11, 22, 9).getTime();
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const chat = (orchestration: unknown, o: { h?: number; content?: string; asked?: string; proactive?: boolean } = {}) => ({
  id: 't1',
  projectId: 'inbox',
  messages: [
    { role: 'user', content: o.asked ?? 'Sort my downloads by year', createdAt: ago((o.h ?? 20) + 1) },
    { role: 'assistant', content: o.content ?? 'Here is where I got to.', createdAt: ago(o.h ?? 20), proactive: o.proactive, orchestration },
  ],
});
const open = { checklist: [{ status: 'completed', content: 'Listing files' }, { status: 'pending', content: 'Moving 2025' }] };

test('a job that failed, was cut off or left parts open is found, with a safe way to go on', () => {
  const left = unfinishedJob([chat(open)], 'inbox', NOW)!;
  assert.equal(left.title, 'Pick up "Sort my downloads by year" again?');
  assert.match(left.why, /Still open: Moving 2025\./);
  assert.match(left.action, /do not repeat it, above all anything that was sent, booked or paid/);
  assert.match(unfinishedJob([chat({ antigravity: { failed: true } })], 'inbox', NOW)!.why, /went wrong/);
  assert.match(unfinishedJob([chat(null, { content: 'Nimbus closed before it finished this: "Sort"', proactive: true })], 'inbox', NOW)!.why, /Nimbus closed/);
});

test('finished, stopped, waiting, fresh, old and other bots\' work is left alone', () => {
  assert.equal(unfinishedJob([chat({ checklist: [{ status: 'completed', content: 'x' }] })], 'inbox', NOW), null);
  assert.equal(unfinishedJob([chat({ ...open, cancelled: true })], 'inbox', NOW), null);
  for (const k of ['pending', 'approval', 'question', 'signIn', 'cancelled']) assert.equal(unfinishedJob([chat({ ...open, antigravity: { [k]: true } })], 'inbox', NOW), null, k);
  assert.equal(unfinishedJob([chat(open, { h: 1 })], 'inbox', NOW), null);
  assert.equal(unfinishedJob([chat(open, { h: 24 * 8 })], 'inbox', NOW), null);
  assert.equal(unfinishedJob([chat(open)], 'files', NOW), null);
  assert.equal(unfinishedJob([chat(open, { asked: '/fanout x' })], 'inbox', NOW), null);
});

function setup(reply: () => string, googleApps: string[] = []) {
  const state = { projects: [{ id: 'inbox', name: 'Inbox' } as Project], lastUserActivityAt: undefined, settings: {}, offers: [], threads: [chat(open)] } as unknown as ReturnType<InitiativeStore['getState']>;
  const ini = new Initiative({ store: { getState: () => state, scheduleSave() {}, createThread: () => ({ id: 'n' }) }, ask: async () => ({ text: reply(), tokens: 1 }), startRun: async () => {}, now: () => NOW, log: () => {}, googleApps: () => googleApps });
  return { ini, state };
}

test('the daily check offers it once, even when the model cannot be reached', async () => {
  const { ini } = setup(() => { throw new Error('offline'); });
  assert.deepEqual((await ini.scan()).map((r) => [r.status, r.added]), [['failed', 1]]);
  assert.equal((await ini.scan())[0].added, 0, 'not twice');
  const [offer] = ini.offers('open');
  assert.match(offer.key, /^unfinished:/);
  assert.ok(!('threadId' in offer) || offer.threadId !== 't1');
});

test('an app that could not be opened is said, but only one the user set up', async () => {
  const text = '{"offers":[],"unread":["Gmail","<b>x</b>"]}';
  const parsed = parseOffers(text);
  assert.deepEqual(parsed.ok && parsed.unread, ['Gmail']);
  assert.match(scanPrompt(3), /Never let a failed check look like nothing new/);
  assert.match(unreadFinding(['Gmail'], NOW)[0].key, /^unread:gmail:2026-12$/);
  const on = setup(() => text, ['Gmail']);
  assert.equal((await on.ini.scan())[0].reason, 'Could not read Gmail.');
  assert.ok(on.ini.offers('open').some((o) => o.title === 'Help you reconnect Gmail?'));
  const off = setup(() => text);
  await off.ini.scan();
  assert.ok(!off.ini.offers('open').some((o) => o.key.startsWith('unread:')));
});
