import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openingLine, liveProgressLine } from '../shared/progress-line.ts';
import { describeToolStep } from '../shared/humanize-tool.ts';

test('the opening line follows what the user asked', () => {
  assert.equal(openingLine('find cheap flights to Bangkok next week'), 'Finding cheap flights to Bangkok next week');
  assert.equal(openingLine('hey yem, could you please write a short bio for my site'), 'Writing a short bio for my site');
  assert.equal(openingLine('Fix the login bug on the settings page.'), 'Fixing the login bug on the settings page');
  assert.equal(openingLine('make me a packing list for Tokyo'), 'Making you a packing list for Tokyo');
  assert.equal(openingLine('summarize this PDF'), 'Summarizing this PDF');
  assert.equal(openingLine('hi explain me about vietnam'), 'Explaining about vietnam');
  assert.equal(openingLine('what is the weather in Hanoi tomorrow?'), 'Looking into the weather in Hanoi tomorrow');
  assert.equal(openingLine('how do I reset my router'), 'Working out how to reset my router');
  assert.equal(openingLine('why is my mac so slow'), 'Looking into why is my mac so slow');
  assert.equal(openingLine('Vietnam'), 'Working on your request');
  assert.equal(openingLine(''), 'Getting started');
  assert.equal(openingLine('open https://example.com/private?token=abc'), 'Opening the link', 'links are never shown');
  assert.ok(openingLine('research ' + 'the history of the Mekong delta and its rice farming '.repeat(3)).length <= 52);
});

test('the live line: milestone, then running step, then the step just finished, then the request', () => {
  const prompt = 'fix the failing tests';
  assert.equal(liveProgressLine({ prompt }), 'Fixing the failing tests');
  const steps = [{ status: 'done', toolName: 'run_command', args: { CommandLine: 'npm test' } }];
  assert.equal(liveProgressLine({ prompt, steps }), 'Ran the tests');
  const running = [...steps, { status: 'running', toolName: 'view_file', args: { AbsolutePath: '/repo/src/recorder.ts' } }];
  assert.equal(liveProgressLine({ prompt, steps: running }), 'Reading recorder.ts');
  assert.equal(liveProgressLine({ prompt, steps: running, checklist: [{ status: 'in_progress', content: 'Fixing the date test' }] }), 'Fixing the date test');
});

test('steps say what they act on, and never a secret, a folder path or a command line', () => {
  assert.equal(describeToolStep('view_file', { AbsolutePath: '/Users/me/notes/plan.md' }, true), 'Reading plan.md');
  assert.equal(describeToolStep('view_file', { AbsolutePath: '/Users/me/.ssh/id_rsa' }, true), 'Reading your file');
  assert.equal(describeToolStep('os_fs_read', { path: '/app/.env.local' }, true), 'Reading your file');
  assert.equal(describeToolStep('search_web', { query: 'x'.repeat(60) }, true), `Searching the web for ${'x'.repeat(39)}…`);
  assert.equal(describeToolStep('search_web', { query: 'cheap flights Yangon to Bangkok December' }, true), 'Searching the web for cheap flights Yangon to Bangkok December');
  assert.equal(describeToolStep('call_mcp_tool', { ToolName: 'os_open_app', Arguments: { app: 'Safari' } }, true), 'Opening Safari');
  assert.equal(describeToolStep('read_url_content', { Url: 'https://www.bbc.com/news/x?id=1' }, false), 'Opened bbc.com');
  assert.equal(describeToolStep('run_command', { CommandLine: 'git push origin main' }, true), 'Pushing to GitHub');
  assert.equal(describeToolStep('run_command', { CommandLine: 'npm run install:app' }, true), 'Building and installing the app');
  assert.equal(describeToolStep('run_command', { CommandLine: 'node ./secret.js --token abc' }, true), 'Working on your computer');
  assert.equal(describeToolStep('call_mcp_tool', { ToolName: 'apply_edits', Arguments: { edits: [{ path: 'a.ts' }, { path: 'b.ts' }, { path: 'c.ts' }] } }, true), 'Editing 3 files');
  assert.equal(describeToolStep('call_mcp_tool', { ToolName: 'batch_search', Arguments: { queries: [{ pattern: 'quickAnswer' }] } }, false), 'Searched the code for quickAnswer');
  assert.equal(describeToolStep('call_mcp_tool', { ToolName: 'run_checks', Arguments: { commands: [{ command: 'npm test' }] } }, true), 'Running the tests');
  assert.equal(describeToolStep('os_fs_search', { query: '/private/payroll' }, true), 'Looking for your files', 'a path is not a search term');
});
