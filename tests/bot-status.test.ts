import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botStatus, threadStatus, moodFor } from '../src/lib/botStatus.ts';
import type { Thread, ThreadMessage } from '../src/types.ts';

const at = new Date().toISOString();
const user = (content: string): ThreadMessage => ({ id: `u-${content}`, role: 'user', content, createdAt: at });
const reply = (content: string, antigravity: Record<string, unknown> = {}): ThreadMessage => ({
  id: `a-${content}`,
  role: 'assistant',
  content,
  createdAt: at,
  orchestration: { antigravity: { conversationId: 'c', tokens: { input: 0, output: 0 }, ...antigravity } } as unknown as ThreadMessage['orchestration'],
});
const thread = (id: string, projectId: string, messages: ThreadMessage[]): Thread => ({ id, projectId, title: id, createdAt: at, updatedAt: at, messages });
const approval = { id: 'x', action: 'command', target: 'gmail mutate send', requestedAt: at, expiresAt: at };

test('five bots, each with its own threads, each shows its own status', () => {
  const threads = [
    thread('inbox-1', 'inbox', [user('reply to bob'), reply('Needs your OK', { approval })]),
    thread('inbox-2', 'inbox', [user('summarize'), reply('Done.')]),
    thread('docs-1', 'docs', [user('write the brief')]),
    thread('files-1', 'files', [user('tidy downloads'), reply('Started; I will report back.', { pending: true })]),
    thread('desk-1', 'desktop', [user('which flight?'), reply('Which one?', { question: true })]),
    thread('research-1', 'research', [user('compare'), reply('Here is the comparison.')]),
  ];
  const running = new Set(['docs-1']);
  const s = (id: string) => botStatus(id, threads, running);
  assert.deepEqual(s('inbox'), { status: 'waiting', label: 'Needs your approval', threadId: 'inbox-1', waiting: 1 });
  assert.equal(s('docs').status, 'working', 'a turn is running');
  assert.equal(s('files').status, 'working', 'background work still going');
  assert.equal(s('desktop').status, 'waiting', 'a question counts as waiting');
  assert.deepEqual(s('research'), { status: 'idle', label: 'Idle', threadId: null, waiting: 0 });
  assert.equal(s('nobody').status, 'idle');
});

test('an approval stops counting once the user has answered it', () => {
  const t = thread('t', 'p', [reply('Needs your OK', { approval }), user('yes')]);
  assert.equal(threadStatus(t, false), 'idle');
  assert.equal(threadStatus(t, true), 'working', 'the answer is being acted on');
});

test('sign-in stays visible after a handoff receipt and clears after the user responds', () => {
  const signIn = reply('Sign in to continue', { signIn: { site: 'Example' } });
  const receipt: ThreadMessage = {
    ...reply('Another bot replied'),
    handoff: { id: 'h', event: 'reply', from: 'A', to: 'B', otherThreadId: 'b' },
  };
  const t = thread('worker', 'p', [signIn, receipt]);
  assert.equal(botStatus('p', [t], new Set()).label, 'Needs you to sign in');
  t.messages.push(user('I signed in'));
  assert.equal(threadStatus(t, false), 'idle');
});

test('waiting beats working, and several waiting threads are counted', () => {
  const threads = [
    thread('a', 'p', [reply('ok?', { approval })]),
    thread('b', 'p', [reply('which?', { question: true })]),
    thread('c', 'p', [user('go')]),
  ];
  const s = botStatus('p', threads, new Set(['c']));
  assert.equal(s.status, 'waiting');
  assert.equal(s.label, 'Waiting for you (2)');
  assert.equal(moodFor(s.status), 'approval');
  assert.equal(moodFor('working'), 'thinking');
});

test('background work that never came back stops showing as working after hours', () => {
  const old = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
  const stale = thread('t-old', 'files', [user('tidy downloads'), { ...reply('Started; I will report back.', { pending: true }), createdAt: old }]);
  assert.equal(threadStatus(stale, false), 'idle');
  assert.equal(threadStatus(stale, true), 'working', 'a turn running now still shows');
  const recent = thread('t-new', 'files', [user('tidy downloads'), reply('Started; I will report back.', { pending: true })]);
  assert.equal(threadStatus(recent, false), 'working');
});
