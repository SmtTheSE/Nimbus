/**
 * Optional parallel read-only fan-out mode (`/fanout <task>`).
 *
 * Splits a research, review, or audit prompt into up to MAX_FANOUT parallel read-only worker turns,
 * runs them concurrently via Promise.allSettled, and merges the results back to the user while
 * keeping Nimbus's human checkpoint before any file write or outward action.
 */

export const MAX_FANOUT = 4;

export interface FanoutTask {
  id: string;
  label: string;
  task: string;
}

export interface FanoutCommand {
  topic: string;
  tasks: FanoutTask[];
}

export interface FanoutWorkerResult {
  id: string;
  label: string;
  task: string;
  status: 'done' | 'failed';
  output: string;
  error?: string;
  durationMs: number;
}

export interface FanoutSummary {
  topic: string;
  results: FanoutWorkerResult[];
  succeeded: number;
  failed: number;
  markdown: string;
}

const DEFAULT_ANGLES: Array<{ label: string; focus: string }> = [
  { label: 'Architecture & Flow', focus: 'Map the core structure, data flow, and how components connect.' },
  { label: 'Edge Cases & Risks', focus: 'Identify failure modes, security/safety gaps, and subtle edge cases.' },
  { label: 'Verification & Gaps', focus: 'Check existing tests, missing coverage, and concrete next improvements.' },
];

/** Strict read-only guard prepended to every fan-out worker prompt. */
export function buildReadOnlyWorkerPrompt(topic: string, task: FanoutTask): string {
  return [
    `READ-ONLY FAN-OUT WORKER — Angle: ${task.label}`,
    'Constraints: inspect, search, read, and analyze ONLY. Do NOT modify files, run destructive shell commands, send emails/messages, or trigger outward actions.',
    `Overall topic: ${topic}`,
    `Your focused sub-task: ${task.task}`,
    'Return concise, factual findings with exact file paths, line numbers, or sources. Keep it scannable.',
  ].join('\n');
}

/**
 * Parses `/fanout <prompt>` into up to MAX_FANOUT parallel read-only sub-tasks.
 * Explicit sub-tasks can be separated by `;` or bullet/numbered lines; otherwise a single broad topic
 * is fanned out across 3 complementary read-only specialist angles.
 */
export function parseFanoutCommand(prompt: string): FanoutCommand | null {
  const m = /^\/fanout(?:\s+([\s\S]+))?$/i.exec(prompt.trim());
  if (!m) return null;
  const raw = (m[1] || '').trim();
  if (!raw) return null;

  // 1. Check for multi-line bullet/numbered list
  const bulletLines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^([-*•]|\d+[.)])\s+\S/.test(l))
    .map((l) => l.replace(/^([-*•]|\d+[.)])\s+/, '').trim());

  let explicit: string[] = [];
  if (bulletLines.length >= 2) {
    explicit = bulletLines;
  } else if (raw.includes(';')) {
    const parts = raw
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) explicit = parts;
  }

  if (explicit.length >= 2) {
    const capped = explicit.slice(0, MAX_FANOUT);
    const tasks: FanoutTask[] = capped.map((text, idx) => ({
      id: `w${idx + 1}`,
      label: `Track ${idx + 1}`,
      task: text,
    }));
    return { topic: raw.split(/\r?\n/)[0].slice(0, 140), tasks };
  }

  // 2. Single topic -> 3 complementary read-only angles
  const tasks: FanoutTask[] = DEFAULT_ANGLES.map((angle, idx) => ({
    id: `w${idx + 1}`,
    label: angle.label,
    task: `${angle.focus} Focus specifically on: ${raw}`,
  }));
  return { topic: raw.slice(0, 180), tasks };
}

/** Runs all fan-out tasks concurrently and synthesizes a single read-only report block. */
export async function runFanout({
  topic,
  tasks,
  runWorker,
  onWorkerDone,
}: {
  topic: string;
  tasks: FanoutTask[];
  runWorker: (task: FanoutTask, workerPrompt: string) => Promise<string>;
  onWorkerDone?: (result: FanoutWorkerResult) => void;
}): Promise<FanoutSummary> {
  const limited = tasks.slice(0, MAX_FANOUT);
  const settled = await Promise.allSettled(
    limited.map(async (task): Promise<FanoutWorkerResult> => {
      const t0 = Date.now();
      const workerPrompt = buildReadOnlyWorkerPrompt(topic, task);
      try {
        const output = String((await runWorker(task, workerPrompt)) || '').trim();
        const res: FanoutWorkerResult = {
          id: task.id,
          label: task.label,
          task: task.task,
          status: 'done',
          output: output || '(No findings returned.)',
          durationMs: Date.now() - t0,
        };
        onWorkerDone?.(res);
        return res;
      } catch (err) {
        const res: FanoutWorkerResult = {
          id: task.id,
          label: task.label,
          task: task.task,
          status: 'failed',
          output: '',
          error: (err as Error | undefined)?.message || String(err),
          durationMs: Date.now() - t0,
        };
        onWorkerDone?.(res);
        return res;
      }
    }),
  );

  const results: FanoutWorkerResult[] = settled.map((s, idx) =>
    s.status === 'fulfilled'
      ? s.value
      : {
          id: limited[idx].id,
          label: limited[idx].label,
          task: limited[idx].task,
          status: 'failed',
          output: '',
          error: String(s.reason || 'Worker failed'),
          durationMs: 0,
        },
  );

  const succeeded = results.filter((r) => r.status === 'done').length;
  const failed = results.length - succeeded;

  const sections = results.map((r) => {
    const secs = (r.durationMs / 1000).toFixed(1);
    if (r.status === 'failed') {
      return `### ${r.label} (failed · ${secs}s)\n${r.error || 'Worker could not complete.'}`;
    }
    return `### ${r.label} (${secs}s)\n${r.output}`;
  });

  const footer =
    failed > 0
      ? `Read-only fan-out finished (${succeeded}/${results.length} tracks completed). No files or outward actions were modified.`
      : `Read-only fan-out finished across ${succeeded} parallel tracks. No files or outward actions were modified—tell me if you want to act on any finding.`;

  const markdown = `${sections.join('\n\n')}\n\n${footer}`;
  return { topic, results, succeeded, failed, markdown };
}
