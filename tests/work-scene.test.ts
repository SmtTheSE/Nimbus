import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sceneOf, workScene } from '../shared/work-scene.ts';

const run = (CommandLine: string, status = 'running', outputPreview = '') => ({ toolName: 'run_command', args: { CommandLine }, status, outputPreview });
const SEND = 'gmail mutate send --to ann@site.com --subject Hi --body "Hello"';

test('before the first step the request decides', () => {
  const of = (prompt: string) => workScene({ prompt });
  assert.equal(of('Email Ann the launch plan'), 'mail');
  assert.equal(of('can you write a short email to my boss'), 'mail');
  assert.equal(of('check my emails'), 'read');
  assert.equal(of('find cheap flights to Bangkok'), 'search');
  assert.equal(of('schedule lunch with Bo'), 'calendar');
  assert.equal(of('hi'), 'think');
  assert.equal(workScene({}), 'think');
});

test('the plane flies only for an email that really went out', () => {
  assert.equal(workScene({ steps: [run(SEND)] }), 'mail');
  assert.equal(workScene({ steps: [run(SEND, 'done', '{"id":"18c"}')] }), 'sent');
  assert.equal(workScene({ steps: [run(SEND, 'done', '{"id":"18c"}')], talking: true }), 'sent');
  assert.equal(workScene({ steps: [run(SEND, 'done', 'Not sent yet. The email is not finished')] }), 'mail');
  assert.notEqual(workScene({ steps: [run(SEND, 'error', 'failed')] }), 'sent');
  assert.notEqual(workScene({ steps: [run(SEND, 'denied')] }), 'sent');
  assert.equal(workScene({ steps: [], prompt: 'send the email', talking: true }), 'think');
  assert.equal(sceneOf(run('gmail mutate send --help', 'done')), 'mail');
  assert.equal(sceneOf({ toolName: 'call_mcp_tool', status: 'done', args: { ToolName: 'os_google_act', Arguments: { app: 'gmail', args: ['mutate', 'send', '--to', 'a@b.co'] } }, outputPreview: 'ok' }), 'sent');
  assert.equal(sceneOf({ toolName: 'GMAIL_SEND_EMAIL', status: 'done', args: {} }), 'sent');
});

test('other steps get their own scene, unknown ones just think', () => {
  assert.equal(sceneOf(run('gmail readonly search "from:bob"')), 'read');
  assert.equal(sceneOf(run('gmail mutate create-draft --to a@b.co')), 'mail');
  assert.equal(sceneOf(run('node build/thing.js --watch')), 'build');
  assert.equal(sceneOf(run('gcalendar mutate create --summary Lunch')), 'calendar');
  assert.equal(sceneOf({ toolName: 'search_web', args: { query: 'news' }, status: 'running' }), 'search');
  assert.equal(sceneOf({ toolName: 'write_to_file', args: { TargetFile: '/a/notes.docx' }, status: 'running' }), 'write');
  assert.equal(sceneOf({ toolName: 'write_to_file', args: { TargetFile: '/a/app.tsx' }, status: 'running' }), 'code');
  assert.equal(workScene({ steps: [{ toolName: 'os_volume_set', args: {}, status: 'running' }], prompt: 'email Ann' }), 'think');
});

test('coding: each kind of command has its scene, and quoted text is never read as one', () => {
  const cases: [string, string][] = [
    ['npm test', 'test'], ['npx tsc --noEmit', 'test'], ['cargo test', 'test'], ['npm run build', 'build'], ['npm ci', 'install'], ['pip install requests', 'install'],
    ['git diff --stat', 'diff'], ['git status', 'diff'], ['git commit -m "push the deploy test"', 'commit'], ['git pull --ff-only', 'commit'], ['git push origin main', 'push'],
    ['gh pr create --fill', 'push'], ['rg -n "npm test" src', 'search'], ['cat README.md', 'read'], ['mkdir -p ~/Photos/2026', 'files'], ['python3 run.py', 'code'], ['curl -s https://x.com', 'web'],
  ];
  for (const [line, scene] of cases) assert.equal(sceneOf(run(line)), scene, line);
});

test('the rocket lifts off only after a push that worked, and failing tests show the bug', () => {
  assert.equal(workScene({ steps: [run('git add -A && git commit -m x && git push', 'done', 'main -> main')] }), 'shipped');
  assert.equal(workScene({ steps: [run('git push', 'done', '! [rejected] main -> main (fetch first)')] }), 'push');
  assert.notEqual(workScene({ steps: [run('git push', 'error')] }), 'shipped');
  assert.equal(sceneOf(run('git push --dry-run', 'done')), 'commit');
  assert.equal(workScene({ steps: [run('npm test', 'error', '3 failed')] }), 'bug');
  assert.equal(workScene({ steps: [run('npm run build', 'error')], prompt: 'x' }), 'think');
});

test('everyday tools', () => {
  const of = (toolName: string, args: Record<string, unknown> = {}) => sceneOf({ toolName, args, status: 'running' });
  assert.equal(of('os_reminder_set', { text: 'email Ann' }), 'remind');
  assert.equal(of('os_media'), 'music');
  assert.equal(of('os_memory_write'), 'remember');
  assert.equal(of('invoke_subagent'), 'team');
  assert.equal(of('os_vault_sign_in'), 'key');
  assert.equal(of('os_ax_action'), 'click');
  assert.equal(of('browser_navigate', { url: 'https://x.com' }), 'web');
  assert.equal(of('os_fs_write_csv'), 'chart');
  assert.equal(of('write_to_file', { TargetFile: '/a/Deck.pptx' }), 'slides');
  assert.equal(of('SLACK_SEND_MESSAGE'), 'chat');
  assert.equal(of('grep_search', { query: 'calendar reminder' }), 'search', 'what it looks for does not matter');
  for (const [prompt, scene] of [['fix the login bug', 'bug'], ['run the tests', 'test'], ['push it', 'push'], ['remind me at 5', 'remind'], ['tidy my downloads folder', 'files'], ['make a deck about Q4', 'slides'], ['play some jazz', 'music'], ['text Mum happy birthday', 'chat']] as const)
    assert.equal(workScene({ prompt }), scene, prompt);
});

test('every colour the scenes use exists, so nothing is drawn invisible', () => {
  const read = (f: string) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const css = read('mascot/work-buddy.css');
  const known = read('index.css') + css + read('components/WorkBuddy.tsx');
  for (const [, name] of css.matchAll(/var\((--[\w-]+)/g)) assert.match(known, new RegExp(`${name}['"]?\\s*:`), name);
});

test('a step that only says it is finished: failed and backgrounded commands do not celebrate', () => {
  const failed = 'The command failed with exit code: 1\nOutput:\nfetch first';
  const later = 'Tool is running as a background task with task id: a/task-3';
  assert.equal(workScene({ steps: [run('git push', 'done', failed)] }), 'think');
  assert.equal(workScene({ steps: [run('git push', 'done', later)] }), 'push');
  assert.equal(workScene({ steps: [run(SEND, 'done', later)] }), 'mail');
  assert.notEqual(workScene({ steps: [run(SEND, 'done', 'The command exited with code 2')] }), 'sent');
  assert.equal(workScene({ steps: [run('npm test', 'done', failed)] }), 'bug');
  assert.equal(workScene({ steps: [run('npm test', 'done', 'The command exited with code 0\nOutput: ok')] }), 'test');
});
