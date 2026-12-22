import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { REMOTE_HELP, findBot, type ProgressItem, type RemoteAction } from '../../shared/remote.ts';
import { parseFaces, type MascotFace } from '../../shared/mascot-svg.ts';
import { MAX_PHONE_TASKS, parseTaskRequest, taskLines } from '../../shared/remote-tasks.ts';
import { PAGE_DEFAULT_MINUTES, parsePageWatchRequest } from '../../shared/page-watch.ts';
import { parseOnceTaskRequest, parseReminderRequest, whenWords } from '../../shared/reminders.ts';
import { alarmKindOf } from '../../shared/alarm.ts';
import { quickAnswer } from '../../shared/quick-answers.ts';
import { liveProgressLine, type ProgressStep } from '../../shared/progress-line.ts';
import { ListStore } from '../lists.ts';
import { listText, parseRepeatReminderRequest, parseRoutineCommand, pickRoutines, repeatWords } from '../../shared/routine-words.ts';
import { describeSchedule, isReminder, type Schedule } from '../../shared/schedule.ts';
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
  team?: unknown;
  messages: { role: string; content: string; createdAt?: string; attachments?: readonly unknown[] }[];
}

export interface RemoteDeps {
  /** The user's lists ("add milk to my shopping list"); answered with no model. Defaults to lists.json in the data folder. */
  lists?: { fromWords(text: string): string | null };
  store: {
    dataDir: string;
    getState(): { projects: RemoteBot[]; threads: RemoteThread[]; activeProjectId?: string | null; settings?: { singleStreamMode?: boolean } };
    createThread(projectId: string, title?: string, options?: { activate?: boolean }): { id: string };
    getOrCreatePrimaryThread?(projectId: string, options?: { activate?: boolean }): { id: string };
  };
  orchestrator: EventEmitter & {
    runPrompt(input: { prompt: string; projectId?: string; threadId?: string; source: string; note?: string }): Promise<{
      ok: boolean;
      threadId?: string;
      error?: string;
      assistantMsg?: { content?: string; attachments?: readonly unknown[]; orchestration?: unknown } | null;
      pending?: boolean;
    }>;
    cancelActiveRun(threadId?: string): { stopped: boolean; message?: string };
    startNewTopic?(projectId: string, topicTitle?: string): Promise<unknown>;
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
  /** Nimbus routines: a phone task is a routine whose results come back to the phone. */
  routines?: EventEmitter & {
    list(): RemoteRoutine[];
    create(input: { name: string; prompt: string; projectId: string; schedule: Schedule; enabled: boolean; threadId?: string | null }): RemoteRoutine;
    update(id: string, patch: { enabled: boolean }): RemoteRoutine | null;
    runNow(id: string, source?: 'routine' | 'test'): Promise<unknown>;
    /** Whether the approval gate is on: page watches only run while it is. */
    approvalGateOn?: () => boolean | Promise<boolean>;
  };
  /** A JPEG of the screen right now, or null when this computer won't allow it (macOS: Screen Recording). */
  screenshot?: () => Promise<Buffer | null>;
  /** Optional HTTP fetch implementation (Electron passes net.fetch so system proxies & root certs work). */
  fetchImpl?: typeof fetch;
}

/** The parts of a Nimbus routine the phone needs. */
export interface RemoteRoutine {
  id: string;
  name: string;
  prompt: string;
  projectId: string;
  schedule: Schedule;
  enabled: boolean;
  pausedReason?: string | null;
  threadId?: string | null;
  lastRunAt?: string | null;
}

/** A routine run as the scheduler reports it ('run' event). */
interface RoutineRunEvent {
  routine: RemoteRoutine;
  run: { status: string; reason?: string; threadId?: string };
  proactive?: boolean;
}

/** A file going to the phone with a reply. */
export interface OutFile {
  path: string;
  name: string;
  caption?: string;
  /** Show it as a picture, not a file. */
  photo?: boolean;
}

/** More files than this under one reply is too many for a phone. */
const MAX_MADE_FILES = 6;

/** Where a phone is pointed: one bot, and the chat it is talking in. */
export interface RemoteSession {
  botId?: string;
  threadId?: string;
  /** The phone asked for a new chat: the next message starts one. */
  fresh?: boolean;
  /** Told to the bot with each message: how this phone shows its answers. Never saved. */
  note?: string;
}

export interface RemoteAnswer {
  text: string;
  /** Show Approve / Deny buttons under this message. */
  askApproval?: boolean;
  /** Files and reports that go with this reply. */
  files?: OutFile[];
  /** Commands to try next, for phones that type commands (Telegram); the Wi-Fi page has buttons. */
  hint?: string;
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
  /** A task result: the name goes on its own line above it. */
  full?: boolean;
  /** An alarm, timer or wake-up: Telegram repeats it until you answer; the Wi-Fi page rings. */
  alarm?: boolean;
}

const AUDIT_FILE = 'remote-audit.jsonl';
/** The longest a phone job keeps the computer awake while waiting for its reply. */
export const AWAKE_CAP_MS = 2 * 60 * 60 * 1000;
const FACES_FILE = 'remote-faces.json';
const SCREENS_DIR = 'remote-screens';
/** Which routines were made from a phone, in the order /tasks numbers them. */
const TASKS_FILE = 'remote-tasks.json';

/** A job's checklist changed: the phone that started it shows the new state. */
export interface RemoteProgress {
  threadId: string;
  botName: string;
  items: ProgressItem[];
  /** What the job is doing right now ("Reading recorder.ts"); '' when unknown. */
  now?: string;
}

export class RemoteCore extends EventEmitter {
  /** The last alarm that went off, for the Wi-Fi page to ring (it asks every few seconds). */
  lastAlarm: { id: string; text: string; at: number } | null = null;

  private recent = new Map<string, number>();
  private deps: RemoteDeps;
  constructor(deps: RemoteDeps) {
    super();
    this.deps = deps;
    deps.orchestrator.on('orchestrator:event', (ev: { type: string; threadId?: string; watchUpdate?: boolean; trace?: { source?: string }; assistantMsg?: { content?: string; handoff?: { relay?: string }; attachments?: readonly unknown[]; orchestration?: { antigravity?: { approval?: unknown } } } }) => {
      // Another bot's answer is told by the bot that asked, in its own words
      const told = ev.type === 'run_complete' && ev.trace?.source === 'collect';
      if ((ev.type !== 'proactive_message' && !told) || !ev.threadId || !ev.assistantMsg?.content || ev.assistantMsg.handoff?.relay) return;
      const antigravity = ev.assistantMsg.orchestration?.antigravity;
      if (antigravity && 'silent' in antigravity && antigravity.silent) return;
      if (!ev.watchUpdate) this.jobDone(ev.threadId); // a watch is independent of the active chat turn
      this.push(ev.threadId, ev.assistantMsg.content, !ev.watchUpdate && (Boolean(ev.assistantMsg.orchestration?.antigravity?.approval) || this.heldStep(ev.threadId) !== null), ev.assistantMsg.attachments);
    });
    // The live line ("Reading recorder.ts", "Searching the web for …"), the same one Studio shows
    deps.orchestrator.on('orchestrator:event', (ev: { type: string; threadId?: string; trace?: { checklist?: ProgressItem[]; steps?: ProgressStep[] }; userMsg?: { content?: string } | null }) => {
      if (!ev.threadId) return;
      if (ev.type === 'run_complete' || ev.type === 'run_error') {
        this.nowLines.delete(ev.threadId);
        this.prompts.delete(ev.threadId);
        return;
      }
      if (ev.type === 'run_start' && ev.userMsg?.content) this.prompts.set(ev.threadId, ev.userMsg.content);
      if (!['run_start', 'step_start', 'step_complete', 'checklist'].includes(ev.type)) return;
      const line = liveProgressLine({ checklist: ev.trace?.checklist, steps: ev.trace?.steps, prompt: this.prompts.get(ev.threadId) || '' });
      if (this.nowLines.get(ev.threadId) === line) return;
      this.nowLines.set(ev.threadId, line);
      // A checklist change is announced below with the same line; a step change is announced here
      if (ev.type !== 'checklist') this.emit('progress', { threadId: ev.threadId, botName: this.botNameOf(ev.threadId), items: this.progress.get(ev.threadId) || [], now: line } satisfies RemoteProgress);
    });
    deps.orchestrator.on('orchestrator:event', (ev: { type: string; threadId?: string; trace?: { checklist?: ProgressItem[] } }) => {
      if (!ev.threadId) return;
      if (ev.type === 'run_complete' || ev.type === 'run_error') this.progress.delete(ev.threadId);
      if (ev.type !== 'checklist' || !Array.isArray(ev.trace?.checklist)) return;
      const items = ev.trace.checklist.map(({ content, status }) => ({ content: String(content), status }));
      this.progress.set(ev.threadId, items);
      const thread = this.deps.store.getState().threads.find((t) => t.id === ev.threadId);
      const bot = this.bots().find((b) => b.id === thread?.projectId);
      this.emit('progress', { threadId: ev.threadId, botName: bot?.name || 'Nimbus', items, now: this.nowLines.get(ev.threadId) || '' } satisfies RemoteProgress);
    });
    deps.routines?.on('run', (ev: RoutineRunEvent) => this.taskRan(ev));
    deps.mcpHub.on('approval:request', (req: { toolName: string; serverId: string; agentName?: string }) => {
      this.emit('push', { threadId: '', botName: req.agentName || 'Nimbus', text: `Wants to use ${req.toolName} (${req.serverId}). Allow it?`, askApproval: true } satisfies RemotePush);
    });
  }

  /** Each running job's latest checklist, by chat. */
  private progress = new Map<string, ProgressItem[]>();
  private nowLines = new Map<string, string>();
  private prompts = new Map<string, string>();

  private botNameOf(threadId: string): string {
    const thread = this.deps.store.getState().threads.find((t) => t.id === threadId);
    return this.bots().find((b) => b.id === thread?.projectId)?.name || 'Nimbus';
  }

  /** What the job running in this chat is doing right now, in one short line ('' when none is running). */
  nowFor(threadId: string | undefined): string {
    return (threadId && this.deps.orchestrator.activeRuns?.has(threadId) && this.nowLines.get(threadId)) || '';
  }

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
    const threads = this.deps.store.getState().threads.filter((t) => t.projectId === bot.id && !t.team);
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
        const singleStream = this.deps.store.getState().settings?.singleStreamMode !== false;
        const bot = this.currentBot(session);
        if (singleStream && bot && typeof this.deps.orchestrator.startNewTopic === 'function') {
          await this.deps.orchestrator.startNewTopic(bot.id).catch(() => {});
          session.fresh = false;
          return { text: 'Archived earlier topic. Your next message starts a fresh topic in this chat.' };
        }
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
        return { text: last ? `${bot.name} is free. Last reply:\n${last.content}` : `${bot.name} is free.` };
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
      case 'task':
        return (await this.makeTask(action.text, session)) || { text: 'That does not read as a repeating task. Start with when, then what:\nevery morning at 8, brief me on my calendar and mail\nevery weekday at 9am, summarise unread mail\nevery 2 hours, check flight prices to Tokyo\n(at most every 15 minutes)' };
      case 'tasks':
        return { text: taskLines(this.tasks()) };
      case 'cancel':
      case 'run':
        return this.taskAction(action.kind, action.n);
      case 'send':
        // "every morning at 8, ..." is a task, not a one-off job
        if (!action.files?.length) {
          const quick = quickAnswer(action.text);
          // The phone shows plain text, so no bold marks
          if (quick) return { text: quick.replace(/\*\*/g, '') };
          const listed = (this.deps.lists ?? (this.deps.lists = new ListStore(this.deps.store.dataDir))).fromWords(action.text);
          const made = listed !== null ? { text: listed } : (await this.makeTask(action.text, session)) ?? this.taskWords(action.text);
          if (made) return made;
        }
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
  outgoing(reply: string, made: readonly unknown[] = []): { text: string; files: OutFile[] } {
    const files: OutFile[] = [];
    const reports = this.deps.orchestrator.reports;
    for (const id of reports ? reportIdsInReply(reply) : []) {
      const file = reports!.htmlPath(id);
      const meta = reports!.get(id);
      if (!file || !meta) continue;
      const title = meta.title || 'Report';
      files.push({ path: file, name: `${safeFileName(title, 'Report')}.html`, caption: meta.share?.url ? `${title}\n${meta.share.url}` : title });
    }
    const reportFiles = files.length;
    const home = this.deps.home || os.homedir();
    // Compared after following links on both sides: a home or data folder reached through a link still counts
    const realOr = (p: string) => {
      try {
        return fs.realpathSync(p);
      } catch {
        return p;
      }
    };
    const factsOf = (p: string): FileFacts | null => {
      try {
        const real = fs.realpathSync(p);
        const st = fs.statSync(real);
        return { real, isFile: st.isFile(), size: st.size };
      } catch {
        return null;
      }
    };
    const realHome = realOr(home);
    const realData = realOr(this.deps.store.dataDir);
    // What the bot made for this reply (backend/output-files.ts). Nimbus's kept copies and Antigravity's own
    // work folders are yours too, though both are in places a reply's other paths may not come from.
    const workDirs = [path.join(realData, 'outputs'), ...['antigravity', 'antigravity-cli'].flatMap((a) => ['scratch', 'brain'].map((d) => path.join(realHome, '.gemini', a, d)))];
    for (const item of made.slice(0, MAX_MADE_FILES)) {
      const p = (item as { path?: unknown } | null)?.path;
      const facts = typeof p === 'string' ? factsOf(p) : null;
      if (!facts || (whyNotSendable(facts, realHome, realData) !== null && !workDirs.some((dir) => whyNotSendable(facts, dir, 'none') === null))) continue;
      files.push({ path: facts.real, name: path.basename(facts.real), ...(/\.(?:png|jpe?g|webp)$/i.test(facts.real) && facts.size < 10_000_000 ? { photo: true } : {}) });
    }
    let named = files.length - reportFiles;
    for (const p of pathsInReply(reply, home)) {
      if (named >= MAX_FILES_PER_REPLY) break;
      const facts = factsOf(p);
      if (files.some((f) => f.path === facts?.real)) continue;
      if (whyNotSendable(facts, realHome, realData) !== null) continue;
      files.push({ path: facts!.real, name: path.basename(facts!.real) });
      named++;
    }
    return { text: phoneReplyText(reply), files };
  }

  /** The phone's tasks, in the order /tasks numbers them (routines deleted in Nimbus drop out). */
  tasks(): RemoteRoutine[] {
    const all = this.deps.routines?.list() || [];
    return this.taskIds()
      .map((id) => all.find((r) => r.id === id))
      .filter((r): r is RemoteRoutine => Boolean(r));
  }

  private taskIds(): string[] {
    try {
      const ids = JSON.parse(fs.readFileSync(path.join(this.deps.store.dataDir, TASKS_FILE), 'utf8'));
      return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }

  private saveTaskIds(ids: string[]) {
    fs.writeFileSync(path.join(this.deps.store.dataDir, TASKS_FILE), JSON.stringify(ids), { mode: 0o600 });
  }

  /** A routine from the phone's words, run by the bot the phone is talking to. Null when they are not a task. */
  private async makeTask(text: string, session: RemoteSession): Promise<RemoteAnswer | null> {
    const now = new Date();
    const repeat = parseRepeatReminderRequest(text);
    const req = repeat ?? parseTaskRequest(text) ?? parsePageWatchRequest(text) ?? parseReminderRequest(text, now) ?? parseOnceTaskRequest(text, now);
    if (!req) return null;
    const page = 'url' in req ? req : null;
    const routines = this.deps.routines;
    if (!routines) return { text: 'Tasks are not available in this version of Nimbus.' };
    const bot = this.currentBot(session);
    if (!bot) return { text: 'No bots yet. Add one in Nimbus.' };
    const mine = this.tasks();
    if (mine.filter((t) => t.enabled).length >= MAX_PHONE_TASKS) return { text: `You already have ${MAX_PHONE_TASKS} tasks on. Stop one first: /tasks, then /cancel 1` };
    if (page && routines.approvalGateOn && !(await routines.approvalGateOn())) {
      return { text: 'Page watches only run while the approval gate is on, so nothing is bought, sent or booked without your OK. Turn it on in Nimbus (Settings, Approval gate), then send this again.' };
    }
    const once = 'remind' in req ? req : null;
    const schedule: Schedule = 'url' in req ? { kind: 'page', url: req.url, when: req.when, everyMinutes: PAGE_DEFAULT_MINUTES } : 'remind' in req ? { kind: 'once', at: req.at, remind: req.remind } : req.schedule;
    // A reminder goes off in this phone chat; everything else runs in a thread of its own
    const r = routines.create({ name: req.name, prompt: req.prompt, projectId: bot.id, schedule, enabled: true, threadId: once?.remind || repeat ? this.thread(session)?.id ?? null : null });
    const ids = [...mine.map((t) => t.id), r.id];
    this.saveTaskIds(ids);
    return {
      text: repeat
        ? `Reminder set: ${repeat.prompt}\n${cap(repeatWords(repeat.schedule))}, while this computer is on. No tokens spent.`
        : page
        ? `Task ${ids.length}: ${req.name}\nNimbus reads the page every hour (no tokens) and ${bot.name} messages you here only when it happens, while this computer is on.`
        : once?.remind
          ? `Reminder set: ${once.prompt}\n${cap(whenWords(once.at, now))}. It comes here then, while this computer is on.`
          : once
            ? `Task ${ids.length}: ${req.name}\nOnce, ${whenWords(once.at, now)}, by ${bot.name}. The result comes here.`
            : `Task ${ids.length}: ${req.name}\n${describeWhen(schedule)}, by ${bot.name}. Each result comes here while this computer is on.`,
      hint: once?.remind || repeat ? `/cancel ${ids.length} cancels it.` : `/run ${ids.length} tries it now, /cancel ${ids.length} stops it.`,
    };
  }

  /** "what are my reminders?" and "stop reminding me to drink water", over the phone's own tasks. */
  private taskWords(text: string): RemoteAnswer | null {
    const cmd = parseRoutineCommand(text);
    if (!cmd || !this.deps.routines) return null;
    const list = this.tasks().filter((t) => t.enabled);
    const shown = cmd.reminders ? list.filter((t) => isReminder(t.schedule)) : list;
    if (cmd.kind === 'list') return { text: listText(shown, cmd.reminders).replace(/Say "cancel (?:reminder|routine) 1" \(or what it's about\) to stop one\.$/, 'Say "stop reminding me to ..." or send /tasks and /cancel N.') };
    const hits = pickRoutines(shown, cmd.words);
    if (hits.length !== 1) return hits.length ? { text: `More than one matches "${cmd.words}". Send /tasks, then /cancel N.` } : null;
    const all = this.tasks();
    return this.cancelTask(all, all.indexOf(hits[0]));
  }

  private cancelTask(list: ReturnType<RemoteCore['tasks']>, i: number): RemoteAnswer {
    const t = list[i];
    this.deps.routines!.update(t.id, { enabled: false });
    this.saveTaskIds(list.filter((x) => x.id !== t.id).map((x) => x.id));
    return { text: `Stopped: ${t.name}. It stays in Nimbus under Routines, switched off, if you want it back.` };
  }

  private async taskAction(kind: 'cancel' | 'run', n: number): Promise<RemoteAnswer> {
    const list = this.tasks();
    const t = list[n - 1];
    if (!t) return { text: list.length ? `There is no task ${n}. ${list.length === 1 ? 'You have 1 task.' : `You have ${list.length} tasks.`} Send /tasks to see them.` : taskLines([]) };
    const routines = this.deps.routines!;
    if (kind === 'cancel') return this.cancelTask(list, n - 1);
    // The result arrives through the run event, like a scheduled run
    void routines.runNow(t.id, 'test').catch(() => {});
    return { text: `Running now: ${t.name}. The result comes here.` };
  }

  /** A phone task ran: its result goes to the phone in full; a quiet run (nothing new) sends nothing. */
  private taskRan({ routine, run, proactive }: RoutineRunEvent) {
    if (proactive) return; // Delivered by the proactive chat event after the result is saved.
    // A reminder reaches the phone wherever it was set, under the bot's name, as it was said
    if (isReminder(routine.schedule)) {
      if (run.status !== 'succeeded') return;
      const said = this.deps.store.getState().threads.find((t) => t.id === run.threadId)?.messages.filter((m) => m.role === 'assistant').at(-1)?.content;
      const bot = this.bots().find((b) => b.id === routine.projectId)?.name || 'Nimbus';
      if (!said) return;
      const alarm = alarmKindOf(routine.name) !== null;
      if (alarm) this.lastAlarm = { id: `${routine.id}:${Date.now()}`, text: said, at: Date.now() };
      this.emit('push', { threadId: run.threadId || '', botName: bot, text: said, askApproval: false, full: true, ...(alarm ? { alarm: true } : {}) } satisfies RemotePush);
      return;
    }
    if (!this.taskIds().includes(routine.id)) return;
    const threadId = run.threadId || routine.threadId || '';
    const name = `Task: ${routine.name}`;
    if (run.status === 'quiet' || run.status === 'background') return;
    if (run.status === 'failed') {
      this.emit('push', { threadId: '', botName: name, text: `Did not finish: ${run.reason || 'unknown error'}`, askApproval: false, full: true } satisfies RemotePush);
      return;
    }
    if (run.status === 'needs_approval') {
      this.emit('push', { threadId, botName: name, text: `Waiting for your OK:\n${run.reason || 'A step'}`, askApproval: true, full: true } satisfies RemotePush);
      return;
    }
    const reply = this.deps.store.getState().threads.find((t) => t.id === threadId)?.messages.filter((m) => m.role === 'assistant').at(-1);
    if (reply?.content) this.push(threadId, reply.content, false, reply.attachments);
  }

  /** The task a chat belongs to, if a phone made it. */
  private taskFor(threadId: string): RemoteRoutine | null {
    return this.tasks().find((t) => t.threadId === threadId) || null;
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
    const singleStream = this.deps.store.getState().settings?.singleStreamMode !== false;
    session.threadId = (
      this.thread(session) ||
      (singleStream && typeof this.deps.store.getOrCreatePrimaryThread === 'function'
        ? this.deps.store.getOrCreatePrimaryThread(bot.id, { activate: false })
        : this.deps.store.createThread(bot.id, 'From phone', { activate: false }))
    ).id;
    session.fresh = false;
    const threadId = session.threadId;
    this.jobStarted(threadId);
    const started = this.deps.orchestrator
      // The same form Studio uses for dropped files, so Nimbus shows them as file cards
      .runPrompt({ prompt: attached.length ? `[Attached files: ${attached.join(', ')}]\n${text}` : text, projectId: bot.id, threadId: session.threadId, source: 'remote', ...(session.note ? { note: session.note } : {}) })
      .then((r): RemoteAnswer => {
        if (r.threadId) session.threadId = r.threadId;
        const waiting = r.ok && (Boolean((r.assistantMsg?.orchestration as { antigravity?: { approval?: unknown } | null } | null | undefined)?.antigravity?.approval) || this.heldStep(session.threadId) !== null);
        // Keep the computer awake while the bot works on in the background or waits for your OK (capped, see
        // AWAKE_CAP_MS); the hold ends when the reply lands, or with the next message you send
        if (!r.pending && !waiting) this.jobDone(threadId);
        if (!r.ok) return { text: `${bot.name} couldn't do that: ${r.error || 'unknown error'}`, failed: true };
        const reply = r.assistantMsg?.content || '';
        if (r.pending) {
          const sofar = this.outgoing(reply).text.trim();
          if (reply) this.seen(session.threadId, reply);
          return { text: sofar ? `${sofar}\n\nStill working. The rest comes here when it lands.` : `${bot.name} is on it. The reply comes here when it lands.`, later: true };
        }
        this.seen(session.threadId, reply);
        const out = this.outgoing(reply, r.assistantMsg?.attachments);
        return { text: out.text || 'Done.', askApproval: waiting, files: out.files };
      })
      .catch((err: Error): RemoteAnswer => {
        this.jobDone(threadId);
        return { text: `${bot.name} couldn't do that: ${err.message}`, failed: true };
      });
    return { text: `${bot.name} is on it.`, started };
  }

  private push(threadId: string, content: string, askApproval: boolean, made?: readonly unknown[]) {
    if (this.seen(threadId, content)) return;
    const thread = this.deps.store.getState().threads.find((t) => t.id === threadId);
    const bot = this.bots().find((b) => b.id === thread?.projectId);
    const out = this.outgoing(content, made);
    const task = this.taskFor(threadId);
    this.emit('push', { threadId, botName: task ? `Task: ${task.name}` : bot?.name || 'Nimbus', text: out.text, askApproval, files: out.files, full: Boolean(task) } satisfies RemotePush);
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

/** "Daily at 08:00" reads as "Every day at 08:00" in a sentence. */
function describeWhen(s: Schedule): string {
  const d = describeSchedule(s);
  return d.replace(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b/, 'Every $1').replace(/^Daily/, 'Every day').replace(/^Weekdays/, 'Every weekday').replace(/^Every (\d+)h$/, 'Every $1 hours').replace(/^Every (\d+)m$/, 'Every $1 minutes').replace(/^Every 1 hours$/, 'Every hour');
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function hashOf(v: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
}
