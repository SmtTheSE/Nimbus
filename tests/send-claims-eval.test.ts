/**
 * Eval for the "said it was sent, but nothing ran" detector, on a labeled set of replies
 * (tests/evals/send-claims.json). The holdout half was written after the detector and is never used
 * to tune it, so a passing score is not just the examples the regex was fitted to.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findUnconfirmedSends } from '../backend/antigravity-bot/write-check.ts';

interface Case {
  split: 'tune' | 'holdout';
  claims: boolean;
  reply: string;
}

const cases: Case[] = JSON.parse(fs.readFileSync(new URL('./evals/send-claims.json', import.meta.url), 'utf8')).cases;

for (const split of ['tune', 'holdout'] as const) {
  test(`send-claim detector scores 100% on the ${split} set`, () => {
    const set = cases.filter((c) => c.split === split);
    assert.ok(set.some((c) => c.claims) && set.some((c) => !c.claims), 'each split has both labels');
    const wrong = set.filter((c) => findUnconfirmedSends(c.reply, [], []).length > 0 !== c.claims);
    assert.deepEqual(
      wrong.map((c) => `${c.claims ? 'missed' : 'false alarm'}: ${c.reply}`),
      [],
      `${set.length - wrong.length}/${set.length} correct`,
    );
  });
}
