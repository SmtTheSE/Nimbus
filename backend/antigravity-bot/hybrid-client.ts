/**
 * Bots on Nimbus's own engine, with the Antigravity app for what only it has. New conversations
 * start on the engine, so the app does not need to be open. A conversation started in the app
 * before (an older chat) stays in the app while it is open; when it is not, the bot starts that chat
 * afresh on the engine (bot.ts falls back to a new conversation when a follow-up cannot be sent).
 * Account and plan reads come from the engine, or from the app when the engine has not started its
 * language server yet.
 */
import type { AcpEngine } from './acp-engine.ts';
import type { AntigravityLsClient, BotClient, LsConversation, LsJson, PermissionResponse } from './ls-client.ts';

export class HybridClient implements BotClient {
  readonly source = 'engine';
  engine: AcpEngine;
  private findApp: () => Promise<AntigravityLsClient | null>;
  private app: AntigravityLsClient | null = null;

  constructor(engine: AcpEngine, findApp: () => Promise<AntigravityLsClient | null>) {
    this.engine = engine;
    this.findApp = findApp;
  }

  get address(): string {
    return this.engine.address;
  }

  get lsVersion(): string | null {
    return this.engine.lsVersion;
  }

  /** The app's language server, when it is open (looked up again after it stops answering). */
  private async _app(): Promise<AntigravityLsClient | null> {
    if (this.app) {
      try {
        await this.app.ping();
        return this.app;
      } catch {
        this.app = null;
      }
    }
    this.app = await this.findApp().catch(() => null);
    return this.app;
  }

  private async _for(conversationId: string): Promise<BotClient> {
    if (this.engine.owns(conversationId)) return this.engine;
    const app = await this._app();
    if (!app) throw new Error('This chat was started in the Antigravity app, which is not open.');
    return app;
  }

  ping(): Promise<LsJson> {
    return this.engine.ping();
  }

  createConversation(opts: { title?: string; model?: string; tags?: string[]; prompt?: string }): Promise<LsJson> {
    return this.engine.createConversation(opts);
  }

  async getConversation(conversationId: string): Promise<LsConversation> {
    return (await this._for(conversationId)).getConversation(conversationId);
  }

  async updateConversation(conversationId: string, annotations: unknown): Promise<LsJson> {
    return (await this._for(conversationId)).updateConversation(conversationId, annotations);
  }

  /** Models a message can switch to; the engine and the app list the same models. */
  canSetModel(model: string): Promise<boolean> {
    return this.engine.canSetModel(model);
  }

  async sendFollowUp(conversationId: string, text: string, opts: { permissions?: unknown; model?: string } = {}): Promise<LsJson> {
    return (await this._for(conversationId)).sendFollowUp(conversationId, text, opts);
  }

  async getSteps(conversationId: string): Promise<LsJson[]> {
    return (await this._for(conversationId)).getSteps(conversationId);
  }

  async respondToPermission(response: PermissionResponse): Promise<LsJson> {
    return (await this._for(response.conversationId)).respondToPermission(response);
  }

  async cancel(conversationId: string): Promise<LsJson> {
    return (await this._for(conversationId)).cancel(conversationId);
  }

  async quietNotifications(): Promise<LsJson> {
    const app = await this._app();
    return app ? app.quietNotifications() : {};
  }

  async getUserStatus(): Promise<LsJson> {
    try {
      return await this.engine.getUserStatus();
    } catch (err) {
      const app = await this._app();
      if (!app) throw err;
      return app.getUserStatus();
    }
  }

  async retrieveUserQuotaSummary(): Promise<LsJson> {
    try {
      return await this.engine.retrieveUserQuotaSummary();
    } catch (err) {
      const app = await this._app();
      if (!app) throw err;
      return app.retrieveUserQuotaSummary();
    }
  }
}
