import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  accountFromAuthFile,
  chatgptModels,
  codexArgs,
  friendlyCodexError,
  nimbusProfile,
  parseCodexEvent,
  routeChatgpt,
  routeModelsFor,
  type ChatgptModel,
} from '../backend/chatgpt-engine.ts';

const all = ['low', 'medium', 'high', 'xhigh', 'max'];
const models: ChatgptModel[] = [
  { slug: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', description: 'Fast, go-to model for coding and everyday work.', efforts: all },
  { slug: 'gpt-6.2-astra', label: 'GPT-6.2-Astra', description: 'Previous generation model for complex coding and professional work.', efforts: all },
  { slug: 'gpt-6-luna', label: 'GPT-6-Luna', description: 'Fast and affordable model for easier tasks.', efforts: all },
];

test('the plan main model is its first listed one, the light one is the affordable one', () => {
  assert.deepEqual(routeModelsFor(models), { main: 'gpt-6.2-sol', light: 'gpt-6-luna' });
  assert.deepEqual(routeModelsFor(models.slice(0, 1)), { main: 'gpt-6.2-sol', light: 'gpt-6.2-sol' });
});

test('Auto: quick asks go to the light model, real work to the main one, hard work thinks more', () => {
  const r = (prompt: string, setting = 'auto') => routeChatgpt({ prompt, setting, models });
  assert.deepEqual([r('thanks!').model, r('thanks!').effort], ['gpt-6-luna', 'low']);
  assert.deepEqual([r('what time is it in Tokyo?').model, r('what time is it in Tokyo?').effort], ['gpt-6-luna', 'low']);
  assert.deepEqual([r('find the invoice from Acme in my downloads').model, r('find the invoice from Acme in my downloads').effort], ['gpt-6.2-sol', 'low']);
  assert.deepEqual([r('write a cover letter for this job').model, r('write a cover letter for this job').effort], ['gpt-6.2-sol', 'medium']);
  const deep = r('compare these two vendors and recommend one, with the trade-offs');
  assert.deepEqual([deep.model, deep.effort, deep.route], ['gpt-6.2-sol', 'high', 'deep']);
  assert.equal(r('every morning go through all my emails and flag invoices').route, 'long');
});

test('Fast never thinks hard, Max never goes light, a correction thinks more', () => {
  const fast = routeChatgpt({ prompt: 'compare these two vendors and recommend one', setting: 'fast', models });
  assert.equal(fast.effort, 'low');
  const max = routeChatgpt({ prompt: 'thanks', setting: 'max', models });
  assert.deepEqual([max.model, max.effort], ['gpt-6.2-sol', 'xhigh']);
  const fix = routeChatgpt({ prompt: "that's wrong, the total is off", models });
  assert.deepEqual([fix.model, fix.effort], ['gpt-6.2-sol', 'xhigh']);
  assert.match(fix.reason, /correction/);
});

test('a model the user picked is used as is; effort stays within what it supports', () => {
  assert.deepEqual(routeChatgpt({ prompt: 'compare a and b', setting: 'gpt-6.2-astra', models }).model, 'gpt-6.2-astra');
  const narrow = [{ ...models[0], efforts: ['low', 'medium'] }];
  assert.equal(routeChatgpt({ prompt: 'compare a and b and recommend', setting: 'max', models: narrow }).effort, 'medium');
});

test('models come from Codex own cache, best first, hidden ones left out', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-home-'));
  fs.writeFileSync(
    path.join(home, 'models_cache.json'),
    JSON.stringify({
      models: [
        { slug: 'b', display_name: 'B', priority: 2, visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }] },
        { slug: 'hidden', priority: 0, visibility: 'hide' },
        { slug: 'a', display_name: 'A', priority: 1, visibility: 'list' },
      ],
    })
  );
  assert.deepEqual(chatgptModels(home).map((m) => m.slug), ['a', 'b']);
  assert.equal(chatgptModels(path.join(home, 'none'))[0].slug, 'gpt-6.2-sol', 'falls back when there is no cache');
});

test('the signed-in ChatGPT account is read from the saved id token, locally', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-home-'));
  const claims = { email: 'someone@example.com', 'https://api.openai.com/auth': { chatgpt_plan_type: 'plus' } };
  const jwt = `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
  fs.writeFileSync(path.join(home, 'auth.json'), JSON.stringify({ tokens: { id_token: jwt } }));
  assert.deepEqual(accountFromAuthFile(home), { email: 'someone@example.com', plan: 'plus' });
  assert.deepEqual(accountFromAuthFile(path.join(home, 'none')), {});
});

test('codex exec arguments: Nimbus profile, JSON events, model and effort, resume by thread', () => {
  const fresh = codexArgs({ prompt: 'hi', instructions: 'Be brief.', model: 'gpt-6-luna', effort: 'low', cwd: '/tmp/x' });
  assert.deepEqual(fresh.slice(0, 3), ['-p', 'nimbus', 'exec']);
  assert.ok(fresh.includes('--json') && fresh.includes('--skip-git-repo-check'));
  assert.equal(fresh[fresh.indexOf('-m') + 1], 'gpt-6-luna');
  assert.ok(fresh.includes('model_reasoning_effort="low"'));
  assert.match(fresh.at(-1) as string, /^\[Instructions: Be brief\.\]\n\nhi$/);
  const resumed = codexArgs({ prompt: 'and then?', instructions: '', model: 'gpt-6.2-sol', effort: 'high', sessionId: 'thr_1', cwd: '/tmp/x' });
  assert.deepEqual(resumed.slice(0, 4), ['-p', 'nimbus', 'exec', 'resume']);
  assert.deepEqual(resumed.slice(-2), ['thr_1', 'and then?']);
});

test('Nimbus profile: no approval prompts, sandbox from the safety mode, Nimbus tools', () => {
  const toml = nimbusProfile('smart', [
    { id: 'nimbus-os-control', command: '/node', args: ['/os.js'], env: { ELECTRON_RUN_AS_NODE: '1' } },
    { id: 'mcp_github', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: 'Bearer x' } },
  ]);
  assert.match(toml, /^approval_policy = "never"$/m);
  assert.match(toml, /^sandbox_mode = "workspace-write"$/m);
  assert.match(toml, /\[mcp_servers\.nimbus-os-control\]\ncommand = "\/node"\nargs = \["\/os\.js"\]\nenv = \{ "ELECTRON_RUN_AS_NODE" = "1" \}/);
  assert.match(toml, /\[mcp_servers\.mcp_github\]\nurl = "https:\/\/api\.githubcopilot\.com\/mcp\/"\nhttp_headers = \{ "Authorization" = "Bearer x" \}/);
  assert.match(nimbusProfile('strict', []), /sandbox_mode = "read-only"/);
  assert.match(nimbusProfile('auto', []), /sandbox_mode = "danger-full-access"/);
});

test('codex JSON events become reply text, tool steps and errors', () => {
  assert.equal(parseCodexEvent({ type: 'thread.started', thread_id: 't1' })?.sessionId, 't1');
  assert.equal(parseCodexEvent({ type: 'item.completed', item: { id: 'i', type: 'agent_message', text: 'Done.' } })?.replaceText, 'Done.');
  const start = parseCodexEvent({ type: 'item.started', item: { id: 'c1', type: 'command_execution', command: 'ls', status: 'in_progress' } });
  assert.deepEqual(start?.toolStart, { id: 'c1', name: 'shell', args: { command: 'ls' } });
  const end = parseCodexEvent({ type: 'item.completed', item: { id: 'c1', type: 'command_execution', command: 'ls', aggregated_output: 'a\n', exit_code: 1, status: 'failed' } });
  assert.equal(end?.toolEnd?.status, 'error');
  const mcp = parseCodexEvent({ type: 'item.started', item: { id: 'm1', type: 'mcp_tool_call', server: 'nimbus-os-control', tool: 'os_fs_list', arguments: { path: '~' } } });
  assert.deepEqual(mcp?.toolStart, { id: 'm1', name: 'os_fs_list', args: { path: '~' } });
  assert.equal(parseCodexEvent({ type: 'turn.completed', usage: {} })?.isFinal, true);
  // A warning item is not a failure; a reconnect is not a failure
  assert.equal(parseCodexEvent({ type: 'item.completed', item: { type: 'error', message: 'Model metadata not found' } })?.errorMessage, undefined);
  assert.equal(parseCodexEvent({ type: 'error', message: 'Reconnecting... 1/5' })?.errorMessage, undefined);
  assert.match(String(parseCodexEvent({ type: 'turn.failed', error: { message: 'You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 1:45 PM.' } })?.errorMessage), /usage limit is used up until 1:45 PM/);
  assert.equal(parseCodexEvent('nope'), null);
});

test('Codex errors read plainly', () => {
  assert.match(friendlyCodexError("The 'gpt-5.5' model is not supported when using Codex with a ChatGPT account."), /Set the ChatGPT model to Auto/);
  assert.match(friendlyCodexError('401 Unauthorized'), /Sign in with ChatGPT/);
  assert.equal(friendlyCodexError('Something broke (see https://x.y/z)'), 'Something broke');
});

test('ChatGPT limits read like Antigravity plan usage: the 5-hour session and the week', async () => {
  const { chatgptUsageFrom } = await import('../backend/chatgpt-engine.ts');
  // The shape `codex app-server` answered with for account/rateLimits/read
  const u = chatgptUsageFrom({
    rateLimits: {
      limitId: 'codex',
      primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1797144318 },
      secondary: { usedPercent: 32, windowDurationMins: 10080, resetsAt: 1797658199 },
      planType: 'plus',
      rateLimitReachedType: 'rate_limit_reached',
    },
  })!;
  assert.equal(u.plan, 'ChatGPT Plus');
  assert.equal(u.usedPercent, 100, 'the meter shows the fullest window');
  assert.equal(u.resetTime, new Date(1797144318 * 1000).toISOString());
  assert.deepEqual(u.pools[0].windows.map((w) => [w.id, w.label, w.usedPercent, w.remainingPercent]), [
    ['five_hour', 'Session (5 hours)', 100, 0],
    ['weekly', 'Weekly', 32, 68],
  ]);
  assert.equal(chatgptUsageFrom({}), null);
  assert.equal(chatgptUsageFrom({ rateLimits: { primary: null, secondary: null } }), null);
});
