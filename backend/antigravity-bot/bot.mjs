import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import { discoverLanguageServer, launchAntigravityApp, readTranscript } from './ls-client.mjs';
import { buildPersonaPreamble, buildOpeningMessage, buildFollowUpMessage } from './persona.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Antigravity Bot — a Grok-Bot-style persistent human agent that runs on the user's
 * signed-in Antigravity (Google AI Pro) plan through the local language server.
 *
 *  - One persistent Antigravity conversation per thread (memory lives in Antigravity, like Grok Bot's box).
 *  - Follow-ups go into the same conversation; falls back to a fresh one seeded with recent history.
 *  - Streams replies and tool calls live from Antigravity's transcript.
 *  - When work continues in the background, a watcher keeps following it and emits `work-landed`
 *    so the host can post the result proactively (notification + thread message).
 *  - Meters the plan tokens every turn uses (`usage`).
 *
 * Events: 'status' (connection snapshot), 'work-landed' ({threadKey, text, conversationId, tokens}),
 *         'usage' ({threadKey, tokens, totals}).
 */
export class AntigravityBot extends EventEmitter {
  constructor({ dataDir, getSettings = () => ({}) }) {
    super();
    this.dataDir = dataDir;
    this.getSettings = getSettings;
    this.client = null;
    this.state = { sessions: {}, usage: {} };
    this._loaded = false;
    this._saveTimer = null;
    this._watchers = new Map();
    this._busy = new Set();
  }

  get stateFile() {
    return path.join(this.dataDir, 'antigravity-bot.json');
  }

  async _load() {
    if (this._loaded) return;
    this._loaded = true;
    try {
      const json = JSON.parse(await fs.readFile(this.stateFile, 'utf8'));
      this.state = { sessions: json.sessions || {}, usage: json.usage || {} };
    } catch {
      // first run
    }
  }

  _save() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(async () => {
      try {
        await fs.mkdir(this.dataDir, { recursive: true });
        await fs.writeFile(this.stateFile, JSON.stringify(this.state, null, 2) + '\n', 'utf8');
      } catch (err) {
        console.warn('[antigravity-bot] save failed:', err?.message);
      }
    }, 250);
  }

  async flush() {
    clearTimeout(this._saveTimer);
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.writeFile(this.stateFile, JSON.stringify(this.state, null, 2) + '\n', 'utf8');
  }

  /** Connects to the local language server, optionally opening Antigravity.app and waiting for it. */
  async connect({ autoLaunch } = {}) {
    if (this.client) {
      try {
        await this.client.ping();
        return this.client;
      } catch {
        this.client = null;
      }
    }
    const s = this.getSettings();
    const overrides = { address: s.antigravityLsAddress || '', csrfToken: s.antigravityCsrfToken || '' };
    this.client = await discoverLanguageServer(overrides);
    const shouldLaunch = autoLaunch ?? s.antigravityAutoLaunch !== false;
    if (!this.client && shouldLaunch && (await launchAntigravityApp())) {
      for (let i = 0; i < 40 && !this.client; i++) {
        await sleep(1000);
        this.client = await discoverLanguageServer(overrides);
      }
    }
    this.emit('status', this._connSnapshot());
    if (!this.client) {
      const tried = (discoverLanguageServer.lastTried || []).join('; ');
      throw new Error(
        `Antigravity isn't running. Open the Antigravity app (signed in to your Google AI Pro account) and try again.${tried ? ` (tried: ${tried})` : ''}`
      );
    }
    return this.client;
  }

  _connSnapshot() {
    return this.client
      ? { connected: true, source: this.client.source, address: this.client.address, lsVersion: this.client.lsVersion }
      : { connected: false };
  }

  async status() {
    await this._load();
    let account = null;
    try {
      await this.connect({ autoLaunch: false });
      account = summarizeUserStatus(await this.client.getUserStatus().catch(() => null));
    } catch {
      // not connected
    }
    return {
      ...this._connSnapshot(),
      account,
      sessions: Object.keys(this.state.sessions).length,
      watching: this._watchers.size,
      usageToday: this.state.usage[today()] || { input: 0, output: 0, cacheRead: 0, turns: 0 },
    };
  }

  getSession(threadKey) {
    return this.state.sessions[threadKey] || null;
  }

  async resetThread(threadKey) {
    await this._load();
    this._stopWatcher(threadKey);
    delete this.state.sessions[threadKey];
    this._save();
  }

  _recordUsage(threadKey, tokens) {
    const day = today();
    const u = (this.state.usage[day] ||= { input: 0, output: 0, cacheRead: 0, turns: 0 });
    u.input += tokens.input;
    u.output += tokens.output;
    u.cacheRead += tokens.cacheRead;
    u.turns += 1;
    const sess = this.state.sessions[threadKey];
    if (sess) {
      sess.tokens = sess.tokens || { input: 0, output: 0, cacheRead: 0 };
      sess.tokens.input += tokens.input;
      sess.tokens.output += tokens.output;
      sess.tokens.cacheRead += tokens.cacheRead;
    }
    // keep 30 days
    for (const k of Object.keys(this.state.usage).sort().slice(0, -30)) delete this.state.usage[k];
    this._save();
    this.emit('usage', { threadKey, tokens, totals: u });
  }

  /**
   * Runs one human-style turn for a thread.
   * @returns {Promise<{text, conversationId, reused, tokens, pending, cancelled}>}
   */
  async runTurn({
    threadKey,
    prompt,
    botName = 'Nimbus',
    persona = '',
    instructions = '',
    integrations = [],
    historyContext = '',
    title = '',
    model,
    turnTimeoutMs,
    onText,
    onToolCall,
    registerCancel,
  }) {
    await this._load();
    if (this._busy.has(threadKey)) throw new Error('This bot is still working on the previous message in this thread.');
    this._busy.add(threadKey);
    this._stopWatcher(threadKey);
    try {
      const client = await this.connect();
      const settings = this.getSettings();
      const modelTier = model || settings.antigravityBotModel || settings.model || 'flash';
      const timeoutMs = turnTimeoutMs || settings.antigravityTurnTimeoutMs || 5 * 60 * 1000;

      let session = this.state.sessions[threadKey] || null;
      let conversationId = null;
      let afterStep = -1;
      let reused = false;

      if (session?.conversationId && session.model === modelTier) {
        const before = await readTranscript(session.conversationId);
        try {
          await client.sendFollowUp(session.conversationId, buildFollowUpMessage({ prompt }));
          conversationId = session.conversationId;
          afterStep = before.maxStep;
          reused = true;
        } catch (err) {
          console.warn('[antigravity-bot] follow-up failed, starting a fresh conversation:', err?.message);
        }
      }

      if (!conversationId) {
        const preamble = buildPersonaPreamble({ botName, persona, instructions, integrations });
        const created = await client.createConversation({
          title: `${botName} · ${title || prompt}`.replace(/\s+/g, ' ').slice(0, 60),
          model: modelTier,
          tags: ['nimbus-bot', `bot:${botName}`.slice(0, 40)],
          prompt: buildOpeningMessage({ preamble, historyContext, prompt }),
        });
        conversationId = created?.conversation?.id || created?.id;
        if (!conversationId) throw new Error('Antigravity did not return a conversation id.');
        session = { conversationId, model: modelTier, botName, createdAt: new Date().toISOString(), turns: 0, tokens: { input: 0, output: 0, cacheRead: 0 } };
        this.state.sessions[threadKey] = session;
      }

      let cancelled = false;
      registerCancel?.(() => {
        cancelled = true;
        client.cancel(conversationId).catch(() => {});
      });

      const result = await this._follow({ client, conversationId, afterStep, timeoutMs, onText, onToolCall, isCancelled: () => cancelled });

      session.turns = (session.turns || 0) + 1;
      session.lastStep = result.maxStep;
      session.updatedAt = new Date().toISOString();
      this._recordUsage(threadKey, result.tokens);

      if (result.pending && !cancelled) this._startWatcher(threadKey, conversationId, result.replyStep, botName);

      let text = result.reply;
      if (cancelled) text = text || '_Stopped._';
      else if (!text && result.pending) text = 'On it. This is taking a little longer; I will message you here when it is done.';
      else if (!text) throw new Error('Antigravity finished without a reply. Check the Antigravity window in case it is waiting for a confirmation.');

      return { text, conversationId, reused, tokens: result.tokens, pending: result.pending && !cancelled, cancelled, model: result.model };
    } finally {
      this._busy.delete(threadKey);
    }
  }

  /** Follows a running turn in the transcript + run state until it settles, times out, or is cancelled. */
  async _follow({ client, conversationId, afterStep, timeoutMs, onText, onToolCall, isCancelled }) {
    const started = Date.now();
    const seenTools = new Set();
    let lastText = '';
    let sawRunning = false;
    let idleStreak = 0;
    let t = await readTranscript(conversationId, afterStep);

    while (Date.now() - started < timeoutMs && !isCancelled()) {
      await sleep(350);
      const [conv, tr] = await Promise.all([client.getConversation(conversationId).catch(() => null), readTranscript(conversationId, afterStep)]);
      t = tr;
      const runState = conv?.state?.runState || null;

      for (const tc of t.toolCalls) {
        if (seenTools.has(tc.id)) continue;
        seenTools.add(tc.id);
        onToolCall?.(tc);
      }
      if (t.reply && t.reply !== lastText) {
        lastText = t.reply;
        idleStreak = 0;
        onText?.(lastText);
      }

      if (runState === 'RUN_STATE_RUNNING') {
        sawRunning = true;
        idleStreak = 0;
        continue;
      }
      if (runState === 'RUN_STATE_CANCELLING') break;

      const progressed = sawRunning || t.maxStep > afterStep;
      if (!progressed && Date.now() - started < 10000) continue; // follow-up may not have started yet

      if (t.waitingOnBackground) {
        idleStreak += 1;
        if (idleStreak > 90) break; // ~30s idle waiting for a subagent: hand off to the background watcher
        continue;
      }
      if (t.finalDone) break;
      if (runState === 'RUN_STATE_IDLE' && progressed) {
        idleStreak += 1;
        if (idleStreak >= 3) break;
      }
    }

    const timedOut = Date.now() - started >= timeoutMs;
    return {
      reply: t.reply,
      replyStep: t.replyStep,
      maxStep: t.maxStep,
      tokens: t.tokens,
      model: t.model,
      pending: t.waitingOnBackground || (timedOut && !t.finalDone),
    };
  }

  /** Grok-Bot-style "work landed": keep following background work and report it when it finishes. */
  _startWatcher(threadKey, conversationId, afterStep, botName) {
    this._stopWatcher(threadKey);
    const ctrl = { stopped: false };
    this._watchers.set(threadKey, ctrl);
    const maxMs = (this.getSettings().antigravityWatchMinutes || 30) * 60 * 1000;
    (async () => {
      const started = Date.now();
      let idle = 0;
      while (!ctrl.stopped && Date.now() - started < maxMs) {
        await sleep(2000);
        const client = await this.connect({ autoLaunch: false }).catch(() => null);
        if (!client) continue;
        const [conv, t] = await Promise.all([client.getConversation(conversationId).catch(() => null), readTranscript(conversationId, afterStep)]);
        const running = conv?.state?.runState === 'RUN_STATE_RUNNING';
        if (running || t.waitingOnBackground) {
          idle = 0;
          continue;
        }
        if (t.reply && (t.finalDone || ++idle >= 3)) {
          const sess = this.state.sessions[threadKey];
          if (sess) sess.lastStep = t.maxStep;
          this._recordUsage(threadKey, t.tokens);
          this.emit('work-landed', { threadKey, conversationId, botName, text: t.reply, tokens: t.tokens });
          break;
        }
      }
      if (this._watchers.get(threadKey) === ctrl) this._watchers.delete(threadKey);
    })().catch((err) => console.warn('[antigravity-bot] watcher error:', err?.message));
  }

  _stopWatcher(threadKey) {
    const w = this._watchers.get(threadKey);
    if (w) w.stopped = true;
    this._watchers.delete(threadKey);
  }

  stopAll() {
    for (const key of [...this._watchers.keys()]) this._stopWatcher(key);
  }
}

/** Pulls a few human-readable fields out of GetUserStatus without depending on its exact schema. */
function summarizeUserStatus(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const found = {};
  const want = /^(email|name|planName|planType|tier|userTier|teamsTier|plan|subscription)$/i;
  const walk = (obj, depth) => {
    if (!obj || typeof obj !== 'object' || depth > 4) return;
    for (const [k, v] of Object.entries(obj)) {
      if (want.test(k) && (typeof v === 'string' || typeof v === 'number') && !(k in found)) found[k] = v;
      else if (typeof v === 'object') walk(v, depth + 1);
    }
  };
  walk(raw, 0);
  return Object.keys(found).length ? found : { signedIn: true };
}
