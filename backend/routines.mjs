import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

/**
 * 24/7 Background Routine Scheduler (Grok Bot style).
 * Runs reusable Bot Skills/Routines on an interval or daily time even when Studio is closed.
 */
export class RoutineScheduler extends EventEmitter {
  constructor(store, orchestrator) {
    super();
    this.store = store;
    this.orchestrator = orchestrator;
    this._timer = null;
    this._runningIds = new Set();
  }

  start() {
    if (this._timer) return;
    // Check scheduled routines every 30s
    this._timer = setInterval(() => this._tick(), 30000);
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  list() {
    return this.store.getState().routines || [];
  }

  create({ name, prompt, projectId, intervalMinutes = 0, dailyAt = '', enabled = false }) {
    const state = this.store.getState();
    if (!Array.isArray(state.routines)) state.routines = [];
    const routine = {
      id: `rtn_${crypto.randomBytes(4).toString('hex')}`,
      name: (name || 'Untitled Routine').trim(),
      prompt: (prompt || '').trim(),
      projectId: projectId || state.activeProjectId,
      intervalMinutes: Math.max(0, Number(intervalMinutes) || 0),
      // "HH:MM" local time, e.g. "08:30" for a morning briefing (Grok-Bot-style scheduled routine)
      dailyAt: /^\d{1,2}:\d{2}$/.test(String(dailyAt || '').trim()) ? String(dailyAt).trim() : '',
      enabled: Boolean(enabled),
      lastRunAt: null,
      lastStatus: null,
      runCount: 0,
      createdAt: new Date().toISOString(),
    };
    state.routines.push(routine);
    this.store.scheduleSave();
    this.emit('updated', state.routines);
    return routine;
  }

  update(id, patch) {
    const routines = this.list();
    const idx = routines.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    routines[idx] = { ...routines[idx], ...patch };
    this.store.scheduleSave();
    this.emit('updated', routines);
    return routines[idx];
  }

  remove(id) {
    const state = this.store.getState();
    state.routines = (state.routines || []).filter((r) => r.id !== id);
    this.store.scheduleSave();
    this.emit('updated', state.routines);
    return true;
  }

  async runNow(id, source = 'routine') {
    const routine = this.list().find((r) => r.id === id);
    if (!routine) throw new Error(`Routine "${id}" not found`);
    if (this._runningIds.has(id)) return { ok: false, error: 'Routine already running' };

    this._runningIds.add(id);
    try {
      const res = await this.orchestrator.runPrompt({
        prompt: routine.prompt,
        projectId: routine.projectId,
        source,
      });
      routine.lastRunAt = new Date().toISOString();
      routine.lastStatus = res.ok ? 'ok' : 'error';
      routine.runCount = (routine.runCount || 0) + 1;
      this.store.scheduleSave();
      this.emit('updated', this.list());
      return res;
    } finally {
      this._runningIds.delete(id);
    }
  }

  _tick() {
    const now = Date.now();
    for (const r of this.list()) {
      if (!r.enabled) continue;
      const last = r.lastRunAt ? new Date(r.lastRunAt).getTime() : 0;
      if (r.dailyAt && isDailyDue(r.dailyAt, last, now)) {
        this.runNow(r.id, 'schedule').catch((err) => console.warn('[routine] error:', err));
        continue;
      }
      if (!r.intervalMinutes || r.intervalMinutes <= 0) continue;
      if (now - last >= r.intervalMinutes * 60 * 1000) {
        this.runNow(r.id, 'schedule').catch((err) => console.warn('[routine] error:', err));
      }
    }
  }
}

/** True once per day after the local "HH:MM" time has passed and the routine hasn't run since then. */
export function isDailyDue(dailyAt, lastRunMs, nowMs = Date.now()) {
  const [h, m] = dailyAt.split(':').map(Number);
  if (!(h >= 0 && h < 24 && m >= 0 && m < 60)) return false;
  const slot = new Date(nowMs);
  slot.setHours(h, m, 0, 0);
  return nowMs >= slot.getTime() && lastRunMs < slot.getTime();
}
