// What Studio says about a group: who is at it, how far it is, and which groups come first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupThreads, sameSpeaker, teamLine, teamNow } from '../src/lib/teamView.ts';
import type { TeamChat } from '../shared/team-chat.ts';
import type { Thread, ThreadMessage } from '../src/types.ts';

const team = (over: object): TeamChat => ({ id: 't', leadId: 'lead', status: 'active', jobs: [], pieces: [{ id: 'p1', title: 'Budget', status: 'done' }, { id: 'p2', title: 'Emails', status: 'working' }], ...over }) as unknown as TeamChat;

test('the live line names the bots at work, and nobody once the job is over', () => {
  const jobs = [{ kind: 'work', botId: 'a', pieceId: 'p2' }, { kind: 'review', botId: 'b', pieceId: 'p1' }, { kind: 'work', botId: 'c', waitingOn: 'approval' }];
  assert.deepEqual(teamNow(team({ jobs })), [{ botId: 'a', text: 'is working on Emails' }, { botId: 'b', text: 'is checking Budget' }]);
  assert.deepEqual(teamNow(team({ jobs, status: 'stopped' })), []);
  assert.equal(teamNow(team({ status: 'wrapping' }))[0].botId, 'lead');
});

test('one line about a group: progress, waiting, and how it ended', () => {
  assert.equal(teamLine(team({})), '1 of 2 done');
  assert.equal(teamLine(team({ question: { text: '?', messageId: 'm' } })), 'Waiting for you');
  assert.equal(teamLine(team({ status: 'failed' })), 'Not finished');
});

test('the list shows groups only, the ones at work first', () => {
  const thread = (id: string, updatedAt: string, role?: string) => ({ id, updatedAt, ...(role ? { team: { id, role } } : {}) }) as unknown as Thread;
  const threads = [thread('old', '1', 'group'), thread('chat', '9'), thread('work', '9', 'work'), thread('new', '5', 'group'), thread('live', '0', 'group')];
  assert.deepEqual(groupThreads(threads, [team({ id: 'live' })]).map((g) => g.thread.id), ['live', 'new', 'old']);
});

test('a bot that goes on talking is named once', () => {
  const m = (by: string, min: number) => ({ by, createdAt: new Date(min * 60_000).toISOString() }) as ThreadMessage;
  assert.equal(sameSpeaker(m('a', 0), m('a', 1)), true);
  assert.equal(sameSpeaker(m('b', 0), m('a', 1)), false);
  assert.equal(sameSpeaker(m('a', 0), m('a', 20)), false);
});
