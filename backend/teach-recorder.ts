/**
 * TeachSessionManager: orchestrates live "Teach a Task" recording sessions:
 *   1. Spawns native OS input + Accessibility watcher
 *   2. Captures full keyframe screenshots on each click (plus optional low-FPS ambient frames)
 *   3. Logs sanitized JSONL events (never logging password / AXSecureTextField text)
 *   4. Segments events + aligned voice transcript, drafts skill via LLM (with heuristic fallback)
 *   5. Saves SKILL.md + teach.json + kept keyframes and deletes raw capture files by default
 *   6. Proposes skill updates from failed runs and thread corrections
 */
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isSensitiveApp } from '../mcp-server/computer-use.mjs';
import { spawnTeachWatcher } from '../mcp-server/mac-ax.mjs';
import type { TeachWatcherHandle } from '../mcp-server/mac-ax.mjs';
import {
  buildTeachDraftPrompt,
  compileHeuristicDraft,
  parseTeachDraftFromLlm,
  redactSecrets,
  renderTeachDraftToSkillMarkdown,
  sanitizeTeachEvent,
  segmentTeachEvents,
} from '../shared/teach-segment.ts';
import type {
  SkillRunLogEntry,
  TeachEvent,
  TeachSessionStatus,
  TeachSkillDraft,
  TeachSkillMeta,
  TranscriptSegment,
} from '../shared/teach-types.ts';
import type { Skill, SkillStore } from './antigravity-bot/skills.ts';

const SAFE_ID_RE = /^[a-z0-9][a-z0-9._-]{0,96}$/i;
const MAX_AMBIENT_FRAMES = 120;
const MAX_KEYFRAMES = 120;
const AMBIENT_INTERVAL_MS = 2500;
const BROWSER_APPS = new Set(['Safari', 'Google Chrome', 'Arc', 'Brave Browser', 'Microsoft Edge']);

function assertSafeId(value: string, label: string): string {
  const clean = String(value || '').trim();
  if (!SAFE_ID_RE.test(clean) || clean.includes('..') || clean.includes('/') || clean.includes('\\')) {
    throw new Error(`Invalid ${label}.`);
  }
  return clean;
}

export interface TeachRecorderOptions {
  dataDir: string;
  skills: SkillStore;
  captureFrame?: (outPath: string) => Promise<boolean>;
  getBrowserUrl?: (app: string) => Promise<string | null>;
  draftWithLlm?: (prompt: string) => Promise<string>;
  spawnWatcher?: (
    dataDir?: string,
    opts?: { ignorePid?: number; ignoreWindowTitle?: string },
  ) => Promise<TeachWatcherHandle>;
  frontApp?: () => Promise<string>;
}

export interface TeachStartOptions {
  title?: string;
  micEnabled?: boolean;
  lowFpsEnabled?: boolean;
  ignorePid?: number;
  ignoreWindowTitle?: string;
  stopHotkey?: string;
  pauseHotkey?: string;
}

interface ActiveSession {
  id: string;
  dir: string;
  eventsFile: string;
  framesDir: string;
  rawDir: string;
  transcriptFile: string;
  title: string;
  startedAt: string;
  startMs: number;
  pausedAtMs: number | null;
  pausedTotalMs: number;
  micEnabled: boolean;
  lowFpsEnabled: boolean;
  stopHotkey: string;
  pauseHotkey: string;
  eventCount: number;
  keyframeCount: number;
  rawCount: number;
  watcher: TeachWatcherHandle | null;
  ambientTimer: NodeJS.Timeout | null;
  writeChain: Promise<void>;
  lastUrlByApp: Map<string, { at: number; url: string | null }>;
  transcript: TranscriptSegment[];
}

export interface TeachManagerEvents {
  status: [TeachSessionStatus];
}

export class TeachSessionManager extends EventEmitter<TeachManagerEvents> {
  dataDir: string;
  skills: SkillStore;
  private captureFrame?: (outPath: string) => Promise<boolean>;
  private getBrowserUrl?: (app: string) => Promise<string | null>;
  private draftWithLlm?: (prompt: string) => Promise<string>;
  private spawnWatcher: NonNullable<TeachRecorderOptions['spawnWatcher']>;
  private frontApp?: () => Promise<string>;

  private state: TeachSessionStatus['state'] = 'idle';
  private active: ActiveSession | null = null;
  private reviewSessionId: string | null = null;
  private reviewTitle = '';
  private lastError: string | null = null;

  constructor(opts: TeachRecorderOptions) {
    super();
    this.dataDir = opts.dataDir;
    this.skills = opts.skills;
    this.captureFrame = opts.captureFrame;
    this.getBrowserUrl = opts.getBrowserUrl;
    this.draftWithLlm = opts.draftWithLlm;
    this.spawnWatcher = opts.spawnWatcher || spawnTeachWatcher;
    this.frontApp = opts.frontApp;
  }

  private sessionsRoot(): string {
    return path.join(this.dataDir, 'teach-sessions');
  }

  private sessionDir(sessionId: string): string {
    return path.join(this.sessionsRoot(), assertSafeId(sessionId, 'sessionId'));
  }

  status(): TeachSessionStatus {
    if (this.active) {
      const now = Date.now();
      const pausedExtra = this.active.pausedAtMs !== null ? now - this.active.pausedAtMs : 0;
      const elapsedMs = Math.max(0, now - this.active.startMs - this.active.pausedTotalMs - pausedExtra);
      return {
        state: this.state,
        sessionId: this.active.id,
        title: this.active.title,
        startedAt: this.active.startedAt,
        elapsedMs,
        eventCount: this.active.eventCount,
        keyframeCount: this.active.keyframeCount,
        micEnabled: this.active.micEnabled,
        lowFpsEnabled: this.active.lowFpsEnabled,
        stopHotkey: this.active.stopHotkey,
        pauseHotkey: this.active.pauseHotkey,
        error: this.lastError,
      };
    }
    return {
      state: this.state,
      sessionId: this.reviewSessionId,
      title: this.reviewTitle,
      startedAt: null,
      elapsedMs: 0,
      eventCount: 0,
      keyframeCount: 0,
      micEnabled: false,
      lowFpsEnabled: false,
      stopHotkey: '',
      pauseHotkey: '',
      error: this.lastError,
    };
  }

  private emitStatus(): void {
    this.emit('status', this.status());
  }

  async start(opts: TeachStartOptions = {}): Promise<TeachSessionStatus> {
    if (this.active) {
      await this.cancel();
    }
    this.lastError = null;
    this.reviewSessionId = null;

    const id = `teach_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const dir = this.sessionDir(id);
    const framesDir = path.join(dir, 'frames');
    const rawDir = path.join(dir, 'raw');
    await fs.mkdir(framesDir, { recursive: true });
    await fs.mkdir(rawDir, { recursive: true });

    const eventsFile = path.join(dir, 'events.jsonl');
    const transcriptFile = path.join(dir, 'transcript.json');
    await fs.writeFile(eventsFile, '', 'utf8');

    const sess: ActiveSession = {
      id,
      dir,
      eventsFile,
      framesDir,
      rawDir,
      transcriptFile,
      title: (opts.title || '').trim(),
      startedAt: new Date().toISOString(),
      startMs: Date.now(),
      pausedAtMs: null,
      pausedTotalMs: 0,
      micEnabled: Boolean(opts.micEnabled),
      lowFpsEnabled: opts.lowFpsEnabled !== false,
      stopHotkey: opts.stopHotkey || '⌘⌥S',
      pauseHotkey: opts.pauseHotkey || '⌘⌥P',
      eventCount: 0,
      keyframeCount: 0,
      rawCount: 0,
      watcher: null,
      ambientTimer: null,
      writeChain: Promise.resolve(),
      lastUrlByApp: new Map(),
      transcript: [],
    };

    let watcher: TeachWatcherHandle;
    try {
      watcher = await this.spawnWatcher(this.dataDir, {
        ignorePid: opts.ignorePid,
        ignoreWindowTitle: opts.ignoreWindowTitle || 'Nimbus Teach HUD',
      });
    } catch (err) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      this.state = 'idle';
      this.lastError = (err as Error).message || 'Could not start recording.';
      this.emitStatus();
      throw err;
    }

    sess.watcher = watcher;
    this.active = sess;
    this.state = 'recording';
    this.emitStatus();

    watcher.onEvent((rawEv) => {
      if (!this.active || this.active.id !== sess.id) return;
      if (rawEv.type === 'ready') return;
      if (rawEv.type === 'error') {
        this.lastError = String(rawEv.message || 'Recording failed.');
        void this.cancel();
        return;
      }
      this._enqueueEvent(sess, rawEv as unknown as TeachEvent);
    });

    watcher.onExit(({ code }) => {
      if (!this.active || this.active.id !== sess.id) return;
      if (this.state === 'recording' || this.state === 'paused') {
        if (code && code !== 0 && !this.lastError) {
          this.lastError = 'Recording stopped unexpectedly. Check Accessibility & Input Monitoring permissions.';
        }
      }
    });

    if (sess.lowFpsEnabled && this.captureFrame) {
      sess.ambientTimer = setInterval(() => {
        if (!this.active || this.active.id !== sess.id || this.state !== 'recording') return;
        if (sess.rawCount >= MAX_AMBIENT_FRAMES) return;
        void (async () => {
          try {
            if (this.frontApp) {
              const appName = await this.frontApp().catch(() => '');
              if (isSensitiveApp(appName)) return;
            }
            const nextIdx = sess.rawCount + 1;
            const out = path.join(sess.rawDir, `r${String(nextIdx).padStart(4, '0')}.jpg`);
            const ok = await this.captureFrame?.(out);
            if (ok) sess.rawCount = nextIdx;
          } catch {
            /* ambient frames are best-effort */
          }
        })();
      }, AMBIENT_INTERVAL_MS);
    }

    return this.status();
  }

  private _enqueueEvent(sess: ActiveSession, rawEv: TeachEvent): void {
    sess.writeChain = sess.writeChain
      .then(async () => {
        if (!this.active || this.active.id !== sess.id) return;

        let ev = rawEv;
        if (ev.type === 'click') {
          if (isSensitiveApp(ev.app)) return;
          if (this.captureFrame && sess.keyframeCount < MAX_KEYFRAMES) {
            const nextKf = sess.keyframeCount + 1;
            const filename = `f${String(nextKf).padStart(3, '0')}.png`;
            const outPath = path.join(sess.framesDir, filename);
            const ok = await this.captureFrame(outPath).catch(() => false);
            if (ok) {
              sess.keyframeCount = nextKf;
              ev = { ...ev, frame: filename };
            }
          }
          if (!ev.url && this.getBrowserUrl && BROWSER_APPS.has(ev.app)) {
            const cached = sess.lastUrlByApp.get(ev.app);
            if (cached && Date.now() - cached.at < 1500) {
              if (cached.url) ev = { ...ev, url: cached.url };
            } else {
              const url = await this.getBrowserUrl(ev.app).catch(() => null);
              sess.lastUrlByApp.set(ev.app, { at: Date.now(), url });
              if (url) ev = { ...ev, url };
            }
          }
        }

        const sanitized = sanitizeTeachEvent(ev);
        await fs.appendFile(sess.eventsFile, `${JSON.stringify(sanitized)}\n`, 'utf8');
        if (sanitized.type !== 'pause' && sanitized.type !== 'resume') {
          sess.eventCount += 1;
        }
        this.emitStatus();
      })
      .catch(() => {
        /* keep write chain alive */
      });
  }

  async pause(): Promise<TeachSessionStatus> {
    if (!this.active || this.state !== 'recording') return this.status();
    this.active.pausedAtMs = Date.now();
    this.active.watcher?.pause();
    this.state = 'paused';
    this.emitStatus();
    return this.status();
  }

  async resume(): Promise<TeachSessionStatus> {
    if (!this.active || this.state !== 'paused') return this.status();
    if (this.active.pausedAtMs !== null) {
      this.active.pausedTotalMs += Date.now() - this.active.pausedAtMs;
      this.active.pausedAtMs = null;
    }
    this.active.watcher?.resume();
    this.state = 'recording';
    this.emitStatus();
    return this.status();
  }

  async togglePause(): Promise<TeachSessionStatus> {
    return this.state === 'paused' ? this.resume() : this.pause();
  }

  async attachTranscript(segments: TranscriptSegment[]): Promise<void> {
    const clean = (segments || [])
      .filter((s) => s && typeof s.text === 'string' && s.text.trim())
      .map((s) => ({
        tStart: Number(s.tStart) || 0,
        tEnd: Number(s.tEnd) || 0,
        text: redactSecrets(s.text.trim()),
      }));
    if (this.active) {
      this.active.transcript.push(...clean);
      await fs.writeFile(this.active.transcriptFile, JSON.stringify(this.active.transcript, null, 2), 'utf8').catch(() => {});
      return;
    }
    if (this.reviewSessionId) {
      const file = path.join(this.sessionDir(this.reviewSessionId), 'transcript.json');
      await fs.writeFile(file, JSON.stringify(clean, null, 2), 'utf8').catch(() => {});
    }
  }

  async stopAndDraft(
    opts: { transcript?: TranscriptSegment[] } = {},
  ): Promise<{ ok: true; draft: TeachSkillDraft; sessionId: string } | { ok: false; error: string }> {
    const sess = this.active;
    if (!sess) {
      return { ok: false, error: 'No active Teach session to stop.' };
    }

    if (sess.ambientTimer) {
      clearInterval(sess.ambientTimer);
      sess.ambientTimer = null;
    }

    this.state = 'processing';
    this.emitStatus();

    await sess.watcher?.stop().catch(() => {});
    await sess.writeChain.catch(() => {});

    if (opts.transcript?.length) {
      await this.attachTranscript(opts.transcript);
    }

    let events: TeachEvent[] = [];
    try {
      const raw = await fs.readFile(sess.eventsFile, 'utf8');
      for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) continue;
        try {
          events.push(JSON.parse(trimmed) as TeachEvent);
        } catch {
          /* ignore malformed event line */
        }
      }
    } catch {
      events = [];
    }

    let transcript = [...sess.transcript];
    if (!transcript.length) {
      try {
        const tRaw = await fs.readFile(sess.transcriptFile, 'utf8');
        const parsed = JSON.parse(tRaw);
        if (Array.isArray(parsed)) transcript = parsed as TranscriptSegment[];
      } catch {
        /* optional transcript */
      }
    }

    const usable = events.filter((e) => e.type !== 'pause' && e.type !== 'resume');
    if (!usable.length) {
      this.active = null;
      this.state = 'idle';
      await fs.rm(sess.dir, { recursive: true, force: true }).catch(() => {});
      this.emitStatus();
      return { ok: false, error: 'No actions were captured. Try clicking through the steps before stopping.' };
    }

    const segmented = segmentTeachEvents(events, transcript);
    const heuristic = compileHeuristicDraft(sess.title, segmented, transcript);
    let draft: TeachSkillDraft = {
      ...heuristic,
      sessionId: sess.id,
      rawEventCount: usable.length,
    };

    if (this.draftWithLlm) {
      try {
        const prompt = buildTeachDraftPrompt(sess.title, segmented, transcript, heuristic);
        const llmRaw = await Promise.race([
          this.draftWithLlm(prompt),
          new Promise<string>((_, reject) => setTimeout(() => reject(new Error('LLM draft timeout')), 45_000)),
        ]);
        draft = {
          ...parseTeachDraftFromLlm(llmRaw, draft),
          sessionId: sess.id,
          rawEventCount: usable.length,
        };
      } catch {
        // Keep deterministic heuristic draft when LLM is unavailable or times out
      }
    }

    await fs.writeFile(path.join(sess.dir, 'draft.json'), JSON.stringify(draft, null, 2), 'utf8').catch(() => {});
    this.active = null;
    this.reviewSessionId = sess.id;
    this.reviewTitle = draft.name;
    this.state = 'review';
    this.emitStatus();
    return { ok: true, draft, sessionId: sess.id };
  }

  async getSessionFrameDataUrl(sessionId: string, filename: string): Promise<string | null> {
    const dir = this.sessionDir(sessionId);
    const safeFile = assertSafeId(filename, 'filename');
    const file = path.join(dir, 'frames', safeFile);
    try {
      const buf = await fs.readFile(file);
      const ext = path.extname(safeFile).toLowerCase();
      const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  async saveDraft(
    draft: TeachSkillDraft,
    opts: { deleteRaw?: boolean; note?: string } = {},
  ): Promise<{ ok: true; skill: Skill; meta: TeachSkillMeta } | { ok: false; error: string }> {
    try {
      const rendered = renderTeachDraftToSkillMarkdown(draft);
      const referencedKeyframes = [...new Set(draft.steps.map((s) => s.keyframe).filter((k): k is string => Boolean(k)))];
      const initialMeta: TeachSkillMeta = {
        version: 1,
        useWhen: rendered.description,
        parameters: draft.parameters || [],
        steps: draft.steps || [],
        successCheck: draft.successCheck || 'Verify the task completed as expected.',
        stopRules: draft.stopRules || [],
        keyframes: referencedKeyframes,
        updatedAt: new Date().toISOString(),
      };

      const skill = await this.skills.save(rendered, {
        note: opts.note || draft.note || 'Taught via recording',
        meta: initialMeta,
      });

      const sessionId = draft.sessionId || this.reviewSessionId;
      if (sessionId && referencedKeyframes.length) {
        const framesDir = path.join(this.sessionDir(sessionId), 'frames');
        const sources = referencedKeyframes.map((filename) => ({
          filename: assertSafeId(filename, 'filename'),
          srcPath: path.join(framesDir, assertSafeId(filename, 'filename')),
        }));
        const savedKfs = await this.skills.saveKeyframes(skill.name, sources);
        initialMeta.keyframes = savedKfs;
      }

      const deleteRaw = opts.deleteRaw ?? draft.deleteRawOnSave ?? true;
      if (sessionId && deleteRaw) {
        await fs.rm(this.sessionDir(sessionId), { recursive: true, force: true }).catch(() => {});
      } else if (sessionId) {
        await fs.rm(path.join(this.sessionDir(sessionId), 'raw'), { recursive: true, force: true }).catch(() => {});
      }

      this.reviewSessionId = null;
      this.reviewTitle = '';
      this.state = 'idle';
      this.emitStatus();
      const savedMeta = (await this.skills.getMeta(skill.name)) || initialMeta;
      return { ok: true, skill, meta: savedMeta };
    } catch (err) {
      return { ok: false, error: (err as Error).message || 'Could not save skill.' };
    }
  }

  async cancel(): Promise<TeachSessionStatus> {
    if (this.active) {
      const sess = this.active;
      this.active = null;
      if (sess.ambientTimer) clearInterval(sess.ambientTimer);
      await sess.watcher?.stop().catch(() => {});
      await fs.rm(sess.dir, { recursive: true, force: true }).catch(() => {});
    }
    if (this.reviewSessionId) {
      await fs.rm(this.sessionDir(this.reviewSessionId), { recursive: true, force: true }).catch(() => {});
      this.reviewSessionId = null;
    }
    this.reviewTitle = '';
    this.state = 'idle';
    this.emitStatus();
    return this.status();
  }

  async proposeFixFromThread({
    skillName,
    recentFailure,
    messages,
  }: {
    skillName: string;
    recentFailure?: SkillRunLogEntry | null;
    messages: Array<{
      role: string;
      content: string;
      steps?: Array<{ toolName: string; label?: string; status?: string; outputPreview?: string }>;
    }>;
  }): Promise<{ ok: true; draft: TeachSkillDraft } | { ok: false; error: string }> {
    const skill = await this.skills.get(skillName);
    if (!skill) return { ok: false, error: 'Skill not found.' };
    const meta = await this.skills.getMeta(skill.name);

    const recentNotes = messages
      .slice(-8)
      .filter((m) => m.role === 'user' && m.content.trim())
      .map((m) => redactSecrets(m.content.trim()))
      .slice(-3);

    const fallback: TeachSkillDraft = meta
      ? {
          name: skill.name.replace(/^nimbus-/, '').replace(/-/g, ' '),
          slug: skill.name.replace(/^nimbus-/, ''),
          useWhen: meta.useWhen || skill.description,
          parameters: meta.parameters || [],
          steps: meta.steps || [],
          successCheck: meta.successCheck || 'Verify the final result matches the goal.',
          stopRules: meta.stopRules || [],
          note: recentFailure?.failedStep
            ? `Fixed after failure at: ${recentFailure.failedStep}`
            : 'Updated from thread correction',
          source: 'heuristic',
        }
      : {
          name: skill.name.replace(/^nimbus-/, '').replace(/-/g, ' '),
          slug: skill.name.replace(/^nimbus-/, ''),
          useWhen: skill.description,
          parameters: [],
          steps: [
            {
              id: 'step_1',
              intent: skill.body.slice(0, 400),
              action: 'other',
              expectedState: 'Task finishes cleanly',
            },
          ],
          successCheck: 'Verify the task completed as expected.',
          stopRules: ['Ask before sending, deleting, paying, or publishing.'],
          note: 'Updated from thread correction',
          source: 'heuristic',
        };

    if (recentNotes.length) {
      const latestNote = recentNotes[recentNotes.length - 1];
      const hasNoteAlready = fallback.steps.some((s) => s.intent.includes(latestNote));
      if (!hasNoteAlready) {
        fallback.steps = [
          ...fallback.steps,
          {
            id: `step_${fallback.steps.length + 1}`,
            intent: `Apply fix: ${latestNote}`,
            action: 'other',
            expectedState: 'Updated behavior succeeds without error',
          },
        ];
      }
    }

    if (this.draftWithLlm) {
      try {
        const prompt = [
          `Update the Nimbus skill "${skill.name}" based on a recent replay failure and the user's corrections.`,
          recentFailure
            ? `Failed run:\n- Status: ${recentFailure.status}\n- Failed step: ${recentFailure.failedStep || 'unknown'}\n- Error: ${recentFailure.error || 'none'}`
            : '',
          `Recent conversation messages:\n${messages
            .slice(-6)
            .map((m) => `${m.role}: ${redactSecrets(m.content).slice(0, 500)}`)
            .join('\n')}`,
          `\nCurrent skill:\n${skill.body}`,
          '\nReturn ONLY one ```json block with the updated skill (same schema: name, useWhen, parameters, steps, successCheck, stopRules). Keep working steps and fix the broken step or check.',
        ]
          .filter(Boolean)
          .join('\n\n');

        const raw = await Promise.race([
          this.draftWithLlm(prompt),
          new Promise<string>((_, reject) => setTimeout(() => reject(new Error('LLM fix timeout')), 45_000)),
        ]);
        const updated = parseTeachDraftFromLlm(raw, fallback);
        return {
          ok: true,
          draft: {
            ...updated,
            note: fallback.note,
          },
        };
      } catch {
        /* fallback to heuristic update */
      }
    }

    return { ok: true, draft: fallback };
  }
}
