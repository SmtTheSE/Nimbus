import React, { useEffect, useState } from 'react';
import { RotateCw } from 'lucide-react';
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

  const action = busy ? (ready ? 'Relaunching…' : 'Downloading…') : ready ? 'Relaunch' : 'Download';
  const title = ready ? `Nimbus ${status.latest} is ready. Relaunch to update.` : `Nimbus ${status.latest} is available.`;

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => void act()}
        disabled={busy}
        title={title}
        aria-label={title}
        className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:cursor-default"
      >
        <RotateCw aria-hidden className={`h-4 w-4 stroke-[1.75] ${busy ? 'animate-spin' : ''}`} />
        <span aria-hidden className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent" />
      </button>
    );
  }

  return (
    <div className="nimbus-update-notice mb-1 flex items-center gap-2 rounded-lg px-2 py-1.5" role="status">
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
      <span className="min-w-0 flex-1 truncate text-[12px] text-fg-muted" title={title}>
        {ready ? 'Update ready' : 'Update available'}
      </span>
      <button
        type="button"
        onClick={() => void act()}
        disabled={busy}
        aria-label={ready ? `Relaunch to update to Nimbus ${status.latest}` : `Download Nimbus ${status.latest}`}
        className="shrink-0 rounded-md px-1.5 py-0.5 text-[12px] font-medium text-fg underline decoration-hairline underline-offset-2 transition hover:decoration-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:cursor-default disabled:text-fg-muted"
      >
        {action}
      </button>
    </div>
  );
}
