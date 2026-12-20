import React, { useEffect, useState } from 'react';
import { RotateCw } from 'lucide-react';
import type { UpdateStatus } from '../types';
import { plainError, UpdateProgress } from './UpdateCard';

const UPDATING_NOTE = 'Nimbus is updating and opens again by itself in about a minute.';
const onWindows = (): boolean => (window.nimbus?.platform ?? (/Windows/i.test(navigator.userAgent) ? 'win32' : '')) === 'win32';

/**
 * A quiet update notice at the foot of the sidebar, like Claude's: once a newer Nimbus is downloaded
 * and checked, one line says so with a Relaunch link. Where Nimbus can't replace itself, the link
 * downloads the checked installer and opens it instead. While it downloads, the line says how far it is.
 */
export function UpdateNotice({ expanded, onNote }: { expanded: boolean; onNote: (text: string) => void }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const api = window.nimbus;
    if (!api?.onUpdateStatus) return;
    // Listening first: an answer to the question below is older than anything heard meanwhile
    let heard = false;
    const stop = api.onUpdateStatus((s) => {
      heard = true;
      setStatus(s);
    });
    void api.getUpdateStatus?.().then((s) => s && !heard && setStatus(s)).catch(() => {});
    return stop;
  }, []);

  if (!status || status.state === 'current' || status.state === 'error') return null;
  const ready = status.state === 'ready';

  const act = async () => {
    if (busy || !window.nimbus) return;
    setBusy(true);
    try {
      if (ready || (status.state === 'available' && status.file)) {
        // One press: download (the percent shows here), check, put in place, relaunch
        // Windows installs with no window of its own: say what happens while Nimbus closes
        if (ready && onWindows()) onNote(UPDATING_NOTE);
        const done = await window.nimbus.installUpdate();
        if (!done.ok) onNote(done.error);
        else if (!done.relaunching) onNote(`Nimbus ${done.version} is downloaded and checked. Follow the installer to finish.`);
      } else {
        void window.nimbus.openExternal(status.page);
      }
    } catch (err) {
      onNote(plainError(err));
    } finally {
      setBusy(false);
    }
  };

  const action = busy ? 'Updating…' : ready ? 'Relaunch to update' : 'Update available';
  const title = ready
    ? `The update is ready. Relaunch to update.${status.asksAgain ? ' macOS will ask again for Accessibility and Screen Recording, because this version is signed differently.' : ''}`
    : 'A new version of Nimbus is available.';

  if (status.state === 'downloading') {
    const percent = `${status.percent ?? 0}%`;
    const label = `Downloading update, ${percent}`;
    if (!expanded) return <span title={label} aria-label={label} className="mb-1 text-[10px] tabular-nums text-fg-muted">{percent}</span>;
    return (
      <div title={label} className="mb-1.5 px-2.5">
        <UpdateProgress percent={status.percent ?? 0} label="Downloading update" />
      </div>
    );
  }

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => void act()}
        disabled={busy}
        title={title}
        aria-label={title}
        className="nimbus-update-notice mb-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-tint text-accent-text transition-colors hover:bg-accent/20 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:cursor-default disabled:opacity-60"
      >
        <RotateCw aria-hidden className={`h-[18px] w-[18px] stroke-[1.75] ${busy ? 'animate-spin' : ''}`} />
      </button>
    );
  }

  return (
    <button
      type="button"
      role="status"
      onClick={() => void act()}
      disabled={busy}
      title={title}
      aria-label={ready ? 'Relaunch to update Nimbus' : 'Update Nimbus'}
      className="nimbus-update-notice mb-1 flex h-10 w-full items-center gap-[13px] rounded-[13px] bg-accent-tint px-2.5 text-[14px] font-medium text-accent-text transition-colors hover:bg-accent/20 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:cursor-default disabled:opacity-60"
    >
      <span className="flex w-[50px] shrink-0 justify-center"><RotateCw aria-hidden className={`h-[18px] w-[18px] stroke-[1.75] ${busy ? 'animate-spin' : ''}`} /></span>
      <span className="min-w-0 flex-1 truncate text-left">{action}</span>
    </button>
  );
}
