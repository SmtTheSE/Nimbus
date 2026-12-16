import path from 'node:path';
import type { Message } from './store.ts';
import { activeUncompactedSpan, extractFilePaths, extractKeywords, listTopicCards, type TopicCard } from './context-compactor.ts';

/**
 * Intelligence Layer 2: Pre-Turn Topic Retriever (Contextual Recall) & Automatic Topic-Shift Detector.
 *
 * Runs locally in <10 ms at $0 token cost before every user turn:
 *  - Scores stored Topic Cards (`topics/<botId>/*.md`) against the current prompt using field-weighted
 *    IDF/BM25 scoring and injects only the top 1–2 genuinely relevant cards into `<prep>`.
 *  - Detects when a user finishes Project A and transitions to unrelated Project B (via explicit cues
 *    or long idle gap + zero overlap), enabling automatic compartmentalization inside one single chat.
 */

export interface RecalledTopic {
  card: TopicCard;
  score: number;
  matchedTerms: string[];
}

export interface RecallOptions {
  maxCards?: number;
  minScore?: number;
  /** Topic card IDs to exclude (e.g., a topic that was just closed on this exact turn). */
  excludeIds?: readonly string[];
  now?: () => Date;
}

export interface TopicShiftResult {
  shifted: boolean;
  reason: 'explicit-cue' | 'idle-mismatch' | 'none';
  confidence: number;
  suggestedTopic?: string;
}

export interface TopicShiftOptions {
  /** Idle duration before an unrelated prompt triggers an automatic topic break (default 2 hours). */
  idleGapMs?: number;
  /** Minimum active messages before auto-shifting on idle gap (default 4). */
  minSpanMessages?: number;
  now?: () => Date;
}

const EXPLICIT_SHIFT_PATTERNS: readonly RegExp[] = [
  /\b(?:new project|new topic|separate topic|different topic|unrelated question|switching gears|switch(?:ing)? to a new|change of topic|moving on to|onto the next project|start(?:ing)? a new project)\b/i,
  /\b(?:we(?:'re| are) done with|finished with|wrap(?:ped)? up)\b.{1,60}\b(?:now|next|let(?:'s| us)|start|build|work on)\b/i,
  /^(?:forget (?:that|the previous)|ignore the previous|fresh topic|new task)\b/i,
];

const SHORT_FOLLOWUP_PATTERN =
  /^(?:yes|yeah|yep|no|nope|ok|okay|sure|go ahead|do it|try again|continue|keep going|proceed|approved|deny|cancel|stop|thanks|thank you|looks good|fix it|the (?:first|second|third) one|that one)[.!?,\s]*$/i;

function basenameLower(filePath: string): string {
  return path.basename(filePath.replace(/\\/g, '/')).toLowerCase();
}

function tokenizeQuery(prompt: string): { terms: string[]; files: string[]; basenames: Set<string> } {
  const terms = extractKeywords(prompt, 24);
  const files = extractFilePaths([{ id: '', role: 'user', content: prompt, createdAt: '', orchestration: null }]);
  const basenames = new Set(files.map(basenameLower));
  // Also catch bare filenames like "webhook.ts" or "store.ts"
  for (const m of prompt.matchAll(/\b[\w.-]+\.(?:ts|tsx|js|jsx|mjs|py|md|json|yaml|yml|sql|sh|css|html|go|rs)\b/gi)) {
    basenames.add(m[0].toLowerCase());
  }
  return { terms, files, basenames };
}

/**
 * Pure scorer over an in-memory array of TopicCards (exported for fast unit tests).
 */
export function scoreTopicCards(
  prompt: string,
  cards: readonly TopicCard[],
  opts: RecallOptions = {},
): RecalledTopic[] {
  if (!cards.length || !String(prompt || '').trim()) return [];
  const maxCards = opts.maxCards ?? 2;
  const minScore = opts.minScore ?? 2.4;
  const excluded = new Set(opts.excludeIds || []);
  const nowMs = (opts.now ? opts.now() : new Date()).getTime();
  const { terms, files, basenames } = tokenizeQuery(prompt);
  if (!terms.length && !basenames.size) return [];

  // Document frequency across this bot's topic cards for IDF weighting
  const df = new Map<string, number>();
  const cardTermSets = cards.map((card) => {
    const titleTerms = new Set(extractKeywords(card.topic, 16));
    const kwTerms = new Set(card.keywords.map((k) => k.toLowerCase()));
    const bodyTerms = new Set(extractKeywords(`${card.summary}\n${card.decisions.join('\n')}`, 40));
    const all = new Set([...titleTerms, ...kwTerms, ...bodyTerms]);
    for (const t of all) df.set(t, (df.get(t) || 0) + 1);
    return {
      titleTerms,
      kwTerms,
      bodyTerms,
      fileSet: new Set(card.files.map((f) => f.toLowerCase())),
      baseSet: new Set(card.files.map(basenameLower)),
    };
  });

  const N = cards.length;
  const scored: RecalledTopic[] = [];

  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    if (excluded.has(card.id)) continue;
    const sets = cardTermSets[i];
    let score = 0;
    const matched = new Set<string>();

    // File path / basename matches carry strongest signal
    for (const f of files) {
      if (sets.fileSet.has(f.toLowerCase())) {
        score += 5.5;
        matched.add(f);
      }
    }
    for (const b of basenames) {
      if (sets.baseSet.has(b)) {
        score += 4.2;
        matched.add(b);
      }
    }

    for (const term of terms) {
      const docFreq = df.get(term) || 0;
      if (docFreq === 0) continue;
      // Smooth IDF: rare terms across the bot's history score higher
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5)) + 0.65;
      let hit = false;
      if (sets.titleTerms.has(term)) {
        score += 2.8 * idf;
        hit = true;
      }
      if (sets.kwTerms.has(term)) {
        score += 2.2 * idf;
        hit = true;
      }
      if (sets.bodyTerms.has(term)) {
        score += 1.0 * idf;
        hit = true;
      }
      if (hit) matched.add(term);
    }

    if (score <= 0) continue;

    // Gentle recency tie-breaker (up to +12% within 7 days)
    const updatedMs = card.updatedAt ? Date.parse(card.updatedAt) : NaN;
    if (Number.isFinite(updatedMs)) {
      const ageDays = Math.max(0, (nowMs - updatedMs) / (24 * 60 * 60 * 1000));
      if (ageDays < 7) score *= 1 + 0.12 * (1 - ageDays / 7);
    }

    if (score >= minScore) {
      scored.push({ card, score: Number(score.toFixed(2)), matchedTerms: [...matched] });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, maxCards);
}

/** Loads a bot's stored Topic Cards from disk and returns the most relevant matches for the prompt. */
export async function recallRelevantTopics(
  dataDir: string,
  botId: string,
  prompt: string,
  opts: RecallOptions = {},
): Promise<RecalledTopic[]> {
  const cards = await listTopicCards(dataDir, botId);
  return scoreTopicCards(prompt, cards, opts);
}

/** Formats recalled Topic Cards into a tight `<recalled_topics>` block injected into `<prep>`. */
export function formatRecalledTopicsBlock(recalled: readonly RecalledTopic[], maxChars = 1800): string {
  if (!recalled.length) return '';
  const blocks: string[] = [];
  for (const { card } of recalled) {
    const lines = [
      `### ${card.topic} (${card.status}, updated ${card.updatedAt.slice(0, 10) || 'earlier'})`,
      card.summary,
    ];
    if (card.decisions.length) lines.push(`Decisions: ${card.decisions.slice(0, 3).join(' | ')}`);
    if (card.files.length) lines.push(`Files: ${card.files.slice(0, 5).join(', ')}`);
    if (card.handover) lines.push(`Full log on disk (read only if needed): ${card.handover}`);
    blocks.push(lines.join('\n'));
  }
  const body = blocks.join('\n\n').slice(0, maxChars);
  return `<recalled_topics>\nRelevant earlier topics from this bot's history (use if helpful; do not mix unrelated projects):\n${body}\n</recalled_topics>`;
}

/** Strips transition lead-ins ("We're done with X, now let's Y" -> "Y") for clean topic titles. */
export function extractNewTopicTitle(prompt: string): string {
  let s = String(prompt || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:okay|ok|alright|great|cool|hey|so)[,\s]+/i, '');
  // Strip "we're done with X, now let's ..." / "finished with X, next ..."
  s = s.replace(
    /^(?:we(?:'re| are)\s+done\s+with|done\s+with|finished\s+with|wrap(?:ped)?\s+up)\b[^.!?\n]{0,80}?(?:[,;—–-]+\s*|\.\s+)(?:now\s+|next\s+|let(?:'s| us)\s+|can we\s+|please\s+)*/i,
    '',
  );
  // Strip "new topic:" / "switching gears to" / "moving on to" / "forget that, now"
  s = s.replace(
    /^(?:(?:new|separate|different|fresh)\s+(?:project|topic|task)|switching\s+gears\s+to|switch(?:ing)?\s+to\s+(?:a\s+new\s+)?|moving\s+on\s+to|onto\s+the\s+next\s+project|forget\s+(?:that|the\s+previous)|ignore\s+the\s+previous)[:,\s-]+/i,
    '',
  );
  s = s.replace(/^(?:now\s+|next\s+)?(?:let(?:'s| us)\s+|can\s+we\s+|please\s+)/i, '');
  s = s.replace(/[.!?\s]+$/, '').trim();
  if (!s) s = String(prompt || '').replace(/\s+/g, ' ').trim();
  const capped = s.length <= 64 ? s : `${s.slice(0, 63).trimEnd()}…`;
  return capped ? capped[0].toUpperCase() + capped.slice(1) : 'New topic';
}

/**
 * Detects whether a new user prompt starts a genuinely separate topic/project from the active span.
 * Conservative by design: never fires on short follow-ups or while active messages overlap.
 */
export function detectTopicShift(
  prompt: string,
  messages: readonly Message[],
  opts: TopicShiftOptions = {},
): TopicShiftResult {
  const text = String(prompt || '').trim();
  if (!text || text.length < 14 || SHORT_FOLLOWUP_PATTERN.test(text)) {
    return { shifted: false, reason: 'none', confidence: 0 };
  }

  const span = activeUncompactedSpan(messages);
  if (span.length < 2) {
    return { shifted: false, reason: 'none', confidence: 0 };
  }

  // 1. Explicit user transition cue ("we're done with X, now let's build Y" / "new project: ...")
  for (const re of EXPLICIT_SHIFT_PATTERNS) {
    if (re.test(text)) {
      return { shifted: true, reason: 'explicit-cue', confidence: 0.92, suggestedTopic: extractNewTopicTitle(text) };
    }
  }

  // 2. Idle gap + substantial prompt with ZERO keyword/file overlap with the active span
  const minSpan = opts.minSpanMessages ?? 4;
  const idleGapMs = opts.idleGapMs ?? 2 * 60 * 60 * 1000;
  if (span.length < minSpan) {
    return { shifted: false, reason: 'none', confidence: 0 };
  }

  const lastAt = Date.parse(span[span.length - 1]?.createdAt || '');
  const nowMs = (opts.now ? opts.now() : new Date()).getTime();
  if (!Number.isFinite(lastAt) || nowMs - lastAt < idleGapMs) {
    return { shifted: false, reason: 'none', confidence: 0 };
  }

  const promptKw = extractKeywords(text, 16);
  if (promptKw.length < 4) {
    return { shifted: false, reason: 'none', confidence: 0 };
  }

  const spanText = span.map((m) => String(m.content || '')).join('\n');
  const spanKw = new Set(extractKeywords(spanText, 40));
  const spanFiles = new Set(extractFilePaths(span).map(basenameLower));
  const promptFiles = extractFilePaths([{ id: '', role: 'user', content: text, createdAt: '', orchestration: null }]).map(basenameLower);

  const sharedKw = promptKw.filter((k) => spanKw.has(k));
  const sharedFiles = promptFiles.filter((f) => spanFiles.has(f));
  if (sharedKw.length === 0 && sharedFiles.length === 0) {
    return {
      shifted: true,
      reason: 'idle-mismatch',
      confidence: 0.78,
      suggestedTopic: extractNewTopicTitle(text),
    };
  }

  return { shifted: false, reason: 'none', confidence: 0 };
}
