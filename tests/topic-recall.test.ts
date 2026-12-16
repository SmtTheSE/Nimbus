import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NimbusStore } from '../backend/store.ts';
import { compactThreadContext } from '../backend/context-compactor.ts';
import {
  detectTopicShift,
  extractNewTopicTitle,
  formatRecalledTopicsBlock,
  recallRelevantTopics,
  scoreTopicCards,
} from '../backend/topic-recall.ts';

async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-recall-'));
}

test('scoreTopicCards retrieves only matching project cards and stays silent on unrelated prompts', () => {
  const cards = [
    {
      id: '2026-12-10-stripe-billing',
      botId: 'bot1',
      topic: 'Stripe Subscription Billing',
      slug: 'stripe-billing',
      status: 'completed' as const,
      keywords: ['stripe', 'webhook', 'invoice', 'subscription', 'checkout'],
      files: ['backend/billing/webhook.ts', 'src/Pricing.tsx'],
      handover: 'handovers/bot1/stripe.md',
      messageCount: 16,
      updatedAt: '2026-12-10T10:00:00.000Z',
      summary: 'Implemented Stripe checkout and HMAC webhook validation.',
      decisions: ['Use raw body buffer for Stripe webhook signature verification'],
    },
    {
      id: '2026-12-12-ios-push',
      botId: 'bot1',
      topic: 'iOS APNs Push Notifications',
      slug: 'ios-push',
      status: 'completed' as const,
      keywords: ['apns', 'ios', 'swift', 'notifications', 'device-token'],
      files: ['ios/PushManager.swift'],
      handover: 'handovers/bot1/apns.md',
      messageCount: 12,
      updatedAt: '2026-12-12T10:00:00.000Z',
      summary: 'Configured APNs p8 signing key and silent push notifications.',
      decisions: ['Store p8 key in Keychain'],
    },
  ];

  // Query about Stripe webhook -> recalls Stripe card only
  const r1 = scoreTopicCards('The Stripe webhook in webhook.ts is returning 400 on invoice events', cards, {
    now: () => new Date('2026-12-14T10:00:00.000Z'),
  });
  assert.equal(r1.length, 1);
  assert.equal(r1[0].card.slug, 'stripe-billing');
  assert.ok(formatRecalledTopicsBlock(r1).includes('<recalled_topics>'));

  // Query about unrelated topic -> 0 cards injected (no context bloat!)
  const r2 = scoreTopicCards('Write a poem about autumn leaves in Kyoto', cards, {
    now: () => new Date('2026-12-14T10:00:00.000Z'),
  });
  assert.equal(r2.length, 0);
  assert.equal(formatRecalledTopicsBlock(r2), '');
});

test('detectTopicShift fires on explicit project transitions and idle unrelated shifts, never on follow-ups', () => {
  const baseSpan = [
    { id: '1', role: 'user' as const, content: 'Build a Postgres migrations runner in backend/db/migrate.ts', createdAt: '2026-12-14T08:00:00Z', orchestration: null },
    { id: '2', role: 'assistant' as const, content: 'Created backend/db/migrate.ts with advisory locks.', createdAt: '2026-12-14T08:02:00Z', orchestration: null },
    { id: '3', role: 'user' as const, content: 'Add rollback support to migrate.ts', createdAt: '2026-12-14T08:05:00Z', orchestration: null },
    { id: '4', role: 'assistant' as const, content: 'Added down migrations and checksum verification.', createdAt: '2026-12-14T08:06:00Z', orchestration: null },
  ];

  // Short follow-up -> never shift
  assert.equal(detectTopicShift('yes, do it', baseSpan, { now: () => new Date('2026-12-14T14:00:00Z') }).shifted, false);

  // Same topic even after 4 hours -> never shift
  assert.equal(
    detectTopicShift('Let us add dry-run logging to migrate.ts for Postgres rollbacks', baseSpan, {
      now: () => new Date('2026-12-14T14:00:00Z'),
    }).shifted,
    false,
  );

  // Explicit cue immediately -> shift with clean stripped title!
  const explicit = detectTopicShift(
    "We're done with Postgres migrations, now let's build the Tailwind landing page.",
    baseSpan,
    { now: () => new Date('2026-12-14T08:10:00Z') },
  );
  assert.equal(explicit.shifted, true);
  assert.equal(explicit.reason, 'explicit-cue');
  assert.equal(explicit.suggestedTopic, 'Build the Tailwind landing page');
  assert.equal(
    extractNewTopicTitle("We're done with Orion webhook retries, now let's plan a 3-day Kyoto coffee itinerary."),
    'Plan a 3-day Kyoto coffee itinerary',
  );

  // Long idle gap (4h) + totally unrelated domain -> shift!
  const idle = detectTopicShift(
    'Design a Figma onboarding carousel with animated SVG clouds for marketing',
    baseSpan,
    { now: () => new Date('2026-12-14T12:30:00Z') },
  );
  assert.equal(idle.shifted, true);
  assert.equal(idle.reason, 'idle-mismatch');

  // Same unrelated prompt ONLY 10 minutes later without explicit cue -> conservative (no false trigger)
  const soon = detectTopicShift(
    'Design a Figma onboarding carousel with animated SVG clouds for marketing',
    baseSpan,
    { now: () => new Date('2026-12-14T08:16:00Z') },
  );
  assert.equal(soon.shifted, false);
});

test('End-to-end Project A -> Project B -> Recall Project A simulation on disk', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project, thread } = store.createProject({ name: 'GrokStyleBot' });

    // Project A: Auth system
    store.appendMessage(thread.id, { role: 'user', content: 'Implement OAuth2 PKCE login in backend/auth/pkce.ts' });
    store.appendMessage(thread.id, { role: 'assistant', content: 'Created backend/auth/pkce.ts with SHA-256 code_challenge and Redis verifier store.' });

    // User finishes Project A and starts Project B
    const shift = detectTopicShift("We're done with OAuth2 PKCE, now let's build the video transcoder", thread.messages);
    assert.equal(shift.shifted, true);

    await compactThreadContext({
      dataDir: dir,
      botId: project.id,
      botName: project.name,
      thread,
      reason: 'topic-shift',
      topicTitle: 'Video Transcoder',
      appendDivider: (tid, content, kind, meta) => store.appendSystemDivider(tid, content, kind, meta),
      now: () => new Date('2026-12-14T10:00:00.000Z'),
    });

    // While working on Project B (video transcoder), Project A is NOT recalled (0 bloat!)
    const duringB = await recallRelevantTopics(dir, project.id, 'Configure FFmpeg H.265 CRF 23 encoding presets');
    assert.equal(duringB.length, 0);

    // Later, user mentions PKCE again -> Project A card is automatically recalled!
    const backToA = await recallRelevantTopics(dir, project.id, 'Wait, how did we store the PKCE code_challenge in pkce.ts?');
    assert.equal(backToA.length, 1);
    assert.ok(backToA[0].card.files.includes('backend/auth/pkce.ts'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
