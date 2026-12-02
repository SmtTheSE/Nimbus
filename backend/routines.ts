import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { AppState, Routine, RoutineRun, RoutineRunSource, Thread } from './store.ts';

export type { Routine, RoutineRun, RoutineRunSource } from './store.ts';

/** The slice of NimbusStore the scheduler needs (tests pass an in-memory stand-in). */
export interface RoutineStore {
  getState(): RoutineStoreState;
  scheduleSave(): void;
  createThread?(projectId: string, title: string): Pick<Thread, 'id'> | null | undefined;
}

export type RoutineStoreState = Pick<AppState, 'activeProjectId' | 'lastUserActivityAt'> & {
  routines?: Routine[];
  threads: Array<Pick<Thread, 'id'>>;
  settings?: { routinePauseAfterDays?: number };
};

export interface RoutineRunPromptInput {
  prompt: string;
  projectId: string;
  threadId: string | undefined;
  source: 'routine' | 'routine-test';
}

/** What the scheduler reads from an orchestrator run result. */
export interface RoutineRunPromptResult {
  ok?: boolean;
  error?: string;
  threadId?: string;
  assistantMsg?: { content?: string } | null;
  trace?: {
    qc?: unknown;
    antigravity?: {
      tokens?: { input?: number; output?: number };
      approval?: { description?: string; target?: string } | null;
      silent?: boolean;
      pending?: boolean;
    } | null;
  } | null;
}

export interface RoutineOrchestrator {
  runPrompt(input: RoutineRunPromptInput): Promise<RoutineRunPromptResult>;
}

export interface RoutineSchedulerOptions {
  now?: () => number;
  tickMs?: number;
}

export interface CreateRoutineInput {
  name?: string;
  prompt?: string;
  projectId?: string;
  intervalMinutes?: number | string;
  dailyAt?: string;
  enabled?: boolean;
  skill?: string;
}

export type RoutinePatch = Partial<Pick<Routine, 'name' | 'prompt' | 'projectId' | 'intervalMinutes' | 'dailyAt' | 'enabled' | 'pausedReason' | 'skill'>>;

/** Payload of the 'run' event. */
export interface RoutineRunEvent {
  routine: Routine;
  run: RoutineRun;
}

const HISTORY_LIMIT = 30;
const DEFAULT_PAUSE_AFTER_DAYS = 7;
const MAX_FAILURES_IN_A_ROW = 3;

/**
 * Routine scheduler: runs saved routines (often "use your <skill> skill") on an interval or a daily
 * time, in a thread of their own, and keeps a run history the user can read:
 *   running · succeeded · quiet (checked, nothing to report) · needs_approval · failed (with reason)
 *
 * Reliability rules:
 *  - A routine never runs twice at once; runs interrupted by a crash are marked failed on start.
 *  - Scheduled runs pause when the user has been away for `routinePauseAfterDays` (default 7):
 *    nobody is reading the results and they spend plan tokens. Test runs always work.
 *  - After 3 failures in a row a routine pauses itself with the last reason, instead of failing forever.
 */
export class RoutineScheduler extends EventEmitter {
  store: RoutineStore;
  orchestrator: RoutineOrchestrator;
  now: () => number;
  tickMs: number;
  _timer: ReturnType<typeof setInterval> | null;
  _runningIds: Set<string>;

  constructor(store: RoutineStore, orchestrator: RoutineOrchestrator, { now = () => Date.now(), tickMs = 30000 }: RoutineSchedulerOptions = {}) {
    super();
    this.store = store;
    this.orchestrator = orchestrator;
    this.now = now;
    this.tickMs = tickMs;
    this._timer = null;
    this._runningIds = new Set<string>();
  }

  start(): void {
    if (this._timer) return;
    this._recoverInterrupted();
    this._timer = setInterval(() => this._tick(), this.tickMs);
    this._timer.unref?.();
  }

  stop(): void {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  list(): Routine[] {
    return this.store.getState().routines || [];
  }

  get(id: string): Routine | null {
    return this.list().find((r) => r.id === id) || null;
  }

  create({ name, prompt, projectId, intervalMinutes = 0, dailyAt = '', enabled = false, skill = '' }: CreateRoutineInput): Routine {
    const state = this.store.getState();
    if (!Array.isArray(state.routines)) state.routines = [];
    const routine: Routine = {
      id: `rtn_${crypto.randomBytes(4).toString('hex')}`,
      name: (name || 'Untitled Routine').trim(),
      prompt: (prompt || '').trim(),
      projectId: projectId || state.activeProjectId,
      intervalMinutes: Math.max(0, Number(intervalMinutes) || 0),
      // "HH:MM" local time, e.g. "08:30" for a morning briefing
      dailyAt: normalizeDailyAt(dailyAt),
      enabled: Boolean(enabled),
      skill: skill || '',
      threadId: null,
      pausedReason: null,
      lastRunAt: null,
      lastStatus: null,
      runCount: 0,
      history: [],
      createdAt: new Date(this.now()).toISOString(),
    };
    state.routines.push(routine);
    this._changed();
    return routine;
  }

  update(id: string, patch: RoutinePatch = {}): Routine | null {
    const r = this.get(id);
    if (!r) return null;
    const allowed: Array<keyof RoutinePatch> = ['name', 'prompt', 'projectId', 'intervalMinutes', 'dailyAt', 'enabled', 'pausedReason', 'skill'];
    for (const k of allowed) if (k in patch) (r as unknown as Record<string, unknown>)[k] = patch[k];
    if ('dailyAt' in patch) r.dailyAt = normalizeDailyAt(patch.dailyAt);
    if ('intervalMinutes' in patch) r.intervalMinutes = Math.max(0, Number(patch.intervalMinutes) || 0);
    if (patch.enabled === true) r.pausedReason = null; // turning it on again resumes it
    this._changed();
    return r;
  }

  remove(id: string): boolean {
    const state = this.store.getState();
    state.routines = (state.routines || []).filter((r) => r.id !== id);
    this._changed();
    return true;
  }

  /** Runs a routine now. `source` 'test' is a dry run the user started; it never counts toward auto-pause. */
  async runNow(id: string, source: RoutineRunSource = 'routine'): Promise<RoutineRunPromptResult> {
    const routine = this.get(id);
    if (!routine) throw new Error(`Routine "${id}" not found`);
    if (this._runningIds.has(id)) return { ok: false, error: 'This routine is already running.' };

    this._runningIds.add(id);
    const run: RoutineRun = { id: `run_${crypto.randomBytes(3).toString('hex')}`, source, status: 'running', startedAt: new Date(this.now()).toISOString(), finishedAt: null, reason: '', tokens: 0 };
    routine.history = [run, ...(routine.history || [])].slice(0, HISTORY_LIMIT);
    this._changed();
    try {
      const threadId = this._threadFor(routine);
      const res = await this.orchestrator.runPrompt({ prompt: routine.prompt, projectId: routine.projectId, threadId, source: source === 'test' ? 'routine-test' : 'routine' });
      const agy = res?.trace?.antigravity || null;
      run.threadId = res?.threadId || threadId;
      run.tokens = agy ? (agy.tokens?.input || 0) + (agy.tokens?.output || 0) : 0;
      if (!res?.ok) {
        run.status = 'failed';
        run.reason = res?.error || 'The run failed.';
      } else if (agy?.approval) {
        run.status = 'needs_approval';
        run.reason = agy.approval.description || agy.approval.target || 'Waiting for your OK';
      } else if (agy?.silent) {
        run.status = 'quiet';
      } else if (agy?.pending) {
        run.status = 'succeeded';
        run.reason = 'Still finishing in the background; the result will land in the routine thread.';
      } else {
        run.status = 'succeeded';
      }
      return res;
    } catch (err) {
      run.status = 'failed';
      run.reason = (err as Error | undefined)?.message || String(err);
      throw err;
    } finally {
      run.finishedAt = new Date(this.now()).toISOString();
      routine.lastRunAt = run.finishedAt;
      routine.lastStatus = run.status;
      routine.runCount = (routine.runCount || 0) + 1;
      if (source !== 'test' && run.status === 'failed' && this._failuresInARow(routine) >= MAX_FAILURES_IN_A_ROW) {
        routine.pausedReason = `Paused after ${MAX_FAILURES_IN_A_ROW} failed runs in a row. Last error: ${run.reason}`;
      }
      this._runningIds.delete(id);
      this._changed();
      this.emit('run', { routine, run });
    }
  }

  /** Scheduled runs only happen while someone is around to read them. */
  awayReason(): string | null {
    const state = this.store.getState();
    const days = Number(state.settings?.routinePauseAfterDays ?? DEFAULT_PAUSE_AFTER_DAYS);
    if (!days || days <= 0) return null;
    const last = Date.parse(state.lastUserActivityAt || '') || 0;
    if (!last) return null; // never recorded (fresh install): don't pause
    const awayDays = (this.now() - last) / 86400000;
    return awayDays >= days ? `Paused because you haven't used Nimbus for ${Math.floor(awayDays)} days. Resume it when you want it back.` : null;
  }

  _tick(): void {
    const now = this.now();
    const away = this.awayReason();
    for (const r of this.list()) {
      if (!r.enabled || r.pausedReason || this._runningIds.has(r.id)) continue;
      const last = r.lastRunAt ? Date.parse(r.lastRunAt) : 0;
      const due = (r.dailyAt && isDailyDue(r.dailyAt, last, now)) || (r.intervalMinutes > 0 && now - last >= r.intervalMinutes * 60000);
      if (!due) continue;
      if (away) {
        r.pausedReason = away;
        this._changed();
        continue;
      }
      this.runNow(r.id, 'schedule').catch((err) => console.warn('[routine] error:', err?.message || err));
    }
  }

  _threadFor(routine: Routine): string | undefined {
    const state = this.store.getState();
    if (routine.threadId && state.threads.some((t) => t.id === routine.threadId)) return routine.threadId;
    if (typeof this.store.createThread !== 'function') return undefined;
    const thread = this.store.createThread(routine.projectId, `Routine · ${routine.name}`);
    routine.threadId = thread?.id || null;
    return routine.threadId || undefined;
  }

  _failuresInARow(routine: Routine): number {
    let n = 0;
    for (const run of routine.history || []) {
      if (run.source === 'test') continue;
      if (run.status !== 'failed') break;
      n++;
    }
    return n;
  }

  _recoverInterrupted(): void {
    let changed = false;
    for (const r of this.list()) {
      for (const run of r.history || []) {
        if (run.status === 'running' && !this._runningIds.has(r.id)) {
          run.status = 'failed';
          run.reason = 'Interrupted: Nimbus was closed or restarted during the run.';
          run.finishedAt ||= new Date(this.now()).toISOString();
          changed = true;
        }
      }
    }
    if (changed) this._changed();
  }

  _changed(): void {
    this.store.scheduleSave();
    this.emit('updated', this.list());
  }
}

/** The prompt a routine made from a skill runs. Quiet when there is nothing to report. */
export function routinePromptForSkill(name: string): string {
  return `Use your "${name}" skill now. Report what you did and anything that needs my attention. If nothing needs my attention, reply with exactly [silent].`;
}

function normalizeDailyAt(v: unknown): string {
  const s = String(v || '').trim();
  return /^\d{1,2}:\d{2}$/.test(s) ? s : '';
}

/** True once per day after the local "HH:MM" time has passed and the routine hasn't run since then. */
export function isDailyDue(dailyAt: string, lastRunMs: number, nowMs: number = Date.now()): boolean {
  const [h, m] = dailyAt.split(':').map(Number);
  if (!(h >= 0 && h < 24 && m >= 0 && m < 60)) return false;
  const slot = new Date(nowMs);
  slot.setHours(h, m, 0, 0);
  return nowMs >= slot.getTime() && lastRunMs < slot.getTime();
}
