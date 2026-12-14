import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPersonaPreamble } from '../backend/antigravity-bot/persona.ts';
import { parseCodexEvent, codexArgs } from '../backend/chatgpt-engine.ts';

test('a bot on ChatGPT (or any command-line engine) gets the same Nimbus brief, hand-offs included', () => {
  const opts = { botName: 'Scout', instructions: 'Find leads.', handoffTargets: ['Writer'], handoffRoles: { Writer: 'Writes emails' }, memoryFile: '/m/scout.md', aboutMeFile: '/m/about.md' };
  const ag = buildPersonaPreamble(opts);
  const cli = buildPersonaPreamble({ ...opts, engine: 'cli' });
  for (const must of ['You are Scout', 'Find leads.', '<handoff to="Bot Name">', '- Writer: Writes emails', '@Name', 'os_memory_write', 'checklist', '[silent]', 'never paste raw logs or JSON']) {
    assert.ok(cli.includes(must), `ChatGPT bots are told: ${must}`);
    assert.ok(ag.includes(must), `Antigravity bots are told: ${must}`);
  }
  // Only Antigravity's own programs and settings are left out
  assert.ok(!cli.includes('through Antigravity'));
  assert.ok(!/gmail mutate|WaitMsBeforeAsync/.test(cli));
  assert.ok(!cli.includes('pause automatically'), 'nothing pauses by itself without Antigravity: ask first');
  assert.ok(ag.includes('pause automatically'));
});

test("ChatGPT's own to-do list becomes Nimbus's live checklist", () => {
  const e = parseCodexEvent({ type: 'item.updated', item: { id: 't', type: 'todo_list', items: [{ text: 'Read notes', completed: true }, { text: 'Draft brief', completed: false }] } });
  assert.deepEqual(e?.checklist, [{ content: 'Read notes', done: true }, { content: 'Draft brief', done: false }], 'progress updates move the checklist');
  const c = parseCodexEvent({ type: 'item.started', item: { id: 't', type: 'todo_list', items: [{ text: 'Read notes', completed: true }, { text: 'Draft brief', completed: false }] } });
  assert.deepEqual(c?.checklist, [{ content: 'Read notes', done: true }, { content: 'Draft brief', done: false }]);
});

test('ChatGPT reads the message from stdin, so a whole brief fits on Windows too', () => {
  assert.equal(codexArgs({ prompt: '-', instructions: '', model: 'gpt-5.5', effort: 'low', sessionId: null, cwd: '/w' }).at(-1), '-');
  assert.equal(codexArgs({ prompt: '-', instructions: '', model: 'gpt-5.5', effort: 'low', sessionId: 's1', cwd: '/w' }).at(-1), '-');
});

test('a ChatGPT bot with teammates keeps the main model on Fast, so hand-offs are not skipped', async () => {
  const { routeChatgpt } = await import('../backend/chatgpt-engine.ts');
  const models = [
    { slug: 'gpt-main', label: 'Main', description: '', efforts: ['low', 'medium', 'high'] },
    { slug: 'gpt-mini', label: 'Mini', description: '', efforts: ['low', 'medium'] },
  ] as any;
  const prompt = 'Get a short thank-you email to Dana written';
  assert.equal(routeChatgpt({ prompt, setting: 'fast', models }).model, 'gpt-mini');
  const team = routeChatgpt({ prompt, setting: 'fast', models, team: true });
  assert.equal(team.model, 'gpt-main');
  assert.equal(team.effort, 'low');
});

test('an engine failure is said like an Antigravity one, naming the engine, and busy or offline gets a retry', async () => {
  const { cliFailure } = await import('../backend/cli-agent-runner.ts');
  assert.deepEqual(cliFailure('cli-codex', "You've hit your usage limit. Upgrade to Pro"), {
    kind: 'quota',
    text: 'Your ChatGPT usage limit has been reached. Please try again after it resets.',
    retry: false,
  });
  assert.equal(cliFailure('cli-claude', 'Invalid API key · Please run /login').kind, 'auth');
  assert.equal(cliFailure('cli-claude', 'Please log in again').text, 'Please sign in to Claude on this computer, then try again.');
  assert.equal(cliFailure('cli-codex', 'stream disconnected: connection reset').retry, true);
  assert.equal(cliFailure('cli-gemini', '503 overloaded').text, 'Gemini is busy. Please try again in a minute.');
  // Never the raw error
  assert.equal(cliFailure('cli-codex', 'codex exited 1: panicked at src/main.rs').text, 'I could not finish that. Please try again.');
});

test('the bot rules name the checklist block, so no engine writes step lines into the answer', () => {
  const cli = buildPersonaPreamble({ botName: 'Zed', instructions: '', engine: 'cli' });
  assert.ok(cli.includes('`<checklist>` and `</checklist>`'));
  assert.ok(cli.includes('Never write these lines outside the block.'));
});

test('every CLI engine follows Auto, Fast and Max, and never gets a routing mode as a model name', async () => {
  const { routeCliTurn } = await import('../backend/cli-agent-runner.ts');
  for (const mode of ['auto', 'fast', 'max', 'default', undefined]) {
    assert.equal(routeCliTurn('hi', mode).model, null, `${mode} is not a model`);
  }
  assert.equal(routeCliTurn('hi', 'claude-opus-5-5').model, 'claude-opus-5-5', 'a model picked by hand is kept');
  const deep = routeCliTurn('Compare these three vendors and recommend one, with the trade-offs', 'auto');
  assert.equal(deep.route, 'deep');
  assert.equal(deep.effort, 'high');
  assert.ok(deep.maxTurns >= 30, 'deep work is not cut short');
  const quick = routeCliTurn('thanks', 'auto');
  assert.equal(quick.effort, 'low');
  assert.equal(routeCliTurn('Compare these three vendors and recommend one', 'fast').effort, 'low', 'Fast stays light');
  assert.equal(routeCliTurn('what time is it?', 'max').route, 'deep', 'Max always goes deep');
  assert.equal(routeCliTurn('Go through all my emails every morning and sort them', 'auto').maxTurns, 60, 'a long job gets room to finish');
});
