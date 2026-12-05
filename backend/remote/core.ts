import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { REMOTE_HELP, findBot, type ProgressItem, type RemoteAction } from '../../shared/remote.ts';
import { parseFaces, type MascotFace } from '../../shared/mascot-svg.ts';
import { MAX_FILES_PER_REPLY, pathsInReply, phoneReplyText, reportIdsInReply, safeFileName, whyNotSendable, type FileFacts } from '../../shared/remote-files.ts';

/**
 * The phone remote's one place that touches the app. Telegram and the Wi-Fi page hand it a checked
 * RemoteAction (shared/remote.ts) and show what it answers. It never runs anything a desktop chat
 * couldn't: a phone message is a prompt to a bot, a Stop, or an answer to a step that asked for OK.
 */

export interface RemoteBot {
  id: string;
  name: string;
  emoji?: string;
  accent?: string;
}

export interface RemoteThread {
  id: string;
  projectId: string;
  updatedAt?: string;
  messages: { role: string; content: string; createdAt?: string }[];
}

export interface RemoteDeps {
  store: {
    dataDir: string;
    getState(): { projects: RemoteBot[]; threads: RemoteThread[]; activeProjectId?: string | null };
    createThread(projectId: string, title?: string, options?: { activate?: boolean }): { id: string };
  };
  orchestrator: EventEmitter & {
    runPrompt(input: { prompt: string; projectId?: string; threadId?: string; source: string }): Promise<{
      ok: boolean;
      threadId?: string;
      error?: string;
      assistantMsg?: { content?: string } | null;
      pending?: boolean;
    }>;
    cancelActiveRun(threadId?: string): { stopped: boolean; message?: string };
    activeRuns?: Map<string, unknown>;
    agBot?: { getSession(threadKey: string): { pendingApproval?: { description?: string; target?: string } | null } | null };
    reports?: { htmlPath(id: string): string | null; get(id: string): { title?: string; share?: { url?: string } | null } | null };
  };
  mcpHub: EventEmitter & {
    getSnapshot(): { pendingApprovals: { id: string; toolName: string; serverId: string; agentName?: string; createdAt: string }[] };
    resolveApproval(id: string, decision: 'allow' | 'deny'): boolean;
  };
  /** Your home folder: files a bot names may only be sent from inside it (default: this user's). */
  home?: string;
  /** A JPEG of the screen right now, or null when this computer won't allow it (macOS: Screen Recording). */
  screenshot?: () => Promise<Buffer | null>;
  /** Optional HTTP fetch implementation (Electron passes net.fetch so system proxies & root certs work). */
  fetchImpl?: typeof fetch;
}

/** A file going to the phone with a reply. */
export interface OutFile {
  path: string;
  name: string;
  caption?: string;
  /** Show it as a picture, not a file. */
  photo?: boolean;
}

/** Where a phone is pointed: one bot, and the chat it is talking in. */
export interface RemoteSession {
  botId?: string;
  threadId?: string;
  /** The phone asked for a new chat: the next message starts one. */
  fresh?: boolean;
}

export interface RemoteAnswer {
  text: string;
  /** Show Approve / Deny buttons under this message. */
  askApproval?: boolean;
  /** Files and reports that go with this reply. */
  files?: OutFile[];
  /** The bot could not do it (the job ended without a reply). */
  failed?: boolean;
  /** The bot is still working in the background; its reply arrives later as a push. */
  later?: boolean;
  /** A prompt was started; its reply comes later through `onReply`. */
  started?: Promise<RemoteAnswer>;
}

/** Something a phone should hear about without asking: a reply that landed, or a step that needs OK. */
export interface RemotePush {
  threadId: string;
  botName: string;
  text: string;
  askApproval: boolean;
  files?: OutFile[];
}

const AUDIT_FILE = 'remote-audit.jsonl';
/** The longest a phone job keeps the computer awake while waiting for its reply. */
export const AWAKE_CAP_MS = 2 * 60 * 60 * 1000;
const FACES_FILE = 'remote-faces.json';
const SCREENS_DIR = 'remote-screens';

/** A job's checklist changed: the phone that started it shows the new state. */
export interface RemoteProgress {
  threadId: string;
  botName: string;
  items: ProgressItem[];
}

export class RemoteCore extends EventEmitter {
  private recent = new Map<string, number>();
  private deps: RemoteDeps;
  constructor(deps: RemoteDeps) {
    super();
    this.deps = deps;
    deps.orchestrator.on('orchestrator:event', (ev: { type: string; threadId?: string; assistantMsg?: { content?: string; orchestration?: { antigravity?: { approval?: unknown } } } }) => {
      if (ev.type !== 'proactive_message' || !ev.threadId || !ev.assistantMsg?.content) return;
      this.jobDone(ev.threadId); // a reply that finished in the background has landed
      this.push(ev.threadId, ev.assistantMsg.content, Boolean(ev.assistantMsg.orchestration?.antigravity?.approval) || this.heldStep(ev.threadId) !== null);
    });
    deps.orchestrator.on('orchestrator:event', (ev: { type: string; threadId?: string; trace?: { checklist?: ProgressItem[] } }) => {
      if (!ev.threadId) return;
      if (ev.type === 'run_complete' || ev.type === 'run_error') this.progress.delete(ev.threadId);
      if (ev.type !== 'checklist' || !Array.isArray(ev.trace?.checklist)) return;
      const items = ev.trace.checklist.map(({ content, status }) => ({ content: String(content), status }));
      this.progress.set(ev.threadId, items);
      const thread = this.deps.store.getState().threads.find((t) => t.id === ev.threadId);
      const bot = this.bots().find((b) => b.id === thread?.projectId);
      this.emit('progress', { threadId: ev.threadId, botName: bot?.name || 'Nimbus', items } satisfies RemoteProgress);
    });
    deps.mcpHub.on('approval:request', (req: { toolName: string; serverId: string; agentName?: string }) => {
      this.emit('push', { threadId: '', botName: req.agentName || 'Nimbus', text: `Wants to use ${req.toolName} (${req.serverId}). Allow it?`, askApproval: true } satisfies RemotePush);
    });
  }

  /** Each running job's latest checklist, by chat. */
  private progress = new Map<string, ProgressItem[]>();

  /** The live checklist of the job running in this chat (empty when it has none or is done). */
  progressFor(threadId: string | undefined): ProgressItem[] {
    return (threadId && this.deps.orchestrator.activeRuns?.has(threadId) && this.progress.get(threadId)) || [];
  }

  bots(): RemoteBot[] {
    return this.deps.store.getState().projects.map(({ id, name, emoji, accent }) => ({ id, name, emoji, accent }));
  }

  private facesCache: { version: string; faces: Record<string, MascotFace> } | null = null;

  /** Each bot's own mascot, as the app window drew it (kept on disk for launches without a window). */
  faces(): { version: string; faces: Record<string, MascotFace> } {
    if (this.facesCache) return this.facesCache;
    let faces: Record<string, MascotFace> = {};
    try {
      faces = parseFaces(JSON.parse(fs.readFileSync(path.join(this.deps.store.dataDir, FACES_FILE), 'utf8')));
    } catch {
      /* none yet: the phone shows the default mascot */
    }
    return (this.facesCache = { version: hashOf(faces), faces });
  }

  /** Checked like anything else from outside the main process; only drawings are kept. */
  setFaces(raw: unknown): string {
    const faces = parseFaces(raw);
    const version = hashOf(faces);
    if (version === this.faces().version) return version;
    fs.writeFileSync(path.join(this.deps.store.dataDir, FACES_FILE), JSON.stringify(faces), { mode: 0o600 });
    this.facesCache = { version, faces };
    return version;
  }

  /** The bot this phone talks to: its own choice, else the bot open in Nimbus, else the first. */
  currentBot(session: RemoteSession): RemoteBot | null {
    const bots = this.bots();
    const state = this.deps.store.getState();
    return bots.find((b) => b.id === session.botId) || bots.find((b) => b.id === state.activeProjectId) || bots[0] || null;
  }

  /** The chat the phone is in: its own, else the bot's latest chat (as opening the bot in Nimbus would). */
  thread(session: RemoteSession): RemoteThread | null {
    const bot = this.currentBot(session);
    if (!bot || session.fresh) return null;
    const threads = this.deps.store.getState().threads.filter((t) => t.projectId === bot.id);
    return threads.find((t) => t.id === session.threadId) || threads.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0] || null;
  }

  running(session: RemoteSession): boolean {
    const id = this.thread(session)?.id;
    return Boolean(id && this.deps.orchestrator.activeRuns?.has(id));
  }

  /** The step an Antigravity chat is holding for OK, if any. */
  heldStep(threadId: string | undefined): string | null {
    if (!threadId) return null;
    const a = this.deps.orchestrator.agBot?.getSession(threadId)?.pendingApproval;
    return a ? a.description || a.target || 'A step' : null;
  }

  pendingTools() {
    return this.deps.mcpHub.getSnapshot().pendingApprovals;
  }

  /**
   * Does one checked action. `session` is changed in place (the caller saves it). `who` names the
   * phone in the audit log ("telegram", "wifi"); message text is never written there.
   */
  async handle(action: RemoteAction, session: RemoteSession, who: string): Promise<RemoteAnswer> {
    this.audit(who, action);
    switch (action.kind) {
      case 'help':
        return { text: REMOTE_HELP };
      case 'bots': {
        const cur = this.currentBot(session);
        const list = this.bots().map((b) => `${b.id === cur?.id ? '> ' : '  '}${b.emoji ? `${b.emoji} ` : ''}${b.name}`);
        return { text: list.length ? `${list.join('\n')}\n\nSwitch with /use Name` : 'No bots yet. Add one in Nimbus.' };
      }
      case 'use': {
        const bot = findBot(this.bots(), action.bot);
        if (!bot) return { text: `No single bot matches "${action.bot}". Send /bots to see them.` };
        session.botId = bot.id;
        session.threadId = undefined;
        session.fresh = false;
        return { text: `Now talking to ${bot.name}.` };
      }
      case 'new': {
        session.threadId = undefined;
        session.fresh = true;
        return { text: 'New chat. Your next message starts it.' };
      }
      case 'status': {
        const bot = this.currentBot(session);
        if (!bot) return { text: 'No bots yet. Add one in Nimbus.' };
        const held = this.heldStep(this.thread(session)?.id);
        if (held) return { text: `${bot.name} is waiting for your OK:\n${held}`, askApproval: true };
        const tools = this.pendingTools();
        if (tools.length) return { text: `${tools[0].agentName || 'A bot'} wants to use ${tools[0].toolName}. Allow it?`, askApproval: true };
        if (this.running(session)) return { text: `${bot.name} is working on it.` };
        const last = this.thread(session)?.messages.filter((m) => m.role === 'assistant').at(-1);
        return { text: last ? `${bot.name} is free. Last reply:\n${last.content.slice(0, 600)}` : `${bot.name} is free.` };
      }
      case 'stop': {
        const id = this.thread(session)?.id;
        if (!id) return { text: 'Nothing to stop.' };
        const r = this.deps.orchestrator.cancelActiveRun(id);
        return { text: r.stopped ? r.message || 'Stopped.' : 'Nothing is running.' };
      }
      case 'approve':
      case 'deny': {
        const yes = action.kind === 'approve';
        if (this.heldStep(this.thread(session)?.id)) return this.prompt(yes ? 'Yes' : 'No', session);
        const tool = this.pendingTools()[0];
        if (tool) {
          this.deps.mcpHub.resolveApproval(tool.id, yes ? 'allow' : 'deny');
          return { text: yes ? `Allowed ${tool.toolName}.` : `Denied ${tool.toolName}.` };
        }
        return { text: 'Nothing is waiting for your OK.' };
      }
      case 'screen':
        return this.screen();
      case 'send':
        if (this.running(session)) return { text: 'Still working on the last message. Send /stop to stop it, or wait for the reply.' };
        return this.prompt(action.text, session, action.files || []);
    }
  }

  /** Threads with a phone job still out, and when each stops holding the computer awake. */
  private jobs = new Map<string, ReturnType<typeof setTimeout>>();

  /** True while a phone job is out: the app keeps the computer from sleeping (see 'awake'). */
  get awake(): boolean {
    return this.jobs.size > 0;
  }

  private jobStarted(threadId: string) {
    const was = this.awake;
    clearTimeout(this.jobs.get(threadId));
    const cap = setTimeout(() => this.jobDone(threadId), AWAKE_CAP_MS);
    cap.unref?.();
    this.jobs.set(threadId, cap);
    if (!was) this.emit('awake', true);
  }

  private jobDone(threadId: string) {
    if (!this.jobs.has(threadId)) return;
    clearTimeout(this.jobs.get(threadId));
    this.jobs.delete(threadId);
    if (!this.awake) this.emit('awake', false);
  }

  /**
   * A reply as it goes to a phone: its reports (made by Nimbus) and the files it names that are
   * yours to share (shared/remote-files.ts) come attached; report links become their titles.
   */
  outgoing(reply: string): { text: string; files: OutFile[] } {
    const files: OutFile[] = [];
    const reports = this.deps.orchestrator.reports;
    for (const id of reports ? reportIdsInReply(reply) : []) {
      const file = reports!.htmlPath(id);
      const meta = reports!.get(id);
      if (!file || !meta) continue;
      const title = meta.title || 'Report';
      files.push({ path: file, name: `${safeFileName(title, 'Report')}.html`, caption: meta.share?.url ? `${title}\n${meta.share.url}` : title });
    }
    const home = this.deps.home || os.homedir();
    // Compared after following links on both sides: a home or data folder reached through a link still counts
    const realOr = (p: string) => {
      try {
        return fs.realpathSync(p);
      } catch {
        return p;
      }
    };
    const realHome = realOr(home);
    const realData = realOr(this.deps.store.dataDir);
    let named = 0;
    for (const p of pathsInReply(reply, home)) {
      if (named >= MAX_FILES_PER_REPLY) break;
      let facts: FileFacts | null = null;
      try {
        const real = fs.realpathSync(p);
        const st = fs.statSync(real);
        facts = { real, isFile: st.isFile(), size: st.size };
      } catch {
        facts = null;
      }
      if (whyNotSendable(facts, realHome, realData) !== null) continue;
      files.push({ path: facts!.real, name: path.basename(facts!.real) });
      named++;
    }
    return { text: phoneReplyText(reply), files };
  }

  /** The screen as a picture, kept only for the last few asks (the folder never grows). */
  private async screen(): Promise<RemoteAnswer> {
    let jpeg: Buffer | null = null;
    try {
      jpeg = (await this.deps.screenshot?.()) || null;
    } catch {
      jpeg = null;
    }
    if (!jpeg?.length) return { text: process.platform === 'darwin' ? 'Nimbus cannot see the screen. On the computer, allow Nimbus in System Settings, Privacy & Security, Screen Recording.' : 'Nimbus could not take a picture of the screen.' };
    const dir = path.join(this.deps.store.dataDir, SCREENS_DIR);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, `screen-${Date.now()}.jpg`);
    fs.writeFileSync(file, jpeg, { mode: 0o600 });
    const old = fs.readdirSync(dir).filter((f) => /^screen-\d+\.jpg$/.test(f)).sort().slice(0, -3);
    for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
    return { text: 'Your screen now.', files: [{ path: file, name: 'Screen.jpg', photo: true }] };
  }

  private prompt(text: string, session: RemoteSession, attached: string[] = []): RemoteAnswer {
    const bot = this.currentBot(session);
    if (!bot) return { text: 'No bots yet. Add one in Nimbus.' };
    session.botId = bot.id;
    // Fix the chat before the run starts, so the phone shows the message and "working" right away
    session.threadId = (this.thread(session) || this.deps.store.createThread(bot.id, 'From phone', { activate: false })).id;
    session.fresh = false;
    const threadId = session.threadId;
    this.jobStarted(threadId);
    const started = this.deps.orchestrator
      // The same form Studio uses for dropped files, so Nimbus shows them as file cards
      .runPrompt({ prompt: attached.length ? `[Attached files: ${attached.join(', ')}]\n${text}` : text, projectId: bot.id, threadId: session.threadId, source: 'remote' })
      .then((r): RemoteAnswer => {
        if (r.threadId) session.threadId = r.threadId;
        if (!r.pending) this.jobDone(threadId); // pending: Antigravity keeps working; its reply lands later
        if (!r.ok) return { text: `${bot.name} couldn't do that: ${r.error || 'unknown error'}`, failed: true };
        if (r.pending) return { text: `${bot.name} is on it. The reply comes here when it lands.`, later: true };
        const reply = r.assistantMsg?.content || '';
        this.seen(session.threadId, reply);
        const out = this.outgoing(reply);
        return { text: out.text || 'Done.', askApproval: this.heldStep(session.threadId) !== null, files: out.files };
      })
      .catch((err: Error): RemoteAnswer => {
        this.jobDone(threadId);
        return { text: `${bot.name} couldn't do that: ${err.message}`, failed: true };
      });
    return { text: `${bot.name} is on it.`, started };
  }

  private push(threadId: string, content: string, askApproval: boolean) {
    if (this.seen(threadId, content)) return;
    const thread = this.deps.store.getState().threads.find((t) => t.id === threadId);
    const bot = this.bots().find((b) => b.id === thread?.projectId);
    const out = this.outgoing(content);
    this.emit('push', { threadId, botName: bot?.name || 'Nimbus', text: out.text, askApproval, files: out.files } satisfies RemotePush);
  }

  /** True when this exact reply was already sent in the last minute (a run's answer and its landed copy). */
  private seen(threadId: string | undefined, content: string): boolean {
    const key = `${threadId}:${content.length}:${content.slice(0, 200)}`;
    const now = Date.now();
    for (const [k, at] of this.recent) if (now - at > 60_000) this.recent.delete(k);
    if (this.recent.has(key)) return true;
    this.recent.set(key, now);
    return false;
  }

  /** Append-only: who asked for what, when. Never the message text or any secret. */
  private audit(who: string, action: RemoteAction) {
    const line = JSON.stringify({ at: new Date().toISOString(), who, action: action.kind, ...(action.kind === 'send' ? { chars: action.text.length, files: action.files?.length || 0 } : {}), ...(action.kind === 'use' ? { bot: action.bot } : {}) });
    try {
      fs.appendFileSync(path.join(this.deps.store.dataDir, AUDIT_FILE), `${line}\n`, { mode: 0o600 });
    } catch {
      /* the remote still works if the log can't be written */
    }
  }
}

function hashOf(v: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
}
