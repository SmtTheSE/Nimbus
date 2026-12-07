import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openingLine, liveProgressLine } from '../shared/progress-line.ts';
import { describeToolStep, plainProgressLabel } from '../shared/humanize-tool.ts';

test('the opening line follows what the user asked', () => {
  assert.equal(openingLine('find cheap flights to Bangkok next week'), 'Finding cheap flights to Bangkok next week');
  assert.equal(openingLine('hey yem, could you please write a short bio for my site'), 'Writing a short bio for your site');
  assert.equal(openingLine('Fix the login bug on the settings page.'), 'Fixing the login bug on the settings page');
  assert.equal(openingLine('make me a packing list for Tokyo'), 'Making you a packing list for Tokyo');
  assert.equal(openingLine('summarize this PDF'), 'Summarizing this PDF');
  assert.equal(openingLine('hi explain me about vietnam'), 'Explaining about vietnam');
  assert.equal(openingLine('what is the weather in Hanoi tomorrow?'), 'Looking into the weather in Hanoi tomorrow');
  assert.equal(openingLine('how do I reset my router'), 'Working out how to reset your router');
  assert.equal(openingLine('why is my mac so slow'), 'Looking into why is your Mac so slow');
  assert.equal(openingLine('Vietnam'), 'Working on your request');
  assert.equal(openingLine('upload my mac important files to drive'), 'Uploading your Mac important files to drive', 'the bot says "your", never "my"');
  assert.equal(openingLine(''), 'Getting started');
  assert.equal(openingLine('open https://example.com/private?token=abc'), 'Opening the link', 'links are never shown');
  assert.ok(openingLine('research ' + 'the history of the Mekong delta and its rice farming '.repeat(3)).length <= 52);
});

test('the live line: milestone, then running step, then the step just finished, then the request', () => {
  const prompt = 'fix the failing tests';
  assert.equal(liveProgressLine({ prompt }), 'Fixing the failing tests');
  const steps = [{ status: 'done', toolName: 'run_command', args: { CommandLine: 'npm test' } }];
  assert.equal(liveProgressLine({ prompt, steps }), 'Ran the tests');
  const running = [...steps, { status: 'running', toolName: 'view_file', args: { AbsolutePath: '/Users/me/Documents/invoice-march.pdf' } }];
  assert.equal(liveProgressLine({ prompt, steps: running }), 'Reading invoice-march.pdf');
  assert.equal(liveProgressLine({ prompt, steps: running, checklist: [{ status: 'in_progress', content: 'Fixing the date test' }] }), 'Fixing the date test');
});

test('steps say what they act on, and never a secret, a folder path or a command line', () => {
  assert.equal(describeToolStep('view_file', { AbsolutePath: '/Users/me/notes/plan.docx' }, true), 'Reading plan.docx');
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

test('no tech words reach the progress line: identifiers, server prefixes, code files and commands become plain words', () => {
  const prompt = 'send the March invoice to Mai';
  const steps = [{ status: 'running', toolName: 'run_command', args: { CommandLine: 'gmail mutate send --to mai@example.com --subject "Invoice"' } }];
  assert.equal(liveProgressLine({ prompt, steps, checklist: [{ status: 'in_progress', content: 'os write invoice draft' }] }), 'Sending your email');
  assert.equal(liveProgressLine({ prompt, steps, checklist: [{ status: 'in_progress', content: 'Run gmail mutate send-draft' }] }), 'Sending your email');
  assert.equal(liveProgressLine({ prompt, steps: [{ status: 'running', label: 'os_fs_write', toolName: 'nimbus-os-control/os_fs_write', args: { path: '/Users/me/Documents/quote.pdf' } }] }), 'Writing quote.pdf');
  assert.equal(liveProgressLine({ prompt, checklist: [{ status: 'in_progress', content: 'Comparing venues under $8k' }] }), 'Comparing venues under $8k');
  assert.equal(describeToolStep('nimbus-os-control__os_memory_read', {}, true), 'Checking your preferences');
  assert.equal(describeToolStep('agy-fast_fast/batch_search', {}, true), 'Searching the code');
  assert.equal(describeToolStep('mcp_nimbus-os-control_os_fs_list', {}, false), 'Checked your folder');
  assert.equal(describeToolStep('view_file', { AbsolutePath: '/repo/src/recorder.ts' }, true), 'Reading your file');
  assert.equal(describeToolStep('write_file', { path: '/repo/config.json' }, false), 'Saved your file');
  for (const line of ['os write', 'fs write config', 'Calling os_fs_write', 'Run npm test', 'Edit bot.ts', 'Check the MCP server']) {
    assert.equal(plainProgressLabel(line), 'Working on it', line);
  }
  for (const line of ['Drafting the reply to Mai', 'Checking flights for Friday', 'Booking a table for 4']) {
    assert.equal(plainProgressLabel(line), line);
  }
});

test("the bot's own step summary becomes the live line when it is plain, never when it is technical", () => {
  const step = (toolSummary: string) => ({ status: 'running', toolName: 'run_command', args: { CommandLine: 'gmail mutate send --to x@y.z', toolSummary } });
  assert.equal(liveProgressLine({ steps: [step('Send intro email to Haru')] }), 'Sending intro email to Haru');
  assert.equal(liveProgressLine({ steps: [step('Compile and check macOS Swift helper')] }), 'Compiling and checking macOS Swift helper');
  assert.equal(liveProgressLine({ steps: [step('Check MCP server schemas')] }), 'Sending your email', 'technical words fall back to what the step does');
  assert.equal(liveProgressLine({ steps: [step('gmail mutate send')] }), 'Sending your email');
  assert.equal(liveProgressLine({ steps: [step('Upload my Mac files to Drive')] }), 'Uploading your Mac files to Drive');
  assert.equal(liveProgressLine({ checklist: [{ status: 'in_progress', content: 'Sorting my invoices' }] }), 'Sorting your invoices');
  assert.equal(liveProgressLine({ steps: [step('Edit bot.ts and run tests')] }), 'Sending your email');
  assert.equal(describeToolStep('run_command', { CommandLine: 'gmail mutate send', toolSummary: 'Send intro email to Haru' }, false), 'Sent intro email to Haru', 'a finished step keeps the bot\'s own words, in the past tense');
});
