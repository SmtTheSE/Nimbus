import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePluginAuth, pluginAuthState, signInTarget, pluginAuthUrl, splitPluginCards, stripPluginCards,
  pluginSummary, pluginAuthNote,
} from '../shared/plugin-auth.ts';
import { plainReply } from '../shared/plain-reply.ts';
import { buildPersonaPreamble } from '../backend/antigravity-bot/persona.ts';

const RAW = {
  providers: [
    { plugin: 'gslides', provider: 'google', type: 'oauth2', connected: false, identity: '' },
    { plugin: 'gmail', provider: 'google', type: 'oauth2', connected: true, identity: 'me@example.com' },
    { plugin: 'scientific-literature', provider: 'ncbi', type: 'api_key', optional: true },
    { plugin: 'keyed', provider: 'acme', type: 'api_key', connected: false },
    { plugin: '../evil', provider: 'google', type: 'oauth2' },
    { plugin: 'x', provider: '' },
    null,
  ],
};

test('engine sign-in list: bad entries are dropped', () => {
  const list = parsePluginAuth(RAW);
  assert.deepEqual(list.map((p) => p.plugin), ['gslides', 'gmail', 'scientific-literature', 'keyed']);
  assert.deepEqual(parsePluginAuth(null), []);
  assert.deepEqual(parsePluginAuth({ providers: 'no' }), []);
});

test('a plugin is ready only when every required provider is signed in', () => {
  const list = parsePluginAuth(RAW);
  assert.equal(pluginAuthState(list, 'gslides'), 'needs-sign-in');
  assert.equal(pluginAuthState(list, 'gmail'), 'signed-in');
  assert.equal(pluginAuthState(list, 'scientific-literature'), 'no-sign-in'); // optional keys only
  assert.equal(pluginAuthState(list, 'gdrive'), 'no-sign-in');
});

test('Nimbus starts OAuth sign-ins only, never API keys', () => {
  const list = parsePluginAuth(RAW);
  assert.deepEqual(signInTarget(list, 'gslides'), { plugin: 'gslides', provider: 'google' });
  assert.equal(signInTarget(list, 'gmail'), null);
  assert.equal(signInTarget(list, 'keyed'), null);
});

test('only a plain https sign-in page is opened', () => {
  assert.equal(pluginAuthUrl('https://accounts.google.com/o/oauth2/auth?x=1'), 'https://accounts.google.com/o/oauth2/auth?x=1');
  assert.equal(pluginAuthUrl('http://accounts.google.com/'), null);
  assert.equal(pluginAuthUrl('https://user:pw@accounts.google.com/'), null);
  assert.equal(pluginAuthUrl('file:///etc/passwd'), null);
  assert.equal(pluginAuthUrl(42), null);
  assert.equal(pluginAuthUrl(`https://a.com/${'x'.repeat(5000)}`), null);
});

test('plugin-card tags become cards, not raw text', () => {
  const reply = 'Google Slides needs you to sign in first.\n\n<plugin-card catalog-id="gslides"></plugin-card>\n\nThen I can make the deck.';
  const { text, plugins } = splitPluginCards(reply);
  assert.deepEqual(plugins, ['gslides']);
  assert.equal(text, 'Google Slides needs you to sign in first.\n\nThen I can make the deck.');
  assert.deepEqual(splitPluginCards('<plugin-card catalog-id="gmail"/> and <plugin-card catalog-id=\'gmail\'></plugin-card>').plugins, ['gmail']);
  assert.deepEqual(splitPluginCards('<plugin-card catalog-id="../x"></plugin-card>ok').plugins, []);
  assert.equal(stripPluginCards('<plugin-card catalog-id="../x"></plugin-card>ok'), 'ok');
  assert.equal(stripPluginCards('no cards here'), 'no cards here');
  assert.ok(!plainReply('Sign in please <plugin-card catalog-id="gslides"></plugin-card>').includes('plugin-card'));
});

test('the bot is told which plugins are signed in', () => {
  const summary = pluginSummary(parsePluginAuth(RAW));
  assert.deepEqual(summary, { ready: ['gmail', 'scientific-literature'], signedOut: ['gslides', 'keyed'] });
  const note = pluginAuthNote(summary);
  assert.match(note, /signed in and ready: gmail, scientific-literature/);
  assert.match(note, /never ask the user to sign in to them/);
  assert.match(note, /not signed in yet: gslides, keyed/);
  assert.equal(pluginAuthNote(null), '');
  const preamble = buildPersonaPreamble({ botName: 'T', plugins: summary });
  assert.ok(preamble.includes(note));
  assert.ok(buildPersonaPreamble({ botName: 'T' }).includes('gslides'));
});
