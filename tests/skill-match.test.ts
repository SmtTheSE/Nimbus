import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSkillReplayPrompt, extractPromptParams, matchSkillForPrompt, type MatchableSkill } from '../shared/skill-match.ts';

const SKILLS: MatchableSkill[] = [
  {
    name: 'nimbus-send-oncall-handoff',
    description: 'Use this when the user asks to send the weekly on-call handoff email in Mail.',
    body: '# Send on-call handoff\n## Steps\n1. In Mail, put {recipient} into To.\n2. Click Send.',
    meta: {
      version: 1,
      useWhen: 'Use this when the user asks to send the weekly on-call handoff email in Mail.',
      parameters: [
        { name: 'recipient', label: 'Recipient', example: 'alex@acme.com', description: 'On-call email', required: true },
        { name: 'date', label: 'Date', example: '2026-12-07', description: 'Handoff date', required: false },
      ],
      steps: [
        {
          id: 'step_1',
          intent: 'In Mail, put {recipient} into To',
          app: 'Mail',
          action: 'type',
          target: { role: 'AXTextField', label: 'To', fallbackCoords: { x: 420, y: 180 } },
          expectedState: 'To contains {recipient}',
        },
      ],
      successCheck: 'Handoff email appears in Sent',
      stopRules: ['Ask before sending'],
      keyframes: ['f001.png'],
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
  },
  {
    name: 'nimbus-export-expense-csv',
    description: 'Use this when exporting monthly expense receipts to CSV in Numbers.',
    body: '# Export expense CSV\n## Steps\n1. Export as CSV.',
  },
];

test('matchSkillForPrompt matches intent triggers and rejects unrelated prompts', () => {
  const m = matchSkillForPrompt('Please send the weekly on-call handoff email to maya@acme.com', SKILLS);
  assert.ok(m);
  assert.equal(m.skill.name, 'nimbus-send-oncall-handoff');
  assert.equal(m.inferredParams.recipient, 'maya@acme.com');
  assert.equal(m.missingParams.length, 0);

  const none = matchSkillForPrompt('What is the weather in Tokyo right now?', SKILLS);
  assert.equal(none, null);

  // Slash commands are handled by parseSlashSkill, not auto-match
  assert.equal(matchSkillForPrompt('/send-oncall-handoff', SKILLS), null);
});

test('extractPromptParams infers emails, dates, files, key=value, and reports missing required parameters', () => {
  const params = [
    { name: 'recipient', label: 'Recipient', example: 'a@b.com', description: 'Who gets it', required: true },
    { name: 'report_file', label: 'Report file', example: 'q4.pdf', description: 'Attachment', required: true },
    { name: 'date', label: 'Date', example: '2026-12-06', description: 'Target date', required: false },
  ];

  const partial = extractPromptParams('Send this for date=2026-12-08 to bob@example.org', params);
  assert.equal(partial.inferred.recipient, 'bob@example.org');
  assert.equal(partial.inferred.date, '2026-12-08');
  assert.deepEqual(
    partial.missing.map((p) => p.name),
    ['report_file'],
  );

  const full = extractPromptParams('Attach q4-summary.pdf and send to bob@example.org tomorrow', params);
  assert.equal(full.inferred.recipient, 'bob@example.org');
  assert.equal(full.inferred.report_file, 'q4-summary.pdf');
  assert.equal(full.inferred.date, 'tomorrow');
  assert.equal(full.missing.length, 0);
});

test('buildSkillReplayPrompt specifies Accessibility-first lookup, vision fallback, verification retry once + stop with screenshot, and stop rules', () => {
  const prompt = buildSkillReplayPrompt({
    skillName: SKILLS[0].name,
    description: SKILLS[0].description,
    body: SKILLS[0].body,
    userPrompt: 'send weekly on-call handoff email',
    matchedBy: 'auto',
    meta: SKILLS[0].meta,
    inferredParams: {},
    missingParams: [SKILLS[0].meta!.parameters[0]],
  });

  assert.match(prompt, /os_ax_find/);
  assert.match(prompt, /os_ax_action/);
  assert.match(prompt, /os_screenshot/);
  assert.match(prompt, /os_pointer/);
  assert.match(prompt, /retry the step ONCE/i);
  assert.match(prompt, /STOP immediately and show the user a screenshot/i);
  assert.match(prompt, /Missing required parameters/);
  assert.match(prompt, /Ask the user ONLY for the missing values/i);
  assert.match(prompt, /Last-resort fallback coordinates[\s\S]*420, 180/);
});
