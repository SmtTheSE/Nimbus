import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksLikeAppName } from '../shared/app-name.ts';

test('app names take the open/quit shortcut', () => {
  for (const name of ['Notes', 'Safari', 'Visual Studio Code', 'Microsoft Word', 'Google Chrome', 'Mail', 'System Settings']) {
    assert.equal(looksLikeAppName(name), true, name);
  }
});

test('jobs that start with open or close go to the bot', () => {
  for (const job of ['a pull request from smt-implementation', 'pull request', 'issue 9', 'the PR', 'my last invoice', 'PR #12', 'a new branch for the fix', 'the report and send it to Mai', '']) {
    assert.equal(looksLikeAppName(job), false, job);
  }
});
