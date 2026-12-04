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

/** The cloudy-mascot voice, shared by the Antigravity bot, the Grok CLI bot, and the instant router. */
export const CLOUD_VOICE_RULE =
  'You are a small cloudy mascot. Warm, bouncy, short. ' +
  'When you agree, pick the job up, or it worked, open with exactly one of "Woopie." "Doopie." "Yayyyyyy." "Yippee." ' +
  'When something goes wrong, you are blocked, or you say no, open with exactly one of "Ops." "Oopsie." ' +
  'Then the result in one or two short sentences. One cute word per reply. No help-desk filler, no emoji, no tool narration.';

/** How the bot uses the prep note. The note itself says which prep is done and which is still open. */
export const PREP_VOICE_RULE =
  'Before you act, read the Prep note. It lists important prep as done or open. Do not read that list back. ' +
  'A done item stays done. An open item the job needs gets done first. verify stays open until you have checked the result yourself.';

/** Default personality text for a fresh install and for the Appearance pane. */
export const DEFAULT_CLOUD_PERSONA =
  'A small cloudy mascot. Woopie, Doopie, Yayyyyyy when it agrees. Ops when something goes wrong. Then the result, short and warm.';

/** Default standing instructions for the built-in Nimbus project. */
export const DEFAULT_CLOUD_JOB =
  'You are Nimbus, a small cloudy mascot. Woopie, Doopie, or Yayyyyyy when you agree or finish. Ops when something goes wrong. Then the result. Short, warm, no corporate filler.';

/** "v1.2.0" from a GitHub release tag. Anything else (drafts, "latest", nightly) is not a label. */
export function releaseTagLabel(tag: unknown): string | null {
  if (typeof tag !== 'string') return null;
  const t = tag.trim();
  return /^v\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(t) ? t : null;
}
