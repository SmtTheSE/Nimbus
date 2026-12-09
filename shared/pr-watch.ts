export interface PrWatch {
  id: string;
  threadId: string;
  url: string;
  expiresAt: number;
  nextAt: number;
  errors: number;
  /** Missing on older watches; those still track CI only. */
  mode?: 'readiness';
  failedHead?: string;
  lastCheck?: { at: number; head: string; status: CheckStatus; failingChecks: FailureDetails; readiness?: Readiness };
}

export interface PrWatchReceipt {
  watchId: string;
  url: string;
  finished: boolean;
}

export type CheckStatus = 'pending' | 'failed' | 'green';
export type FailureDetails = { count: number; names: string[] };
export type Readiness = 'ready' | 'draft' | 'draft_unknown' | 'ci' | 'no_successful_check' | 'approval' | 'changes_requested' | 'conflict' | 'merge_state';
export const READINESS_STATUS: Record<Readiness, string> = {
  ready: 'GitHub reports ready to merge',
  draft: 'still a draft',
  draft_unknown: 'waiting for GitHub to confirm whether it is a draft',
  ci: 'waiting for CI to finish successfully',
  no_successful_check: 'no successful CI check reported',
  approval: 'waiting for GitHub to report approval',
  changes_requested: 'review changes requested',
  conflict: 'has merge conflicts',
  merge_state: 'waiting for GitHub to report a clean merge state',
};

export function watchStatus(watch: PrWatch, now = Date.now()): string {
  if (watch.expiresAt <= now) return 'watch expired; awaiting cleanup';
  if (watch.errors) return 'GitHub unavailable; retrying';
  if (!watch.lastCheck) return 'waiting for first check';
  if (watch.mode === 'readiness' && watch.lastCheck.readiness) return READINESS_STATUS[watch.lastCheck.readiness];
  const check = watch.lastCheck;
  const head = check.head.slice(0, 12);
  return check.status === 'failed'
    ? `CI failing at ${head}`
    : check.status === 'green' ? `checks green at ${head}` : `waiting for checks at ${head}`;
}
