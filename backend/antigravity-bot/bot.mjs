import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  discoverLanguageServer,
  launchAntigravityApp,
  readTranscript,
  transcriptPath,
  isSilentReply,
} from './ls-client.mjs';
import { buildPersonaPreamble, buildOpeningMessage, buildFollowUpMessage, buildAnswerMessage } from './persona.mjs';
import { BotLogger } from './logger.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);
const zeroTokens = () => ({ input: 0, output: 0, cacheRead: 0 });
const slug = (name) => String(name || 'bot').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bot';

const DEFAULT_TIMINGS = {
  pollMs: 350, // how often a live turn checks Antigravity
  settleTicks: 3, // idle polls in a row before a turn counts as finished
  startGraceMs: 10000, // how long a follow-up may take to visibly start
  backgroundIdleTicks: 90, // idle polls to wait for a subagent before handing the turn to the inbox
  inboxMs: 3000, // how often the inbox checks every bot conversation for new results
  inboxQuietMs: 15000, // without run state, how long a transcript must be quiet before delivering
  launchWaitMs: 40000, // how long to wait for Antigravity to come up after opening it
  retryDelayMs: 1500, // pause before nudging Antigravity after a transient error
  inboxMaxAgeDays: 7, // stop watching conversations idle for longer than this
};

const MEMORY_LIMIT = 6000;

/** An error the host can show as-is: `kind` says what happened, `message` is written for the user. */
export class BotError extends Error {
  constructor(kind, message, detail = '') {
    super(message);
    this.kind = kind;
    this.detail = detail;
  }
}

export const FRIENDLY = {
  quota: "I've used up your Antigravity plan's model quota for now. It resets on Google's schedule; try again after it does, or switch to a lighter model tier.",
  auth: 'Antigravity says you are signed out. Open the Antigravity app, sign in with your Google AI Pro account, then send this again.',
  overloaded: "Google's model servers are overloaded right now and I couldn't finish. Please try again in a minute.",
  network: "I lost the connection to Google's model servers partway through. Check your internet connection and send it again.",
  model_access: "Your Antigravity account doesn't have access to that model tier. Pick another model in Settings.",
  model: 'The model hit an error and stopped. Send it again, or rephrase the request.',
  not_running: "Antigravity isn't running. Open the Antigravity app (signed in to your Google AI Pro account) and try again.",
  no_reply: 'Antigravity finished without a reply. Check the Antigravity window in case it is waiting for a confirmation.',
  timeout: 'This is taking longer than usual. I will keep working on it and message you here when it is done.',
};

/**
 * Antigravity Bot — a persistent, human-like personal agent that runs on the user's
 * signed-in Antigravity (Google AI Pro) plan through the local language server.
 *
 *  - One persistent Antigravity conversation per thread (memory lives in Antigravity),
 *    plus an editable per-bot memory file it reads at the start of every conversation.
 *  - Follow-ups go into the same conversation; falls back to a fresh one seeded with recent history.
 *  - Streams replies and tool calls live from Antigravity's transcript.
 *  - Model errors are classified (quota, auth, overloaded, network, ...); transient ones retry once.
 *  - When Antigravity asks the user a question, the question comes back as the reply and the
 *    user's next message answers it.
 *  - An always-on inbox watches every bot conversation, so results that arrive later
 *    (subagents, background tasks, scheduled wake-ups, slow turns) are delivered as `work-landed`.
 *  - Messages to a busy thread queue up instead of failing.
 *  - Meters the plan tokens every turn uses (`usage`) and logs to <dataDir>/logs/antigravity-bot.log.
 *
 * Events: 'status', 'work-landed' ({threadKey, text, conversationId, tokens, botName}),
 *         'usage' ({threadKey, tokens, totals}), 'question' ({threadKey, questions}).
 */
export class AntigravityBot extends EventEmitter {
  constructor({ dataDir, getSettings = () => ({}), timings = {}, launchApp = launchAntigravityApp }) {
    super();
    this.dataDir = dataDir;
    this.getSettings = getSettings;
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.launchApp = launchApp;
    this.client = null;
    this.state = { sessions: {}, usage: {} };
    this.log = new BotLogger(path.join(dataDir, 'logs', 'antigravity-bot.log'));
    this._loaded = null;
    this._saveTimer = null;
    this._chains = new Map(); // threadKey -> tail of that thread's turn queue
    this._active = new Set(); // threadKeys with a live turn
    this._inboxTimer = null;
    this._inboxBusy = false;
    this._connecting = null;
  }

  get stateFile() {
    return path.join(this.dataDir, 'antigravity-bot.json');
  }

  memoryFile(botName) {
    return path.join(this.dataDir, 'memory', `${slug(botName)}.md`);
  }

  async readMemory(botName) {
    try {
      return (await fs.readFile(this.memoryFile(botName), 'utf8')).slice(-MEMORY_LIMIT);
    } catch {
      return '';
    }
  }

  _load() {
    this._loaded ||= (async () => {
      try {
        const json = JSON.parse(await fs.readFile(this.stateFile, 'utf8'));
        this.state = { sessions: json.sessions || {}, usage: json.usage || {} };
      } catch {
        // first run
      }
    })();
    return this._loaded;
  }

  _save() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.flush().catch((err) => this.log.warn('save failed', { error: err.message })), 250);
  }

  async flush() {
    clearTimeout(this._saveTimer);
    await fs.mkdir(this.dataDir, { recursive: true });
    const tmp = `${this.stateFile}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(this.state, null, 2) + '\n', 'utf8');
    await fs.rename(tmp, this.stateFile); // atomic: a crash never leaves a half-written state file
  }

  /** Connects to the local language server, optionally opening Antigravity.app and waiting for it. */
  connect({ autoLaunch } = {}) {
    // One discovery at a time, shared by concurrent callers
    this._connecting ||= this._connect({ autoLaunch }).finally(() => {
      this._connecting = null;
    });
    return this._connecting;
  }

  async _connect({ autoLaunch }) {
    if (this.client) {
      try {
        await this.client.ping();
        return this.client;
      } catch {
        this.log.warn('language server stopped answering; rediscovering', { address: this.client.address });
        this.client = null;
      }
    }
    const s = this.getSettings();
    const overrides = { address: s.antigravityLsAddress || '', csrfToken: s.antigravityCsrfToken || '' };
    this.client = await discoverLanguageServer(overrides);
    const shouldLaunch = autoLaunch ?? s.antigravityAutoLaunch !== false;
    if (!this.client && shouldLaunch && (await this.launchApp())) {
      this.log.info('opened Antigravity; waiting for its language server');
      const until = Date.now() + this.timings.launchWaitMs;
      while (!this.client && Date.now() < until) {
        await sleep(1000);
        this.client = await discoverLanguageServer(overrides);
      }
    }
    this.emit('status', this._connSnapshot());
    if (!this.client) {
      throw new BotError('not_running', FRIENDLY.not_running, (discoverLanguageServer.lastTried || []).join('; '));
    }
    this.log.info('connected', { source: this.client.source, address: this.client.address, lsVersion: this.client.lsVersion });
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
      inbox: Boolean(this._inboxTimer),
      activeTurns: this._active.size,
      usageToday: this.state.usage[today()] || { ...zeroTokens(), turns: 0 },
    };
  }

  getSession(threadKey) {
    return this.state.sessions[threadKey] || null;
  }

  async resetThread(threadKey) {
    await this._load();
    delete this.state.sessions[threadKey];
    this._save();
    this.log.info('thread reset', { threadKey });
  }

  _recordUsage(threadKey, tokens) {
    if (!tokens || !(tokens.input || tokens.output)) return;
    const day = today();
    const u = (this.state.usage[day] ||= { ...zeroTokens(), turns: 0 });
    u.input += tokens.input;
    u.output += tokens.output;
    u.cacheRead += tokens.cacheRead;
    u.turns += 1;
    const sess = this.state.sessions[threadKey];
    if (sess) {
      sess.tokens ||= zeroTokens();
      sess.tokens.input += tokens.input;
      sess.tokens.output += tokens.output;
      sess.tokens.cacheRead += tokens.cacheRead;
    }
    for (const k of Object.keys(this.state.usage).sort().slice(0, -30)) delete this.state.usage[k];
    this._save();
    this.emit('usage', { threadKey, tokens, totals: u });
  }

  /**
   * Runs one human-style turn for a thread. Turns for the same thread queue up in order.
   * @returns {Promise<{text, conversationId, reused, tokens, pending, cancelled, question, model}>}
   */
  runTurn(opts) {
    const key = opts.threadKey;
    const prev = this._chains.get(key) || Promise.resolve();
    const next = prev.then(() => this._runTurn(opts));
    const tail = next.catch(() => {});
    this._chains.set(key, tail);
    tail.then(() => {
      if (this._chains.get(key) === tail) this._chains.delete(key);
    });
    return next;
  }

  async _runTurn({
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
    this._active.add(threadKey);
    const started = Date.now();
    try {
      let client = await this.connect();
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
          if (session.pendingQuestion) {
            // Antigravity is blocked on ask_question: stop that wait, then answer in plain words
            await client.cancel(session.conversationId).catch(() => {});
            await this._waitIdle(client, session.conversationId, 5000);
            await client.sendFollowUp(session.conversationId, buildAnswerMessage({ questions: session.pendingQuestion.questions, answer: prompt }));
            session.pendingQuestion = null;
          } else {
            await client.sendFollowUp(session.conversationId, buildFollowUpMessage({ prompt }));
          }
          conversationId = session.conversationId;
          afterStep = before.maxStep;
          reused = true;
        } catch (err) {
          this.log.warn('follow-up failed; starting a fresh conversation', { threadKey, error: err.message });
        }
      }

      if (!conversationId) {
        const preamble = buildPersonaPreamble({
          botName,
          persona,
          instructions,
          integrations,
          memoryFile: this.memoryFile(botName),
          memory: await this.readMemory(botName),
        });
        const created = await client.createConversation({
          title: `${botName} · ${title || prompt}`.replace(/\s+/g, ' ').slice(0, 60),
          model: modelTier,
          tags: ['nimbus-bot', `bot:${slug(botName)}`.slice(0, 40)],
          prompt: buildOpeningMessage({ preamble, historyContext, prompt }),
        });
        conversationId = created?.conversation?.id || created?.id;
        if (!conversationId) throw new BotError('model', 'Antigravity did not start a conversation. Try again in a moment.');
        session = {
          conversationId,
          model: modelTier,
          botName,
          createdAt: new Date().toISOString(),
          turns: 0,
          deliveredStep: -1,
          tokens: zeroTokens(),
        };
        this.state.sessions[threadKey] = session;
      }
      session.botName = botName;
      this.log.info('turn started', { threadKey, conversationId, reused, model: modelTier });

      let cancelled = false;
      registerCancel?.(() => {
        cancelled = true;
        this.client?.cancel(conversationId).catch(() => {});
      });

      const follow = (from) =>
        this._follow({ conversationId, afterStep: from, timeoutMs, onText, onToolCall, isCancelled: () => cancelled });
      let result = await follow(afterStep);
      const tokens = { ...result.tokens };

      // Transient failure that outlasted Antigravity's own retries: nudge it once to carry on
      if (!cancelled && result.error && !result.reply && ['overloaded', 'network'].includes(result.error.kind)) {
        this.log.warn('transient model error; retrying once', { threadKey, error: result.error.message });
        await sleep(this.timings.retryDelayMs);
        client = await this.connect({ autoLaunch: false });
        await client.sendFollowUp(conversationId, 'The last request failed with a temporary error. Please continue the task where you left off.');
        result = await follow(result.maxStep);
        tokens.input += result.tokens.input;
        tokens.output += result.tokens.output;
        tokens.cacheRead += result.tokens.cacheRead;
      }

      session.turns = (session.turns || 0) + 1;
      session.updatedAt = new Date().toISOString();
      // Everything up to here has been shown to the user; the inbox delivers anything newer
      session.deliveredStep = result.pending ? Math.max(afterStep, result.replyStep) : result.maxStep;
      this._recordUsage(threadKey, tokens);
      this.log.info('turn finished', {
        threadKey,
        conversationId,
        ms: Date.now() - started,
        pending: result.pending,
        error: result.error?.kind,
        question: Boolean(result.pendingQuestion),
        tokens,
      });

      const base = { conversationId, reused, tokens, model: result.model, cancelled, pending: false, question: null };
      if (cancelled) {
        this._save();
        return { ...base, text: result.reply || '_Stopped._' };
      }

      if (result.pendingQuestion) {
        session.pendingQuestion = result.pendingQuestion;
        session.deliveredStep = result.maxStep;
        this._save();
        this.emit('question', { threadKey, questions: result.pendingQuestion.questions });
        return { ...base, text: formatQuestions(result.reply, result.pendingQuestion.questions), question: result.pendingQuestion };
      }

      this._save();
      if (result.error && !result.reply) {
        throw new BotError(result.error.kind, FRIENDLY[result.error.kind] || FRIENDLY.model, result.error.message);
      }
      if (result.pending) {
        this.startInbox();
        const interim = result.reply ? `${result.reply}\n\n_${FRIENDLY.timeout}_` : FRIENDLY.timeout;
        return { ...base, text: interim, pending: true };
      }
      if (!result.reply) throw new BotError('no_reply', FRIENDLY.no_reply);
      return { ...base, text: result.reply };
    } catch (err) {
      if (!(err instanceof BotError)) this.log.error('turn failed', { threadKey, error: err.message });
      throw err;
    } finally {
      this._active.delete(threadKey);
    }
  }

  async _waitIdle(client, conversationId, maxMs) {
    const until = Date.now() + maxMs;
    while (Date.now() < until) {
      const conv = await client.getConversation(conversationId).catch(() => null);
      const rs = conv?.state?.runState;
      if (rs !== 'RUN_STATE_RUNNING' && rs !== 'RUN_STATE_CANCELLING') return;
      await sleep(250);
    }
  }

  /** Follows a running turn in the transcript + run state until it settles, times out, or is cancelled. */
  async _follow({ conversationId, afterStep, timeoutMs, onText, onToolCall, isCancelled }) {
    const { pollMs, settleTicks, startGraceMs, backgroundIdleTicks } = this.timings;
    const started = Date.now();
    const seenTools = new Set();
    let lastText = '';
    let sawRunning = false;
    let idleStreak = 0;
    let lsFailures = 0;
    let t = await readTranscript(conversationId, afterStep);

    while (Date.now() - started < timeoutMs && !isCancelled()) {
      await sleep(pollMs);
      let conv = null;
      try {
        if (!this.client) throw new Error('disconnected');
        conv = await this.client.getConversation(conversationId);
        lsFailures = 0;
      } catch {
        // Antigravity may be restarting: the transcript on disk keeps working; reconnect now and then
        if (++lsFailures % 10 === 0) await this.connect({ autoLaunch: false }).catch(() => {});
      }
      t = await readTranscript(conversationId, afterStep);
      const runState = conv?.state?.runState || null;

      for (const tc of t.toolCalls) {
        if (seenTools.has(tc.id)) continue;
        seenTools.add(tc.id);
        if (tc.name !== 'ask_question') onToolCall?.(tc);
      }
      if (t.reply && t.reply !== lastText && !isSilentReply(t.reply)) {
        lastText = t.reply;
        idleStreak = 0;
        onText?.(lastText);
      }

      if (t.pendingQuestion) break; // Antigravity is waiting on the user
      if (runState === 'RUN_STATE_RUNNING') {
        sawRunning = true;
        idleStreak = 0;
        continue;
      }
      if (runState === 'RUN_STATE_CANCELLING') break;

      const progressed = sawRunning || t.maxStep > afterStep;
      if (!progressed && Date.now() - started < startGraceMs) continue; // follow-up may not have started yet

      if (t.waitingOnBackground) {
        if (++idleStreak > backgroundIdleTicks) break; // hand the rest to the inbox
        continue;
      }
      if (t.finalDone && runState !== null) break;
      const idle = runState === 'RUN_STATE_IDLE' || (runState === null && lsFailures > 0);
      if (idle && (progressed || t.error)) {
        if (++idleStreak >= settleTicks) break;
      }
    }

    const timedOut = Date.now() - started >= timeoutMs;
    return {
      reply: isSilentReply(t.reply) ? '' : t.reply,
      replyStep: t.replyStep,
      maxStep: t.maxStep,
      tokens: t.tokens,
      model: t.model,
      error: t.error,
      pendingQuestion: t.pendingQuestion,
      pending: !isCancelled() && !t.pendingQuestion && !t.error && (t.waitingOnBackground || (timedOut && !t.finalDone)),
    };
  }

  /**
   * Always-on inbox: watches every bot conversation and delivers new results that arrive while
   * no turn is running — subagent results, background tasks finishing, Antigravity `schedule`
   * wake-ups, or a slow turn that outlived its timeout. Replies of exactly [silent] are dropped.
   */
  startInbox() {
    if (this._inboxTimer) return;
    this._inboxTimer = setInterval(() => {
      this.checkInbox().catch((err) => this.log.warn('inbox check failed', { error: err.message }));
    }, this.timings.inboxMs);
    this._inboxTimer.unref?.();
    this.log.info('inbox started');
  }

  stopInbox() {
    clearInterval(this._inboxTimer);
    this._inboxTimer = null;
  }

  async checkInbox() {
    if (this._inboxBusy) return;
    this._inboxBusy = true;
    try {
      await this._load();
      const maxAge = this.timings.inboxMaxAgeDays * 86400000;
      for (const [threadKey, sess] of Object.entries(this.state.sessions)) {
        if (this._active.has(threadKey) || this._chains.has(threadKey) || !sess.conversationId) continue;
        let mtime;
        try {
          mtime = (await fs.stat(transcriptPath(sess.conversationId))).mtimeMs;
        } catch {
          continue;
        }
        if (Date.now() - mtime > maxAge) continue;
        if (sess.inboxMtime && mtime <= sess.inboxMtime) continue;

        const delivered = sess.deliveredStep ?? -1;
        const t = await readTranscript(sess.conversationId, delivered);
        if (t.maxStep <= delivered) {
          sess.inboxMtime = mtime;
          continue;
        }
        if (t.waitingOnBackground && !t.pendingQuestion) continue;
        const client = this.client || (await this.connect({ autoLaunch: false }).catch(() => null));
        const conv = client ? await client.getConversation(sess.conversationId).catch(() => null) : null;
        if (conv?.state?.runState === 'RUN_STATE_RUNNING') continue; // still working: check again later
        if (!conv && Date.now() - mtime < this.timings.inboxQuietMs) continue; // no run state: wait for the file to go quiet
        if (this._active.has(threadKey) || this._chains.has(threadKey)) continue; // a turn started meanwhile

        sess.inboxMtime = mtime;
        sess.deliveredStep = t.maxStep;
        this._recordUsage(threadKey, t.tokens);
        let text = '';
        if (t.pendingQuestion) {
          sess.pendingQuestion = t.pendingQuestion;
          text = formatQuestions(t.reply, t.pendingQuestion.questions);
        } else if (t.error && !t.reply) {
          text = FRIENDLY[t.error.kind] || FRIENDLY.model;
        } else if (t.reply && t.replyStep > t.lastUserStep && !isSilentReply(t.reply)) {
          text = t.reply;
        }
        this._save();
        if (!text) continue;
        this.log.info('work landed', { threadKey, conversationId: sess.conversationId, step: t.maxStep });
        this.emit('work-landed', { threadKey, conversationId: sess.conversationId, botName: sess.botName, text, tokens: t.tokens });
      }
    } finally {
      this._inboxBusy = false;
    }
  }

  stopAll() {
    this.stopInbox();
  }
}

/** Renders Antigravity's ask_question as a normal chat message the user can answer. */
export function formatQuestions(lead, questions) {
  const parts = [];
  if (lead && !isSilentReply(lead)) parts.push(lead);
  else parts.push(questions.length > 1 ? 'Before I go on, I need a few decisions from you:' : 'Before I go on, I need a decision from you:');
  questions.forEach((q, i) => {
    parts.push(`${questions.length > 1 ? `**${i + 1}. ` : '**'}${q.question}**`);
    q.options.forEach((o, j) => {
      const recommended = /^\(Recommended\)/i.test(o);
      parts.push(`   ${String.fromCharCode(97 + j)}) ${o.replace(/^\(Recommended\)\s*/i, '')}${recommended ? ' _(recommended)_' : ''}`);
    });
  });
  parts.push('_Reply here with your choice (e.g. "1a, 2b") or in your own words._');
  return parts.join('\n');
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
