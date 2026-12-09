import { ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import type { Routine, Thread } from '../types';
import { isOpenRoutineRun, routineNeedsAttention } from '../../shared/routine-run.ts';
import { watchStatus, type PrWatch } from '../../shared/pr-watch.ts';
import { RoutineStatusBadge } from './RoutineCard';

const recentRunTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

interface Props {
  routines: Routine[];
  watches: PrWatch[];
  threads: Thread[];
  onOpenChat: (threadId: string, messageId?: string) => void;
  onWatchPullRequest: (url: string, readiness: boolean) => Promise<string>;
}

export function WorkPanel({ routines, watches, threads, onOpenChat, onWatchPullRequest }: Props) {
  const [url, setUrl] = useState('');
  const [readiness, setReadiness] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const runs = routines.flatMap((routine) => {
    const run = routine.history?.[0];
    return run ? [{ routine, run }] : [];
  }).sort((a, b) => b.run.startedAt.localeCompare(a.run.startedAt));
  const needsAttention = runs.filter(({ run }) => routineNeedsAttention(run.status));
  const working = runs.filter(({ run }) => isOpenRoutineRun(run.status) && !routineNeedsAttention(run.status));
  const finished = runs.filter(({ run }) => !isOpenRoutineRun(run.status) && !routineNeedsAttention(run.status)).slice(0, 12);
  const blockedWatches = watches.filter((watch) => watch.errors >= 3 || watch.lastCheck?.status === 'failed');
  const activeWatches = watches.filter((watch) => !blockedWatches.includes(watch));
  const receipts = new Map<string, { threadId: string; messageId: string; title: string; summary: string; at: string }>();
  for (const thread of threads) {
    for (const message of thread.messages) {
      const receipt = message.prWatch;
      if (!receipt?.finished || receipts.has(receipt.watchId)) continue;
      receipts.set(receipt.watchId, {
        threadId: thread.id, messageId: message.id, title: prTitle(receipt.url),
        summary: message.content.split('\n')[0].replaceAll('`', ''),
        at: message.createdAt,
      });
    }
  }

  function runRow({ routine, run }: (typeof runs)[number]) {
    const date = new Date(run.finishedAt ?? run.startedAt);
    return (
      <li key={run.id} className="space-y-1.5 py-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words text-sm font-medium text-fg">{routine.name}</span>
          <RoutineStatusBadge status={run.status} />
        </div>
        <div className="text-xs text-fg-muted">
          {Number.isNaN(date.valueOf()) ? '' : recentRunTime.format(date)}
          {run.source === 'test' ? ' · Test' : ''}
        </div>
        {run.reason && <p className="line-clamp-3 break-words text-xs text-fg-muted">{run.reason}</p>}
        {run.threadId && (
          <button type="button" className={linkStyle} onClick={() => onOpenChat(run.threadId!, run.resultMessageId)}>
            {isOpenRoutineRun(run.status) || !run.resultMessageId ? 'Open chat' : 'Open result'} <ArrowUpRight size={12} aria-hidden />
          </button>
        )}
      </li>
    );
  }

  function watchRow(watch: PrWatch) {
    return (
      <li key={watch.id} className="space-y-1.5 py-3">
        <div className="break-words text-sm font-medium text-fg">{prTitle(watch.url)}</div>
        <p className="text-xs text-fg-muted">{watchStatus(watch)}</p>
        <button type="button" className={linkStyle} onClick={() => onOpenChat(watch.threadId)}>
          Open chat <ArrowUpRight size={12} aria-hidden />
        </button>
      </li>
    );
  }

  const sections = [
    { title: 'Needs attention', items: [...needsAttention.map(runRow), ...blockedWatches.map(watchRow)] },
    { title: 'In progress', items: [...working.map(runRow), ...activeWatches.map(watchRow)] },
    { title: 'Recent results', items: [
      ...finished.map(({ routine, run }) => ({ at: run.finishedAt ?? run.startedAt, item: runRow({ routine, run }) })),
      ...[...receipts.values()].map((receipt) => ({
        at: receipt.at,
        item: <li key={receipt.messageId} className="space-y-1.5 py-3">
          <div className="break-words text-sm font-medium text-fg">{receipt.title}</div>
          <p className="text-xs text-fg-muted">{receipt.summary}</p>
          <button type="button" className={linkStyle} onClick={() => onOpenChat(receipt.threadId, receipt.messageId)}>
            Open result <ArrowUpRight size={12} aria-hidden />
          </button>
        </li>,
      })),
    ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12).map(({ item }) => item) },
  ];
  return (
    <div className="space-y-5">
      <details className="rounded-xl border border-hairline px-3 py-2.5">
        <summary className="cursor-pointer text-sm font-medium text-fg">Watch a pull request</summary>
        <form className="mt-3 space-y-2" onSubmit={async (event) => {
          event.preventDefault();
          if (saving || !url.trim()) return;
          setSaving(true);
          setNotice('');
          try {
            setNotice(await onWatchPullRequest(url.trim(), readiness));
          } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Could not start the watch.');
          } finally {
            setSaving(false);
          }
        }}>
          <label className="block space-y-1 text-xs text-fg-muted">
            <span>GitHub pull request URL</span>
            <input type="url" value={url} required onChange={(event) => setUrl(event.target.value)} maxLength={512}
              placeholder="https://github.com/owner/repo/pull/123"
              className="w-full rounded-lg border border-hairline bg-input px-2 py-1.5 text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
          </label>
          <label className="block space-y-1 text-xs text-fg-muted">
            <span>Report when</span>
            <select value={readiness ? 'readiness' : 'checks'} onChange={(event) => setReadiness(event.target.value === 'readiness')}
              className="w-full rounded-lg border border-hairline bg-input px-2 py-1.5 text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <option value="readiness">Ready for review and merge</option>
              <option value="checks">CI checks pass</option>
            </select>
          </label>
          <button type="submit" disabled={saving || !url.trim()}
            className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-on-accent disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            {saving ? 'Starting…' : 'Start watch'}
          </button>
          {notice && <p role="status" className="break-words text-xs text-fg-muted">{notice}</p>}
        </form>
      </details>
      {!runs.length && !watches.length && !receipts.size && <p className="text-sm text-fg-muted">Routine runs and GitHub watches appear here.</p>}
      {sections.filter(({ items }) => items.length > 0).map(({ title, items }) => (
        <section key={title} aria-label={title}>
          <h2 className="mb-1 text-sm font-semibold text-fg">{title}</h2>
          <ul className="divide-y divide-hairline">{items}</ul>
        </section>
      ))}
    </div>
  );
}

const linkStyle = 'inline-flex items-center gap-1 rounded text-xs font-medium text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const prTitle = (url: string) => url.replace(/^https:\/\/github\.com\//, '');
