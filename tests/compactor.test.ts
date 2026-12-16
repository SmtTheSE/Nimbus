import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NimbusStore } from '../backend/store.ts';
import {
  activeUncompactedSpan,
  compactThreadContext,
  distillMessagesDeterministic,
  estimateMessagesTokens,
  extractFilePaths,
  extractKeywords,
  formatTopicCardMarkdown,
  listTopicCards,
  parseTopicCardMarkdown,
} from '../backend/context-compactor.ts';

async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-compactor-'));
}

test('extractFilePaths and extractKeywords capture code files and domain terms without noise', () => {
  const msgs = [
    {
      id: 'm1',
      role: 'user' as const,
      content: 'Fix the Stripe webhook signature check in backend/billing/webhook.ts and src/Checkout.tsx',
      createdAt: '2026-12-14T10:00:00Z',
      orchestration: null,
    },
    {
      id: 'm2',
      role: 'assistant' as const,
      content: 'Updated backend/billing/webhook.ts to verify Stripe HMAC signatures before parsing JSON.',
      createdAt: '2026-12-14T10:01:00Z',
      orchestration: null,
    },
  ];
  const files = extractFilePaths(msgs);
  assert.ok(files.includes('backend/billing/webhook.ts'));
  assert.ok(files.includes('src/Checkout.tsx'));

  const keywords = extractKeywords(msgs.map((m) => m.content).join('\n'));
  assert.ok(keywords.includes('stripe'));
  assert.ok(keywords.includes('webhook'));
  assert.ok(!keywords.includes('the'));
});

test('TopicCard markdown round-trips cleanly through formatTopicCardMarkdown and parseTopicCardMarkdown', () => {
  const raw = formatTopicCardMarkdown({
    id: '2026-12-14-stripe-webhooks-ab12',
    botId: 'proj_code_lab',
    topic: 'Stripe Webhooks',
    slug: 'stripe-webhooks',
    status: 'completed',
    keywords: ['stripe', 'webhook', 'hmac'],
    files: ['backend/billing/webhook.ts'],
    handover: 'handovers/proj_code_lab/2026-12-14.md',
    messageCount: 12,
    updatedAt: '2026-12-14T12:00:00.000Z',
    summary: 'Verified HMAC signatures on raw request bodies.',
    decisions: ['Switched express body parser to raw buffer for /webhook route'],
  });
  const parsed = parseTopicCardMarkdown(raw);
  assert.ok(parsed);
  assert.equal(parsed.id, '2026-12-14-stripe-webhooks-ab12');
  assert.equal(parsed.topic, 'Stripe Webhooks');
  assert.equal(parsed.status, 'completed');
  assert.deepEqual(parsed.keywords, ['stripe', 'webhook', 'hmac']);
  assert.deepEqual(parsed.files, ['backend/billing/webhook.ts']);
  assert.equal(parsed.messageCount, 12);
  assert.match(parsed.summary, /HMAC signatures/);
  assert.equal(parsed.decisions.length, 1);
});

test('compactThreadContext writes handover + topic card + divider and supports LLM summarizer fallback', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project, thread } = store.createProject({ name: 'Builder' });

    store.appendMessage(thread.id, { role: 'user', content: 'Let us design the Redis rate limiter in backend/rate-limit.ts using sliding window counters.' });
    store.appendMessage(thread.id, { role: 'assistant', content: 'Decided to use Redis ZSET sliding window in backend/rate-limit.ts with 100 req/min default.' });
    store.appendMessage(thread.id, { role: 'user', content: 'Add unit tests and confirm Redis failover returns fail-open.' });
    store.appendMessage(thread.id, { role: 'assistant', content: 'Created tests/rate-limit.test.ts and configured fail-open when Redis is unreachable.' });

    assert.ok(estimateMessagesTokens(thread.messages) > 50);

    // 1. Test compaction with failing LLM callback (must gracefully fall back to deterministic)
    const res1 = await compactThreadContext({
      dataDir: dir,
      botId: project.id,
      botName: project.name,
      thread,
      reason: 'context-full',
      summarizeWithLlm: async () => {
        throw new Error('simulated transient LLM timeout');
      },
      appendDivider: (tid, content, kind, meta) => store.appendSystemDivider(tid, content, kind, meta),
      now: () => new Date('2026-12-14T15:00:00.000Z'),
    });

    assert.equal(res1.compacted, true);
    assert.equal(res1.compactedMessages, 4);
    assert.ok(res1.cardPath);
    assert.ok(res1.handoverPath);
    assert.equal(res1.divider?.kind, 'compaction');
    assert.ok(res1.checkpointSummary.includes('Redis'));
    assert.equal(activeUncompactedSpan(thread.messages).length, 0);

    // Verify files actually exist on disk
    const cardRaw = await fs.readFile(res1.cardPath!, 'utf8');
    assert.match(cardRaw, /backend\/rate-limit\.ts/);
    const handoverRaw = await fs.readFile(res1.handoverPath!, 'utf8');
    assert.match(handoverRaw, /sliding window counters/);

    // 2. Continue chatting, then test topic-break with working LLM callback
    store.appendMessage(thread.id, { role: 'user', content: 'Switch to building the PostgreSQL backup script in scripts/pg-backup.sh' });
    store.appendMessage(thread.id, { role: 'assistant', content: 'Created scripts/pg-backup.sh with gzip rotation to S3.' });

    const res2 = await compactThreadContext({
      dataDir: dir,
      botId: project.id,
      botName: project.name,
      thread,
      reason: 'manual',
      topicTitle: 'Mobile Push Notifications',
      summarizeWithLlm: async () => ({
        topic: 'PostgreSQL S3 Backups',
        summary: 'Built nightly pg_dump script with gzip and S3 lifecycle rotation.',
        decisions: ['Store encrypted dumps in s3://backups/pg for 30 days'],
        keywords: ['postgres', 'pg_dump', 's3', 'backup'],
      }),
      appendDivider: (tid, content, kind, meta) => store.appendSystemDivider(tid, content, kind, meta),
      now: () => new Date('2026-12-14T16:00:00.000Z'),
    });

    assert.equal(res2.compacted, true);
    assert.equal(res2.compactedMessages, 2);
    assert.equal(res2.divider?.kind, 'topic-break');
    assert.equal(res2.card?.topic, 'PostgreSQL S3 Backups');
    assert.equal(res2.card?.status, 'completed');
    assert.equal(thread.activeTopic, 'Mobile Push Notifications');

    // Both cards should be discoverable via listTopicCards, newest first
    const cards = await listTopicCards(dir, project.id);
    assert.equal(cards.length, 2);
    assert.equal(cards[0].topic, 'PostgreSQL S3 Backups');
    await store.saveNow();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('distillMessagesDeterministic returns sensible summary even for 1-turn spans', () => {
  const d = distillMessagesDeterministic([
    { id: 'u1', role: 'user', content: 'Explain Kubernetes pod eviction', createdAt: '', orchestration: null },
  ]);
  assert.ok(d.topic.includes('Kubernetes'));
  assert.ok(d.keywords.includes('kubernetes'));
});
