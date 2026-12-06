/**
 * The Work log in a bot's memory file: one dated line per finished job, so the bot learns what worked.
 * Nimbus writes the line itself when a job finishes, so the bot spends no extra model steps on it
 * (reading the memory, then writing it back, took two round trips on every job).
 *
 *   workLogLine    the line for one job, or null for chat that is not a job
 *   appendWorkLog  the memory text with the line added under "## Work log", oldest lines dropped to fit
 *
 * Pure and deterministic: see tests/work-log.test.ts.
 */
import { isShortQuestion } from './tasks.ts';

const MAX_LINES = 30;

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).replace(/[\s,;:.-]+\S*$/, '')}…` : t;
}

/** "- 2026-12-06: send the March invoice to Mai → Sent it to mai@example.com" */
export function workLogLine(date: Date, prompt: string, reply: string): string | null {
  const job = clip(String(prompt || '').replace(/\[Attached files:[^\]]*\]/gi, '').replace(/https?:\/\/\S+/g, 'a link'), 90);
  const outcome = clip(String(reply || '').replace(/[`*_#>]/g, '').split(/(?<=[.!?])\s|\n/).find((s) => s.trim()) || '', 110);
  if (!job || !outcome || isShortQuestion(prompt) || job.split(' ').length < 3) return null;
  const day = date.toISOString().slice(0, 10);
  return `- ${day}: ${job} → ${outcome}`;
}

/** The memory with `line` at the end of its Work log section (made if missing), within `limit` characters. */
export function appendWorkLog(memory: string, line: string, limit: number): string {
  const text = String(memory || '').replace(/\s+$/, '');
  const head = /^##\s*work log\s*$/im.exec(text);
  let before: string;
  let lines: string[];
  let after: string;
  if (head) {
    const start = head.index + head[0].length;
    const next = /\n##\s/.exec(text.slice(start));
    const end = next ? start + next.index : text.length;
    before = text.slice(0, head.index);
    lines = text.slice(start, end).split('\n').map((l) => l.trim()).filter(Boolean);
    after = text.slice(end);
  } else {
    before = text ? `${text}\n\n` : '';
    lines = [];
    after = '';
  }
  lines = [...lines.filter((l) => l !== line), line].slice(-MAX_LINES);
  const build = () => `${before}## Work log\n${lines.join('\n')}${after ? `\n${after.replace(/^\n+/, '\n')}` : ''}\n`;
  let out = build();
  while (out.length > limit && lines.length > 1) {
    lines = lines.slice(1);
    out = build();
  }
  return out.length > limit ? text : out;
}
