/**
 * Detects technical jargon in a drafted reply that the user did not use first,
 * so the backend can ask the model once to rewrite the reply in everyday words.
 */

const FENCED_CODE_RE = /```[\s\S]*?```/g;
const URL_RE = /(?:https?|nimbus):\/\/[^\s<>)\]"']+/gi;

/** Single-word / acronym jargon (matched case-insensitively on word boundaries). */
export const JARGON_WORDS = [
  'API',
  'APIs',
  'MCP',
  'token',
  'tokens',
  'repo',
  'repos',
  'repository',
  'JSON',
  'endpoint',
  'endpoints',
  'LLM',
  'LLMs',
  'CLI',
  'server',
  'servers',
  'schema',
  'payload',
  'config',
  'stdout',
  'stderr',
  'webhook',
  'OAuth',
  'regex',
  'daemon',
  'localhost',
  'IPC',
  'SDK',
  'runtime',
] as const;

const MODEL_NAME_RE =
  /\b(?:gemini-[\w.-]+|gpt-[\w.-]+|claude-[\w.-]+|grok-[\w.-]+|llama-[\w.-]+|o[13]-(?:mini|pro)|flash_lite|antigravity-pro)\b/gi;

const TOOL_NAME_RE =
  /\b(?:os_(?:fs|shell|list|screenshot|memory|speak|notify|clipboard|window|app)[a-z0-9_]*|nimbus-os-control)\b/gi;

const FILE_PATH_RE =
  /(?:[A-Za-z]:\\[^\s"'`,;]+|\/(?:Users|home|tmp|var|etc|opt|Library|Applications)\/[^\s"'`,;]+)/g;

const USER_WANTS_CODE_RE =
  /\b(?:code|script|snippet|function|json|command|terminal|shell|path|file path|folder path|directory)\b/i;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Returns the unique jargon terms/paths/model/tool names found in `reply`
 * that did not already appear in `userPrompt`.
 */
export function findDisallowedJargon(reply: string, userPrompt = ''): string[] {
  if (!reply.trim()) return [];
  const promptLower = userPrompt.toLowerCase();
  const userAskedForCode = USER_WANTS_CODE_RE.test(userPrompt);

  // Strip URLs so links never trigger false positives; strip code blocks if user asked for code.
  let scan = reply.replace(URL_RE, ' ');
  if (userAskedForCode) {
    scan = scan.replace(FENCED_CODE_RE, ' ');
  }

  const found = new Set<string>();

  for (const word of JARGON_WORDS) {
    const re = new RegExp(`\\b${escapeRegex(word)}\\b`, 'i');
    if (re.test(scan) && !re.test(promptLower)) {
      found.add(word);
    }
  }

  for (const re of [MODEL_NAME_RE, TOOL_NAME_RE]) {
    re.lastIndex = 0;
    for (const match of scan.matchAll(re)) {
      const term = match[0];
      if (!promptLower.includes(term.toLowerCase())) {
        found.add(term);
      }
    }
  }

  if (!userAskedForCode) {
    FILE_PATH_RE.lastIndex = 0;
    for (const match of scan.matchAll(FILE_PATH_RE)) {
      const p = match[0];
      if (!promptLower.includes(p.toLowerCase())) {
        found.add(p);
      }
    }
  }

  return Array.from(found);
}

/** Builds a one-shot internal rewrite prompt to replace detected jargon with everyday words. */
export function buildJargonRewritePrompt(reply: string, jargonTerms: readonly string[]): string {
  const list = jargonTerms.slice(0, 8).join(', ');
  return [
    'Rewrite the reply below in plain, everyday words for someone who is not technical.',
    `Remove or replace these technical terms: ${list}.`,
    'Keep the exact same meaning, facts, warnings, and any links.',
    'Write 1 to 3 short sentences. No markdown symbols, no asterisks, no dashes, no tool names, no file paths.',
    'Return only the rewritten reply.',
    '',
    'Reply to rewrite:',
    reply,
  ].join('\n');
}
