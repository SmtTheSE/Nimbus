import { test } from 'node:test';
import assert from 'node:assert/strict';
import { introMessages, firstNameOf, nameFromReply, namingReply } from '../shared/intro.ts';

test('a new bot greets the user by name and asks for a name', () => {
  const [hello, ask] = introMessages({ userName: 'Viet', botName: 'Inbox Bot', job: 'Keeps your inbox clear. Drafts replies.' });
  assert.equal(hello, "Hi Viet! I'm Inbox Bot, your AI assistant. Keeps your inbox clear. I can spot ways to help before you ask, and I learn to get work done your way.");
  assert.equal(ask, 'Want to give me a name?');
  assert.match(introMessages({ botName: 'Nimbus' })[0], /^Hi! I'm Nimbus/);
  assert.equal(firstNameOf('Name: Sitt Min Thar\nCity: Saigon'), 'Sitt');
  assert.equal(firstNameOf('- My name is Alex'), 'Alex');
  assert.equal(firstNameOf(''), null);
});

test('the answer names the bot, keeps its name, or asks what to call it', () => {
  assert.deepEqual(nameFromReply('Dot'), { kind: 'name', name: 'Dot' });
  assert.deepEqual(nameFromReply('call you mai'), { kind: 'name', name: 'Mai' });
  assert.deepEqual(nameFromReply("let's go with Captain Cloud!"), { kind: 'name', name: 'Captain Cloud' });
  // Typed fast, the way people really answer: the name is the name, never the whole sentence
  for (const [reply, name] of [
    ['yourname is TinkaBot', 'TinkaBot'],
    ['your name is TinkaBot', 'TinkaBot'],
    ['Your name is Tinka Bot', 'Tinka Bot'],
    ["ur name's Pip", 'Pip'],
    ['your name will be Echo', 'Echo'],
    ['you will be called Nova', 'Nova'],
    ["you'll be called Nova", 'Nova'],
    ['I want to call you Mai', 'Mai'],
    ['can i call you Bolt?', 'Bolt'],
    ['call you Mai please', 'Mai'],
    ['name: Ziggy', 'Ziggy'],
    ['name is Ziggy', 'Ziggy'],
    ['"Sunny"', 'Sunny'],
  ] as const) {
    assert.deepEqual(nameFromReply(reply), { kind: 'name', name }, reply);
  }
  // A sentence with no name in it is never taken as a name
  for (const reply of ['your name is', 'call you', 'it is fine now', 'my name is', 'is it ok']) {
    const got = nameFromReply(reply);
    assert.ok(got === null || got.kind !== 'name', `${reply}: ${JSON.stringify(got)}`);
  }
  assert.deepEqual(nameFromReply('Yes'), { kind: 'ask' });
  assert.deepEqual(nameFromReply('no, keep it'), { kind: 'keep' });
  assert.deepEqual(nameFromReply("it's fine"), { kind: 'keep' });
  for (const task of ['Go through my unread mail from the last day and draft replies.', 'hi', 'what can you do?', 'check my calendar for tomorrow please']) {
    assert.equal(nameFromReply(task), null, task);
  }
  assert.equal(namingReply({ kind: 'name', name: 'Dot' }, 'Inbox Bot'), 'Dot it is. What should I start with?');
  assert.equal(namingReply({ kind: 'keep' }, 'Inbox Bot'), "Okay, I'll stay Inbox Bot. What should I start with?");
});
