import type { GitHubTriggerScope } from '../shared/schedule.ts';

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function lower(value: unknown): string {
  return typeof value === 'string' ? value.toLowerCase() : '';
}

/** Match signed event data using GitHub's repository and pull-request fields. */
export function matchesGitHubTrigger(scope: GitHubTriggerScope, payload: unknown): boolean {
  const body = record(payload);
  if (!body || lower(record(body.repository)?.full_name) !== scope.repository) return false;
  const action = lower(body.action);
  if (scope.actions?.length && !scope.actions.includes(action)) return false;
  if (scope.reviewer && (action !== 'review_requested' || lower(record(body.requested_reviewer)?.login) !== scope.reviewer)) return false;
  if (scope.pullRequest === undefined) return true;
  if (record(body.pull_request)?.number === scope.pullRequest) return true;
  const assigned = record(body.check_suite)?.pull_requests ?? record(body.check_run)?.pull_requests ?? record(body.workflow_run)?.pull_requests;
  return Array.isArray(assigned) && assigned.some((entry) => record(entry)?.number === scope.pullRequest);
}
