import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compileStepsToSkill, draftSkillFromTraceSteps, sanitizeArgs, WorkflowRecorder } from '../backend/workflow-recorder.ts';
import { SkillStore } from '../backend/antigravity-bot/skills.ts';

test('sanitizeArgs redacts secret keys and inline tokens', () => {
  const clean = sanitizeArgs({
    apiKey: 'sk-1234567890abcdef',
    note: 'Use Bearer abcdefghijklmnop for auth',
    filePath: '~/Desktop/invoices.csv',
    retries: 2,
  });
  assert.equal(clean.apiKey, '<redacted>');
  assert.equal(clean.note, 'Use <redacted> for auth');
  assert.equal(clean.filePath, '~/Desktop/invoices.csv');
  assert.equal(clean.retries, 2);
});

test('WorkflowRecorder records steps, deduplicates screenshots, adds approval guards, and saves to SkillStore', async () => {
  const rec = new WorkflowRecorder();
  assert.equal(rec.isActive(), false);
  rec.start('Export Weekly Metrics');
  assert.equal(rec.isActive(), true);

  rec.record({ toolName: 'os_open_url', args: { url: 'https://analytics.example.com' }, risk: 'safe' });
  rec.record({ toolName: 'os_screenshot', args: {}, risk: 'safe' });
  rec.record({ toolName: 'os_screenshot', args: {}, risk: 'safe' });
  rec.record({ toolName: 'os_fs_write', args: { filePath: '~/Desktop/metrics.csv' }, risk: 'guarded' });
  rec.record({ toolName: 'os_shell_exec', label: 'Send weekly email via gmail', args: { command: 'gmail mutate send' }, risk: 'dangerous' });

  assert.equal(rec.status().stepCount, 5);
  const preview = rec.preview();
  assert.equal(rec.isActive(), true, 'preview keeps recorded steps intact until save succeeds');
  assert.equal(rec.status().stepCount, 5);
  assert.equal(preview.name, 'export-weekly-metrics');

  const draft = rec.stop();
  assert.equal(rec.isActive(), false);
  assert.equal(draft.name, 'export-weekly-metrics');
  assert.match(draft.body, /## Steps/);
  assert.match(draft.body, /1\..*os_open_url/);
  assert.match(draft.body, /4\..*os_shell_exec/);
  assert.ok(!draft.body.includes('5. '), 'consecutive duplicate os_screenshot collapsed');
  assert.match(draft.body, /## Check before finishing[\s\S]*os_fs_write/);
  assert.match(draft.body, /## Ask first[\s\S]*Send weekly email/);

  // Confirm the compiled draft passes SkillStore.save() validation cleanly
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-rec-skills-'));
  try {
    const store = new SkillStore(root);
    const saved = await store.save(draft);
    assert.equal(saved.name, 'nimbus-export-weekly-metrics');
    assert.ok(fs.existsSync(saved.path));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('draftSkillFromTraceSteps skips failed/denied steps and rejects empty traces', () => {
  const draft = draftSkillFromTraceSteps(
    [
      { toolName: 'os_fs_list', args: { dirPath: '~/Downloads' }, status: 'done' },
      { toolName: 'os_shell_exec', args: { command: 'rm -rf ~' }, status: 'denied' },
      { toolName: 'os_fs_write', args: { filePath: '~/Downloads/index.md' }, status: 'done' },
    ],
    { title: 'Index Downloads' },
  );
  assert.equal(draft.name, 'index-downloads');
  assert.ok(!draft.body.includes('os_shell_exec'));
  assert.match(draft.body, /os_fs_write/);

  assert.throws(() => compileStepsToSkill({ title: 'Empty', steps: [] }), /No workflow steps/);
});
