import test from 'node:test';
import assert from 'node:assert/strict';
import { connectNeeds, splitConnectCards, connectOffer, connectNote } from '../shared/connect-offer.ts';

test('a message that plainly needs an app is read as needing it', () => {
  assert.deepEqual(connectNeeds('hey send the email to Ann for me'), ['gmail']);
  assert.deepEqual(connectNeeds('check my inbox'), ['gmail']);
  assert.deepEqual(connectNeeds('what meetings do I have tomorrow?'), ['gcalendar']);
  assert.deepEqual(connectNeeds('put these numbers in a spreadsheet'), ['gsheets']);
  assert.deepEqual(connectNeeds('find the contract in my drive'), ['gdrive']);
  assert.deepEqual(connectNeeds('check my inbox and add the meetings to my calendar'), ['gmail', 'gcalendar']);
});

test('questions and drafts in the chat need no app', () => {
  assert.deepEqual(connectNeeds('what is email marketing?'), []);
  assert.deepEqual(connectNeeds('how does a calendar invite work'), []);
  assert.deepEqual(connectNeeds('write me an email asking for a raise'), []);
  assert.deepEqual(connectNeeds('draft an email and send it to Ann'), ['gmail']);
  assert.deepEqual(connectNeeds('rename my photos'), []);
  assert.deepEqual(connectNeeds(''), []);
});

test('the bot\'s connect tag becomes a card, never raw markup', () => {
  const out = splitConnectCards('I can send it once Gmail is connected.\n\n<nimbus-connect app="gmail"></nimbus-connect>');
  assert.equal(out.text, 'I can send it once Gmail is connected.');
  assert.deepEqual(out.apps, ['gmail']);
  assert.deepEqual(splitConnectCards('<nimbus-connect app="GMAIL"> <nimbus-connect app=\'gmail\'></nimbus-connect>').apps, ['gmail']);
  const odd = splitConnectCards('x <nimbus-connect app="evil.example"></nimbus-connect>');
  assert.equal(odd.text, 'x');
  assert.deepEqual(odd.apps, [], 'an unknown app is dropped, not shown');
  assert.deepEqual(splitConnectCards('plain'), { text: 'plain', apps: [] });
});

test('Nimbus adds the card itself when the bot did not, unless the app is connected or was used', () => {
  const steps: { toolName: string; args?: unknown; failed?: boolean }[] = [];
  assert.deepEqual(connectOffer({ prompt: 'check my inbox', offered: [], connected: [], steps }), ['gmail'], 'a bot that only says "I cannot" still leaves a Connect button');
  assert.deepEqual(connectOffer({ prompt: 'check my inbox', offered: [], connected: ['gmail'], steps }), []);
  assert.deepEqual(connectOffer({ prompt: 'check my inbox', offered: [], connected: [], steps: [{ toolName: 'run_command', args: { CommandLine: 'gmail readonly search is:unread' } }] }), [], 'used through Antigravity: no card');
  assert.deepEqual(connectOffer({ prompt: 'check my inbox', offered: [], connected: [], steps: [{ toolName: 'run_command', args: { CommandLine: 'gmail readonly search' }, failed: true }] }), ['gmail'], 'a failed try still offers it');
  assert.deepEqual(connectOffer({ prompt: 'hello', offered: ['gcalendar'], connected: [], steps }), ['gcalendar']);
  assert.deepEqual(connectOffer({ prompt: 'hello', offered: ['gcalendar'], connected: ['gcalendar'], steps }), [], 'never offers what is connected');
});

test('every bot is told what it can offer, and nothing when all is connected', () => {
  assert.equal(connectNote([]), '');
  const note = connectNote(['gmail', 'gcalendar']);
  assert.match(note, /gmail \(Gmail\), gcalendar \(Google Calendar\)/);
  assert.match(note, /<nimbus-connect app="gmail"><\/nimbus-connect>/);
  assert.match(note, /never send them to Settings/);
});
