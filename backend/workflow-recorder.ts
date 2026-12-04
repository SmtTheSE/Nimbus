/**
 * Recorded workflow-to-skill drafts: turns a live sequence of computer-use / tool steps
 * (or a completed thread's tool trace) into a clean, reviewable SKILL.md draft.
 *
 * Secrets are stripped before drafting, and any outward-facing or mutating steps automatically
 * generate explicit "## Ask first" approval boundaries.
 */
import type { SkillDraft } from './antigravity-bot/skills.ts';
import { describeToolStep } from '../shared/humanize-tool.ts';

export interface RecordedStep {
  toolName: string;
  label?: string;
  args?: Record<string, unknown>;
  risk?: 'safe' | 'guarded' | 'dangerous' | string;
  timestamp?: string;
}

export interface RecorderStatus {
  active: boolean;
  title: string;
  startedAt: string | null;
  stepCount: number;
  steps: RecordedStep[];
}

const MAX_RECORDED_STEPS = 80;
const SECRET_KEY_RE = /(password|passwd|secret|token|api[_-]?key|authorization|cookie|credential)/i;
const SECRET_VAL_RE = /(api[_-]?key|password|secret|token)\s*[:=]\s*\S{8,}|sk-[a-z0-9_-]{12,}|ghp_[a-z0-9]{16,}|Bearer\s+\S{12,}/gi;
const OUTWARD_RE = /\b(send|mail|email|message|post|publish|share|push|deploy|delete|remove|trash|rm|purchase|pay|transfer)\b/i;
const WRITE_TOOL_RE = /(write|edit|delete|remove|shell|pointer|ui_type|automation|send|create|update|mutate)/i;

/** Removes secret values from tool arguments so drafts never leak credentials. */
export function sanitizeArgs(args: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (SECRET_KEY_RE.test(k)) {
      out[k] = '<redacted>';
      continue;
    }
    if (typeof v === 'string') {
      out[k] = v.replace(SECRET_VAL_RE, '<redacted>').slice(0, 180);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    }
  }
  return out;
}

function slugFromTitle(title: string): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 44);
  return clean || 'recorded-workflow';
}

function formatStepLine(step: RecordedStep): string {
  const args = sanitizeArgs(step.args || {});
  const human = (step.label || describeToolStep(step.toolName, args, false) || step.toolName)
    .replace(SECRET_VAL_RE, '<redacted>')
    .trim();
  const hints: string[] = [];
  if (typeof args.app === 'string' && args.app) hints.push(`app: ${args.app}`);
  if (typeof args.url === 'string' && args.url) hints.push(`url: ${args.url}`);
  if (typeof args.filePath === 'string' && args.filePath) hints.push(`path: ${args.filePath}`);
  if (typeof args.path === 'string' && args.path) hints.push(`path: ${args.path}`);
  if (typeof args.dirPath === 'string' && args.dirPath) hints.push(`dir: ${args.dirPath}`);
  const suffix = hints.length ? ` (${hints.join(', ')})` : '';
  return `${human}${suffix} [tool: \`${step.toolName}\`]`;
}

/**
 * Compiles recorded steps into a validated SkillDraft ready for SkillStore.save().
 * Deduplicates consecutive identical screenshot/inspect steps and adds verification & approval sections.
 */
export function compileStepsToSkill({
  title,
  description,
  steps,
}: {
  title?: string;
  description?: string;
  steps: RecordedStep[];
}): SkillDraft {
  if (!steps.length) throw new Error('No workflow steps were recorded yet.');

  const cleanTitle = (title || 'Recorded workflow').trim();
  const slug = slugFromTitle(cleanTitle);

  // Condense consecutive duplicate read/screenshot polls while preserving order
  const condensed: RecordedStep[] = [];
  for (const s of steps) {
    const prev = condensed[condensed.length - 1];
    if (prev && prev.toolName === s.toolName && s.toolName === 'os_screenshot') continue;
    condensed.push(s);
  }

  const numbered = condensed.map((s, i) => `${i + 1}. ${formatStepLine(s)}`);

  const checks: string[] = [];
  const asks: string[] = [];

  for (const s of condensed) {
    const haystack = `${s.toolName} ${s.label || ''} ${JSON.stringify(sanitizeArgs(s.args || {}))}`;
    if (OUTWARD_RE.test(haystack) || s.risk === 'dangerous') {
      asks.push(`Ask for explicit approval before: ${formatStepLine(s)}`);
    }
    if (WRITE_TOOL_RE.test(s.toolName)) {
      checks.push(`Verify the result of \`${s.toolName}\` actually landed (read back the file, state, or screen).`);
    }
  }

  const uniqueChecks = [...new Set(checks)];
  if (!uniqueChecks.length) uniqueChecks.push('Confirm the final output matches the user request before finishing.');

  const uniqueAsks = [...new Set(asks)];
  if (!uniqueAsks.length) uniqueAsks.push('Ask before sending messages, deleting files, or changing live production data.');

  const desc = (
    (description || '').trim() ||
    `Runs the recorded "${cleanTitle}" workflow (${condensed.length} verified ${condensed.length === 1 ? 'step' : 'steps'}) reliably on demand.`
  ).replace(SECRET_VAL_RE, '<redacted>');

  const body = [
    `# ${cleanTitle}`,
    '',
    '## Steps',
    ...numbered,
    '',
    '## Check before finishing',
    ...uniqueChecks.map((c) => `- ${c}`),
    '',
    '## Ask first',
    ...uniqueAsks.map((a) => `- ${a}`),
  ]
    .join('\n')
    .replace(SECRET_VAL_RE, '<redacted>');

  return {
    name: slug,
    description: desc.length >= 10 ? desc : `Runs the ${cleanTitle} workflow.`,
    body,
  };
}

/** Stateful recorder attached to the orchestrator to capture live OS / tool steps. */
export class WorkflowRecorder {
  private active = false;
  private title = '';
  private startedAt: string | null = null;
  private steps: RecordedStep[] = [];

  start(title = ''): RecorderStatus {
    this.active = true;
    this.title = title.trim() || 'Recorded workflow';
    this.startedAt = new Date().toISOString();
    this.steps = [];
    return this.status();
  }

  isActive(): boolean {
    return this.active;
  }

  record(step: RecordedStep): void {
    if (!this.active || this.steps.length >= MAX_RECORDED_STEPS) return;
    this.steps.push({
      toolName: step.toolName,
      label: step.label,
      args: sanitizeArgs(step.args || {}),
      risk: step.risk,
      timestamp: step.timestamp || new Date().toISOString(),
    });
  }

  status(): RecorderStatus {
    return {
      active: this.active,
      title: this.title,
      startedAt: this.startedAt,
      stepCount: this.steps.length,
      steps: [...this.steps],
    };
  }

  cancel(): RecorderStatus {
    this.active = false;
    this.title = '';
    this.startedAt = null;
    this.steps = [];
    return this.status();
  }

  /** Compiles current steps without clearing them (so a save error never loses recorded work). */
  preview(overrideTitle?: string, description?: string): SkillDraft {
    const title = (overrideTitle || this.title || 'Recorded workflow').trim();
    return compileStepsToSkill({ title, description, steps: [...this.steps] });
  }

  stop(overrideTitle?: string, description?: string): SkillDraft {
    const draft = this.preview(overrideTitle, description);
    this.cancel();
    return draft;
  }
}

/** Extracts completed tool steps from a thread's stored messages into a reviewable SkillDraft. */
export function draftSkillFromTraceSteps(
  steps: ReadonlyArray<{ toolName: string; label?: string; args?: Record<string, unknown>; risk?: string; status?: string }>,
  { title, description }: { title?: string; description?: string } = {},
): SkillDraft {
  const usable = steps
    .filter((s) => s.status !== 'error' && s.status !== 'denied')
    .map((s) => ({ toolName: s.toolName, label: s.label, args: s.args, risk: s.risk }));
  return compileStepsToSkill({ title, description, steps: usable });
}
