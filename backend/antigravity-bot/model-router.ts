/**
 * Model router for Antigravity Bot: picks which Antigravity model answers a turn.
 *
 * Design (see README "Model routing"):
 *  - Deterministic and explainable. Cheap signals first: an explicit request from the user,
 *    then what kind of work the message is, then thread state (corrections escalate).
 *    Every decision carries a human-readable reason that is shown under the reply.
 *  - Roles, not models: each route is a role (fast / task / deep / long / write / worker) mapped to an
 *    Antigravity model id the user can change. Defaults follow Google's own guide: Helium for fast,
 *    high-volume work and for helpers working in parallel, Neon for planning, checking and deep
 *    reasoning, Orchestrator for long jobs, Neon Medium for prose. Helium makes facts up more often than
 *    Neon, most of all at low effort, so a question of fact gets Helium Medium and analysis stays on Neon.
 *  - Never a model this Antigravity does not have: an older one without Helium gets Hydrogen instead.
 *    Only Gemini models rotate; a user can still pin any model (Claude included) by hand.
 *  - Antigravity cannot switch a conversation's model, so switching means a new conversation.
 *    The router therefore only moves a thread UP mid-task (a better answer is worth the lost
 *    cache); it never downgrades a live thread.
 *  - Corrections ("that's wrong", "try again") escalate one step, at most twice per thread.
 *  - Measured, not guessed: tests/model-router.test.ts runs a labeled set of real-world requests
 *    and fails CI when under-routing (sending hard work to a weak model) rises above the bar.
 */

/** `worker` is one bot's own piece of a team job: never picked from the words, only asked for. */
export type Route = 'fast' | 'task' | 'deep' | 'long' | 'write' | 'worker';
export type RoutingMode = 'auto' | 'fast' | 'max';

/** Route -> Antigravity model id (as CreateConversation accepts it). */
export type RouteModels = Record<Route, string>;

export const DEFAULT_ROUTE_MODELS: RouteModels = {
  fast: 'gemini-helium-low',
  task: 'gemini-helium-medium',
  deep: 'gemini-4-neon-high',
  long: 'gemini-pro-orchestrator-neon',
  write: 'gemini-4-neon-medium',
  worker: 'gemini-helium-high',
};

/** What stands in for a model an older Antigravity does not list. */
const OLDER: Record<string, string> = {
  'gemini-helium-low': 'gemini-4-hydrogen-low',
  'gemini-helium-medium': 'gemini-4-hydrogen-medium',
  'gemini-helium-high': 'gemini-4-hydrogen-high',
  'gemini-helium-xhigh': 'gemini-4-hydrogen-xhigh',
};

/** Escalation ladder (weakest first). Corrections move one rung up from the model last used. */
export const LADDER: string[] = [
  'gemini-helium-low',
  'gemini-helium-medium',
  'gemini-helium-high',
  'gemini-4-neon-high',
  'gemini-4-neon-xhigh',
];

/** Relative strength used to decide "is this an upgrade?". Unknown models rank as deep. */
const STRENGTH: Record<string, number> = {
  flash_lite: 0,
  'gemini-4-hydrogen-low': 1,
  'gemini-helium-low': 1,
  flash: 2,
  'gemini-4-hydrogen-medium': 2,
  'gemini-helium-medium': 2,
  'gemini-4-hydrogen-high': 3,
  'gemini-helium-high': 3,
  'gemini-4-hydrogen-xhigh': 4,
  'gemini-helium-xhigh': 4,
  'claude-sonnet-5-5-low': 3,
  'gemini-4-neon-low': 3,
  'claude-sonnet-5-5-medium': 4,
  'gemini-4-neon-medium': 4,
  pro: 5,
  'gemini-4-neon-high': 5,
  'claude-sonnet-5-5-high': 5,
  'claude-opus-5-5-low': 5,
  'gemini-pro-orchestrator-neon': 6,
  'gemini-4-carbon-medium': 6,
  'claude-opus-5-5-medium': 6,
  'gemini-4-neon-xhigh': 7,
  'gemini-4-carbon-high': 7,
  'claude-opus-5-5-high': 7,
  'gemini-pro-orchestrator': 7,
};

export function strengthOf(model: string): number {
  return STRENGTH[model] ?? 5;
}

export const ROUTE_LABEL: Record<Route, string> = {
  fast: 'Quick',
  task: 'Task',
  deep: 'Deep',
  long: 'Long job',
  write: 'Writing',
  worker: 'Team work',
};

export interface ThreadRoutingState {
  /** Model the thread's live Antigravity conversation runs on. */
  model?: string | null;
  /** When the thread last had a turn (ISO). */
  updatedAt?: string | null;
  /** How many times this thread has escalated after a correction. */
  escalations?: number;
}

export interface RouteInput {
  prompt: string;
  mode?: RoutingMode;
  /** User-pinned model for this bot/thread: routing is off. */
  pinnedModel?: string | null;
  models?: Partial<RouteModels>;
  thread?: ThreadRoutingState;
  /** Models whose quota is (nearly) used up, from Antigravity's GetUserStatus. */
  exhausted?: string[];
  /** Clock for tests (ms since epoch). */
  now?: number;
  hasAttachments?: boolean;
  /** The kind of work is already known (a turn in a team job): the words are not read for it. */
  route?: Route;
  /** A check of work this model made: pick one of another kind when there is one. */
  notModel?: string;
  /** Model ids this Antigravity lists; empty or missing means not known yet. */
  available?: string[];
}

export interface RouteDecision {
  route: Route;
  model: string;
  /** Start a new Antigravity conversation for this turn (upgrade or fresh start). */
  newConversation: boolean;
  /** Short reason shown to the user, e.g. "Deep · planning". */
  reason: string;
  escalated: boolean;
  /** Signals that fired, for logs and evals. */
  signals: string[];
}

const IDLE_RESET_MS = 6 * 60 * 60 * 1000;
const MAX_ESCALATIONS = 2;

// ---- signals --------------------------------------------------------------------------------

const t = (re: RegExp) => (s: string) => re.test(s);

/** Explicit asks win over everything (English + Vietnamese, since users write both). */
const ASK_DEEP = t(/(^|\s)\/(deep|think|max|fanout)\b|think (hard|carefully|deeply|it through)|take your time|be thorough|step[- ]by[- ]step|suy nghĩ kỹ|phân tích kỹ/i);
const ASK_FAST = t(/(^|\s)\/(fast|quick)\b|quick(ly)? (question|answer)|just (tell|give) me|in one (word|line|sentence)|nhanh thôi|trả lời nhanh/i);

const CORRECTION = t(
  /^(no[,.! ]|nope|wrong|that'?s (not|wrong|incorrect)|not what i (asked|meant|wanted)|try again|you (missed|forgot|broke|got it wrong)|incorrect|still (wrong|broken|not)|this is wrong|doesn'?t work|didn'?t work|sai rồi|không đúng|làm lại)/i
);

const GREETING = t(/^(hi|hey|hello|yo|thanks|thank you|thx|ok(ay)?|cool|great|nice|good (morning|night|evening)|chào|cảm ơn|cám ơn)\b[\s!.?]*$/i);

const LONG = t(
  /\b(every (day|morning|week|hour|monday)|each (day|morning|week)|daily|weekly|monitor|keep (an eye|watching|checking)|go through (all|every|each)|until (it|they|you)|for (each|every|all) (of )?(the )?\w+|all (my|the|of the) \w+ (files|emails|repos|projects|documents)|end[- ]to[- ]end|migrate|refactor (the|our|my) (whole|entire|code|app|repo)|build (me )?(a|an|the) (app|website|site|tool|dashboard|bot|extension|api)|set up (a|the) (pipeline|project|repo|server)|across (all|every|the whole))\b|hằng ngày|mỗi ngày|theo dõi/i
);

const DEEP = t(
  /\b(why|how come|compare|comparison|versus|vs\.?|trade-?offs?|pros and cons|plan(ning)?|strategy|design|architect(ure)?|analy[sz]e|analysis|research|investigate|root cause|debug|diagnos(e|is)|figure out|decide|decision|recommend(ation)?|should i|evaluate|assess|estimate|forecast|calculate|prove|explain (how|why)|review (my|this|the) (code|pr|contract|plan|essay|proposal)|optimi[sz]e|what('s| is) the best|reports?|presentations?|visuali[sz](e|ation)|dashboards?|charts?|infographics?)\b|tại sao|so sánh|phân tích|kế hoạch|nên chọn|báo cáo|trình bày/i
);

const WRITE = t(
  /\b(draft|write|compose|rewrite|reword|rephrase|polish|proofread|edit (my|this|the) (email|post|message|essay|letter|bio)|reply to|respond to|cover letter|blog post|tweet|linkedin post|announcement|newsletter|speech|toast|apology|thank-you note|make (it|this) (sound|more) )\b|viết (thư|email|bài)|soạn/i
);

const CODE = t(/\b(code|function|bug|stack ?trace|exception|typescript|javascript|python|sql|regex|api|endpoint|unit test|compile|build fails?|lint)\b|```/i);

const ACTION = t(
  /\b(open|close|find|search|list|show|check|move|rename|copy|delete|download|upload|send|schedule|book|remind|set|turn (on|off)|play|summari[sz]e|translate|convert|extract|count|organi[sz]e|clean up|sort|add|create|make|update|fill|look up|get)\b|mở|tìm|gửi|nhắc|đặt lịch|tóm tắt|dịch/i
);

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Classifies what kind of work a message is. Pure: same input, same answer. */
export function classify(prompt: string): { route: Route; signals: string[] } {
  const p = prompt.trim();
  const signals: string[] = [];
  const words = wordCount(p);
  const steps = (p.match(/(^|\n)\s*(\d+[.)]|[-*•])\s+\S/g) || []).length;

  if (ASK_DEEP(p)) return { route: 'deep', signals: ['asked-deep'] };
  if (ASK_FAST(p)) return { route: 'fast', signals: ['asked-fast'] };
  if (GREETING(p)) return { route: 'fast', signals: ['greeting'] };

  if (LONG(p)) signals.push('long-horizon');
  if (steps >= 4) signals.push(`${steps}-step list`);
  if (p.length > 1500) signals.push('long-brief');
  if (DEEP(p)) signals.push('reasoning');
  if (CODE(p)) signals.push('code');
  if (WRITE(p)) signals.push('writing');
  if (ACTION(p)) signals.push('action');

  const has = (s: string) => signals.includes(s);
  if (has('long-horizon') || steps >= 4 || (p.length > 1500 && (has('action') || has('code')))) return { route: 'long', signals };
  // Writing wins over reasoning only when the deliverable is prose, not an analysis or drawn report
  if (has('writing') && !has('code') && !(has('reasoning') && /\b(plan|strategy|analy|compare|research|report|presentation|visuali[sz]|dashboard|chart)|báo cáo/i.test(p))) return { route: 'write', signals };
  if (has('reasoning') || has('code') || p.length > 600) return { route: 'deep', signals };
  if (has('action')) return { route: 'task', signals };
  if (words <= 12 && /\?\s*$/.test(p)) return { route: 'fast', signals: [...signals, 'short-question'] };
  return { route: 'task', signals: [...signals, 'default'] };
}

/** Next rung up the escalation ladder from `model`. */
export function escalateFrom(model: string): string {
  const s = strengthOf(model);
  return LADDER.find((m) => strengthOf(m) > s) || LADDER[LADDER.length - 1];
}

/** Applies mode caps/floors: fast never goes above `task`; max never below `deep`. */
function applyMode(route: Route, mode: RoutingMode): Route {
  if (mode === 'fast' && route !== 'fast') return 'task';
  if (mode === 'max' && (route === 'fast' || route === 'task' || route === 'worker')) return 'deep';
  return route;
}

/** The same model, or the nearest one this Antigravity really has. */
export function availableModel(model: string, available: readonly string[] = []): string {
  if (!available.length || available.includes(model)) return model;
  const older = OLDER[model];
  if (older && available.includes(older)) return older;
  const near = available
    .filter((m) => /^gemini-/.test(m) && m in STRENGTH)
    .sort((a, b) => Math.abs(strengthOf(a) - strengthOf(model)) - Math.abs(strengthOf(b) - strengthOf(model)) || strengthOf(b) - strengthOf(a));
  return near[0] ?? model;
}

/** Falls back down the ladder (the models this engine has) when a model's quota is used up. */
function withQuota(model: string, exhausted: string[], ladder: string[]): { model: string; note: string } {
  if (!exhausted.includes(model)) return { model, note: '' };
  const below = [...ladder].reverse().find((m) => strengthOf(m) < strengthOf(model) && !exhausted.includes(m));
  const above = ladder.find((m) => strengthOf(m) > strengthOf(model) && !exhausted.includes(m));
  const pick = below || above;
  return pick ? { model: pick, note: ' · quota fallback' } : { model, note: '' };
}

/** Another model for a turn whose own is too busy to answer: the nearest in strength, the stronger one on a tie. */
export function standInModel(model: string, available: readonly string[], tried: readonly string[] = []): string | null {
  const near = available
    .filter((m) => m !== model && !tried.includes(m) && m in STRENGTH)
    .sort((a, b) => Math.abs(strengthOf(a) - strengthOf(model)) - Math.abs(strengthOf(b) - strengthOf(model)) || strengthOf(b) - strengthOf(a));
  return near[0] ?? null;
}

/** "gemini-4-neon-high" and "gemini-4-neon-xhigh" are one kind: they see and miss the same things. */
export const modelKind = (model: string): string => model.replace(/-(?:low|medium|high|xhigh)$/, '');

/** A model of another kind, about as strong as `wanted` and never a weak one, to check what `author` made. Null when there is none. */
export function secondOpinion(author: string, wanted: string, available: readonly string[] = [], exhausted: readonly string[] = []): string | null {
  const other = available
    .filter((m) => /^gemini-/.test(m) && m in STRENGTH && strengthOf(m) >= 3 && modelKind(m) !== modelKind(author) && !exhausted.includes(m) && !/orchestrator/.test(m))
    .sort((a, b) => Math.abs(strengthOf(a) - strengthOf(wanted)) - Math.abs(strengthOf(b) - strengthOf(wanted)) || strengthOf(b) - strengthOf(a));
  return other[0] ?? null;
}

/** Decides the model for one turn. */
export function routeTurn(input: RouteInput): RouteDecision {
  const decision = pickModel(input);
  if (!input.notModel || input.pinnedModel || modelKind(decision.model) !== modelKind(input.notModel)) return decision;
  const model = secondOpinion(input.notModel, decision.model, input.available, input.exhausted);
  return model ? { ...decision, model, newConversation: true, reason: `${ROUTE_LABEL[decision.route]} · second opinion`, signals: [...decision.signals, 'second-opinion'] } : decision;
}

function pickModel(input: RouteInput): RouteDecision {
  const has = (model: string): string => availableModel(model, input.available);
  const ladder = [...new Set(LADDER.map(has))];
  const used = input.exhausted || [];
  const models: RouteModels = { ...DEFAULT_ROUTE_MODELS, ...(input.models || {}) };
  const now = input.now ?? Date.now();
  const thread = input.thread || {};
  const live = Boolean(thread.model) && now - (Date.parse(thread.updatedAt || '') || 0) < IDLE_RESET_MS;

  if (input.pinnedModel) {
    return {
      route: 'task',
      model: input.pinnedModel,
      newConversation: !live || thread.model !== input.pinnedModel,
      reason: 'Pinned model',
      escalated: false,
      signals: ['pinned'],
    };
  }

  // A correction in a live thread: same kind of work, one rung stronger (bounded)
  if (live && !input.route && CORRECTION(input.prompt) && (thread.escalations || 0) < MAX_ESCALATIONS) {
    const up = withQuota(has(escalateFrom(thread.model as string)), used, ladder);
    if (strengthOf(up.model) > strengthOf(thread.model as string)) {
      return {
        route: 'deep',
        model: up.model,
        newConversation: true,
        reason: `Stronger model after your correction${up.note}`,
        escalated: true,
        signals: ['correction'],
      };
    }
  }

  const c = input.route ? { route: input.route, signals: [] as string[] } : classify(input.prompt);
  const route = applyMode(c.route, input.mode || 'auto');
  // "Who wrote Dune?" is quick but it is a fact: one step more thought, still the quick model
  const role: Route = route === 'fast' && c.signals.includes('short-question') && !input.models?.fast ? 'task' : route;
  const q = withQuota(has(models[role]), used, ladder);
  const label = `${ROUTE_LABEL[route]}${c.signals[0] ? ` · ${c.signals[0]}` : ''}${q.note}`;

  if (!live) return { route, model: q.model, newConversation: true, reason: label, escalated: false, signals: c.signals };

  // Live thread: only switch (= new conversation) when the turn clearly needs a stronger model
  const current = thread.model as string;
  if (strengthOf(q.model) > strengthOf(current)) {
    return { route, model: q.model, newConversation: true, reason: `${label} · upgraded`, escalated: false, signals: c.signals };
  }
  // A chat still on the model this one replaced moves over: same strength, newer
  if (OLDER[q.model] === current) return { route, model: q.model, newConversation: true, reason: label, escalated: false, signals: c.signals };
  return { route, model: current, newConversation: false, reason: `${label}`, escalated: false, signals: [...c.signals, 'kept-thread-model'] };
}

/** Models whose remaining quota is below `threshold`, from GetUserStatus clientModelConfigs. */
export function exhaustedModels(raw: unknown, threshold = 0.05): string[] {
  const cfgs = (raw as { userStatus?: { cascadeModelConfigData?: { clientModelConfigs?: Array<{ modelId?: string; quotaInfo?: { remainingFraction?: number } }> } } })
    ?.userStatus?.cascadeModelConfigData?.clientModelConfigs;
  if (!Array.isArray(cfgs)) return [];
  return cfgs.filter((c) => c.modelId && typeof c.quotaInfo?.remainingFraction === 'number' && c.quotaInfo.remainingFraction < threshold).map((c) => c.modelId as string);
}
