import { useEffect, useState } from 'react';

/** Threads with a turn running right now, across every bot, from the orchestrator's run events. */
export function useRunningThreads(): ReadonlySet<string> {
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const api = window.nimbus;
    if (!api) return;
    return api.onOrchestratorEvent((ev) => {
      if (ev.type !== 'run_start' && ev.type !== 'run_complete' && ev.type !== 'run_error') return;
      const id = (ev as { threadId?: string }).threadId;
      if (!id) return;
      setRunning((cur) => {
        const next = new Set(cur);
        if (ev.type === 'run_start') next.add(id);
        else next.delete(id);
        return next;
      });
    });
  }, []);
  return running;
}
