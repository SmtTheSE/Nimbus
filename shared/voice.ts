/** Short human acks. One of these shows the moment a job is picked up. */
export const HUMAN_ACKS = ['On it', 'Got it', 'Yes, on it', "I'm in"] as const;

export type HumanAck = (typeof HUMAN_ACKS)[number];

/** Stable for a run: pass the start time so the same job keeps one ack. */
export function pickHumanAck(seed: number): HumanAck {
  const n = Number.isFinite(seed) ? Math.abs(Math.trunc(seed)) : 0;
  return HUMAN_ACKS[n % HUMAN_ACKS.length];
}

/** "v1.2.0" from a GitHub release tag. Anything else (drafts, "latest", nightly) is not a label. */
export function releaseTagLabel(tag: unknown): string | null {
  if (typeof tag !== 'string') return null;
  const t = tag.trim();
  return /^v\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(t) ? t : null;
}
