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
