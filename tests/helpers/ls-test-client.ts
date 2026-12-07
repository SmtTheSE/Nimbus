/**
 * Test-only: speaks to tests/helpers/fake-antigravity.ts the way the bot speaks to its engine.
 * Nimbus itself only runs bots on Antigravity's official headless agent (`agy acp`, AcpEngine);
 * it never looks for, opens or connects to the Antigravity desktop app.
 */
import { followUpBody, modelRefsFrom, type ModelRef } from '../../backend/antigravity-bot/model-switch.ts';
import type { BotClient, CallOptions, LsConversation, LsHttpError, LsJson, LsSource, PermissionResponse } from '../../backend/antigravity-bot/ls-client.ts';

const CONV_SVC = 'product.v1.ConversationService';
const LS_SVC = 'exa.language_server_pb.LanguageServerService';

export interface LsEndpoint {
  address: string;
  csrfToken: string;
  source?: LsSource;
  pid?: number | null;
  lsVersion?: string | null;
}

/**
 * A Connect HTTP+JSON client for the local Antigravity language server.
 * Every call here runs on the user's own signed-in Antigravity (Google AI Pro) plan quota.
 */
export class TestLsClient implements BotClient {
  address: string;
  csrfToken: string;
  source: LsSource;
  pid: number | null;
  lsVersion: string | null;

  constructor({ address, csrfToken, source = 'manual', pid = null, lsVersion = null }: LsEndpoint) {
    this.address = address;
    this.csrfToken = csrfToken;
    this.source = source;
    this.pid = pid;
    this.lsVersion = lsVersion;
  }

  async call(service: string, method: string, body: object = {}, { timeoutMs = 15000 }: CallOptions = {}): Promise<LsJson> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`http://${this.address}/${service}/${method}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': this.csrfToken,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      if (!res.ok) {
        const err: LsHttpError = new Error(`${method} HTTP ${res.status}: ${text.slice(0, 240)}`);
        err.status = res.status;
        throw err;
      }
      return text ? JSON.parse(text) : {};
    } finally {
      clearTimeout(timer);
    }
  }

  ping(): Promise<LsJson> {
    return this.call(CONV_SVC, 'ListConversations', { pageSize: 1, includeArchived: false }, { timeoutMs: 2500 });
  }

  createConversation({ title, model, tags, prompt }: { title?: string; model?: string; tags?: string[]; prompt?: string }): Promise<LsJson> {
    return this.call(CONV_SVC, 'CreateConversation', {
      ...(title ? { title } : {}),
      ...(model ? { model } : {}),
      ...(tags?.length ? { tags } : {}),
      ...(prompt ? { prompt: [{ text: prompt }] } : {}),
    });
  }

  async getConversation(conversationId: string): Promise<LsConversation> {
    const raw = await this.call(CONV_SVC, 'GetConversation', { conversationId }, { timeoutMs: 5000 });
    return raw?.conversation || raw;
  }

  updateConversation(conversationId: string, annotations: unknown): Promise<LsJson> {
    return this.call(CONV_SVC, 'UpdateConversation', { conversationId, annotations });
  }

  listConversations({ tags, pageSize = 50, includeArchived = true }: { tags?: string[]; pageSize?: number; includeArchived?: boolean } = {}): Promise<LsJson> {
    return this.call(CONV_SVC, 'ListConversations', { pageSize, includeArchived, ...(tags?.length ? { tags } : {}) });
  }

  private _modelRefs: Promise<Record<string, ModelRef>> | null = null;

  /** The models this Antigravity can be told per message (read once; none when it can't say). */
  modelRefs(): Promise<Record<string, ModelRef>> {
    this._modelRefs ??= this.call(LS_SVC, 'GetCascadeModelConfigData', {}, { timeoutMs: 5000 })
      .then(modelRefsFrom)
      .catch(() => ({}));
    return this._modelRefs;
  }

  /** True when a message can run on `model` inside an existing conversation. */
  async canSetModel(model: string): Promise<boolean> {
    return Boolean((await this.modelRefs())[model]);
  }

  /**
   * A turn in an existing conversation (internal LS API: best-effort). `model` runs this one message
   * on that model, the way Antigravity's own model picker does; unknown models are left to the default.
   */
  async sendFollowUp(conversationId: string, text: string, { permissions, model }: { permissions?: unknown; model?: string } = {}): Promise<LsJson> {
    const ref = model ? (await this.modelRefs())[model] || null : null;
    return this.call(LS_SVC, 'SendUserCascadeMessage', followUpBody(conversationId, text, { permissions, model: ref }), { timeoutMs: 20000 });
  }

  /** Live trajectory steps (includes steps waiting on a permission decision, which transcripts never record). */
  async getSteps(conversationId: string, stepOffset = 0): Promise<LsJson[]> {
    const raw = await this.call(LS_SVC, 'GetCascadeTrajectorySteps', { cascadeId: conversationId, stepOffset }, { timeoutMs: 8000 });
    return raw?.steps || [];
  }

  /** Answer a permission prompt Antigravity is waiting on (Allow once / Allow for this conversation / Deny). */
  respondToPermission({ conversationId, trajectoryId, stepIndex, allow, scope = 'PERMISSION_SCOPE_ONCE', denyInstruction }: PermissionResponse): Promise<LsJson> {
    // The language server's request names the conversation `cascadeId` (verified live)
    return this.call(LS_SVC, 'HandleCascadeUserInteraction', {
      cascadeId: conversationId,
      interaction: {
        trajectoryId,
        stepIndex,
        permission: { allow: !!allow, scope, ...(denyInstruction && !allow ? { userDenyInstruction: denyInstruction } : {}) },
      },
    });
  }

  /** Stop a running turn (internal LS API: best-effort). */
  cancel(conversationId: string): Promise<LsJson> {
    return this.call(LS_SVC, 'CancelCascadeInvocation', { cascadeId: conversationId }, { timeoutMs: 5000 });
  }

  /**
   * Turns off Antigravity's own desktop notifications and sounds ("Enable notifications for agent").
   * Nimbus drives Antigravity in the background and shows its own status, so Antigravity
   * must not pop up alerts that pull the user into its window. Only these two settings are sent;
   * the language server merges them into the user's other settings.
   */
  quietNotifications(): Promise<LsJson> {
    return Promise.resolve({});
  }

  /** Signed-in account / plan info (internal LS API: best-effort). */
  getUserStatus(): Promise<LsJson> {
    return this.call(LS_SVC, 'GetUserStatus', {}, { timeoutMs: 5000 });
  }

  /**
   * Plan pools (5-hour and weekly remaining fraction per model group).
   * A local read: it does not spend a model call. GetUserStatus is the fallback when this 503s.
   */
  retrieveUserQuotaSummary(): Promise<LsJson> {
    return this.call(LS_SVC, 'RetrieveUserQuotaSummary', {}, { timeoutMs: 5000 });
  }
}
