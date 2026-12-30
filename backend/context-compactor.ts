import fs from 'node:fs/promises';
import { isNudge } from '../shared/chat-context.ts';
import path from 'node:path';
import type { Message, Thread, TopicDividerMeta } from './store.ts';
import { clipMiddle } from './antigravity-bot/handover.ts';

/**
 * Intelligence Layer 1: Pre-Compact Distiller & Summarizer.
 *
 * When a bot's single-stream conversation nears its context cap, switches topics, or the user clicks
 * "New Topic", this module:
 *   1. Isolates the active span since the last compaction/topic-break.
 *   2. Writes a raw handover transcript on disk (works for every provider, not just Antigravity).
 *   3. Distills the span into a structured Topic Card (`topics/<botId>/<date>-<slug>.md`) using an
 *      optional fast LLM summarizer with a deterministic zero-cost extractive fallback.
 *   4. Returns a compact rolling checkpoint summary so the next backing session starts lean without
 *      forgetting decisions, file paths, or active goals.
 */

export const TOPICS_DIR = 'topics';
export const COMPACT_HANDOVER_DIR = 'handovers';
export const DEFAULT_COMPACT_TOKEN_THRESHOLD = 90_000;
export const DEFAULT_MIN_MESSAGES_TO_COMPACT = 6;

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by', 'for', 'with',
  'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further', 'once',
  'here', 'there', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more', 'most',
  'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very',
  'can', 'will', 'just', 'don', 'should', 'now', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'this', 'that', 'these', 'those', 'it', 'its', 'you',
  'your', 'we', 'our', 'they', 'their', 'i', 'me', 'my', 'please', 'thanks', 'thank', 'okay', 'ok',
  'yes', 'no', 'hey', 'hi', 'hello', 'let', 'lets', 'make', 'sure', 'want', 'need', 'like', 'also',
  'use', 'using', 'used', 'work', 'working', 'done', 'get', 'got', 'see', 'look', 'check', 'run',
  'start', 'new', 'next', 'one', 'two', 'still', 'just', 'well', 'good', 'great', 'would', 'could',
]);

export interface TopicCard {
  id: string;
  botId: string;
  topic: string;
  slug: string;
  status: 'active' | 'completed';
  keywords: string[];
  files: string[];
  handover?: string;
  messageCount: number;
  updatedAt: string;
  summary: string;
  decisions: string[];
  filePath?: string;
}

export interface DistilledTopic {
  topic: string;
  summary: string;
  decisions: string[];
  keywords: string[];
  files: string[];
}

export interface CompactionOptions {
  dataDir: string;
  botId: string;
  botName?: string;
  thread: Pick<Thread, 'id' | 'projectId' | 'title' | 'messages' | 'activeTopic' | 'cliSessions'>;
  reason: 'context-full' | 'topic-shift' | 'manual';
  /** Explicit title for the closing topic or newly started topic. */
  topicTitle?: string;
  /** Existing handover file already written by AntigravityBot (if any). */
  existingHandoverPath?: string | null;
  /** Optional fast LLM distiller; falls back cleanly to deterministic distillation on error/null. */
  summarizeWithLlm?: (transcript: string, fallback: DistilledTopic) => Promise<Partial<DistilledTopic> | null>;
  /** Optional message ID to exclude (e.g., current in-flight user message) when isolating the retiring span. */
  beforeMessageId?: string;
  /** Appends the inline divider into the store. */
  appendDivider?: (
    threadId: string,
    content: string,
    kind: 'compaction' | 'topic-break',
    meta: TopicDividerMeta,
    beforeMessageId?: string,
  ) => Message | null;
  /** Clock override for deterministic tests. */
  now?: () => Date;
}

export interface CompactionResult {
  compacted: boolean;
  card: TopicCard | null;
  cardPath: string | null;
  handoverPath: string | null;
  divider: Message | null;
  checkpointSummary: string;
  compactedMessages: number;
}

export function safeSlug(text: string, maxLen = 48): string {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen);
  return cleaned || 'topic';
}

export function safeIdSegment(text: string): string {
  return String(text || 'bot').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80) || 'bot';
}

/** Rough token estimate across active turns (user/assistant text + tool previews). */
export function estimateMessagesTokens(messages: readonly Pick<Message, 'role' | 'content' | 'attachments' | 'orchestration' | 'kind'>[]): number {
  let chars = 0;
  for (const m of messages) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    chars += String(m.content || '').length + 24;
    if (Array.isArray(m.attachments)) {
      for (const a of m.attachments) chars += JSON.stringify(a || '').length;
    }
    const steps = (m.orchestration as { steps?: Array<{ toolName?: string; outputPreview?: string }> } | null | undefined)?.steps;
    if (Array.isArray(steps)) {
      for (const s of steps) {
        chars += String(s.toolName || '').length + String(s.outputPreview || '').length + 32;
      }
    }
  }
  return Math.ceil(chars / 3.8);
}

/** Returns only the messages after the latest topic-break or compaction divider. */
export function activeUncompactedSpan(messages: readonly Message[]): Message[] {
  let start = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const kind = messages[i]?.kind;
    if (kind === 'topic-break' || kind === 'compaction') {
      start = i + 1;
      break;
    }
  }
  return messages.slice(start).filter((m) => m.role === 'user' || m.role === 'assistant');
}

/** Extracts file paths mentioned in messages, attachments, or tool arguments. */
export function extractFilePaths(messages: readonly Message[]): string[] {
  const found = new Set<string>();
  const pathRegex = /(?:^|[\s"'`(\[])((?:[A-Za-z]:\\[^\s"'`<>|]+|(?:\/[\w.-]+){2,}|(?:[\w.-]+\/)+[\w.-]+\.[A-Za-z0-9]{1,8}))/g;
  for (const m of messages) {
    const text = String(m.content || '');
    for (const match of text.matchAll(pathRegex)) {
      const p = (match[1] || '').replace(/[),.;:]+$/, '');
      if (p.length >= 4 && p.length <= 180 && !p.startsWith('http')) found.add(p);
    }
    if (Array.isArray(m.attachments)) {
      for (const a of m.attachments as Array<{ path?: string; name?: string }>) {
        if (a?.path) found.add(a.path);
      }
    }
  }
  return [...found].slice(0, 15);
}

/** Extracts high-signal domain keywords from text (case-folded, deduplicated, ranked by frequency). */
export function extractKeywords(text: string, max = 14): string[] {
  const counts = new Map<string, number>();
  const tokens = String(text || '')
    .toLowerCase()
    .replace(/[`'"()[\]{}<>,;:!?]/g, ' ')
    .split(/\s+/);
  for (const raw of tokens) {
    const t = raw.replace(/^[^a-z0-9]+|[^a-z0-9._-]+$/g, '');
    if (t.length < 3 || t.length > 40) continue;
    if (/^\d+$/.test(t)) continue;
    if (STOPWORDS.has(t)) continue;
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([k]) => k);
}

function firstSentence(text: string, maxLen = 140): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const m = clean.match(/^(.{12,}?[.!?])(?:\s|$)/);
  const picked = m ? m[1] : clean;
  return picked.length <= maxLen ? picked : `${picked.slice(0, maxLen - 1).trimEnd()}…`;
}

/** Deterministic, zero-cost extractive distillation of a conversation span. */
export function distillMessagesDeterministic(
  messages: readonly Message[],
  opts: { explicitTitle?: string; fallbackTitle?: string } = {},
): DistilledTopic {
  const users = messages.filter((m) => m.role === 'user' && String(m.content || '').trim());
  const assistants = messages.filter((m) => m.role === 'assistant' && String(m.content || '').trim());
  // "go on" and "again" say nothing about what the chat was about
  const telling = users.filter((m) => !isNudge(m.content || ''));
  const goal = telling[0] ?? users[0];
  const rawTopic =
    opts.explicitTitle?.trim() ||
    (!telling.length && opts.fallbackTitle?.trim()) ||
    firstSentence(goal?.content || '', 64) ||
    opts.fallbackTitle?.trim() ||
    'General work';
  const topic = rawTopic.replace(/[\r\n#]+/g, ' ').trim().slice(0, 72) || 'General work';

  const summaryParts: string[] = [];
  if (users.length) {
    summaryParts.push(`Goal: ${firstSentence(goal.content, 180)}`);
  }
  if (telling.length > 2) {
    const mid = telling[Math.floor(telling.length / 2)];
    summaryParts.push(`Follow-up: ${firstSentence(mid.content, 140)}`);
  }
  if (users.length > 1) {
    summaryParts.push(`Latest ask: ${firstSentence((telling.length > 1 ? telling : users).at(-1)!.content, 160)}`);
  }
  if (assistants.length) {
    summaryParts.push(`Latest outcome: ${firstSentence(assistants[assistants.length - 1].content, 200)}`);
  }

  const decisions: string[] = [];
  const decisionHint = /\b(decided|using|switched|created|updated|fixed|migrated|configured|installed|deployed|saved|built|moved|plan|architecture)\b/i;
  for (const m of [...assistants, ...users].reverse()) {
    for (const line of String(m.content || '').split('\n')) {
      const clean = line.replace(/^[-*#\d.)\s]+/, '').trim();
      if (clean.length < 18 || clean.length > 200) continue;
      if (decisionHint.test(clean) && !decisions.includes(clean)) {
        decisions.push(clean);
        if (decisions.length >= 6) break;
      }
    }
    if (decisions.length >= 6) break;
  }

  const allText = messages.map((m) => String(m.content || '')).join('\n');
  const files = extractFilePaths(messages);
  const keywords = extractKeywords(`${topic}\n${allText}`, 14);

  return {
    topic,
    summary: clipMiddle(summaryParts.join(' '), 900) || 'Earlier conversation compacted.',
    decisions,
    keywords,
    files,
  };
}

/** Formats a TopicCard as clean frontmatter + markdown for storage under `topics/<botId>/`. */
export function formatTopicCardMarkdown(card: TopicCard): string {
  const esc = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
  const list = (items: string[]) => `[${items.map((x) => esc(x).replace(/[\[\],]/g, ' ').trim()).filter(Boolean).join(', ')}]`;
  const lines: string[] = [
    '---',
    `id: ${esc(card.id)}`,
    `botId: ${esc(card.botId)}`,
    `topic: ${esc(card.topic)}`,
    `slug: ${esc(card.slug)}`,
    `status: ${card.status}`,
    `keywords: ${list(card.keywords)}`,
    `files: ${list(card.files)}`,
    ...(card.handover ? [`handover: ${esc(card.handover)}`] : []),
    `messageCount: ${card.messageCount}`,
    `updatedAt: ${esc(card.updatedAt)}`,
    '---',
    '',
    '## Summary',
    card.summary.trim() || 'Compacted session.',
    '',
  ];
  if (card.decisions.length) {
    lines.push('## Key Decisions & Facts');
    for (const d of card.decisions) lines.push(`- ${esc(d)}`);
    lines.push('');
  }
  return lines.join('\n');
}

/** Parses a TopicCard markdown file back into a typed TopicCard object. */
export function parseTopicCardMarkdown(raw: string, filePath?: string): TopicCard | null {
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!fmMatch) return null;
  const meta: Record<string, string> = {};
  for (const line of fmMatch[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    meta[key] = val;
  }
  const parseArr = (v?: string): string[] => {
    if (!v) return [];
    const inner = v.replace(/^\[|\]$/g, '').trim();
    if (!inner) return [];
    return inner.split(',').map((s) => s.trim()).filter(Boolean);
  };
  const body = fmMatch[2] || '';
  const summaryMatch = body.match(/##\s*Summary\s*\r?\n([\s\S]*?)(?:\r?\n##\s|$)/i);
  const decisionsMatch = body.match(/##\s*Key Decisions & Facts\s*\r?\n([\s\S]*?)(?:\r?\n##\s|$)/i);
  const decisions = decisionsMatch
    ? decisionsMatch[1]
        .split(/\r?\n/)
        .map((l) => l.replace(/^[-*]\s*/, '').trim())
        .filter(Boolean)
    : [];
  const topic = meta.topic || 'Topic';
  return {
    id: meta.id || safeSlug(topic),
    botId: meta.botId || '',
    topic,
    slug: meta.slug || safeSlug(topic),
    status: meta.status === 'completed' ? 'completed' : 'active',
    keywords: parseArr(meta.keywords),
    files: parseArr(meta.files),
    ...(meta.handover ? { handover: meta.handover } : {}),
    messageCount: Number(meta.messageCount) || 0,
    updatedAt: meta.updatedAt || '',
    summary: (summaryMatch ? summaryMatch[1] : body).trim(),
    decisions,
    ...(filePath ? { filePath } : {}),
  };
}

const topicCache = new Map<string, { sig: string; cards: TopicCard[] }>();

/** Lists all stored Topic Cards for a given bot, newest first (parallel read + cache). */
export async function listTopicCards(dataDir: string, botId: string): Promise<TopicCard[]> {
  const dir = path.join(dataDir, TOPICS_DIR, safeIdSegment(botId));
  let entries: string[];
  try {
    entries = (await fs.readdir(dir)).filter((name) => name.endsWith('.md')).sort();
  } catch {
    return [];
  }
  if (!entries.length) return [];
  const dirStat = await fs.stat(dir).catch(() => null);
  const sig = `${entries.length}:${dirStat?.mtimeMs || 0}:${entries[0]}:${entries[entries.length - 1]}`;
  const cached = topicCache.get(dir);
  if (cached && cached.sig === sig) return cached.cards;

  const parsedList = await Promise.all(
    entries.map(async (name) => {
      const full = path.join(dir, name);
      const raw = await fs.readFile(full, 'utf8').catch(() => '');
      return raw ? parseTopicCardMarkdown(raw, full) : null;
    }),
  );
  const cards = parsedList
    .filter((c): c is TopicCard => Boolean(c))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  topicCache.set(dir, { sig, cards });
  return cards;
}

/** Renders a plain transcript of a span for disk handover or LLM summarization. */
export function renderSpanTranscript(messages: readonly Message[], maxChars = 120_000): string {
  const parts: string[] = [];
  for (const m of messages) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const who = m.role === 'user' ? 'User' : 'Assistant';
    parts.push(`## ${who} (${m.createdAt || ''})\n${clipMiddle(String(m.content || '').trim(), 4000)}`);
  }
  return clipMiddle(parts.join('\n\n'), maxChars);
}

/**
 * Runs Intelligence Layer 1 compaction/distillation for a thread:
 * saves handover + Topic Card to disk and appends an inline divider to the thread.
 */
export async function compactThreadContext(opts: CompactionOptions): Promise<CompactionResult> {
  const now = (opts.now ? opts.now() : new Date());
  const iso = now.toISOString();
  const datePart = iso.slice(0, 10);
  const stamp = iso.replace(/[:.]/g, '-').slice(0, 19);

  const rawMessages = opts.thread.messages || [];
  const cutIndex = opts.beforeMessageId ? rawMessages.findIndex((m) => m.id === opts.beforeMessageId) : -1;
  const candidateMessages = cutIndex >= 0 ? rawMessages.slice(0, cutIndex) : rawMessages;
  const span = activeUncompactedSpan(candidateMessages);
  const isBreak = opts.reason === 'manual' || opts.reason === 'topic-shift';

  if (span.length === 0) {
    // Still allow an explicit manual "New Topic" marker even if empty? No-op if nothing to seal.
    return {
      compacted: false,
      card: null,
      cardPath: null,
      handoverPath: opts.existingHandoverPath || null,
      divider: null,
      checkpointSummary: '',
      compactedMessages: 0,
    };
  }

  // 1. Write raw handover file on disk if caller did not already produce one
  let handoverPath = opts.existingHandoverPath || null;
  if (!handoverPath) {
    const hDir = path.join(opts.dataDir, COMPACT_HANDOVER_DIR, safeIdSegment(opts.botId));
    await fs.mkdir(hDir, { recursive: true });
    handoverPath = path.join(hDir, `${stamp}-${safeIdSegment(opts.thread.id)}.md`);
    const transcript = renderSpanTranscript(span);
    const header = `# ${opts.botName || opts.thread.title || 'Earlier conversation'} (${iso})\n\n`;
    await fs.writeFile(handoverPath, header + transcript + '\n', { mode: 0o600 });
  }

  // 2. Distill into structured Topic Card (deterministic baseline + optional fast LLM upgrade)
  const fallback = distillMessagesDeterministic(span, {
    explicitTitle: isBreak ? opts.thread.activeTopic : opts.topicTitle || opts.thread.activeTopic,
    fallbackTitle: opts.thread.title,
  });
  let distilled: DistilledTopic = fallback;
  if (opts.summarizeWithLlm) {
    try {
      const llm = await opts.summarizeWithLlm(renderSpanTranscript(span, 24_000), fallback);
      if (llm) {
        distilled = {
          topic: llm.topic?.trim() || fallback.topic,
          summary: llm.summary?.trim() || fallback.summary,
          decisions: llm.decisions?.length ? llm.decisions : fallback.decisions,
          keywords: llm.keywords?.length ? [...new Set([...llm.keywords, ...fallback.keywords])].slice(0, 16) : fallback.keywords,
          files: llm.files?.length ? [...new Set([...llm.files, ...fallback.files])].slice(0, 15) : fallback.files,
        };
      }
    } catch {
      // Deterministic fallback already populated
    }
  }

  const slug = safeSlug(distilled.topic);
  const cardId = `${datePart}-${slug}-${now.getTime().toString(36).slice(-4)}`;
  const relHandover = path.relative(opts.dataDir, handoverPath).replace(/\\/g, '/');
  const card: TopicCard = {
    id: cardId,
    botId: opts.botId,
    topic: distilled.topic,
    slug,
    status: isBreak ? 'completed' : 'active',
    keywords: distilled.keywords,
    files: distilled.files,
    handover: relHandover,
    messageCount: span.length,
    updatedAt: iso,
    summary: distilled.summary,
    decisions: distilled.decisions,
  };

  const tDir = path.join(opts.dataDir, TOPICS_DIR, safeIdSegment(opts.botId));
  await fs.mkdir(tDir, { recursive: true });
  const cardPath = path.join(tDir, `${cardId}.md`);
  card.filePath = cardPath;
  await fs.writeFile(cardPath, formatTopicCardMarkdown(card), { mode: 0o600 });
  topicCache.delete(tDir);

  // 3. Build concise rolling checkpoint summary
  const decisionLine = card.decisions.length ? ` Decisions: ${card.decisions.slice(0, 3).join('; ')}.` : '';
  const fileLine = card.files.length ? ` Files: ${card.files.slice(0, 5).join(', ')}.` : '';
  const checkpointSummary = clipMiddle(`${card.topic}: ${card.summary}${decisionLine}${fileLine}`, 1400);

  // 4. Append inline system divider in the bot's single stream
  const dividerKind: 'compaction' | 'topic-break' = isBreak ? 'topic-break' : 'compaction';
  const dividerText =
    dividerKind === 'topic-break'
      ? `Archived topic “${card.topic}” (${span.length} messages) · Started fresh topic${opts.topicTitle ? `: ${opts.topicTitle}` : ''}`
      : `Compacted ${span.length} earlier messages into memory (${card.topic})`;

  const meta: TopicDividerMeta = {
    topicSlug: card.slug,
    topicTitle: dividerKind === 'topic-break' ? (opts.topicTitle || undefined) : card.topic,
    handoverFile: handoverPath,
    summary: checkpointSummary,
    compactedMessages: span.length,
    reason: opts.reason,
  };
  const divider = opts.appendDivider
    ? opts.appendDivider(opts.thread.id, dividerText, dividerKind, meta, opts.beforeMessageId)
    : null;

  return {
    compacted: true,
    card,
    cardPath,
    handoverPath,
    divider,
    checkpointSummary,
    compactedMessages: span.length,
  };
}
