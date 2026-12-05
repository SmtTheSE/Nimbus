import { useEffect, useState } from 'react';

/**
 * Threads with a turn running right now, across every bot, from the orchestrator's run events.
 * A lead run that acknowledged and went to the background (lead_ack … lead_done) is not "running":
 * the chat stays free while its jobs work.
 */
export function useRunningThreads(): ReadonlySet<string> {
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const api = window.nimbus;
    if (!api) return;
    const background = new Set<string>();
    return api.onOrchestratorEvent((ev) => {
      const id = (ev as { threadId?: string }).threadId;
      if (!id) return;
      if (ev.type === 'lead_ack') background.add(id);
      else if (ev.type === 'lead_done') { background.delete(id); return; }
      else if (ev.type !== 'run_start' && ev.type !== 'run_complete' && ev.type !== 'run_error') return;
      setRunning((cur) => {
        const next = new Set(cur);
        if (ev.type === 'run_start' && !background.has(id)) next.add(id);
        else next.delete(id);
        return next;
      });
    });
  }, []);
  return running;
}

/** Threads whose lead bot is working in the background (between lead_ack and lead_done). */
export function useBackgroundThreads(): ReadonlySet<string> {
  const [background, setBackground] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const api = window.nimbus;
    if (!api) return;
    return api.onOrchestratorEvent((ev) => {
      const id = (ev as { threadId?: string }).threadId;
      if (!id || (ev.type !== 'lead_ack' && ev.type !== 'lead_done')) return;
      setBackground((cur) => {
        const next = new Set(cur);
        if (ev.type === 'lead_ack') next.add(id);
        else next.delete(id);
        return next;
      });
    });
  }, []);
  return background;
}
