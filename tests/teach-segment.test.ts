import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  compileHeuristicDraft,
  parseTeachDraftFromLlm,
  renameDraftParameter,
  renderTeachDraftToSkillMarkdown,
  sanitizeTeachEvent,
  segmentTeachEvents,
} from '../shared/teach-segment.ts';
import type { TeachEvent, TranscriptSegment } from '../shared/teach-types.ts';
import { SkillStore } from '../backend/antigravity-bot/skills.ts';

test('password and AXSecureTextField input is redacted completely and never appears in steps', () => {
  const pwEvents: TeachEvent[] = [
    {
      t: 100,
      type: 'key',
      key: 's',
      chars: 's',
      app: 'Safari',
      windowTitle: 'Sign in',
      element: { role: 'AXSecureTextField', label: 'Password', secure: true },
    },
    {
      t: 150,
      type: 'key',
      key: 'e',
      chars: 'e',
      app: 'Safari',
      windowTitle: 'Sign in',
      element: { role: 'AXSecureTextField', label: 'Password', secure: true },
    },
    {
      t: 220,
      type: 'key',
      key: 'c',
      chars: 'c',
      app: 'Safari',
      windowTitle: 'Sign in',
      element: { role: 'AXTextField', label: 'Account Password' },
    },
  ];

  for (const ev of pwEvents) {
    const clean = sanitizeTeachEvent(ev);
    assert.equal(clean.type, 'secure_input');
    assert.equal((clean as { redacted?: boolean }).redacted, true);
    assert.equal(JSON.stringify(clean).includes('"chars"'), false);
  }

  const segmented = segmentTeachEvents(pwEvents);
  assert.equal(segmented.length, 2);
  assert.equal(segmented[0].sensitiveHint, true);
  assert.equal(segmented[1].sensitiveHint, true);
  assert.ok(!JSON.stringify(segmented).includes('"sec"'));

  const draft = compileHeuristicDraft('Sign in flow', segmented);
  assert.ok(draft.stopRules.some((r) => /login|password|2fa/i.test(r)));
  const rendered = renderTeachDraftToSkillMarkdown(draft);
  assert.ok(!rendered.body.includes('sec'));
});

test('merges consecutive typing with Backspace and splits on app switch, URL change, pause >= 2s, Enter, and pause/resume', () => {
  const events: TeachEvent[] = [
    {
      t: 0,
      type: 'click',
      button: 'left',
      clickCount: 1,
      x: 420,
      y: 180,
      app: 'Mail',
      windowTitle: 'New Message',
      element: { role: 'AXTextField', label: 'To', frame: { x: 400, y: 170, w: 200, h: 24 } },
      frame: 'f001.png',
    },
    { t: 100, type: 'key', key: 'a', chars: 'a', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 160, type: 'key', key: 'l', chars: 'l', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 210, type: 'key', key: 'x', chars: 'x', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 260, type: 'key', key: 'Backspace', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 310, type: 'key', key: 'i', chars: 'i', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 360, type: 'key', key: 'c', chars: 'c', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 400, type: 'key', key: 'e', chars: 'e', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 450, type: 'key', key: '@', chars: '@', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 500, type: 'key', key: 'e', chars: 'e', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 550, type: 'key', key: '.', chars: '.', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 600, type: 'key', key: 'c', chars: 'c', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 650, type: 'key', key: 'o', chars: 'o', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 700, type: 'key', key: 'Return', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    // >2s pause and switch to Safari + URL change
    { t: 3200, type: 'app_switch', app: 'Safari', windowTitle: 'Billing' },
    { t: 3300, type: 'url_change', app: 'Safari', windowTitle: 'Billing', url: 'https://billing.example.com/invoices' },
    {
      t: 3500,
      type: 'click',
      button: 'left',
      clickCount: 1,
      x: 610,
      y: 340,
      app: 'Safari',
      windowTitle: 'Billing',
      url: 'https://billing.example.com/invoices',
      element: { role: 'AXButton', label: 'Send Invoice' },
      frame: 'f002.png',
    },
    { t: 3600, type: 'pause' },
    { t: 3800, type: 'resume' },
    {
      t: 4000,
      type: 'click',
      button: 'left',
      clickCount: 1,
      x: 700,
      y: 410,
      app: 'Safari',
      windowTitle: 'Billing',
      url: 'https://billing.example.com/confirm',
      element: { role: 'AXButton', label: 'Confirm' },
      frame: 'f003.png',
    },
  ];

  const transcript: TranscriptSegment[] = [
    { tStart: 50, tEnd: 900, text: 'Pick whoever is on call' },
    { tStart: 3400, tEnd: 3700, text: 'Send the invoice after checking' },
  ];

  const steps = segmentTeachEvents(events, transcript);
  assert.equal(steps.length, 3);
  assert.equal(steps[0].app, 'Mail');
  assert.equal(steps[0].typedText, 'alice@e.co');
  assert.equal(steps[0].keyframe, 'f001.png');
  assert.match(steps[0].narration || '', /on call/);
  assert.ok(steps[0].candidateParams.some((c) => c.suggestedName === 'recipient' && c.literal === 'alice@e.co'));

  assert.equal(steps[1].app, 'Safari');
  assert.equal(steps[1].actions[0].kind, 'url_change');
  assert.equal(steps[1].sensitiveHint, true);
  assert.equal(steps[1].keyframe, 'f002.png');

  assert.equal(steps[2].app, 'Safari');
  assert.equal(steps[2].keyframe, 'f003.png');
});

test('renameDraftParameter updates tokens consistently and renderTeachDraftToSkillMarkdown omits coordinates and passes SkillStore.save()', async () => {
  const events: TeachEvent[] = [
    {
      t: 100,
      type: 'click',
      button: 'left',
      clickCount: 1,
      x: 123,
      y: 456,
      app: 'Mail',
      element: { role: 'AXTextField', label: 'To', frame: { x: 100, y: 440, w: 180, h: 24 } },
      frame: 'f001.png',
    },
    { t: 200, type: 'key', key: 'b', chars: 'b', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 250, type: 'key', key: '@', chars: '@', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 300, type: 'key', key: 'c', chars: 'c', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 350, type: 'key', key: '.', chars: '.', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 400, type: 'key', key: 'i', chars: 'i', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
    { t: 450, type: 'key', key: 'o', chars: 'o', app: 'Mail', element: { role: 'AXTextField', label: 'To' } },
  ];

  const segmented = segmentTeachEvents(events);
  const heuristic = compileHeuristicDraft('Email On-Call Engineer', segmented);
  assert.ok(heuristic.parameters.some((p) => p.name === 'recipient'));
  assert.equal(heuristic.steps[0].target?.fallbackCoords?.x, 123);

  const renamed = renameDraftParameter(heuristic, 'recipient', 'on_call_email');
  assert.equal(renamed.parameters[0].name, 'on_call_email');
  assert.match(renamed.steps[0].intent, /\{on_call_email\}/);
  assert.match(renamed.steps[0].expectedState, /\{on_call_email\}/);

  // LLM JSON parse preserves keyframes & fallbackCoords, and invalid LLM text falls back cleanly
  const llmParsed = parseTeachDraftFromLlm(
    '```json\n{"name":"Email On-Call","useWhen":"Use this when emailing the on-call engineer.","parameters":[{"name":"on_call_email","label":"On call email","example":"b@c.io","description":"Email","required":true}],"steps":[{"id":"step_1","intent":"In Mail, put {on_call_email} in To","app":"Mail","action":"type","target":{"role":"AXTextField","label":"To"},"expectedState":"To field shows {on_call_email}"}],"successCheck":"Email sent","stopRules":["Ask before sending"]}\n```',
    renamed,
  );
  assert.equal(llmParsed.source, 'llm');
  assert.equal(llmParsed.steps[0].keyframe, 'f001.png');
  assert.equal(llmParsed.steps[0].target?.fallbackCoords?.x, 123);

  const fallbackOnBadJson = parseTeachDraftFromLlm('not valid json at all', renamed);
  assert.equal(fallbackOnBadJson.source, 'heuristic');

  const skillInput = renderTeachDraftToSkillMarkdown(llmParsed);
  assert.ok(!skillInput.body.includes('123'), 'coordinates must never appear in SKILL.md steps');
  assert.ok(!skillInput.body.includes('456'), 'coordinates must never appear in SKILL.md steps');

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-teach-seg-'));
  try {
    const store = new SkillStore(root);
    const saved = await store.save(skillInput);
    assert.equal(saved.name, 'nimbus-email-on-call');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
