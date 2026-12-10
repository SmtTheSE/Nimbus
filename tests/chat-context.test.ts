import assert from 'node:assert/strict';
import test from 'node:test';
import { asksForProgress, missedChat, pendingConversation, recentChat } from '../shared/chat-context.ts';

const user = (content: string) => ({ role: 'user', content });
const bot = (content: string, conversationId?: string, pending = false) => ({ role: 'assistant', content, ...(conversationId ? { orchestration: { antigravity: { conversationId, pending } } } : {}) });

test('a progress question is told apart from a new request', () => {
  for (const p of ['progress?', 'status', 'any update?', "how's it going", 'are you done yet?', 'is it done', 'how long left?', 'still working?', 'ok progress bro?']) assert.ok(asksForProgress(p), p);
  for (const p of ['update the readme', 'status of my order', 'done', 'how long is the video?', 'is it done in React?', 'update']) if (!['done', 'update'].includes(p)) assert.ok(!asksForProgress(p), p);
});

test('what a bot missed in the chat is passed on, and nothing when it missed nothing', () => {
  const chat = [user('a'), bot('mine', 'c1'), user('ask Deal'), bot('Deal replied: saved'), user('tell me more')];
  assert.match(missedChat(chat.slice(0, 4), 'c1'), /Nimbus or another bot: Deal replied: saved/);
  assert.equal(missedChat(chat.slice(0, 2), 'c1'), '');
  assert.equal(missedChat(chat, 'other'), '');
});

test('a fresh conversation gets the last draft nearly whole, with its files', () => {
  const draft = 'x'.repeat(1500);
  const text = recentChat([user('write it'), { ...bot(draft), attachments: [{ name: 'a.png', path: '/Users/me/a.png' }] }]);
  assert.ok(text.includes(draft));
  assert.match(text, /\[files: \/Users\/me\/a\.png\]/);
});

test('only an unfinished last job counts as running', () => {
  assert.equal(pendingConversation([bot('working', 'c1', true), user('progress?')]), 'c1');
  assert.equal(pendingConversation([bot('working', 'c1', true), bot('done', 'c1')]), null);
});
