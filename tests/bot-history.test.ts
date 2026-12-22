import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botJobs, byDay, firstLine, libraryGroupOf, matches } from '../src/lib/botHistory.ts';
import { madeFiles } from '../src/lib/madeFiles.ts';

const NOW = new Date(2026, 11, 22, 15).getTime();
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).toISOString();
const ask = (id: string, createdAt: string, content: string, more = {}) => ({ id, role: 'user', content, createdAt, ...more });
const reply = (id: string, createdAt: string, content: string, antigravity = {}, more = {}) => ({ id, role: 'assistant', content, createdAt, orchestration: { steps: [], qc: { status: 'verified' }, antigravity }, ...more });
const chat = (id: string, messages: unknown[], projectId = 'bot') => ({ id, projectId, title: id, messages }) as any;

test('history lists one bot’s requests, newest first, with the answer and the files made', () => {
  const jobs = botJobs([
    chat('a', [
      ask('1', at(20), '[Attached files: /tmp/in.csv]\nSort this list'),
      reply('2', at(20), '## **Sorted** the list\nMore', {}, { attachments: [{ name: 'out.csv', path: '/tmp/out.csv' }] }),
      ask('3', at(20), 'and quickly', { aside: true }),
    ]),
    chat('b', [ask('4', at(22), 'Book a table'), reply('5', at(22), 'Booked.')]),
    chat('c', [ask('6', at(22), 'Not mine')], 'other'),
  ], 'bot', NOW);
  assert.deepEqual(jobs.map((j) => [j.messageId, j.threadId, j.title, j.result, j.outcome]), [
    ['4', 'b', 'Book a table', 'Booked.', 'done'],
    ['1', 'a', 'Sort this list', 'Sorted the list', 'done'],
  ]);
  assert.deepEqual(jobs[1].files, ['/tmp/out.csv']);
});

test('history says how each request ended; only the last one of a chat can be waiting', () => {
  const outcome = (...messages: unknown[]) => botJobs([chat('t', messages)], 'bot', NOW).map((j) => j.outcome);
  const q = ask('1', at(22, 14), 'Do it');
  assert.deepEqual(outcome(q), ['unanswered']);
  assert.deepEqual(outcome(q, reply('2', at(22, 14), '', { cancelled: true })), ['stopped']);
  assert.deepEqual(outcome(q, reply('2', at(22, 14), '', { failed: true })), ['failed']);
  assert.deepEqual(outcome(q, reply('2', at(22, 14), 'On it', { pending: true })), ['working']);
  assert.deepEqual(outcome(q, reply('2', at(20), 'On it', { pending: true })), ['unanswered']);
  const question = reply('2', at(22, 14), 'Which one?', { question: true });
  assert.deepEqual(outcome(q, question), ['waiting']);
  assert.deepEqual(outcome(q, question, ask('3', at(22, 15), 'The first'), reply('4', at(22, 15), 'Done')), ['done', 'done']);
});

test('work that lands later is the result, not the first "on it" or an offer after it', () => {
  const [job] = botJobs([chat('t', [
    ask('1', at(20), 'Goal: Write the report'),
    reply('2', at(20), 'Still working on it.', { pending: true }),
    reply('3', at(21), 'The report is ready.', {}, { proactive: true }),
    { ...reply('4', at(21), 'Want me to send it?', {}, { proactive: true }), orchestration: { offers: [{ id: 'o' }] } },
  ])], 'bot', NOW);
  assert.deepEqual([job.title, job.result, job.outcome], ['Write the report', 'The report is ready.', 'done']);
});

test('a routine that ran again the same day is one row, unless a run made a file', () => {
  const run = (id: string, day: number, hour: number, more = {}) => [
    ask(id, at(day, hour), 'Check the mail'),
    { ...reply(`${id}r`, at(day, hour), 'Nothing new', {}, more), orchestration: { steps: [], routineRunId: id } },
  ];
  const jobs = botJobs([chat('t', [
    ...run('1', 21, 9), ...run('2', 22, 8, { attachments: [{ path: '/tmp/a.txt' }] }), ...run('3', 22, 9), ...run('4', 22, 10),
  ])], 'bot', NOW);
  assert.deepEqual(jobs.map((j) => [j.messageId, j.runs]), [['4', 2], ['2', 1], ['1', 1]]);
});

test('days are named, and older years say so', () => {
  const jobs = [at(22), at(22, 8), at(21), at(3), new Date(2025, 4, 1).toISOString()].map((when) => ({ at: when }) as any);
  const days = byDay(jobs, NOW);
  assert.deepEqual(days.map((d) => d.jobs.length), [2, 1, 1, 1]);
  assert.deepEqual(days.slice(0, 2).map((d) => d.label), ['Today', 'Yesterday']);
  assert.ok(!days[2].label.includes('2026'));
  assert.ok(days[3].label.includes('2025'));
});

test('library groups, search and first lines', () => {
  assert.deepEqual(['a.PNG', 'a.pdf', 'a.md', 'a.py', 'a.zip'].map(libraryGroupOf), ['pictures', 'documents', 'documents', 'other', 'other']);
  assert.ok(matches('', 'anything'));
  assert.ok(matches('tokyo PLAN', 'Plan my trip', 'to Tokyo'));
  assert.ok(!matches('tokyo hotel', 'Plan my trip to Tokyo'));
  assert.equal(firstLine('\n---\n- See [the page](https://example.com)'), 'See the page');
});

test('a made file leads back to the reply that made it last', () => {
  const file = (id: string, day: number) => reply(id, at(day), '', {}, { attachments: [{ path: '/tmp/out.csv' }] });
  const [made] = madeFiles({ threads: [chat('a', [file('new', 22)]), chat('b', [file('old', 20)])] });
  assert.deepEqual([made.threadId, made.messageId], ['a', 'new']);
});
