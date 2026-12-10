import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appIsOn, cleanAppRequest, withApps } from '../shared/bot-app-access.ts';

const gmail = { integrationIds: ['gmail'], serverIds: [] };
const figma = { integrationIds: ['mcp:figma', 'figma'], serverIds: ['srv1', 'srv2'] };

test('giving apps turns them on and leaves the bot’s other apps and settings alone', () => {
  const bot = { disabledIntegrationIds: ['gmail', 'figma', 'supabase'], enabledServerIds: ['nimbus-os-control'], scope: ['mail.read'] };
  assert.equal(appIsOn(bot, gmail), false);
  const after = withApps(bot, [gmail, figma], true)!;
  assert.deepEqual(after, { disabledIntegrationIds: ['supabase'], enabledServerIds: ['nimbus-os-control', 'srv1', 'srv2'] });
  assert.ok(appIsOn(after, gmail) && appIsOn(after, figma));
  assert.deepEqual(Object.keys(after).sort(), ['disabledIntegrationIds', 'enabledServerIds'], 'never the scope or approvals');
  assert.equal(withApps(after, [gmail, figma], true), null, 'nothing left to change');
});

test('a bot whose server list is empty can use every server, and still can afterwards', () => {
  assert.deepEqual(withApps({ disabledIntegrationIds: ['figma'], enabledServerIds: [] }, [figma], true)!.enabledServerIds, []);
});

test('turning off, and a request with the wrong shape', () => {
  assert.deepEqual(withApps({}, [gmail], false)!.disabledIntegrationIds, ['gmail']);
  assert.deepEqual(cleanAppRequest({ botIds: ['a', 3, ''], apps: [{ integrationIds: ['x', {}] }, null], on: 'yes' }), {
    botIds: ['a'], apps: [{ integrationIds: ['x'], serverIds: [] }, { integrationIds: [], serverIds: [] }], on: false,
  });
  assert.deepEqual(cleanAppRequest(null), { botIds: [], apps: [], on: false });
});
