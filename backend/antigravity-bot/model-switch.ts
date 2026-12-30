/**
 * One chat, one Antigravity conversation, whatever model each turn runs on.
 *
 * The model router may pick a different model for a turn (a light question after a hard one, or a
 * correction that moves up a rung). Starting a new conversation for that, with the recent chat pasted
 * in as text, loses what the bot really did (tool calls, files it read, its plan) and pays for the
 * whole setup again. Antigravity's own model picker does not do that: it sends the model with the
 * message, `cascadeConfig.plannerConfig.requestedModel`, and the conversation goes on. The choice
 * lasts for that one message, so Nimbus sends it with every message.
 *
 * The one exception is size. Antigravity does not trim these conversations: one Nimbus thread grew
 * from 45k to 470k tokens over 101 model calls, and every call re-reads all of it. So once a
 * conversation passes the cap, the next turn starts a fresh one with a short handover. Never while an
 * approval or a question is held: those must be answered where they were asked.
 *
 * Pure and deterministic: see tests/model-switch.test.ts.
 */

/** How the language server names a model in a message: an enum value ("MODEL_PLACEHOLDER_M532") or an alias. */
export type ModelRef = { model: string } | { alias: string };

const ENUM = /^[A-Z][A-Z0-9_]{2,80}$/;

/** model id ("gemini-4-neon-high") to the value a message carries, from GetCascadeModelConfigData. */
export function modelRefsFrom(raw: unknown): Record<string, ModelRef> {
  const list = (raw as { clientModelConfigs?: unknown } | null)?.clientModelConfigs;
  const refs: Record<string, ModelRef> = {};
  if (!Array.isArray(list)) return refs;
  for (const item of list) {
    const id = (item as { modelId?: unknown })?.modelId;
    const ref = (item as { modelOrAlias?: { model?: unknown; alias?: unknown } })?.modelOrAlias;
    if (typeof id !== 'string' || !id || !ref) continue;
    if (typeof ref.model === 'string' && ENUM.test(ref.model)) refs[id] = { model: ref.model };
    else if (typeof ref.alias === 'string' && ENUM.test(ref.alias)) refs[id] = { alias: ref.alias };
  }
  return refs;
}

/** The body of SendUserCascadeMessage: the text, and the model for this one message when it is known. */
export function followUpBody(
  conversationId: string,
  text: string,
  { permissions, model }: { permissions?: unknown; model?: ModelRef | null } = {},
): Record<string, unknown> {
  return {
    cascadeId: conversationId,
    items: [{ text }],
    ...(permissions ? { permissionsConfig: permissions } : {}),
    ...(model ? { cascadeConfig: { plannerConfig: { requestedModel: model } } } : {}),
  };
}

export type ConversationPlan =
  | { kind: 'continue'; modelChanged: boolean }
  | { kind: 'fresh'; why: 'first-turn' | 'model-not-settable' | 'context-full' };

/**
 * Past this many tokens a conversation is handed over to a fresh one at the next turn. One ordinary
 * turn already reads 60k to 140k, so a lower limit starts the bot over at almost every message.
 */
export const DEFAULT_MAX_CONTEXT_TOKENS = 250_000;
/** The default until now, saved in everyone's settings without being chosen. */
export const OLD_MAX_CONTEXT_TOKENS = 90_000;

/** A sane cap from settings: 60k to 900k, anything else means the default. */
export function maxContextTokens(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 60_000 && n <= 900_000 ? Math.round(n) : DEFAULT_MAX_CONTEXT_TOKENS;
}

/**
 * Keep the chat's conversation when there is one. Only when the turn needs a different model and this
 * Antigravity cannot be told the model per message (an older version) does a new conversation start.
 */
export function planConversation(input: {
  conversationId?: string | null;
  currentModel?: string | null;
  model: string;
  canSetModel: boolean;
  /** The conversation's size at its latest model call. */
  contextTokens?: number;
  maxContext?: number;
  /** An approval or a question is waiting in this conversation. */
  holding?: boolean;
}): ConversationPlan {
  if (!input.conversationId) return { kind: 'fresh', why: 'first-turn' };
  if (!input.holding && (input.contextTokens || 0) >= (input.maxContext ?? DEFAULT_MAX_CONTEXT_TOKENS)) return { kind: 'fresh', why: 'context-full' };
  const modelChanged = (input.currentModel || '') !== input.model;
  if (modelChanged && !input.canSetModel) return { kind: 'fresh', why: 'model-not-settable' };
  return { kind: 'continue', modelChanged };
}
