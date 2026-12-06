import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followUpBody, modelRefsFrom, planConversation } from '../backend/antigravity-bot/model-switch.ts';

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
