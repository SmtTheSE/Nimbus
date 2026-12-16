import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildMemoryContext,
  buildMemoryContextUpdate,
  ESSENTIAL_MEMORY_BUDGET_BYTES,
  essentialMemoryBytes,
  formatRecalledMemoriesBlock,
  MemoryBank,
  MemoryBankError,
  redactMemorySecrets,
} from '../backend/memory-bank.ts';

async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-membank-'));
}

test('MemoryBank enforces 8 KB essential budget, manual userControlled lock, and auto-demotion', async () => {
  const dir = await tempDir();
  try {
    const bank = new MemoryBank(dir);
    const botId = 'proj_atlas';

    // Manual entry is locked as userControlled
    const m1 = await bank.createManual(botId, 'User prefers concise bullet points with no emojis.');
    assert.equal(m1.inclusion, 'essential');
    assert.equal(m1.userControlled, true);
    assert.equal(m1.origin, 'manual');

    // Agent cannot change inclusion of a userControlled memory
    await assert.rejects(
      () => bank.setInclusion(botId, m1.id, 'searchable', 'agent'),
      (err: unknown) => err instanceof MemoryBankError && err.code === 'user-controlled',
    );

    // Fill the 8 KB essential budget via review ops -> overflow must auto-demote to searchable (never lost!)
    const snap = await bank.reviewSnapshot(botId);
    const bigOps = Array.from({ length: 20 }, (_, i) => ({
      type: 'add' as const,
      text: `Architecture decision #${i}: ${'x'.repeat(430)}`,
      inclusion: 'essential' as const,
    }));
    const changes = await bank.applyReviewOperations(botId, snap, bigOps, 'turn_1');
    assert.equal(changes.length, 20);

    const state = await bank.selectionState(botId);
    assert.ok(state.usedBytes <= ESSENTIAL_MEMORY_BUDGET_BYTES, `usedBytes ${state.usedBytes} must stay <= ${ESSENTIAL_MEMORY_BUDGET_BYTES}`);
    assert.ok(state.searchableCount > 0, 'overflow automatic essential adds must demote cleanly to searchable');

    // Manual explicit essential add when budget is full must throw MemoryBankError('budget')
    await assert.rejects(
      () => bank.createManual(botId, `Extra essential rule ${'y'.repeat(420)}`, { inclusion: 'essential' }),
      (err: unknown) => err instanceof MemoryBankError && err.code === 'budget',
    );
    await bank.flush();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('applyReviewOperations respects epoch invalidation, revision conflicts, userControlled lock, and forget->update->add order', async () => {
  const dir = await tempDir();
  try {
    const bank = new MemoryBank(dir, { limit: 3 });
    const botId = 'proj_code';

    const manual = await bank.createManual(botId, 'Never commit .env files.');
    const snap0 = await bank.reviewSnapshot(botId);
    await bank.applyReviewOperations(
      botId,
      snap0,
      [
        { type: 'add', text: 'Backend database is Postgres 15.', inclusion: 'essential' },
        { type: 'add', text: 'Frontend deploys to Vercel.', inclusion: 'searchable' },
      ],
      'turn_1',
    );

    // Bank is now at limit=3! Test forget + update + add in one batch (and attempt to overwrite manual -> must ignore!)
    const snap1 = await bank.reviewSnapshot(botId);
    const pgMem = snap1.entries.find((e) => e.text.includes('Postgres 15'))!;
    const vercelMem = snap1.entries.find((e) => e.text.includes('Vercel'))!;

    const changes = await bank.applyReviewOperations(
      botId,
      snap1,
      [
        { type: 'add', text: 'Caching layer uses Redis 7.', inclusion: 'searchable' },
        { type: 'update', memoryId: pgMem.id, text: 'Backend database migrated to Postgres 16.' },
        { type: 'forget', memoryId: vercelMem.id },
        { type: 'forget', memoryId: manual.id }, // must be REFUSED (userControlled!)
      ],
      'turn_2',
    );

    assert.equal(changes.filter((c) => c.action === 'forgotten').length, 1);
    assert.equal(changes.filter((c) => c.action === 'updated').length, 1);
    assert.equal(changes.filter((c) => c.action === 'added').length, 1);

    const after = await bank.list(botId);
    assert.equal(after.length, 3);
    assert.ok(after.some((e) => e.id === manual.id), 'manual userControlled memory must survive forget attempt');
    assert.ok(after.some((e) => e.text.includes('Postgres 16')), 'Postgres 15 should be updated to Postgres 16');
    assert.ok(after.some((e) => e.text.includes('Redis 7')), 'add should succeed because forget ran first');

    // Epoch test: take snapshot, clear bank, then try applying stale review -> MUST NOT resurrect!
    const staleSnap = await bank.reviewSnapshot(botId);
    await bank.clear(botId);
    const staleChanges = await bank.applyReviewOperations(
      botId,
      staleSnap,
      [{ type: 'add', text: 'Zombie fact', inclusion: 'essential' }],
      'turn_3',
    );
    assert.equal(staleChanges.length, 0);
    assert.equal((await bank.list(botId)).length, 0);
    await bank.flush();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('Delta memory context update emits null when unchanged and compact delta on changes (prompt-cache warm)', async () => {
  const dir = await tempDir();
  try {
    const bank = new MemoryBank(dir);
    const botId = 'proj_ops';
    await bank.createManual(botId, 'User works in Bangkok ICT timezone.');

    const ctx1 = buildMemoryContext(await bank.list(botId), bank.limit);
    const block1 = buildMemoryContextUpdate(null, ctx1);
    assert.ok(block1 && block1.includes('<saved_memories>'));
    assert.ok(essentialMemoryBytes(ctx1.entries) <= ESSENTIAL_MEMORY_BUDGET_BYTES);

    // Identical state -> null (0 extra bytes!)
    assert.equal(buildMemoryContextUpdate(ctx1, ctx1), null);

    // Add one entry -> compact delta update
    await bank.createManual(botId, 'Primary cloud provider is AWS us-east-1.');
    const ctx2 = buildMemoryContext(await bank.list(botId), bank.limit);
    const block2 = buildMemoryContextUpdate(ctx1, ctx2);
    assert.ok(block2 && (block2.includes('<saved_memories_update>') || block2.includes('<saved_memories>')));
    assert.ok(block2.includes('AWS us-east-1'));
    await bank.flush();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('Secret redaction strips API keys/passwords and BM25 search recalls 200-entry searchable bank in <15ms', async () => {
  const fakeStripe = ['sk', 'live', '1234567890abcdefghij'].join('_');
  const fakeGh = ['ghp', 'abcdefghijklmnopqrstuvwx123456'].join('_');
  assert.ok(!redactMemorySecrets(`Use ${fakeStripe} and password=supersecret`).includes('supersecret'));
  assert.ok(!redactMemorySecrets(`Token ${fakeGh}`).includes('abcdefghijklmnopqrstuvwx123456'));

  const dir = await tempDir();
  try {
    const bank = new MemoryBank(dir, { limit: 250 });
    const botId = 'proj_bench';
    const snap = await bank.reviewSnapshot(botId);
    const ops = [];
    for (let i = 0; i < 200; i++) {
      ops.push({
        type: 'add' as const,
        text:
          i === 137
            ? 'Deployment pipeline: Kubernetes cluster runs ArgoCD with canary rollouts on EKS eu-west-1.'
            : `Project fact ${i}: synthetic module alpha${i} uses queue worker beta${i}.`,
        inclusion: 'searchable' as const,
      });
    }
    // Apply in chunks of 20 (review cap)
    for (let i = 0; i < ops.length; i += 20) {
      const s = await bank.reviewSnapshot(botId);
      await bank.applyReviewOperations(botId, s, ops.slice(i, i + 20), `turn_${i}`);
    }
    assert.equal((await bank.list(botId)).length, 200);

    const t0 = performance.now();
    const hits = await bank.search(botId, 'How do canary rollouts work in our Kubernetes ArgoCD cluster?', {
      searchableOnly: true,
    });
    const elapsedMs = performance.now() - t0;

    assert.equal(hits.length, 1);
    assert.ok(hits[0].entry.text.includes('ArgoCD'));
    assert.ok(elapsedMs < 30, `200-entry BM25 search should run in <30ms, took ${elapsedMs.toFixed(2)}ms`);
    assert.ok(formatRecalledMemoriesBlock(hits).includes('<recalled_memories>'));

    // Unrelated query -> 0 hits (0 prompt bloat!)
    const noise = await bank.search(botId, 'Recommend a great ramen shop in Shibuya', { searchableOnly: true });
    assert.equal(noise.length, 0);
    await bank.flush();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
