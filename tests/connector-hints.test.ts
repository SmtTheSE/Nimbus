import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectLink, findMissingConnector } from '../shared/connector-hints.ts';

const ONLY_OS = ['Nimbus Whole-OS Control', 'nimbus-os-control'];

test('a job for an app that is not connected gets a plain reply with a connect link', () => {
  const hint = findMissingConnector('hey nimbus write me an email to Sam about Friday', ONLY_OS);
  assert.equal(hint?.service.id, 'gmail');
  assert.equal(hint?.link, 'nimbus://connect/gmail');
  assert.match(hint!.reply, /Gmail isn't connected to Nimbus yet/);
  assert.ok(hint!.reply.includes('[Connect Gmail](nimbus://connect/gmail)'));

  assert.equal(findMissingConnector('make a spreadsheet of my expenses', ONLY_OS)?.service.label, 'Google Sheets');
  assert.equal(findMissingConnector('schedule a meeting with the team tomorrow', ONLY_OS)?.service.id, 'gcalendar');
  assert.equal(findMissingConnector('post this update in Slack', ONLY_OS)?.service.id, 'slack');
  assert.equal(findMissingConnector('check my Figma file for the new screens', ONLY_OS)?.service.id, 'figma');
});

test('no hint when something connected covers it', () => {
  assert.equal(findMissingConnector('write me an email to Sam', [...ONLY_OS, 'Gmail', 'gmail']), null);
  assert.equal(findMissingConnector('make a spreadsheet of my expenses', ['Google Sheets']), null);
  assert.equal(findMissingConnector('check my Figma file', ['agy-figma-figma', 'https://mcp.figma.com/mcp']), null);
});

test('no hint for questions or for requests that need no app', () => {
  assert.equal(findMissingConnector('what is a spreadsheet?', ONLY_OS), null);
  assert.equal(findMissingConnector('how do I write a good email?', ONLY_OS), null);
  assert.equal(findMissingConnector('open Safari', ONLY_OS), null);
  assert.equal(findMissingConnector('', ONLY_OS), null);
  assert.equal(findMissingConnector('email', ONLY_OS), null);
});

test('connect links point inside Nimbus', () => {
  assert.equal(connectLink('gsheets'), 'nimbus://connect/gsheets');
  assert.equal(connectLink('a b'), 'nimbus://connect/a%20b');
});
