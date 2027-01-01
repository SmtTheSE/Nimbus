import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { plainReply } from '../shared/plain-reply.ts';
import { findDisallowedJargon, buildJargonRewritePrompt } from '../shared/jargon.ts';
import { buildReplyRewriteRequest } from '../shared/reply-rewrite.ts';
import { NimbusStore } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import type { Message } from '../backend/store.ts';

test('plainReply strips markdown bold, italic, and headings while keeping words', () => {
  const input = '## Summary\n\nThis is **very important** and *also* __underlined__ with _emphasis_.';
  assert.equal(
    plainReply(input),
    'Summary\n\nThis is very important and also underlined with emphasis.',
  );
});

test('plainReply converts em dashes, en dashes, and spaced hyphens to commas or full stops', () => {
  assert.equal(plainReply('All done — your calendar is updated.'), 'All done, your calendar is updated.');
  assert.equal(plainReply('Meetings are 2 – 3 pm –'), 'Meetings are 2, 3 pm.');
  assert.equal(plainReply('Checked your inbox - nothing urgent.'), 'Checked your inbox, nothing urgent.');
});

test('plainReply unescapes literal newlines and quotes and strips stray backslashes', () => {
  const input = 'Line one\\nLine two with \\"quotes\\" and \\*stars\\*\\\\';
  assert.equal(plainReply(input), 'Line one\nLine two with "quotes" and stars');
});

test('plainReply drops Next action and TL;DR leftover headers', () => {
  const input = [
    'TL;DR',
    'Your flight leaves at 3:15 PM.',
    'Next action (< 1 min): Check in online.',
  ].join('\n');
  assert.equal(plainReply(input), 'Your flight leaves at 3:15 PM.');

  assert.equal(plainReply('TL;DR: Rain starts at 4 PM.'), 'Rain starts at 4 PM.');
});

test('plainReply renders markdown bullet lists as "• " and collapses extra blank lines', () => {
  const input = 'Steps:\n\n\n\n- Open Settings\n* Click Save\n+ Close the window';
  assert.equal(
    plainReply(input),
    'Steps:\n\n• Open Settings\n• Click Save\n• Close the window',
  );
});

test('plainReply preserves fenced code blocks, inline code, and URLs untouched', () => {
  const input = [
    'Here is **your** link: https://example.com/a_b-c?x=1&y=2 — check it out.',
    'And a report link [Open report](nimbus://report/rep_123_abc).',
    'Run `npm run build -- --flag` or:',
    '```js',
    'const msg = "hello\\nworld"; // **keep** — untouched',
    '```',
  ].join('\n');

  const out = plainReply(input);
  assert.ok(out.includes('https://example.com/a_b-c?x=1&y=2'));
  assert.ok(out.includes('nimbus://report/rep_123_abc'));
  assert.ok(out.includes('`npm run build -- --flag`'));
  assert.ok(out.includes('const msg = "hello\\nworld"; // **keep** — untouched'));
  assert.ok(out.includes('Here is your link: https://example.com/a_b-c?x=1&y=2, check it out.'));
});

test('findDisallowedJargon flags technical terms unless the user used them first', () => {
  const reply = 'The MCP server returned a JSON payload from the API endpoint at C:\\Users\\me\\file.txt using gemini-2.5-flash.';
  const found = findDisallowedJargon(reply, 'Did my email send?');
  assert.ok(found.includes('MCP'));
  assert.ok(found.includes('server'));
  assert.ok(found.includes('JSON'));
  assert.ok(found.includes('payload'));
  assert.ok(found.includes('API'));
  assert.ok(found.includes('endpoint'));
  assert.ok(found.includes('gemini-2.5-flash'));
  assert.ok(found.some((w) => w.includes('C:\\Users\\me\\file.txt')));

  // If the user used "API" and "JSON", those are allowed
  const foundWhenUserUsed = findDisallowedJargon('The API returned JSON.', 'Check if the API returns JSON');
  assert.deepEqual(foundWhenUserUsed, []);

  // URLs do not trigger false positives
  assert.deepEqual(findDisallowedJargon('Open https://example.com/api/v1/server', 'Give me the link'), []);

  // Rewrite prompt mentions the detected terms
  const prompt = buildJargonRewritePrompt(reply, found);
  assert.match(prompt, /everyday words/i);
  assert.match(prompt, /MCP/);
});

test('Shorter rewrite replaces assistant reply in place with Undo and creates no user message', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-shorter-test-'));
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const thread = store.getState().threads[0];
    const origUser = store.appendMessage(thread.id, { role: 'user', content: 'Explain photosynthesis.' })!;
    const origAssistant = store.appendMessage(thread.id, {
      role: 'assistant',
      content: 'Plants use sunlight, water, and air to make their own food and release oxygen into the air.',
    })!;

    const request = buildReplyRewriteRequest(
      thread.messages.map(({ id, role, content }) => ({ id, role, content })),
      origAssistant.id,
      'shorter',
    )!;
    const runner = Object.assign(Object.create(NimbusOrchestrator.prototype), {
      messageQueue: { snapshot: (threadId: string) => ({ threadId, paused: false, items: [] }) },
      store,
      emit: () => true,
      setMascotState: () => {},
      mcpHub: { getAllTools: () => [] },
      ...({ leadThreads: new Set(), leadGoals: new Map(), answers: new Map() } as Record<string, unknown>),
      teams: { fromOrigin: () => undefined, noteFor: () => '' },
      handoffs: { targetsFor: () => [], fromUser: () => null, fromReply: () => {}, landed: () => {}, outstanding: () => [] },
      reports: { publishFromReply: (t: string) => ({ text: t }) },
      _prepNote: async () => '',
      _runAutonomousLlmLoop: async () => '**Plants** turn sunlight, water, and air into food — and release oxygen.',
    }) as NimbusOrchestrator;

    store.updateSettings({ provider: 'ollama', model: 'default' });
    const res = await runner.runPrompt({
      prompt: request.prompt,
      projectId: thread.projectId,
      threadId: thread.id,
      replaceMessageId: origAssistant.id,
      rewriteMode: 'shorter',
    });

    assert.equal(res.ok, true);
    assert.equal(res.userMsg, null);
    // Still only the original 2 messages — no fake user bubble!
    assert.equal(thread.messages.length, 2);
    assert.equal(thread.messages[0].id, origUser.id);
    assert.equal(thread.messages[1].id, origAssistant.id);
    assert.equal(thread.messages[1].content, 'Plants turn sunlight, water, and air into food, and release oxygen.');
    assert.equal(thread.messages[1].previousContent, 'Plants use sunlight, water, and air to make their own food and release oxygen into the air.');
    assert.equal(thread.messages[1].rewriteMode, 'shorter');

    // Undo restores the original text cleanly
    const restored = store.undoMessageRewrite(thread.id, origAssistant.id);
    assert.ok(restored);
    assert.equal(thread.messages[1].content, 'Plants use sunlight, water, and air to make their own food and release oxygen into the air.');
    assert.equal(thread.messages[1].previousContent, undefined);
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('one-time jargon rewrite runs quietly once and falls back to cleaned original on failure', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-jargon-test-'));
  try {
    const store = new NimbusStore(dir);
    await store.load();
    store.updateSettings({ provider: 'ollama', model: 'default' });
    const thread = store.getState().threads[0];
    let rewriteCalls = 0;

    const runner = Object.assign(Object.create(NimbusOrchestrator.prototype), {
      messageQueue: { snapshot: (threadId: string) => ({ threadId, paused: false, items: [] }) },
      store,
      emit: () => true,
      setMascotState: () => {},
      mcpHub: { getAllTools: () => [], getSnapshot: () => ({ servers: [] }) },
      ...({ leadThreads: new Set(), leadGoals: new Map(), answers: new Map() } as Record<string, unknown>),
      teams: { fromOrigin: () => undefined, noteFor: () => '' },
      handoffs: { targetsFor: () => [], fromUser: () => null, fromReply: () => {}, landed: () => {}, outstanding: () => [] },
      reports: { publishFromReply: (t: string) => ({ text: t }) },
      _connectedNames: async () => [],
      _prepNote: async () => '',
      _runAutonomousLlmLoop: async () => '**Done!** The MCP server returned a JSON payload from the API endpoint.',
      _rewriteJargonOnce: async () => {
        rewriteCalls += 1;
        return 'All set — I checked your account and everything looks good.';
      },
    }) as NimbusOrchestrator;

    const res = await runner.runPrompt({ prompt: 'Check my account', projectId: thread.projectId, threadId: thread.id });
    assert.equal(res.ok, true);
    assert.equal(rewriteCalls, 1);
    assert.equal(res.assistantMsg?.content, 'All set, I checked your account and everything looks good.');

    // If rewrite returns null (failure), fall back to cleaned original
    (runner as unknown as { _rewriteJargonOnce: () => Promise<null> })._rewriteJargonOnce = async () => null;
    const res2 = await runner.runPrompt({ prompt: 'Check again', projectId: thread.projectId, threadId: thread.id });
    assert.equal(res2.ok, true);
    assert.equal((res2.assistantMsg as Message).content, 'Done! The MCP server returned a JSON payload from the API endpoint.');
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
