import React, { useEffect, useState } from 'react';
import { ArrowDownToLine } from 'lucide-react';
import type { UpdateStatus } from '../types';

/**
 * The Update badge in the top bar, like Claude's: it appears once a newer Nimbus is downloaded and
 * checked, and one click restarts into it. Where Nimbus can't replace itself, it downloads the
 * verified installer and opens it instead.
 */
export function UpdateBadge({ onNote }: { onNote: (text: string) => void }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const api = window.nimbus;
    if (!api?.onUpdateStatus) return;
    void api.getUpdateStatus?.().then((s) => s && setStatus(s)).catch(() => {});
    return api.onUpdateStatus((s) => setStatus(s));
  }, []);

  if (!status || (status.state !== 'ready' && status.state !== 'available')) return null;
  const ready = status.state === 'ready';

  const act = async () => {
    if (busy || !window.nimbus) return;
    setBusy(true);
    try {
      if (ready) {
        const res = await window.nimbus.restartToUpdate?.();
        if (res && !res.ok) onNote(res.error);
      } else if (status.state === 'available' && status.file) {
        const done = await window.nimbus.installUpdate();
        onNote(`Nimbus ${done.version} is downloaded and checked. Follow the installer to finish.`);
      } else {
        void window.nimbus.openExternal(status.page);
      }
    } catch (err) {
      onNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const label = busy ? (ready ? 'Restarting…' : 'Downloading…') : ready ? 'Restart to update' : 'Update';
  return (
    <button
      type="button"
      onClick={() => void act()}
      disabled={busy}
      title={ready ? `Nimbus ${status.latest} is ready. Restart to update.` : `Nimbus ${status.latest} is available.`}
      aria-label={ready ? `Restart to update to Nimbus ${status.latest}` : `Update to Nimbus ${status.latest}`}
      className="nimbus-update-badge h-9 min-w-9 inline-flex items-center justify-center gap-1.5 rounded-full border border-transparent bg-accent-tint px-[var(--d-pad-x)] text-[var(--d-ui-text)] font-medium text-accent-text nimbus-density-transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas active:scale-[0.97] disabled:opacity-70 cursor-pointer disabled:cursor-default"
    >
      <span className="relative flex h-[var(--d-icon)] w-[var(--d-icon)] items-center justify-center">
        <ArrowDownToLine className="h-full w-full stroke-[1.75]" aria-hidden />
        <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-accent ring-2 ring-[var(--accent-tint)]" aria-hidden />
      </span>
      <span className="nimbus-comfortable-only">{label}</span>
    </button>
  );
}
