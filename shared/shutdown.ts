/**
 * Quitting without losing work. Electron does not wait for an async `before-quit` handler, so saves
 * started there were cut off when the app exited. Nimbus holds the quit, runs every step (each one
 * on its own, so one that fails or hangs can't stop the rest), and exits when they are done or the
 * time is up. Pure: see tests/durable.test.ts.
 */
export interface ShutdownStep {
  name: string;
  run: () => unknown;
}

/** Runs the steps in order, each with its share of `timeoutMs`; reports the ones that failed or ran out of time. */
export async function runShutdown(steps: readonly ShutdownStep[], timeoutMs = 8000, now: () => number = Date.now): Promise<{ failed: string[] }> {
  const failed: string[] = [];
  const end = now() + timeoutMs;
  for (const step of steps) {
    const left = end - now();
    if (left <= 0) {
      failed.push(`${step.name} (no time left)`);
      continue;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.resolve().then(step.run),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timed out')), left);
        }),
      ]);
    } catch (err) {
      failed.push(`${step.name} (${(err as Error)?.message || 'failed'})`);
    } finally {
      clearTimeout(timer);
    }
  }
  return { failed };
}
