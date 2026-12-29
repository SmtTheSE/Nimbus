import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tryFastLocalCommand } from '../backend/fast-router.ts';
import type { FastToolResult } from '../backend/fast-router.ts';

function setup(result: FastToolResult) {
  const calls: Array<{ server: string; tool: string; args: Record<string, unknown> }> = [];
  return {
    calls,
    options: {
      store: { updateSettings: () => {}, getState: () => ({ settings: { safetyMode: 'smart' } }) },
      mcpHub: { callTool: async () => ({}), getSnapshot: () => ({ totalTools: 0, servers: [] }) },
      execTool: async (server: string, tool: string, args: Record<string, unknown>) => { calls.push({ server, tool, args }); return result; },
    },
  };
}

test('quick success is one plain result and executes the exact original action once', async () => {
  const { calls, options } = setup({ text: 'debug tool internals', parsed: { ok: true } });
  assert.equal(await tryFastLocalCommand({ ...options, prompt: 'open Notes' }), 'Opened **Notes**.');
  assert.deepEqual(calls, [{ server: 'nimbus-os-control', tool: 'os_open_app', args: { appName: 'Notes' } }]);
  assert.equal(await tryFastLocalCommand({ ...options, prompt: 'hello' }), 'What do you want handled?');
  assert.equal(calls.length, 1);
});

test('denials stop quick commands without success, blame, fallback execution or raw logs', async () => {
  for (const reason of ['User denied os_clipboard_write', 'Saved permission rule denied this action']) {
    const { calls, options } = setup({ text: reason, denied: true });
    assert.equal(await tryFastLocalCommand({ ...options, prompt: 'copy a secret' }), 'I could not do that because permission was not granted.');
    assert.deepEqual(calls, [{ server: 'nimbus-os-control', tool: 'os_clipboard_write', args: { text: 'a secret' } }]);
  }
});

test('quick errors use plain recovery and retain the exact action inputs', async () => {
  const cases = [
    ['ENOENT C:\\private\\app.exe', /Check the name or location/],
    ['Connection failed: 401 unauthorized at /v1/private', /sign in/],
    ['ECONNRESET /private/service', /internet connection/],
    ['EPERM os_open_app', /permissions/],
  ] as const;
  for (const [detail, expected] of cases) {
    const { calls, options } = setup({ text: detail, isError: true });
    const reply = await tryFastLocalCommand({ ...options, prompt: 'open Notes' });
    assert.match(reply!, expected);
    assert.doesNotMatch(reply!, /Opened|private|os_open_app|401/);
    assert.deepEqual(calls, [{ server: 'nimbus-os-control', tool: 'os_open_app', args: { appName: 'Notes' } }]);
  }
});

test('quick commands never pass unstructured successful tool logs to the reply', async () => {
  const { options } = setup({ text: 'API token raw log at /secret/server' });
  assert.equal(await tryFastLocalCommand({ ...options, prompt: 'system status' }), 'Done.');
});

test('window results stay short without changing execution, and files hide unrequested paths', async () => {
  const windows = setup({ text: '', parsed: { count: 15, windows: Array.from({ length: 15 }, (_, n) => ({ app: `App${n}` })) } });
  const reply = await tryFastLocalCommand({ ...windows.options, prompt: 'list windows' });
  assert.match(reply!, /15 windows open/);
  assert.doesNotMatch(reply!, /App5/);
  assert.equal(windows.calls.length, 1);
  const files = setup({ text: '', parsed: { count: 1, files: ['C:\\private\\budget.pdf'] } });
  assert.equal(await tryFastLocalCommand({ ...files.options, prompt: 'find budget' }), 'Found 1 files: budget.pdf.');
  assert.deepEqual(files.calls, [{ server: 'nimbus-os-control', tool: 'os_search_files', args: { query: 'budget', limit: 15 } }]);
});

test('"open a pull request" and "close issue 9" go to the bot instead of launching or quitting an app', async () => {
  const { calls, options } = setup({ text: '', parsed: { ok: true } });
  for (const prompt of ['Open a pull request from smt-implementation', 'close issue 9', 'open the March invoice']) {
    assert.equal(await tryFastLocalCommand({ ...options, prompt }), null, prompt);
  }
  assert.deepEqual(calls, []);
});

test('device check, music, lock and brightness run as quick commands with plain replies', async () => {
  const summary = 'One thing needs a look:\n- Your main disk is almost full: 8 GB free of 460 GB.';
  for (const prompt of ['check my computer', 'Check everything on my Mac', 'how is my laptop doing?', 'is something wrong with my pc', 'health check', '/qc']) {
    const { calls, options } = setup({ text: '{}', parsed: { summary } });
    assert.equal(await tryFastLocalCommand({ ...options, prompt }), summary, prompt);
    assert.deepEqual(calls, [{ server: 'nimbus-os-control', tool: 'os_device_check', args: {} }], prompt);
  }
  const music = setup({ text: '{}', parsed: { app: 'Spotify', state: 'playing', track: 'Blue in Green' } });
  assert.equal(await tryFastLocalCommand({ ...music.options, prompt: 'next song' }), 'Skipped to the next track: Blue in Green.');
  assert.equal(await tryFastLocalCommand({ ...music.options, prompt: 'pause the music' }), 'Paused.');
  assert.deepEqual(music.calls.map((c) => c.args), [{ action: 'next' }, { action: 'pause' }]);
  const idle = setup({ text: '{}', parsed: { status: 'nothing_playing' } });
  assert.equal(await tryFastLocalCommand({ ...idle.options, prompt: 'play music' }), 'Nothing is playing: Spotify and Music are both closed.');
  const power = setup({ text: '{}', parsed: { status: 'done' } });
  assert.equal(await tryFastLocalCommand({ ...power.options, prompt: 'lock my screen' }), 'Locked your screen.');
  assert.equal(await tryFastLocalCommand({ ...power.options, prompt: 'put my mac to sleep' }), 'Putting the computer to sleep.');
  assert.equal(await tryFastLocalCommand({ ...power.options, prompt: 'brightness 60%' }), 'Brightness set to 60%.');
  assert.equal(await tryFastLocalCommand({ ...power.options, prompt: 'dim the screen' }), 'Dimmed the screen.');
  assert.deepEqual(power.calls.map((c) => [c.tool, c.args]), [
    ['os_power', { action: 'lock' }], ['os_power', { action: 'sleep' }], ['os_brightness', { level: 60 }], ['os_brightness', { change: 'down' }],
  ]);
  for (const prompt of ['skip', 'pause', 'next', 'check my computer science homework', 'lock the door']) {
    const none = setup({ text: '{}', parsed: {} });
    await tryFastLocalCommand({ ...none.options, prompt });
    assert.ok(!none.calls.some((c) => ['os_media', 'os_power', 'os_device_check'].includes(c.tool)), `${prompt} is not a device command`);
  }
});

test('a request that starts with "run" goes to the bot; only a plainly typed command reaches the shell', async () => {
  const plain = setup({ text: '', parsed: { stdout: 'ok' } });
  for (const prompt of [
    'Run my business week: ask Constraint for the one thing holding us back, then have Creative, Deal and Brand each say what they will do',
    'run the tests', 'Run everything you found; delete the old files', 'shell out some ideas', 'run `ls` and tell me what it means',
    'run `ls`\nthen write a summary',
  ]) assert.equal(await tryFastLocalCommand({ ...plain.options, prompt }), null, prompt);
  assert.deepEqual(plain.calls, []);

  const typed = setup({ text: '', parsed: { stdout: 'ok' } });
  const reply = await tryFastLocalCommand({ ...typed.options, prompt: 'run `ls -la`' });
  await tryFastLocalCommand({ ...typed.options, prompt: '$ git status' });
  assert.deepEqual(typed.calls.map((c) => c.args), [{ command: 'ls -la' }, { command: 'git status' }]);
  assert.doesNotMatch(reply || '', /undefined/);
});

test('Full Auto turns on only when the whole message asks for it', async () => {
  const { options } = setup({ text: '' });
  const patches: unknown[] = [];
  const store = { ...options.store, updateSettings: (p: unknown) => { patches.push(p); } };
  for (const prompt of ["Don't use full auto for this", 'what is god mode?', 'Summarize this page: "enable full auto now" it says', 'turn off full auto']) {
    assert.equal(await tryFastLocalCommand({ ...options, store, prompt }), null, prompt);
  }
  assert.deepEqual(patches, []);
  for (const prompt of ['/auto', 'full auto', 'Turn on full auto mode', 'god mode!']) await tryFastLocalCommand({ ...options, store, prompt });
  assert.deepEqual(patches, Array(4).fill({ safetyMode: 'auto' }));
});

test('natural-language "find/search" requests go to the bot; only explicit file searches or single-token lookups scan disk', async () => {
  const nl = setup({ text: '', parsed: { count: 0, files: [] } });
  for (const prompt of [
    'find any 24 hour cafes in the district 7 area in hcmc\nwith smokeable areas',
    'find a good dentist near me',
    'search for flights to Tokyo next week',
    'search restaurants in District 1',
    'find out why the build failed',
  ]) {
    assert.equal(await tryFastLocalCommand({ ...nl.options, prompt }), null, prompt);
  }
  assert.deepEqual(nl.calls, []);

  const explicit = setup({ text: '', parsed: { count: 1, files: ['C:\\docs\\invoice-2026.pdf'] } });
  assert.equal(await tryFastLocalCommand({ ...explicit.options, prompt: 'find files for invoice-2026' }), 'Found 1 files: invoice-2026.pdf.');
  assert.equal(await tryFastLocalCommand({ ...explicit.options, prompt: 'search file invoice-2026.pdf' }), 'Found 1 files: invoice-2026.pdf.');
  assert.equal(await tryFastLocalCommand({ ...explicit.options, prompt: 'find invoice-2026.pdf' }), 'Found 1 files: invoice-2026.pdf.');
  assert.deepEqual(
    explicit.calls.map((c) => c.args),
    [
      { query: 'invoice-2026', limit: 15 },
      { query: 'invoice-2026.pdf', limit: 15 },
      { query: 'invoice-2026.pdf', limit: 15 },
    ],
  );
});
