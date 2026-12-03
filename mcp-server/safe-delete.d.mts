/** Types for safe-delete.mjs (moves bot deletes to the Trash instead of removing files for good). */
export type DeletePlan =
  | { kind: 'none' }
  | { kind: 'trash'; paths: string[] }
  | { kind: 'refuse'; reason: string };
export function planShellDelete(command: string, opts?: { platform?: NodeJS.Platform; cwd?: string | null; home?: string }): DeletePlan;
export function moveToTrash(
  target: string,
  opts?: { platform?: NodeJS.Platform; home?: string; trashDir?: string; runner?: (...args: unknown[]) => unknown },
): { from: string; to: string };
export function runTrashPlan(
  plan: { paths: string[] },
  opts?: { platform?: NodeJS.Platform; home?: string; trashDir?: string; runner?: (...args: unknown[]) => unknown },
): { moved: { from: string; to: string }[]; failed: { path: string; error: string }[] };
export function trashCommand(paths: string[], opts?: { platform?: NodeJS.Platform | string; isDir?: (p: string) => boolean }): string;
