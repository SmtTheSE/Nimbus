import test from 'node:test';
import assert from 'node:assert/strict';
import { NOTHING_LIVE, applyLiveEvent, joinLiveRuns } from '../src/lib/liveRuns.ts';
import { lastExchange, wordsOf } from '../src/lib/exchange.ts';
import { buildContextPrompt } from '../shared/desktop-context.ts';

const trace = { startedAt: '2026-12-20T10:00:00.000Z', steps: [], checklist: [] } as never;
const msg = (role: string, content: string, at: number, extra = {}) => ({ id: `${role}${at}`, role, content, createdAt: new Date(at).toISOString(), ...extra });

test('a lead at work in the background is still at work, in every window', () => {
  let s = applyLiveEvent(NOTHING_LIVE, { type: 'run_start', threadId: 'a', trace });
  assert.deepEqual(Object.keys(s.runs), ['a']);
  s = applyLiveEvent(s, { type: 'lead_ack', threadId: 'a', trace });
  s = applyLiveEvent(s, { type: 'stream', threadId: 'a', text: 'On it.' });
  assert.deepEqual([Object.keys(s.runs), s.background.a.streamText], [[], 'On it.']);
  s = applyLiveEvent(s, { type: 'run_complete', threadId: 'a' });
  assert.deepEqual(s, NOTHING_LIVE);
});

test('a window opened in the middle of a job joins it, with the same start time', () => {
  const started = Date.parse('2026-12-20T10:00:00.000Z');
  const found = [
    { threadId: 'a', startedAt: started, trace, text: 'Half a rep', background: false },
    { threadId: 'b', startedAt: started, trace, text: '', background: true },
  ];
  const s = joinLiveRuns(NOTHING_LIVE, found);
  assert.equal(s.runs.a.streamText, 'Half a rep');
  assert.equal(s.background.b.startedAt, started);
  const seen = applyLiveEvent(NOTHING_LIVE, { type: 'run_start', threadId: 'a', trace });
  assert.equal(seen.runs.a.startedAt, started);
  assert.equal(joinLiveRuns(seen, found).runs.a, seen.runs.a, 'what it saw itself is newer');
});

test('the bar shows the last exchange of the chat itself, wherever it was written', () => {
  const now = Date.now();
  const thread = { messages: [msg('user', 'old', now - 9000), msg('assistant', 'old answer', now - 8000), msg('user', 'from the chat window', now - 5000), msg('assistant', 'new answer', now - 1000)] } as never;
  assert.deepEqual(lastExchange(thread, undefined, { now }), { asked: 'from the chat window', answer: 'new answer' });
  assert.deepEqual(lastExchange(thread, undefined, { now: now + 11 * 60_000 }), { asked: '', answer: '' });
  const run = { running: true, startedAt: now, trace: null, streamText: '', optimisticUserText: 'just sent', optimisticFiles: [] } as never;
  assert.deepEqual(lastExchange(thread, run, { now }), { asked: 'just sent', answer: '' }, 'never the old answer under a new question');
});

test('what was on the screen is not shown as your words', () => {
  const full = buildContextPrompt('what is this?', { app: 'Safari', windowTitle: 'News', url: 'https://example.com' } as never);
  assert.notEqual(full, 'what is this?');
  assert.equal(wordsOf(full), 'what is this?');
  assert.equal(wordsOf('[Attached files: /tmp/a.png]\nlook'), 'look');
});
