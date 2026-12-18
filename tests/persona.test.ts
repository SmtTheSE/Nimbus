import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPersonaPreamble, buildOpeningMessage, buildFollowUpMessage, buildAnswerMessage, buildHandoffGuidance, handoffRosterFingerprint } from '../backend/antigravity-bot/persona.ts';
import { buildPrep, formatPrepReminder } from '../backend/antigravity-bot/prep.ts';
import { mergeCliRules } from '../backend/cli-agent-runner.ts';
import { FRIENDLY, BotError } from '../backend/antigravity-bot/bot.ts';
import { formatApproval } from '../backend/antigravity-bot/approvals.ts';
import { CLOUD_VOICE_RULE } from '../shared/voice.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import type { OrchestrationTrace } from '../backend/orchestrator.ts';

test('opening, follow-up and answered questions carry the same reply rules', () => {
  const preamble = buildPersonaPreamble({ persona: 'Call me Alex.', instructions: 'Use metric units.' });
  const messages = [buildOpeningMessage({ preamble, prompt: 'Hello' }), buildFollowUpMessage({ prompt: 'Again' }), buildAnswerMessage({ questions: [{ question: 'Which day?', options: ['Friday'], multiSelect: false }], answer: 'Friday' })];
  for (const message of messages) {
    assert.ok(message.includes(CLOUD_VOICE_RULE));
    assert.match(message, /1–3 short sentences/);
    assert.match(message, /at most 5 items/);
    assert.match(message, /unless the user used them first/);
    assert.doesNotMatch(message, /open with exactly one|One cute word/);
  }
  assert.match(preamble, /Call me Alex/);
  assert.match(preamble, /Use metric units/);
  assert.match(preamble, /irreversible.*draft and ask/);
  assert.match(preamble, /If I deny one, do not try another way/);
  assert.match(preamble, /exactly \[silent\]/);
});

test('reply rules take precedence without deleting saved custom instructions', () => {
  const preamble = buildPersonaPreamble({ persona: 'Always start with Woopie.', instructions: 'Use British spelling.' });
  assert.match(preamble, /Always start with Woopie/);
  assert.match(preamble, /Use British spelling/);
  assert.ok(preamble.indexOf(CLOUD_VOICE_RULE) > preamble.indexOf('Always start with Woopie'));
  assert.match(preamble, /override conflicting saved personality/);
});

test('CLI rules preserve complete approval and verification prep under their length cap', () => {
  const prep = formatPrepReminder(buildPrep({ pendingApproval: true, integrations: Array(8).fill('long-tool-name'.repeat(20)), memory: '## Work log\n- ' + 'finished '.repeat(100) }), { compact: true });
  const rules = mergeCliRules('Legacy instructions '.repeat(300), prep);
  assert.ok(rules.length <= 1800);
  assert.ok(rules.includes(prep));
  assert.ok(rules.endsWith(CLOUD_VOICE_RULE));
  assert.match(rules, /Do not try another way/);
  assert.match(rules, /verify: open.*checked/);
});

test('fixed errors are short and plain while BotError retains internal detail', () => {
  for (const message of Object.values(FRIENDLY)) {
    assert.ok(message.length < 150, message);
    assert.doesNotMatch(message, /\b(?:Ops|Oopsie|API|MCP|quota|tier|model|endpoint|token)\b/i);
  }
  assert.match(FRIENDLY.auth, /sign in/);
  assert.match(FRIENDLY.network, /internet/);
  const error = new BotError('model', FRIENDLY.model, 'HTTP 503 at /private/service');
  assert.equal(error.message, FRIENDLY.model);
  assert.equal(error.detail, 'HTTP 503 at /private/service');
});

test('plain approval text retains exact action, recipient, draft, reason and all choices', () => {
  const target = 'gmail mutate send --to sam@example.com --body "Tomorrow at 3"';
  const message = formatApproval('', { action: 'command', description: 'Send the email to Sam', target, reason: 'This sends a message outside your computer.', draftCheck: { expected: 'Tomorrow at 2', matches: false } });
  assert.match(message, /Go ahead\?/);
  assert.ok(message.includes(target));
  assert.match(message, /This sends a message outside your computer/);
  assert.match(message, /not the text you wrote/);
  for (const choice of ['**yes**', '**always**', '**no**']) assert.ok(message.includes(choice));
});

test('actual traced execution humanizes status and preserves raw tool inputs and failures', async () => {
  for (const result of [{ text: 'internal result', parsed: null }, { text: '403 os_private_action at /secret/service', isError: true }, { text: 'Saved rule denied', denied: true }]) {
    const states: Array<{ statusText?: string }> = [];
    const calls: unknown[][] = [];
    const runner = Object.assign(Object.create(NimbusOrchestrator.prototype) as NimbusOrchestrator, {
      emit: () => true,
      recorder: { record: () => {} },
      setMascotState: (state: { statusText?: string }) => states.push(state),
      mcpHub: { callTool: async (...args: unknown[]) => { calls.push(args); return result; } },
    });
    const trace = { agentsUsed: [], steps: [], screenshots: [] } as unknown as OrchestrationTrace;
    const args = { target: 'C:\\private\\notes.json' };
    const returned = await runner._executeTracedTool({ serverId: 'private-server', toolName: 'os_private_action', args, trace, threadId: 'test-thread' });
    assert.equal(returned, result);
    assert.equal(states[0].statusText, 'Working on it');
    assert.deepEqual(calls[0].slice(0, 3), ['private-server', 'os_private_action', args]);
    assert.equal(trace.steps[0].toolName, 'os_private_action');
    assert.equal(trace.steps[0].outputPreview, result.text);
    assert.equal(trace.steps[0].label, 'denied' in result ? 'Not approved' : 'isError' in result ? 'Could not finish this step' : 'Finished this step');
  }
});

test('Autonomous: the profile tells the bot to finish without asking back; guarded keeps the draft-and-ask rules', () => {
  const auto = buildPersonaPreamble({ botName: 'yem', autonomous: true });
  assert.match(auto, /without stopping to ask/);
  assert.match(auto, /Spending money/);
  assert.doesNotMatch(auto, /prepare a draft and ask/);
  assert.doesNotMatch(auto, /ask it in your reply as plain text and stop/);
  const guarded = buildPersonaPreamble({ botName: 'yem' });
  assert.match(guarded, /prepare a draft and ask/);
  assert.doesNotMatch(guarded, /without stopping to ask/);
  assert.ok(auto.length < guarded.length, 'and it is shorter');
});

test('follow-up messages sync updated hand-off bot rosters and disable notice on change', () => {
  assert.equal(handoffRosterFingerprint([]), '');
  const fpA = handoffRosterFingerprint(['Orpheus', 'Docs'], { Orpheus: 'General assistant' });
  const fpB = handoffRosterFingerprint(['Docs', 'Orpheus'], { Orpheus: 'General assistant' });
  assert.equal(fpA, fpB, 'order-independent fingerprint');
  const fpRenamed = handoffRosterFingerprint(['Orpheus', 'Writer'], { Orpheus: 'General assistant' });
  assert.notEqual(fpA, fpRenamed, 'detects renamed bot');

  const unchanged = buildFollowUpMessage({ prompt: 'Hi' });
  assert.doesNotMatch(unchanged, /<handoff|team of other bots|Hand-offs to other bots are now off/);

  const added = buildFollowUpMessage({
    prompt: 'hand off to Orpheus',
    handoffUpdate: buildHandoffGuidance(['Orpheus'], { Orpheus: 'General assistant' }),
  });
  assert.match(added, /team of other bots changed/);
  assert.match(added, /Other bots you can hand work to: Orpheus/);
  assert.match(added, /<handoff to="Bot Name">/);

  const disabled = buildFollowUpMessage({ prompt: 'Hi', handoffUpdate: '' });
  assert.match(disabled, /Hand-offs to other bots are now off/);
});
