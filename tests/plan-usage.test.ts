import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatReset, formatUsagePercent, parsePlanUsage, usageHasPercent, usageTone } from '../shared/plan-usage.ts';

const NOW = new Date('2026-12-03T16:00:00Z');

/** Shape returned by the local language server's RetrieveUserQuotaSummary. */
const summary = {
  response: {
    groups: [
      {
        displayName: 'Gemini Models',
        buckets: [
          {
            bucketId: 'gemini-weekly',
            displayName: 'Weekly Limit Remaining',
            description: 'You have used some of your weekly limit, it will fully refresh in 4 days, 15 hours.',
            window: 'weekly',
            remainingFraction: 0.5970773,
            resetTime: '2026-12-08T06:53:46Z',
          },
          {
            bucketId: 'gemini-5h',
            displayName: 'Five Hour Limit Remaining',
            window: '5h',
            remainingFraction: 1,
            resetTime: '2026-12-03T20:51:34Z',
          },
        ],
      },
      {
        displayName: 'Claude and GPT models',
        buckets: [
          { bucketId: '3p-weekly', displayName: 'Weekly Limit Remaining', window: 'weekly', remainingFraction: 1 },
          { bucketId: '3p-5h', displayName: 'Five Hour Limit Remaining', window: '5h', remainingFraction: 1 },
        ],
      },
    ],
  },
};

test('summary: used percent is what remains subtracted from full, headline is the fullest window', () => {
  const usage = parsePlanUsage(summary, 'summary', NOW);
  assert.ok(usage);
  assert.equal(usage.source, 'summary');
  assert.equal(usage.usedPercent, 40.3);
  assert.equal(usage.remainingPercent, 59.7);
  assert.equal(usage.resetTime, '2026-12-08T06:53:46.000Z');
  assert.equal(usage.pools[0].label, 'Gemini Models');
  assert.deepEqual(
    usage.pools[0].windows.map((w) => [w.label, w.usedPercent, w.remainingPercent]),
    [
      ['Weekly', 40.3, 59.7],
      ['5 hour', 0, 100],
    ],
  );
  assert.equal(usage.pools[0].windows[0].detail?.startsWith('You have used some'), true);
  assert.equal(usage.pools[1].label, 'Claude and GPT models');
  assert.equal(usage.pools[1].windows[0].resetTime, null);
  assert.equal(usage.pools[1].windows[0].usedPercent, 0);
  assert.equal(usageHasPercent(usage), true);
});

test('a missing fraction stays unknown and does not become 0%', () => {
  const usage = parsePlanUsage(
    {
      response: {
        groups: [
          {
            displayName: 'Gemini Models',
            buckets: [
              { bucketId: 'gemini-weekly', window: 'weekly', resetTime: '2026-12-08T06:53:46Z' },
              { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.5 },
            ],
          },
        ],
      },
    },
    'summary',
    NOW,
  );
  assert.ok(usage);
  assert.equal(usage.pools[0].windows[0].usedPercent, null);
  assert.equal(usage.pools[0].windows[0].remainingPercent, null);
  assert.equal(usage.usedPercent, 50);
  assert.equal(formatUsagePercent(null), '—');
});

test('a disabled bucket is not shown as full, even when its fraction is 1', () => {
  const usage = parsePlanUsage(
    {
      groups: [
        {
          display_name: 'Claude and GPT models',
          buckets: [
            { bucket_id: '3p-weekly', window: 'weekly', remaining_fraction: 0, reset_time: '2026-12-08T00:00:00Z' },
            { bucket_id: '3p-5h', window: '5h', remaining_fraction: 1, disabled: true },
          ],
        },
      ],
    },
    'summary',
    NOW,
  );
  assert.ok(usage);
  assert.equal(usage.usedPercent, 100);
  assert.equal(usage.remainingPercent, 0);
  assert.equal(usage.pools[0].windows[1].disabled, true);
  assert.equal(usage.pools[0].windows[1].usedPercent, null);
});

test('a number outside 0–1 is ignored instead of turned into thousands of percent', () => {
  const usage = parsePlanUsage(
    { response: { groups: [{ displayName: 'Gemini Models', buckets: [{ window: 'weekly', remainingFraction: 91 }] }] } },
    'summary',
    NOW,
  );
  assert.ok(usage);
  assert.equal(usage.usedPercent, null);
  assert.equal(usageHasPercent(usage), false);
});

test('an empty summary is no usage, not a row of zeros', () => {
  assert.equal(parsePlanUsage({}, 'summary', NOW), null);
  assert.equal(parsePlanUsage({ response: { groups: [] } }, 'summary', NOW), null);
});

test('GetUserStatus groups models that share a pool and does not invent a 5-hour window', () => {
  const usage = parsePlanUsage(
    {
      userStatus: {
        planStatus: { planInfo: { planName: 'Pro' } },
        cascadeModelConfigData: {
          clientModelConfigs: [
            { modelId: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)', quotaInfo: { remainingFraction: 0.4, resetTime: '2026-12-04T00:00:00Z' } },
            { modelId: 'gemini-4-neon-low', quotaInfo: { remainingFraction: 0.9 } },
            { modelId: 'claude-sonnet-5-5-medium', quotaInfo: { remainingFraction: 0.2, resetTime: '2026-12-04T01:00:00Z' } },
            { modelId: 'gpt-oss', quotaInfo: {} },
          ],
        },
      },
    },
    'user_status',
    NOW,
  );
  assert.ok(usage);
  assert.equal(usage.plan, 'Pro');
  assert.equal(usage.source, 'user_status');
  assert.equal(usage.pools[0].label, 'Gemini');
  assert.equal(usage.pools[0].windows.length, 1);
  assert.equal(usage.pools[0].windows[0].label, 'Quota');
  assert.equal(usage.pools[0].windows[0].usedPercent, 60);
  assert.equal(usage.pools[1].label, 'Claude and GPT');
  assert.equal(usage.pools[1].windows[0].usedPercent, 80);
  assert.equal(usage.usedPercent, 80);
});

test('a real zero remaining is 100% used', () => {
  const usage = parsePlanUsage(
    { response: { groups: [{ displayName: 'Gemini Models', buckets: [{ window: 'weekly', remainingFraction: 0 }] }] } },
    'summary',
    NOW,
  );
  assert.equal(usage?.usedPercent, 100);
  assert.equal(usage?.remainingPercent, 0);
});

test('nested remainingFraction and a timestamp object still parse', () => {
  const usage = parsePlanUsage(
    {
      response: {
        groups: [
          {
            displayName: 'Gemini Models',
            buckets: [{ window: 'weekly', remaining: { remainingFraction: 0.25 }, resetTime: { seconds: 1765200000 } }],
          },
        ],
      },
    },
    'summary',
    NOW,
  );
  assert.equal(usage?.usedPercent, 75);
  assert.equal(usage?.resetTime, new Date(1765200000 * 1000).toISOString());
});

test('reset copy and tone follow the remaining share', () => {
  assert.equal(formatReset(null, NOW.getTime()), '—');
  assert.equal(formatReset('2026-12-03T15:00:00Z', NOW.getTime()), 'due now');
  assert.equal(formatReset('2026-12-03T18:30:00Z', NOW.getTime()), 'in 2h 30m');
  assert.equal(formatReset('2026-12-08T07:00:00Z', NOW.getTime()), 'in 4d 15h');
  assert.equal(formatUsagePercent(40.3), '40.3%');
  assert.equal(formatUsagePercent(100), '100%');
  assert.equal(usageTone(59.7), 'ok');
  assert.equal(usageTone(20), 'low');
  assert.equal(usageTone(5), 'out');
  assert.equal(usageTone(null), 'unknown');
});
