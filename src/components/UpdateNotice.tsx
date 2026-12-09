import React, { useEffect, useState } from 'react';
import type { UpdateStatus } from '../types';

/**
 * A quiet update notice at the foot of the sidebar, like Claude's: once a newer Nimbus is downloaded
 * and checked, one line says so with a Relaunch link. Where Nimbus can't replace itself, the link
 * downloads the checked installer and opens it instead. Nothing shows while it downloads.
 */
export function UpdateNotice({ expanded, onNote }: { expanded: boolean; onNote: (text: string) => void }) {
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
        if (!done.relaunching) onNote(`Nimbus ${done.version} is downloaded and checked. Follow the installer to finish.`);
      } else {
        void window.nimbus.openExternal(status.page);
      }
    } catch (err) {
      onNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const action = busy ? 'Updating…' : ready ? 'Relaunch' : 'Update';
  const title = ready
    ? `Nimbus ${status.latest} is ready. Relaunch to update.${status.asksAgain ? ' macOS will ask again for Accessibility and Screen Recording, because this version is signed differently.' : ''}`
    : `Nimbus ${status.latest} is available.`;

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => void act()}
        disabled={busy}
        title={title}
        aria-label={title}
        className="nimbus-update-notice mb-1 h-6 shrink-0 rounded-full bg-fg px-1.5 text-[10px] font-semibold text-canvas transition hover:opacity-90 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:cursor-default disabled:opacity-60"
      >
        {busy ? '…' : 'Update'}
      </button>
    );
  }

  return (
    <div role="status" className="nimbus-update-notice mb-1.5 flex items-center gap-2 rounded-xl border-[0.8px] border-hairline bg-surface py-2 pl-3 pr-2">
      <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-fg" title={title}>
        Update
      </span>
      <button
        type="button"
        onClick={() => void act()}
        disabled={busy}
        aria-label={ready ? `Relaunch to update to Nimbus ${status.latest}` : `Update to Nimbus ${status.latest}`}
        className="h-7 shrink-0 rounded-full bg-fg px-3 text-[12px] font-semibold text-canvas transition hover:opacity-90 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas cursor-pointer disabled:cursor-default disabled:opacity-60"
      >
        {action}
      </button>
    </div>
  );
}
