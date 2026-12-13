import React, { useEffect, useState } from 'react';
import type { UpdateStatus } from '../types';

const UPDATING_NOTE = 'Nimbus is updating and opens again by itself in about a minute.';
const onWindows = (): boolean => (window.nimbus?.platform ?? (/Windows/i.test(navigator.userAgent) ? 'win32' : '')) === 'win32';

const TITLE = 'text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint';
const ROW = 'flex items-center justify-between gap-3 py-2 text-xs';
const LINK = 'shrink-0 text-[11.5px] font-medium text-fg-muted transition hover:text-fg disabled:opacity-40 cursor-pointer';
const PRIMARY = 'shrink-0 rounded-full bg-fg px-3 py-1 text-[11.5px] font-medium text-canvas transition hover:opacity-90 disabled:opacity-40 cursor-pointer';

/** An IPC failure from an older main process, without Electron's "Error invoking remote method" wrapper. */
export function plainError(err: unknown): string {
  return String((err as Error)?.message ?? err).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
}

/** A slim percent bar for a download. */
export function UpdateProgress({ percent, label }: { percent: number; label: string }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div className="space-y-1.5 py-2">
      <div className="flex items-center justify-between text-xs text-fg-muted">
        <span className="truncate">{label}</span>
        <span className="tabular-nums">{p}%</span>
      </div>
      <div className="h-[3px] overflow-hidden rounded-full bg-hairline" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} aria-label={label}>
        <div className="h-full rounded-full bg-fg transition-[width] duration-300 ease-out" style={{ width: `${p}%` }} />
      </div>
    </div>
  );
}

/** Updates, in flat rows: what is installed, what is newer, how far the download is, and one button. */
export function UpdateCard() {
  const api = window.nimbus;
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState<'check' | 'install' | null>(null);
  const [note, setNote] = useState('');

  const check = async () => {
    setBusy('check');
    setNote('');
    try {
      setStatus(await api!.checkForUpdate());
    } catch (err) {
      setNote(plainError(err));
    } finally {
      setBusy(null);
    }
  };
  useEffect(() => {
    if (!api?.checkForUpdate) return;
    // Live: the percent moves while the update comes down in the background
    const stop = api.onUpdateStatus?.((s) => setStatus(s));
    void check();
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!api?.checkForUpdate) return null; // older main process

  const install = async () => {
    setBusy('install');
    setNote('');
    try {
      // Windows installs with no window of its own: say what happens while Nimbus closes
      if (status?.state === 'ready' && onWindows()) setNote(UPDATING_NOTE);
      const done = await api.installUpdate();
      if (!done.ok) setNote(done.error);
      else if (!done.relaunching) setNote(`Nimbus ${done.version} was downloaded, checked and opened. Follow the installer to finish.`);
    } catch (err) {
      setNote(plainError(err));
    } finally {
      setBusy(null);
    }
  };

  const error = status?.state === 'error' ? status.error : status?.state === 'available' ? status.error : undefined;

  return (
    <div className="rounded-2xl border border-hairline bg-surface px-3.5 py-2.5">
      <div className={`${TITLE} pb-1`}>Updates</div>
      <div aria-live="polite">
        {!status && <div className={`${ROW} text-fg-muted`}>Checking for updates…</div>}

        {status?.state === 'current' && (
          <div className={ROW}>
            <span className="text-fg">Nimbus is up to date</span>
            <button type="button" className={LINK} disabled={busy !== null} onClick={check}>
              {busy === 'check' ? 'Checking…' : 'Check again'}
            </button>
          </div>
        )}

        {status?.state === 'available' && (
          <div className={ROW}>
            <span className="min-w-0 truncate text-fg">
              A new version of Nimbus is available
            </span>
            {status.file ? (
              <button type="button" className={PRIMARY} disabled={busy !== null} onClick={install}>
                {busy === 'install' ? 'Updating…' : 'Update'}
              </button>
            ) : (
              <a className={LINK} href={status.page} target="_blank" rel="noreferrer">
                Release page
              </a>
            )}
          </div>
        )}

        {status?.state === 'downloading' && <UpdateProgress percent={status.percent ?? 0} label="Downloading update" />}

        {status?.state === 'ready' && (
          <div className={ROW}>
            <span className="min-w-0 text-fg">The update is ready</span>
            <button type="button" className={PRIMARY} disabled={busy !== null} onClick={install}>
              {busy === 'install' ? 'Relaunching…' : 'Relaunch'}
            </button>
          </div>
        )}
        {status?.state === 'ready' && status.asksAgain && (
          <div className="pb-2 text-[11px] leading-snug text-fg-muted">macOS will ask again for Accessibility and Screen Recording, because this version is signed differently.</div>
        )}

        {status?.state === 'error' && (
          <div className={ROW}>
            <span className="text-fg">Could not check for updates</span>
            <button type="button" className={LINK} disabled={busy !== null} onClick={check}>
              {busy === 'check' ? 'Checking…' : 'Try again'}
            </button>
          </div>
        )}
      </div>
      {(note || error) && <div className="pb-1.5 text-[11px] leading-snug text-fg-muted">{note || error}</div>}
    </div>
  );
}
