/**
 * Antigravity plan quota, shaped for a usage meter.
 *
 * The language server reports a remaining fraction (0–1) per pool and window.
 * The meter shows how much of that pool is used. A missing fraction stays unknown.
 * A disabled bucket is not treated as full or empty.
 */

export type PlanUsageSource = 'summary' | 'user_status';

export interface PlanWindow {
  id: string;
  label: string;
  usedPercent: number | null;
  remainingPercent: number | null;
  resetTime: string | null;
  disabled: boolean;
  detail: string | null;
}

export interface PlanPool {
  id: string;
  label: string;
  windows: PlanWindow[];
}

export interface PlanUsage {
  /** Fullest window: the highest used percent. Null when every window omitted its fraction. */
  usedPercent: number | null;
  remainingPercent: number | null;
  resetTime: string | null;
  plan: string | null;
  pools: PlanPool[];
  fetchedAt: string;
  source: PlanUsageSource;
}

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function slug(s: string): string {
  const out = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return out || 'quota';
}

/** A 0–1 remaining fraction. Anything else, including a bare percent, is unknown. */
function asFraction(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) return null;
  return v;
}

function fractionOf(bucket: Rec): number | null {
  const direct = asFraction(bucket.remainingFraction ?? bucket.remaining_fraction);
  if (direct != null) return direct;
  const nested = bucket.remaining;
  if (!isRec(nested)) return null;
  return asFraction(nested.remainingFraction ?? nested.remaining_fraction);
}

function percents(fraction: number | null, disabled: boolean): { used: number | null; remaining: number | null } {
  if (disabled || fraction == null) return { used: null, remaining: null };
  return {
    used: Math.round((1 - fraction) * 1000) / 10,
    remaining: Math.round(fraction * 1000) / 10,
  };
}

function resetOf(v: unknown): string | null {
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isFinite(t) ? new Date(t).toISOString() : null;
  }
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    const ms = v > 1e12 ? v : v * 1000;
    return new Date(ms).toISOString();
  }
  if (isRec(v) && (typeof v.seconds === 'number' || typeof v.seconds === 'string')) {
    const s = Number(v.seconds);
    if (!Number.isFinite(s) || s <= 0) return null;
    return new Date(s * 1000).toISOString();
  }
  return null;
}

function detailOf(bucket: Rec): string | null {
  const d = text(bucket.description);
  if (!d || d.length > 200) return null;
  return d;
}

function windowKind(bucket: Rec): { id: string; label: string } {
  const windowRaw = text(bucket.window) || text(bucket.windowType) || text(bucket.window_type);
  const bucketId = text(bucket.bucketId) || text(bucket.bucket_id);
  const display = text(bucket.displayName) || text(bucket.display_name);
  const blob = `${windowRaw} ${bucketId} ${display}`.toLowerCase();
  if (/(^|[^a-z0-9])5h([^a-z0-9]|$)|five[-_\s]?hour/.test(blob)) return { id: 'five_hour', label: '5 hour' };
  if (/week/.test(blob)) return { id: 'weekly', label: 'Weekly' };
  if (windowRaw) return { id: slug(windowRaw), label: windowRaw };
  if (bucketId) return { id: slug(bucketId), label: display || bucketId };
  return { id: 'quota', label: 'Quota' };
}

function windowFromBucket(bucket: Rec): PlanWindow {
  const kind = windowKind(bucket);
  const disabled = bucket.disabled === true;
  const { used, remaining } = percents(fractionOf(bucket), disabled);
  return {
    id: kind.id,
    label: kind.label,
    usedPercent: used,
    remainingPercent: remaining,
    resetTime: resetOf(bucket.resetTime ?? bucket.reset_time),
    disabled,
    detail: detailOf(bucket),
  };
}

function bucketsOf(node: Rec): Rec[] {
  for (const key of ['buckets', 'quotaBuckets', 'windows'] as const) {
    const list = node[key];
    if (Array.isArray(list)) return list.filter(isRec);
  }
  return [];
}

/** Same window twice: keep the one that is more used. A disabled reading never beats a real one. */
function preferWindow(a: PlanWindow, b: PlanWindow): PlanWindow {
  if (a.usedPercent == null) return b.usedPercent == null ? a : b;
  if (b.usedPercent == null) return a;
  return b.usedPercent > a.usedPercent ? b : a;
}

function dedupeWindows(windows: PlanWindow[]): PlanWindow[] {
  const order: string[] = [];
  const byId = new Map<string, PlanWindow>();
  for (const w of windows) {
    const prev = byId.get(w.id);
    if (!prev) order.push(w.id);
    byId.set(w.id, prev ? preferWindow(prev, w) : w);
  }
  return order.map((id) => byId.get(id)!);
}

function groupList(raw: unknown): Rec[] | null {
  const roots: unknown[] = [raw];
  if (isRec(raw)) {
    for (const key of ['response', 'summary', 'userQuotaSummary', 'quotaSummary'] as const) {
      if (isRec(raw[key]) || Array.isArray(raw[key])) roots.push(raw[key]);
    }
  }
  for (const root of roots) {
    if (Array.isArray(root)) return root.filter(isRec);
    if (!isRec(root)) continue;
    for (const key of ['groups', 'quotaGroups', 'modelGroups'] as const) {
      if (Array.isArray(root[key])) return (root[key] as unknown[]).filter(isRec);
    }
  }
  return null;
}

function uniqueId(base: string, used: Set<string>): string {
  let id = base;
  let n = 2;
  while (used.has(id)) id = `${base}-${n++}`;
  used.add(id);
  return id;
}

function finish(pools: PlanPool[], source: PlanUsageSource, plan: string | null, now: Date): PlanUsage | null {
  const kept = pools.filter((p) => p.windows.length > 0);
  if (!kept.length) return null;
  let usedPercent: number | null = null;
  let remainingPercent: number | null = null;
  let resetTime: string | null = null;
  for (const pool of kept) {
    for (const w of pool.windows) {
      if (w.disabled || w.usedPercent == null) continue;
      if (usedPercent == null || w.usedPercent > usedPercent) {
        usedPercent = w.usedPercent;
        remainingPercent = w.remainingPercent;
        resetTime = w.resetTime;
      }
    }
  }
  return {
    usedPercent,
    remainingPercent,
    resetTime,
    plan,
    pools: kept,
    fetchedAt: now.toISOString(),
    source,
  };
}

function fromSummary(raw: unknown, now: Date): PlanUsage | null {
  const groups = groupList(raw);
  if (!groups?.length) return null;
  const ids = new Set<string>();
  const pools: PlanPool[] = [];
  for (const group of groups) {
    const label = text(group.displayName) || text(group.display_name) || text(group.name) || text(group.label) || 'Plan';
    const windows = dedupeWindows(bucketsOf(group).map(windowFromBucket));
    if (!windows.length) continue;
    pools.push({ id: uniqueId(slug(label), ids), label, windows });
  }
  return finish(pools, 'summary', null, now);
}

function poolKey(modelId: string, label: string): { id: string; label: string } {
  const blob = `${modelId} ${label}`.toLowerCase();
  if (blob.includes('gemini')) return { id: 'gemini', label: 'Gemini' };
  if (blob.includes('claude') || blob.includes('gpt')) return { id: 'claude-gpt', label: 'Claude and GPT' };
  const family = (modelId || label || 'other').split(/[^a-z0-9]+/i)[0] || 'other';
  return { id: slug(family), label: family || 'Other' };
}

function modelConfigs(raw: unknown): Rec[] | null {
  const root = isRec(raw) ? raw : null;
  const user = root && isRec(root.userStatus) ? root.userStatus : root;
  const data = user && isRec(user.cascadeModelConfigData) ? user.cascadeModelConfigData : null;
  const configs = data?.clientModelConfigs;
  return Array.isArray(configs) ? configs.filter(isRec) : null;
}

function fromUserStatus(raw: unknown, now: Date): PlanUsage | null {
  const configs = modelConfigs(raw);
  if (!configs) return null;
  const order: string[] = [];
  const pools = new Map<string, { id: string; label: string; windows: PlanWindow[]; fraction: number | null; reset: string | null }>();
  for (const cfg of configs) {
    const modelId = text(cfg.modelId) || text(cfg.model);
    const label = text(cfg.label) || modelId;
    const key = poolKey(modelId, label);
    const quota = isRec(cfg.quotaInfo) ? cfg.quotaInfo : null;
    if (!quota) continue;
    const entry = pools.get(key.id) ?? { ...key, windows: [], fraction: null, reset: null };
    if (!pools.has(key.id)) order.push(key.id);
    const listed = bucketsOf(quota);
    if (listed.length) {
      entry.windows.push(...listed.map(windowFromBucket));
    } else if (quota.disabled !== true) {
      const fraction = fractionOf(quota);
      if (fraction != null && (entry.fraction == null || fraction < entry.fraction)) {
        entry.fraction = fraction;
        entry.reset = resetOf(quota.resetTime ?? quota.reset_time);
      }
    }
    pools.set(key.id, entry);
  }
  const rank = (id: string) => (id === 'gemini' ? 0 : id === 'claude-gpt' ? 1 : 2);
  const built: PlanPool[] = order
    .map((id) => pools.get(id)!)
    .sort((a, b) => rank(a.id) - rank(b.id))
    .map((entry) => {
      const windows = [...entry.windows];
      if (entry.fraction != null) {
        const { used, remaining } = percents(entry.fraction, false);
        windows.push({
          id: 'quota',
          label: 'Quota',
          usedPercent: used,
          remainingPercent: remaining,
          resetTime: entry.reset,
          disabled: false,
          detail: null,
        });
      }
      return { id: entry.id, label: entry.label, windows: dedupeWindows(windows) };
    });
  return finish(built, 'user_status', planNameFromStatus(raw), now);
}

/** Plan name from GetUserStatus, when the language server sent one. */
export function planNameFromStatus(raw: unknown): string | null {
  const user = isRec(raw) && isRec(raw.userStatus) ? raw.userStatus : isRec(raw) ? raw : null;
  const planStatus = user && isRec(user.planStatus) ? user.planStatus : null;
  const info = planStatus && isRec(planStatus.planInfo) ? planStatus.planInfo : null;
  for (const c of [info?.planName, info?.plan, user?.planName, user?.plan]) {
    const name = text(c);
    if (name) return name;
  }
  return null;
}

export function parsePlanUsage(raw: unknown, source: PlanUsageSource, now = new Date()): PlanUsage | null {
  return source === 'summary' ? fromSummary(raw, now) : fromUserStatus(raw, now);
}

export function usageHasPercent(usage: PlanUsage | null): boolean {
  return !!usage && usage.pools.some((p) => p.windows.some((w) => w.usedPercent != null));
}

export function formatUsagePercent(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const n = Math.round(value * 10) / 10;
  return `${n}%`;
}

/** "in 4d 15h", "in 3h 12m", "due now", or an em dash when the reset time is missing. */
export function formatReset(iso: string | null, now = Date.now()): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '—';
  const diff = t - now;
  if (diff <= 0) return 'due now';
  const mins = Math.round(diff / 60000);
  if (mins < 60) return `in ${Math.max(1, mins)}m`;
  const hours = Math.floor(mins / 60);
  const remM = mins % 60;
  if (hours < 48) return remM ? `in ${hours}h ${remM}m` : `in ${hours}h`;
  const days = Math.floor(hours / 24);
  const remH = hours % 24;
  return remH ? `in ${days}d ${remH}h` : `in ${days}d`;
}

export type UsageTone = 'ok' | 'low' | 'out' | 'unknown';

/** Colour follows how much is left. Unknown stays neutral. */
export function usageTone(remainingPercent: number | null): UsageTone {
  if (remainingPercent == null || !Number.isFinite(remainingPercent)) return 'unknown';
  if (remainingPercent <= 5) return 'out';
  if (remainingPercent <= 20) return 'low';
  return 'ok';
}
