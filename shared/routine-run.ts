export type RoutineRunStatus =
  | 'running'
  | 'background'
  | 'needs_approval'
  | 'needs_input'
  | 'succeeded'
  | 'quiet'
  | 'failed'
  | 'stopped'
  | 'interrupted';

export const ROUTINE_STATUS_LABELS: Record<RoutineRunStatus, string> = {
  running: 'Running',
  background: 'Working in the background',
  needs_approval: 'Needs your OK',
  needs_input: 'Needs your answer',
  succeeded: 'Done',
  quiet: 'Nothing new',
  failed: 'Failed',
  stopped: 'Stopped',
  interrupted: 'Outcome unknown',
};

export function isOpenRoutineRun(status: RoutineRunStatus | string | null | undefined): boolean {
  return status === 'running' || status === 'background' || status === 'needs_approval' || status === 'needs_input';
}

export function routineNeedsAttention(status: RoutineRunStatus | string | null | undefined): boolean {
  return status === 'needs_approval' || status === 'needs_input' || status === 'failed' || status === 'interrupted';
}
