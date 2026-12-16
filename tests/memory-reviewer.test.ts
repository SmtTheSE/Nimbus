import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NimbusStore } from '../backend/store.ts';
import { MemoryBank } from '../backend/memory-bank.ts';
import {
  buildMemoryReviewPrompt,
  extractFactsDeterministic,
  MemoryReviewCursors,
  MemoryReviewer,
  parseMemoryReviewJson,
} from '../backend/memory-reviewer.ts';

async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-memrev-'));
}

test('extractFactsDeterministic learns passive preferences/stack and updates/forgets contradictions', async () => {
  const dir = await tempDir();
  try {
    const bank = new MemoryBank(dir);
    const botId = 'proj_atlas';

    // Passive user statements WITHOUT saying "remember"
    const excerpt1 = [
      { id: 'm1', role: 'user' as const, content: 'I prefer concise bullet points and no emojis. My timezone is Bangkok ICT.', createdAt: '', orchestration: null },
      { id: 'm2', role: 'assistant' as const, content: 'Got it.', createdAt: '', orchestration: null },
      { id: 'm3', role: 'user' as const, content: 'Our backend database uses Postgres 16. How do I index a JSONB column?', createdAt: '', orchestration: null },
    ];

    const ops1 = extractFactsDeterministic(excerpt1, []);
    assert.ok(ops1.some((o) => o.type === 'add' && o.inclusion === 'essential' && o.text.includes('concise bullet')));
    assert.ok(ops1.some((o) => o.type === 'add' && o.inclusion === 'essential' && o.text.includes('Bangkok')));
    assert.ok(ops1.some((o) => o.type === 'add' && o.inclusion === 'searchable' && o.text.includes('Postgres 16')));
    // Pure question sentence must NOT be saved as a memory!
    assert.ok(!ops1.some((o) => o.type === 'add' && o.text.includes('index a JSONB')));

    const snap1 = await bank.reviewSnapshot(botId);
    await bank.applyReviewOperations(botId, snap1, ops1, 'rev_1');

    // Later: user contradicts Postgres -> SQLite! Must UPDATE the existing automatic memory!
    const excerpt2 = [
      { id: 'm4', role: 'user' as const, content: 'We switched from Postgres to SQLite for local desktop builds.', createdAt: '', orchestration: null },
    ];
    const snap2 = await bank.reviewSnapshot(botId);
    const ops2 = extractFactsDeterministic(excerpt2, snap2.entries);
    assert.ok(ops2.some((o) => o.type === 'update' && o.text.includes('SQLite')), 'switch must emit update on existing Postgres memory');

    await bank.applyReviewOperations(botId, snap2, ops2, 'rev_2');
    const all = await bank.list(botId);
    assert.ok(all.some((e) => e.text.includes('SQLite')));
    assert.ok(!all.some((e) => e.text.includes('Postgres 16')), 'old Postgres 16 fact must be replaced, not duplicated');
    await bank.flush();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('MemoryReviewer persists cursors, respects interval & idle triggers, and falls back when LLM fails', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project, thread } = store.createProject({ name: 'Atlas', description: 'Project partner' });
    const bank = new MemoryBank(dir);

    const emitted: Array<{ reason: string; count: number }> = [];
    let llmCalls = 0;

    const reviewer = new MemoryReviewer({
      dataDir: dir,
      bank,
      getMessages: () => thread.messages,
      getBotProfile: () => ({ name: project.name, description: project.description }),
      interval: 3,
      idleMs: 60,
      idleMinTurns: 2,
      runLlmReview: async (_botId, prompt) => {
        llmCalls += 1;
        assert.ok(prompt.includes('<existing_memories'));
        assert.ok(prompt.includes('<chat_excerpt>'));
        // First call returns valid JSON; second call simulates LLM error -> deterministic fallback
        if (llmCalls === 1) {
          return JSON.stringify({
            operations: [
              { type: 'add', text: 'User builds Electron apps on Windows.', inclusion: 'essential' },
            ],
          });
        }
        throw new Error('simulated timeout');
      },
      onChanges: ({ reason, changes }) => emitted.push({ reason, count: changes.length }),
    });

    // Turn 1 & 2 -> triggers idle timer after 60ms!
    store.appendMessage(thread.id, { role: 'user', content: 'Building my Electron app on Windows today.' });
    reviewer.onTurnEnded(project.id, thread.id);
    store.appendMessage(thread.id, { role: 'user', content: 'Let us check build scripts.' });
    reviewer.onTurnEnded(project.id, thread.id);

    for (let i = 0; i < 40 && emitted.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(llmCalls, 1, 'idle trigger should fire after 2 turns + 60ms idle');
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].reason, 'idle');

    // Cursor must be persisted on disk -> reloading fresh MemoryReviewCursors reads it back!
    const reloadedCursors = new MemoryReviewCursors(dir);
    await reloadedCursors.load();
    assert.equal(reloadedCursors.get(project.id, thread.id), thread.messages.at(-1)!.id);

    // New message + context-reset trigger -> LLM throws -> deterministic fallback STILL captures fact!
    store.appendMessage(thread.id, { role: 'user', content: 'My timezone is Bangkok ICT and our API runs on Fastify.' });
    const res = await reviewer.onContextReset(project.id, thread.id);
    assert.equal(res.reviewed, true);
    assert.equal(res.usedLlm, false, 'should fall back gracefully to deterministic extractor on LLM error');
    assert.ok(res.changes.length >= 1);

    // Calling reviewNow immediately with no new messages must be a zero-cost no-op thanks to cursor!
    const noop = await reviewer.reviewNow(project.id, thread.id);
    assert.equal(noop.reviewed, false);
    assert.equal(noop.excerptCount, 0);

    reviewer.dispose();
    await reviewer.cursors.flush();
    await bank.flush();
    await store.saveNow();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('parseMemoryReviewJson and buildMemoryReviewPrompt reject malformed JSON and redact secrets', () => {
  assert.equal(parseMemoryReviewJson('not json'), null);
  const parsed = parseMemoryReviewJson('Here is the JSON:\n{"operations":[{"type":"add","text":"User prefers dark mode.","inclusion":"essential"}]}');
  assert.equal(parsed?.length, 1);
  assert.equal(parsed?.[0].type, 'add');

  const fakeStripeKey = ['sk', 'live', '1234567890abcdefghijklmnop'].join('_');
  const prompt = buildMemoryReviewPrompt(
    { name: 'Atlas' },
    { botId: 'b1', epoch: 0, limit: 200, essentialBytes: 0, entries: [] },
    [{ id: '1', role: 'user', content: `My key is ${fakeStripeKey}`, createdAt: '', orchestration: null }],
  );
  assert.ok(!prompt.includes('1234567890abcdefghijklmnop'), 'review prompt must redact secrets before sending to any LLM');
});
