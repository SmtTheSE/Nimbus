import fs from 'node:fs/promises';
import path from 'node:path';
import { fullTranscriptPath, transcriptPath } from './ls-client.ts';

/**
 * When a thread moves to a fresh Antigravity conversation because the old one grew too large, the old
 * one is written out as plain markdown the new one can read back: what the user asked, what the bot
 * said, every tool call and the head and tail of every result. A summary loses exact paths, commands
 * and errors; this file keeps them, so the fresh conversation starts small without forgetting.
 * (The same idea as Grok Build's segment files after compaction.)
 *
 * handoverMarkdown is pure and deterministic: see tests/handover.test.ts.
 */

export const HANDOVER_DIR = 'handovers';

type Event = {
  step_index?: number | string;
  source?: string;
  type?: string;
  content?: unknown;
  tool_calls?: unknown;
  created_at?: string;
};

/** Head and tail of long text, with how much was left out. */
export function clipMiddle(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.ceil(max * 0.7);
  const tail = max - head;
  return `${text.slice(0, head)}\n… (${text.length - max} characters left out) …\n${text.slice(-tail)}`;
}

/** What the user typed, without the profile, prep and earlier-conversation blocks Nimbus wrapped around it. */
function userWords(content: string): string {
  return content
    .replace(/<\/?USER_REQUEST>/g, '')
    .replace(/<agent_profile>[\s\S]*?<\/agent_profile>/g, '')
    .replace(/<prep>[\s\S]*?<\/prep>/g, '')
    .replace(/<earlier_conversation>[\s\S]*?<\/earlier_conversation>/g, '')
    .replace(/<follow_ups>[\s\S]*?<\/follow_ups>/g, '')
    .replace(/<files>[\s\S]*?<\/files>/g, '')
    .replace(/<reply_style>[\s\S]*?<\/reply_style>/g, '')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
    .replace(/^Prep \(for you[^\n]*$/gm, '')
    .trim();
}

function toolCallsOf(value: unknown): { name: string; args: unknown }[] {
  if (!Array.isArray(value)) return [];
  return value.map((c) => ({ name: String((c as { name?: unknown })?.name || 'tool'), args: (c as { args?: unknown })?.args ?? {} }));
}

export function handoverMarkdown(raw: string, opts: { title?: string; resultChars?: number; maxChars?: number } = {}): string {
  const resultChars = opts.resultChars ?? 1500;
  const maxChars = opts.maxChars ?? 400_000;
  const parts: string[] = [`# ${opts.title || 'Earlier conversation'}`, '', 'Everything below already happened. Files it changed are on disk as they are now; read them again before relying on them.', ''];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let e: Event;
    try {
      e = JSON.parse(line) as Event;
    } catch {
      continue; // a line still being written
    }
    const content = typeof e.content === 'string' ? e.content : '';
    const step = e.step_index ?? '?';
    if (e.source === 'USER_EXPLICIT') {
      const words = userWords(content);
      if (words) parts.push(`## User (step ${step})`, '', clipMiddle(words, 4000), '');
    } else if (e.source === 'MODEL' && e.type === 'PLANNER_RESPONSE') {
      const text = content.trim();
      const calls = toolCallsOf(e.tool_calls);
      if (!text && !calls.length) continue;
      parts.push(`## Bot (step ${step})`, '');
      if (text) parts.push(clipMiddle(text, 4000), '');
      for (const c of calls) parts.push(`- tool \`${c.name}\`: ${clipMiddle(JSON.stringify(c.args), 600)}`);
      if (calls.length) parts.push('');
    } else if (e.source === 'MODEL' && content.trim()) {
      parts.push(`### Result (step ${step})`, '', '```', clipMiddle(content.trim().replace(/```/g, '`​``'), resultChars), '```', '');
    } else if (e.source === 'SYSTEM' && content.trim()) {
      parts.push(`### System note (step ${step})`, '', clipMiddle(content.trim(), 400), '');
    }
  }
  // Very long histories keep their start (the ask) and their end (where the work stands)
  return clipMiddle(parts.join('\n'), maxChars) + '\n';
}

const safe = (s: string): string => s.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);

/** Writes the old conversation out for the new one. Returns the file, or null when there was nothing to read. */
export async function writeHandover(dataDir: string, threadKey: string, conversationId: string, title?: string): Promise<string | null> {
  let raw = '';
  for (const file of [fullTranscriptPath(conversationId), transcriptPath(conversationId)]) {
    raw = await fs.readFile(file, 'utf8').catch(() => '');
    if (raw) break;
  }
  if (!raw) return null;
  const dir = path.join(dataDir, HANDOVER_DIR, safe(threadKey));
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${safe(conversationId)}.md`);
  await fs.writeFile(file, handoverMarkdown(raw, { title }), { mode: 0o600 });
  return file;
}
