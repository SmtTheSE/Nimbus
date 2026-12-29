import fs from 'node:fs';

/**
 * Pure zero-dependency startup guard for Windows updates.
 * If Nimbus is launched while NSIS is mid-copy (.updating sentinel present in the install folder),
 * wait until the installer finishes and removes .updating so Node never crashes on half-extracted
 * node_modules. A stale lock (> staleMs old, e.g. interrupted install) is ignored and removed.
 */
export async function waitForWindowsUpdateLock(
  lockFile: string,
  { maxWaitMs = 60_000, staleMs = 120_000, pollMs = 250 }: { maxWaitMs?: number; staleMs?: number; pollMs?: number } = {},
): Promise<{ waited: boolean; elapsedMs: number; staleCleared: boolean }> {
  const start = Date.now();
  const deadline = start + maxWaitMs;
  let waited = false;
  while (Date.now() < deadline) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(lockFile);
    } catch {
      return { waited, elapsedMs: Date.now() - start, staleCleared: false };
    }
    if (Date.now() - stat.mtimeMs > staleMs) {
      try { fs.rmSync(lockFile, { force: true }); } catch { /* ignore */ }
      return { waited, elapsedMs: Date.now() - start, staleCleared: true };
    }
    waited = true;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return { waited, elapsedMs: Date.now() - start, staleCleared: false };
}
