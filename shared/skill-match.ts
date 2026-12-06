/**
 * Skill matching & replay prompt construction for taught and saved Nimbus skills.
 * Pure: shared between backend orchestrator and unit tests.
 */
import type { TeachParameter, TeachSkillMeta } from './teach-types.ts';

export interface MatchableSkill {
  name: string;
  description: string;
  body: string;
  meta?: TeachSkillMeta | null;
}

export interface SkillAutoMatch {
  skill: MatchableSkill;
  score: number;
  matchedKeywords: string[];
  inferredParams: Record<string, string>;
  missingParams: TeachParameter[];
}

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'do', 'does', 'for', 'from',
  'get', 'go', 'have', 'help', 'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'just', 'let',
  'me', 'my', 'need', 'now', 'of', 'on', 'or', 'our', 'please', 'run', 'set', 'show', 'some',
  'start', 'task', 'that', 'the', 'their', 'them', 'then', 'this', 'to', 'up', 'use', 'used',
  'using', 'want', 'was', 'we', 'what', 'when', 'where', 'which', 'who', 'will', 'with', 'would',
  'you', 'your', 'skill', 'workflow', 'replay', 'again', 'asks', 'user',
]);

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;
const DATE_RE = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2}(?:,\s*\d{4})?|today|tomorrow|yesterday|next\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|month))\b/gi;
const FILE_RE = /(?:~\/|\/[\w.-]+\/)[\w./-]+|\b[\w.-]+\.(?:pdf|csv|xlsx?|docx?|pptx?|txt|md|png|jpe?g|zip|json)\b/gi;

function tokenize(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .replace(/^nimbus-/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

function bigrams(tokens: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    out.push(`${tokens[i]} ${tokens[i + 1]}`);
  }
  return out;
}

export function extractPromptParams(
  prompt: string,
  params: readonly TeachParameter[] = [],
): { inferred: Record<string, string>; missing: TeachParameter[] } {
  const inferred: Record<string, string> = {};
  if (!params.length) return { inferred, missing: [] };

  const raw = String(prompt || '');
  const emails = raw.match(EMAIL_RE) || [];
  const urls = raw.match(URL_RE) || [];
  const dates = raw.match(DATE_RE) || [];
  const files = raw.match(FILE_RE) || [];
  const quoted = [...raw.matchAll(/"([^"]{1,160})"|'([^']{1,160})'/g)].map((m) => (m[1] || m[2] || '').trim()).filter(Boolean);

  let emailIdx = 0;
  let urlIdx = 0;
  let dateIdx = 0;
  let fileIdx = 0;
  let quoteIdx = 0;

  for (const param of params) {
    const pName = param.name.toLowerCase();
    const esc = pName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const explicit = new RegExp(`\\b${esc}\\s*(?:=|:)\\s*(?:"([^"]+)"|'([^']+)'|([^\\s,;]+))`, 'i').exec(raw);
    if (explicit) {
      inferred[param.name] = (explicit[1] || explicit[2] || explicit[3] || '').trim();
      continue;
    }

    if (/(email|recipient|to|contact)/.test(pName) && emails[emailIdx]) {
      inferred[param.name] = emails[emailIdx++];
      continue;
    }
    if (/(url|link|site|page)/.test(pName) && urls[urlIdx]) {
      inferred[param.name] = urls[urlIdx++];
      continue;
    }
    if (/(date|day|when|deadline|month)/.test(pName) && dates[dateIdx]) {
      inferred[param.name] = dates[dateIdx++];
      continue;
    }
    if (/(file|path|doc|sheet|pdf|csv|attachment)/.test(pName) && files[fileIdx]) {
      inferred[param.name] = files[fileIdx++];
      continue;
    }
    if (quoted[quoteIdx]) {
      inferred[param.name] = quoted[quoteIdx++];
      continue;
    }

    // Natural phrasing like "for Alice", "to Bob", "named Q4 Report"
    if (/(recipient|person|who|owner|client|customer|name)/.test(pName)) {
      const m = /\b(?:to|for|with|named)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/.exec(raw);
      if (m) inferred[param.name] = m[1].trim();
    }
  }

  const missing = params.filter((p) => p.required && !inferred[p.name]);
  return { inferred, missing };
}

export function matchSkillForPrompt(
  prompt: string,
  skills: readonly MatchableSkill[],
): SkillAutoMatch | null {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt || cleanPrompt.startsWith('/')) return null;

  const promptTokens = tokenize(cleanPrompt);
  if (promptTokens.length < 2) return null;
  const promptSet = new Set(promptTokens);
  const promptBigrams = new Set(bigrams(promptTokens));
  const promptLower = cleanPrompt.toLowerCase();

  let best: SkillAutoMatch | null = null;

  for (const skill of skills) {
    const bareSlug = skill.name.replace(/^nimbus-/, '');
    const titlePhrase = bareSlug.replace(/-/g, ' ');
    const useWhen = skill.meta?.useWhen || skill.description || '';
    const appNames = (skill.meta?.steps || []).map((s) => s.app || '').filter(Boolean).join(' ');

    const skillTokens = [...new Set([...tokenize(titlePhrase), ...tokenize(useWhen), ...tokenize(appNames)])];
    if (!skillTokens.length) continue;

    const matchedKeywords = skillTokens.filter((t) => promptSet.has(t));
    const exactTitleHit = titlePhrase.length >= 4 && promptLower.includes(titlePhrase);

    const skillBigrams = bigrams(tokenize(`${titlePhrase} ${useWhen}`));
    const bigramHits = skillBigrams.filter((b) => promptBigrams.has(b)).length;

    const coverage = matchedKeywords.length / Math.max(1, Math.min(skillTokens.length, 6));
    const precision = matchedKeywords.length / Math.max(1, promptTokens.length);
    const score = Math.min(
      1,
      (exactTitleHit ? 0.55 : 0) + coverage * 0.55 + precision * 0.25 + Math.min(0.25, bigramHits * 0.15),
    );

    const qualifies = exactTitleHit || (matchedKeywords.length >= 2 && score >= 0.42);
    if (!qualifies) continue;

    if (!best || score > best.score) {
      const { inferred, missing } = extractPromptParams(cleanPrompt, skill.meta?.parameters || []);
      best = {
        skill,
        score: Number(score.toFixed(3)),
        matchedKeywords,
        inferredParams: inferred,
        missingParams: missing,
      };
    }
  }

  return best;
}

export function buildSkillReplayPrompt({
  skillName,
  description,
  body,
  userPrompt,
  matchedBy,
  meta,
  inferredParams = {},
  missingParams = [],
}: {
  skillName: string;
  description: string;
  body: string;
  userPrompt: string;
  matchedBy: 'slash' | 'auto';
  meta?: TeachSkillMeta | null;
  inferredParams?: Record<string, string>;
  missingParams?: readonly TeachParameter[];
}): string {
  const inferredEntries = Object.entries(inferredParams);
  const fallbackCoordLines = (meta?.steps || [])
    .filter((s) => s.target?.fallbackCoords)
    .map(
      (s, i) =>
        `  - Step ${i + 1} (${s.target?.label || s.intent.slice(0, 48)}): last-resort points (${s.target!.fallbackCoords!.x}, ${s.target!.fallbackCoords!.y})`,
    );

  const sections: string[] = [
    matchedBy === 'slash'
      ? `Run the saved skill "${skillName}" for this user request:`
      : `The user's request matches your saved skill "${skillName}" (${description}). Replay it to fulfill this request:`,
    `User request: ${userPrompt}`,
  ];

  if (inferredEntries.length) {
    sections.push(
      `Inferred parameters:\n${inferredEntries.map(([k, v]) => `- {${k}} = ${JSON.stringify(v)}`).join('\n')}`,
    );
  }

  if (missingParams.length) {
    sections.push(
      `Missing required parameters (not found in the prompt):\n${missingParams
        .map((p) => `- {${p.name}}${p.description ? `: ${p.description}` : ''}${p.example ? ` (e.g. ${p.example})` : ''}`)
        .join('\n')}\nIf any of these cannot be inferred from conversation context, ask the user ONLY for the missing values before running steps that need them.`,
    );
  }

  sections.push(
    `<skill name="${skillName}">\n${body.trim()}\n</skill>`,
    [
      'Replay Execution Protocol (follow strictly):',
      '1. Target lookup order: try Accessibility first (`os_ax_find` / `os_ax_action` by role & label). If Accessibility cannot find the element, fall back to vision (`os_screenshot`). Use coordinates (`os_pointer`) ONLY as a last resort.',
      '2. Verify after EVERY step: inspect the expected state (`os_ax_find` with `inspectState: true` or `os_screenshot`) before advancing.',
      '3. On a state mismatch: retry the step ONCE. If it still does not match, STOP immediately and show the user a screenshot explaining what differed instead of guessing.',
      '4. Approvals & stop rules: follow every rule under "Ask first & stop rules". Anything that sends, deletes, pays, or publishes goes through Nimbus approval; stop at any login, password, or 2FA screen and ask the user to sign in.',
    ].join('\n'),
  );

  if (fallbackCoordLines.length) {
    sections.push(`Last-resort fallback coordinates (use ONLY if Accessibility and vision both fail):\n${fallbackCoordLines.join('\n')}`);
  }

  return sections.join('\n\n');
}
