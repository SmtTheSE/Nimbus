import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeToolStep, unwrapToolCall, plainProgressLabel } from '../shared/humanize-tool.ts';

test('wrapped calls name the file (never its folder) without changing the arguments', () => {
  const args = { ToolName: 'os_fs_read', Arguments: { filePath: 'C:\\private\\payroll.json' } };
  const before = structuredClone(args);
  assert.equal(describeToolStep('call_mcp_tool', args, true), 'Reading payroll.json');
  assert.equal(describeToolStep('call_mcp_tool', args), 'Read payroll.json');
  assert.deepEqual(unwrapToolCall('call_mcp_tool', args), { effectiveTool: 'os_fs_read', effectiveArgs: args.Arguments });
  assert.deepEqual(args, before);
});

test('unknown and malformed tool wrappers never display identifiers or supplied focus text', () => {
  for (const name of ['secret_endpoint_v7', 'mcp__vendor__internal_token', '', 'call_mcp_tool']) {
    assert.equal(describeToolStep(name, { focus: '/private/key', ToolName: '' }, true), 'Working on it');
    assert.equal(describeToolStep(name), 'Finished this step');
  }
  assert.equal(describeToolStep('update_focus', { focus: 'Calling secret_endpoint with API token' }, true), 'Planning the next step');
});

test('shell, calendar and file labels use everyday words with no technical output', () => {
  assert.equal(describeToolStep('os_shell_exec', { command: 'git status' }, true), 'Checking what changed');
  assert.equal(describeToolStep('os_shell_exec', { command: 'git push' }, true), 'Pushing to GitHub');
  assert.equal(describeToolStep('os_shell_exec', { command: 'curl https://private.example/path?k=1' }, true), 'Fetching private.example');
  assert.equal(describeToolStep('os_shell_exec', { command: 'node ./secret.js' }, true), 'Working on your computer');
  assert.equal(describeToolStep('run_command', { CommandLine: 'npx tsc --noEmit' }, true), 'Checking the work');
  assert.equal(describeToolStep('run_command', { CommandLine: 'gmail mutate send --body private' }, true), 'Sending your email');
  assert.equal(describeToolStep('vendor_calendar_events_list', {}, true), 'Checking your calendar');
  assert.equal(describeToolStep('os_fs_search', { query: '/private/payroll' }, true), 'Looking for your files');
});

test('model-written progress keeps ordinary milestones and falls back for technical labels', () => {
  assert.equal(plainProgressLabel('Reading your notes'), 'Reading your notes');
  for (const text of ['Calling os_fs_read', 'MCP endpoint', 'Checking C:\\private\\data', 'Synthesizing a model response', 'Reading config.json']) {
    assert.equal(plainProgressLabel(text), 'Working on it');
    assert.equal(plainProgressLabel(text, false), 'Finished this step');
  }
});
