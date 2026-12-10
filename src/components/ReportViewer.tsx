import { copyText } from '../lib/copyText';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChartColumn, Check, Copy, ExternalLink, FileDown, Globe, Link2, Lock, X } from 'lucide-react';
import { Segmented } from './settings/ui';

import type { ReportView } from '../../shared/report-view.ts';

/**
 * A report a bot drew, full window inside Studio: the page in a sandboxed frame, its title on top,
 * and a Share menu to open it in the browser or save it as a PDF or a web page to send.
 */
/** On Windows and Linux the window's own minimize/maximize/close buttons sit in the top-right corner: keep clear of them. */
const WINDOW_BUTTONS_GAP = { paddingTop: 'calc(env(titlebar-area-height, 36px) + 8px)' };

export function ReportViewer({ id, closing = false, onClose, onToast }: { id: string; closing?: boolean; onClose: () => void; onToast: (msg: string) => void }) {
  const [report, setReport] = useState<ReportView | null | undefined>(undefined);
  const isMac = (window.nimbus?.platform || '') === 'darwin';
  const [shareOpen, setShareOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [revision, setRevision] = useState<number | undefined>();
  const [manage, setManage] = useState(false);
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestVersion.current;
    try {
      const next = await window.nimbus?.getReport?.(id, revision);
      if (request === requestVersion.current) setReport(next ?? null);
    } catch {
      if (request === requestVersion.current) setReport(null);
    }
  }, [id, revision]);
  const shareRef = useRef<HTMLDivElement>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  useEffect(() => {
    void load();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = window.nimbus?.onStateUpdate(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 280);
    });
    return () => {
      requestVersion.current++;
      clearTimeout(timer);
      off?.();
    };
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (shareOpen) setShareOpen(false);
      else if (manage) setManage(false);
      else onClose();
    };
    const onDown = (e: MouseEvent) => {
      if (shareOpen && shareRef.current && !shareRef.current.contains(e.target as Node)) setShareOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [shareOpen, manage, onClose]);

  const setAccess = async (anyone: boolean) => {
    if (!report || anyone === !!report.sharedUrl) return;
    setBusy('link');
    try {
      if (anyone) {
        const res = await window.nimbus?.shareReport?.(id);
        if (res?.ok) {
          await load();
          await copy(res.url);
        } else onToast((res && 'error' in res && res.error) || 'Could not make a link.');
      } else {
        const res = await window.nimbus?.unshareReport?.(id);
        if (res?.ok) {
          await load();
          onToast('Link turned off. Anyone who opens it now sees that it is gone.');
        } else onToast(res?.error || 'Could not turn the link off.');
      }
    } finally {
      setBusy(null);
    }
  };

  const copy = async (url: string) => {
    if (await copyText(url)) {
      setCopied(true);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
      onToast('Link copied. Anyone with it can view this report.');
    } else {
      onToast(url);
    }
  };

  const save = async (format: 'pdf' | 'html') => {
    setBusy(format);
    try {
      const res = await window.nimbus?.saveReport?.(id, format);
      if (res?.ok && res.path) {
        setShareOpen(false);
        onToast(`Saved ${format === 'pdf' ? 'the PDF' : 'the page'}. You can send it to anyone.`);
        window.nimbus?.showReportFile?.(res.path);
      } else if (res && !res.canceled) onToast(res.error || 'Could not save the report.');
    } finally {
      setBusy(null);
    }
  };

  const openInBrowser = async () => {
    const res = await window.nimbus?.openReportInBrowser?.(id);
    if (res && !res.ok) onToast(res.error || 'Could not open the report.');
    setShareOpen(false);
  };

  const bindRoutine = async (idToBind: string | null) => {
    setBusy('routine');
    try {
      await window.nimbus?.linkReportRoutine(id, idToBind);
      await load();
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Could not change the report routine.');
    } finally {
      setBusy(null);
    }
  };

  const refresh = async () => {
    if (!report?.routineId || !window.nimbus) return;
    setBusy('refresh');
    try {
      const result = await window.nimbus.runRoutine(report.routineId);
      await load();
      onToast(result?.trace?.reportError || (result?.ok
        ? result.pending ? 'The routine is working. Follow progress in Work.' : 'Run complete. See Work for the result.'
        : result?.error || 'Could not run the linked routine.'));
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Could not run the linked routine.');
    } finally {
      setBusy(null);
    }
  };

  const publish = async () => {
    setBusy('publish');
    try {
      const res = await window.nimbus?.publishReportRevision(id);
      if (res?.ok) { await load(); onToast('Shared link updated.'); }
      else onToast(res?.error || 'Could not update the shared link.');
    } catch {
      onToast('Could not update the shared link.');
    } finally {
      setBusy(null);
    }
  };

  const action =
    'flex flex-1 items-center justify-center gap-1.5 rounded-full border-[0.8px] border-hairline bg-surface px-3 py-2 text-[12.5px] font-medium text-fg transition hover:bg-subtle active:scale-[0.98] disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

  return (
    // app-no-drag: the window's title bar is a drag area, and it would swallow clicks on Share and Close
    <div data-state={closing ? 'closing' : 'open'} className="nimbus-overlay app-no-drag fixed inset-0 z-[80] flex flex-col bg-[#fbfaf7]" role="dialog" aria-modal="true" aria-label={report?.title || 'Report'}>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 p-3" style={isMac ? undefined : WINDOW_BUTTONS_GAP}>
        <div className="w-24" />
        <div className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-full border-[0.8px] border-hairline bg-white/95 px-4 py-2 text-[13px] font-medium text-[#1f2937] shadow-sm backdrop-blur">
          <ChartColumn size={15} className="shrink-0 text-[#2563eb]" aria-hidden />
          <span className="truncate">{report?.title || 'Report'}</span>
          {report && <span className="hidden shrink-0 text-[11px] text-[#5e5e5e] sm:inline">· Updated {new Date(report.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>}
        </div>
        <div className="pointer-events-auto flex items-center gap-2" ref={shareRef}>
          {report && <div className="relative">
            <button type="button" aria-expanded={manage} className={action} onClick={() => { setShareOpen(false); setManage(!manage); }}>Revisions</button>
            {manage && <div className="absolute right-0 top-full mt-2 w-72 space-y-3 rounded-2xl border border-hairline bg-surface p-4 text-fg shadow-xl">
              <label className="block space-y-1 text-xs">
                <span>View revision</span>
                <select className="w-full rounded-lg border border-hairline bg-input p-2 text-sm" value={revision ?? ''}
                  onChange={(event) => setRevision(event.target.value ? Number(event.target.value) : undefined)}>
                  <option value="">Latest (v{report.latestRevision})</option>
                  {report.revisions.filter((item) => item.revision !== report.latestRevision).map((item) =>
                    <option key={item.revision} value={item.revision}>v{item.revision} · {new Date(item.updatedAt).toLocaleString()}</option>)}
                </select>
              </label>
              <label className="block space-y-1 text-xs">
                <span>Refresh with a routine</span>
                <select disabled={busy !== null || !report.routineOptions.length} className="w-full rounded-lg border border-hairline bg-input p-2 text-sm" value={report.routineId ?? ''}
                  onChange={(event) => void bindRoutine(event.target.value || null)}>
                  <option value="">No linked routine</option>
                  {report.routineOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              {report.routineId && <button type="button" disabled={busy !== null} className={`${action} w-full`} onClick={() => void refresh()}>
                {busy === 'refresh' ? 'Running…' : 'Run linked routine'}
              </button>}
              {!report.routineOptions.length && <p className="text-xs text-fg-muted">Create a routine for this bot to refresh the report.</p>}
            </div>}
          </div>}
          <div className="relative">
            <button
              type="button"
              disabled={!report || report.revision !== report.latestRevision}
              title={report && report.revision !== report.latestRevision ? 'View the latest revision to share it' : undefined}
              aria-expanded={shareOpen}
              onClick={() => { setManage(false); setShareOpen((v) => !v); }}
              className="rounded-full border-[0.8px] border-hairline bg-white/95 px-4 py-2 text-[13px] font-medium text-[#1f2937] shadow-sm transition hover:bg-white active:scale-95 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Share
            </button>
            {shareOpen && report && (
              <div className="absolute right-0 top-[calc(100%+8px)] w-[340px] rounded-2xl border-[0.8px] border-hairline bg-surface p-4 text-fg shadow-xl">
                <div className="truncate text-[13.5px] font-semibold">Share &ldquo;{report.title}&rdquo;</div>
                <div className="mt-3 flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-subtle text-[11px] font-semibold text-fg-muted">You</span>
                  <span className="flex-1 text-[13px]">You</span>
                  <span className="text-[12px] text-fg-muted">Owner</span>
                </div>
                {report.canShare ? (
                  <div className="mt-3 flex items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-subtle text-fg-muted">
                      {report.sharedUrl ? <Globe size={14} aria-hidden /> : <Lock size={14} aria-hidden />}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <Segmented<'me' | 'anyone'>
                        label="Who can view this report"
                        size="compact"
                        value={report.sharedUrl ? 'anyone' : 'me'}
                        disabled={busy !== null}
                        options={[
                          { value: 'me', label: 'Only you' },
                          { value: 'anyone', label: 'Anyone with the link' },
                        ]}
                        onChange={(v) => setAccess(v === 'anyone')}
                      />
                      <div className="text-[11.5px] text-fg-muted">
                        {busy === 'link' ? 'Working on it…' : report.sharedUrl ? 'Anyone with the link can view it. It stays out of search engines.' : 'Only you can see it, on this computer.'}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-subtle text-fg-muted">
                      <Lock size={14} aria-hidden />
                    </span>
                    <div className="text-[12.5px] leading-snug">
                      <div className="font-medium">Only on this computer</div>
                      <div className="text-fg-muted">To share it, save the PDF or the page and send the file. It opens anywhere, even offline.</div>
                    </div>
                  </div>
                )}
                {report.sharedUrl && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border-[0.8px] border-hairline bg-subtle px-3 py-2">
                    <Link2 size={14} className="shrink-0 text-fg-muted" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-fg-muted" title={report.sharedUrl}>
                      {report.sharedUrl.replace(/^https:\/\//, '')}
                    </span>
                  </div>
                )}
                {report.sharedUrl && (
                  <button type="button" className={`${action} mt-2 w-full`} onClick={() => copy(report.sharedUrl!)} aria-live="polite">
                    {copied ? <Check size={14} className="text-[#16a34a]" aria-hidden /> : <Copy size={14} aria-hidden />} {copied ? 'Copied' : 'Copy link'}
                  </button>
                )}
                {report.sharedUrl && (report.sharedRevision ?? 1) < report.latestRevision && (
                  <button type="button" className={`${action} mt-2 w-full`} disabled={busy !== null} onClick={() => void publish()}>
                    {busy === 'publish' ? 'Publishing…' : 'Publish latest to this link'}
                  </button>
                )}
                <div className="mt-4 flex gap-2">
                  <button type="button" className={action} disabled={busy !== null} onClick={() => save('pdf')}>
                    <FileDown size={14} aria-hidden /> {busy === 'pdf' ? 'Saving…' : 'Save PDF'}
                  </button>
                  <button type="button" className={action} disabled={busy !== null} onClick={() => save('html')}>
                    <Globe size={14} aria-hidden /> {busy === 'html' ? 'Saving…' : 'Save page'}
                  </button>
                </div>
                <button type="button" className={`${action} mt-2 w-full`} onClick={openInBrowser}>
                  <ExternalLink size={14} aria-hidden /> Open in browser
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report"
            className="flex h-9 w-9 items-center justify-center rounded-full border-[0.8px] border-hairline bg-white/95 text-[#1f2937] shadow-sm transition hover:bg-white active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X size={16} aria-hidden />
          </button>
        </div>
      </div>
      {report === undefined && <div className="m-auto text-[13px] text-[#6b7280]">Opening the report…</div>}
      {report === null && <div className="m-auto text-[13px] text-[#6b7280]">This report is gone. It may have been deleted.</div>}
      {report && <iframe title={report.title} srcDoc={report.html} sandbox="allow-scripts" className="h-full w-full flex-1 border-0" />}
    </div>
  );
}
