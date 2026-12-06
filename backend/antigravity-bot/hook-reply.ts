/**
 * What the approval hook prints, for the Antigravity app and for its headless engine (`agy`), which
 * read the same reply differently. Kept apart from the rule engine: the hook runs before every tool
 * call in every conversation and loads the rules only for the bot's own. Pure: see tests/acp-engine.test.ts.
 */

/** The parts of a hook payload and a verdict this needs. */
export interface ReplyPayload {
  artifactDirectoryPath?: string;
  transcriptPath?: string;
}
export interface ReplyVerdict {
  decision: 'allow' | 'ask' | 'deny';
  code: string;
  reason: string;
  agentReason: string;
}

/** True when the hook runs for Antigravity's headless engine (`agy`: Nimbus's engine, or the user's own CLI). */
export function fromHeadlessEngine(payload: ReplyPayload | string): boolean {
  const where = typeof payload === 'string' ? payload : `${payload.artifactDirectoryPath || ''} ${payload.transcriptPath || ''}`;
  return /[\\/]antigravity-cli[\\/]/.test(where);
}

/** Allowed because the user said so (a rule, a standing order, their own edit, Autonomous mode), not just "nothing to stop". */
const SAID_YES = new Set(['rule:allow', 'standing', 'edited', 'autonomous']);

/**
 * What the hook prints. The app reads {} as "no opinion". The headless engine reads {} as "deny" and
 * empty output as "no opinion" (its own auto review then decides, as the app's settings do), so it
 * gets nothing, or an explicit allow when the user already said yes. Asking is force_ask for both:
 * plain "ask" can be waved through by the engine's auto review.
 */
export function hookReplyText(payload: ReplyPayload | string, verdict: ReplyVerdict | null, note = ''): string {
  const engine = fromHeadlessEngine(payload);
  if (!verdict || verdict.decision === 'allow') {
    if (!engine) return '{}';
    return verdict && SAID_YES.has(verdict.code) ? JSON.stringify({ decision: 'allow', reason: verdict.reason }) : '';
  }
  if (verdict.decision === 'deny') return JSON.stringify({ decision: 'deny', reason: verdict.agentReason + note });
  return JSON.stringify({ decision: 'force_ask', reason: verdict.reason });
}
