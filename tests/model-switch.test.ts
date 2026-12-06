import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followUpBody, modelRefsFrom, planConversation, maxContextTokens, DEFAULT_MAX_CONTEXT_TOKENS } from '../backend/antigravity-bot/model-switch.ts';

test('model refs are read from the language server list, and nothing odd gets through', () => {
  const refs = modelRefsFrom({
    clientModelConfigs: [
      { modelId: 'gemini-4-neon-high', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M532' } },
      { modelId: 'gemini-pro-orchestrator', modelOrAlias: { alias: 'MODEL_ALIAS_ORCHESTRATOR' } },
      { modelId: 'bad', modelOrAlias: { model: 'not an enum; drop table' } },
      { modelOrAlias: { model: 'MODEL_X1' } },
      null,
    ],
  });
  assert.deepEqual(refs, {
    'gemini-4-neon-high': { model: 'MODEL_PLACEHOLDER_M532' },
    'gemini-pro-orchestrator': { alias: 'MODEL_ALIAS_ORCHESTRATOR' },
  });
  assert.deepEqual(modelRefsFrom({}), {});
  assert.deepEqual(modelRefsFrom(null), {});
});

test('a message carries its model only when it is known', () => {
  assert.deepEqual(followUpBody('c1', 'hi'), { cascadeId: 'c1', items: [{ text: 'hi' }] });
  assert.deepEqual(followUpBody('c1', 'hi', { model: { model: 'MODEL_PLACEHOLDER_M532' }, permissions: { p: 1 } }), {
    cascadeId: 'c1',
    items: [{ text: 'hi' }],
    permissionsConfig: { p: 1 },
    cascadeConfig: { plannerConfig: { requestedModel: { model: 'MODEL_PLACEHOLDER_M532' } } },
  });
});

test('a chat keeps its conversation; only an Antigravity that cannot switch models starts a new one', () => {
  assert.deepEqual(planConversation({ model: 'a', canSetModel: true }), { kind: 'fresh', why: 'first-turn' });
  assert.deepEqual(planConversation({ conversationId: 'c', currentModel: 'a', model: 'a', canSetModel: false }), { kind: 'continue', modelChanged: false });
  assert.deepEqual(planConversation({ conversationId: 'c', currentModel: 'a', model: 'b', canSetModel: true }), { kind: 'continue', modelChanged: true });
  assert.deepEqual(planConversation({ conversationId: 'c', currentModel: 'a', model: 'b', canSetModel: false }), { kind: 'fresh', why: 'model-not-settable' });
});

test('a conversation past the cap hands over at the next turn, never while something is held', () => {
  const base = { conversationId: 'c', currentModel: 'a', model: 'a', canSetModel: true };
  assert.deepEqual(planConversation({ ...base, contextTokens: 159_999 }), { kind: 'continue', modelChanged: false });
  assert.deepEqual(planConversation({ ...base, contextTokens: 160_000 }), { kind: 'fresh', why: 'context-full' });
  assert.deepEqual(planConversation({ ...base, contextTokens: 470_000, holding: true }), { kind: 'continue', modelChanged: false }, 'an approval or question is answered where it was asked');
  assert.deepEqual(planConversation({ ...base, contextTokens: 90_000, maxContext: 80_000 }), { kind: 'fresh', why: 'context-full' });
  assert.deepEqual(planConversation({ ...base }), { kind: 'continue', modelChanged: false }, 'size unknown: keep going');
  assert.equal(maxContextTokens(undefined), DEFAULT_MAX_CONTEXT_TOKENS);
  assert.equal(maxContextTokens(10), DEFAULT_MAX_CONTEXT_TOKENS);
  assert.equal(maxContextTokens(250_000), 250_000);
});
