import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handoffLines, splitMentions } from '../src/lib/handoffLines.ts';
import { withoutHandoffs } from '../backend/orchestrator.ts';

const m = (id: string, to: string, event: string, extra = {}, content = '') => ({ id, role: 'assistant', content, handoff: { id: to, event, from: 'A', to, otherThreadId: 't', ...extra } }) as never;
const say = (id: string, role = 'assistant') => ({ id, role, content: 'hi' }) as never;

test('one line says who was messaged, above the reply that asked; "still working" needs none', () => {
  const r = handoffLines([say('u', 'user'), say('r'), m('1', 'J', 'sent'), m('2', 'D', 'sent'), m('3', 'J', 'waiting', {}, 'J is still working on it in the background.')]);
  assert.deepEqual(r.lines.get('r')!.map((l) => [l.kind, l.notes.map((n) => n.to)]), [['sent', ['J', 'D']]]);
  assert.deepEqual([...r.hidden], ['1', '2', '3']);
  assert.deepEqual([...r.names.get('r')!], ['J', 'D']);
});

test('an answer is one line, and the bot tells it; answers together share the line', () => {
  const r = handoffLines([say('r'), m('1', 'J', 'reply', { relay: 'done' }), m('2', 'D', 'reply', { relay: 'done' }), say('x'), m('3', 'J', 'sent')]);
  assert.deepEqual(r.lines.get('1')!.map((l) => [l.kind, l.notes.length]), [['from', 2]]);
  assert.ok(r.alone.has('1') && r.hidden.has('2'));
  assert.deepEqual([...r.names.get('x')!], ['J', 'D']);
  assert.equal(r.lines.get('x')![0].kind, 'sent');
});

test('an answer nobody passed on stays whole, and a message you sent yourself has its line below it', () => {
  const r = handoffLines([say('u', 'user'), m('1', 'J', 'sent'), m('2', 'J', 'reply')]);
  assert.ok(r.alone.has('1'));
  assert.ok(!r.hidden.has('2') && !r.alone.has('2'));
});

test('names become bots: with @ always, bare only where the message is about that bot', () => {
  const bots = ['Video', 'Video Editor', 'Deal'];
  const split = (s: string, about: string[] = []) => splitMentions(s, bots, new Set(about)).map((p) => ('bot' in p ? `[${p.bot}]` : p.text)).join('');
  assert.equal(split('Ask @video editor, then @Deal.'), 'Ask [Video Editor], then [Deal].');
  assert.equal(split('A deal is a Deal.'), 'A deal is a Deal.');
  assert.equal(split("A deal from Deal's desk", ['Deal']), "A deal from [Deal]'s desk");
  assert.equal(split('me@Deal.com Dealers', ['Deal']), 'me@Deal.com Dealers');
});

test('what is meant for another bot never shows while a reply is written', () => {
  assert.equal(withoutHandoffs('On it.\n\n<handoff to="J">make'), 'On it.');
  assert.equal(withoutHandoffs('On it.\n\n<hand'), 'On it.');
  assert.equal(withoutHandoffs('3 < 4 and <b>'), '3 < 4 and <b>');
});
