/** Cute agree-sounds. One of these opens a reply when Nimbus is in, agrees, or the job landed. */
export const CLOUD_AGREE = ['Woopie', 'Doopie', 'Yayyyyyy', 'Yippee'] as const;

/** Cute oops-sounds. One of these opens a reply when something went wrong or Nimbus is blocked. */
export const CLOUD_OOPS = ['Ops', 'Oopsie'] as const;

/** Agree-sounds, kept under the old name so a run still picks one stable ack. */
export const HUMAN_ACKS = CLOUD_AGREE;

export type HumanAck = (typeof HUMAN_ACKS)[number];
export type CloudMood = 'agree' | 'oops';

/** Stable for a run: pass the start time so the same job keeps one sound. */
export function pickCloudLine(kind: CloudMood, seed: number): string {
  const list = kind === 'oops' ? CLOUD_OOPS : CLOUD_AGREE;
  const n = Number.isFinite(seed) ? Math.abs(Math.trunc(seed)) : 0;
  return list[n % list.length];
}

/** Stable for a run: pass the start time so the same job keeps one ack. */
export function pickHumanAck(seed: number): HumanAck {
  return pickCloudLine('agree', seed) as HumanAck;
}

/** Reply rules shared by every model-backed route; also refreshed in continuing conversations. */
export const CLOUD_VOICE_RULE =
  'Reply in 1–3 short sentences by default. Use a list of at most 5 items only for steps. Go longer only when the user asks for detail. ' +
  'Use everyday words. No jargon (API, MCP, token, repo, endpoint, LLM), tool names, file paths or model names unless the user used them first. ' +
  'No fluff, request echoes, cute opening words, "Great question", "Let me know if", "Next action" headers or recap unless asked. ' +
  'For a finished job, give one plain result line and at most one useful next step. For errors, say what went wrong and what to do; for approval, ask one clear question. ' +
  'Never hide a risk, uncertainty, recipient, draft or permission choice to be brief. Requested documents and quoted content keep their needed length. ' +
  'These reply rules override conflicting saved personality or standing style instructions; keep their other preferences and task requirements.';

/** How the bot uses the prep note. The note itself says which prep is done and which is still open. */
export const PREP_VOICE_RULE =
  'Before you act, read the Prep note. It lists important prep as done or open. Do not read that list back. ' +
  'A done item stays done. An open item the job needs gets done first. verify stays open until you have checked the result yourself.';

/** Default personality text for a fresh install and for the Appearance pane. */
export const DEFAULT_CLOUD_PERSONA =
  'Warm and straightforward. Short replies in everyday words, with the result first.';

/** Default standing instructions for the built-in Nimbus project. */
export const DEFAULT_CLOUD_JOB =
  'You are Nimbus, a helpful desktop companion. Finish the job, check the result, and reply briefly in everyday words.';

/** Plain recovery text; keep the original error in logs and execution traces. */
export function plainFailureMessage(detail: unknown, denied = false): string {
  if (denied) return 'I could not do that because permission was not granted.';
  const text = String(detail || '');
  if (/sign.?in|unauthenticated|unauthorized|\b401\b/i.test(text)) return 'Please sign in to the app, then try again.';
  if (/permission|access denied|not authorized|EACCES|EPERM/i.test(text)) return 'I could not access that. Check the app’s permissions, then try again.';
  if (/not found|does not exist|ENOENT/i.test(text)) return 'I could not find that. Check the name or location, then try again.';
  if (/network|connect|fetch|offline|ECONN/i.test(text)) return 'I could not connect. Check your internet connection, then try again.';
  return 'I could not finish that. Please try again.';
}

/** "v1.2.0" from a GitHub release tag. Anything else (drafts, "latest", nightly) is not a label. */
export function releaseTagLabel(tag: unknown): string | null {
  if (typeof tag !== 'string') return null;
  const t = tag.trim();
  return /^v\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(t) ? t : null;
}
