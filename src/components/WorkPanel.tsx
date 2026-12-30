import { ArrowUpRight, ChevronRight, GitPullRequest } from 'lucide-react';
import { Reveal } from './Reveal';
import { useMemo, useState } from 'react';
import type { Handoff, LeadJob, Routine, Thread } from '../types';
import { isOpenRoutineRun, mailNeedsReconnect, routineNeedsAttention } from '../../shared/routine-run.ts';
import { watchStatus, type PrWatch } from '../../shared/pr-watch.ts';
import { signInOf } from '../../shared/sign-in.ts';
import { RoutineStatusBadge } from './RoutineCard';
import { handoffStatus } from '../lib/handoffLines';
import { lastTurnMessage, replyNeedsUser } from '../lib/botStatus';

const recentRunTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

interface Props {
  routines: Routine[];
  watches: PrWatch[];
  threads: Thread[];
  jobs: LeadJob[];
  handoffs: Handoff[];
  onOpenChat: (threadId: string, messageId?: string) => void;
  onOpenConnections?: () => void;
  onWatchPullRequest: (url: string, readiness: boolean) => Promise<string>;
}

export function WorkPanel({ routines, watches, threads, jobs, handoffs, onOpenChat, onOpenConnections, onWatchPullRequest }: Props) {
  const [url, setUrl] = useState('');
  const [watching, setWatching] = useState(false);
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
  const receipts = useMemo(() => completedWatches(threads), [threads]);
  const delegated = useMemo(() => delegatedWork(threads, jobs, handoffs), [threads, jobs, handoffs]);

  const signIns = threads.flatMap((thread) => {
    const message = thread.messages.at(-1);
    const request = message?.role === 'assistant' ? signInOf(message.orchestration) : null;
    return message && request ? [{ thread, message, request }] : [];
  });
  const signInRuns = new Set(signIns.map(({ thread }) => thread.id));
  const pausedMail = routines.filter(mailNeedsReconnect);
  const [reconnecting, setReconnecting] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState('');

  function reconnectRow({ thread, message, request }: (typeof signIns)[number]) {
    const routine = routines.find((item) => item.history?.[0]?.threadId === thread.id);
    return <li key={message.id} className="space-y-1.5 py-3">
      <div className="text-sm font-medium text-fg">{routine?.name || thread.title}</div>
      <p className="break-words text-xs text-fg-muted">Waiting for sign-in to {request.site} ({request.host}).</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={linkStyle} onClick={() => {
          void window.nimbus?.openSignIn(thread.id, message.id).catch(() => setRecoveryNotice('Could not open the sign-in page.'));
        }}>Reconnect {request.site} <ArrowUpRight size={12} aria-hidden /></button>
        <button type="button" className={linkStyle} onClick={() => onOpenChat(thread.id, message.id)}>Continue in chat</button>
      </div>
    </li>;
  }

  function mailRow(routine: Routine) {
    return <li key={`gmail-${routine.id}`} className="space-y-1.5 py-3">
      <div className="text-sm font-medium text-fg">{routine.name}</div>
      <p className="text-xs text-fg-muted">Paused because Gmail needs to reconnect.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={linkStyle} onClick={onOpenConnections}>Reconnect Gmail</button>
        <button type="button" className={linkStyle} disabled={reconnecting !== null} onClick={async () => {
          if (!window.nimbus) return;
          setReconnecting(routine.id);
          setRecoveryNotice('');
          try {
            await window.nimbus.reconnectMailRoutine(routine.id);
            setRecoveryNotice('Gmail routine resumed.');
          } catch (error) {
            setRecoveryNotice(error instanceof Error ? error.message : 'Could not check Gmail. Try again.');
          } finally {
            setReconnecting(null);
          }
        }}>{reconnecting === routine.id ? 'Checking Gmail…' : 'Check and resume'}</button>
      </div>
    </li>;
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

  function delegationRow(item: DelegatedWork) {
    return (
      <li key={item.id} className="space-y-1.5 py-3">
        <div className="line-clamp-2 break-words text-sm font-medium text-fg">{item.title}</div>
        <p className="line-clamp-3 break-words text-xs text-fg-muted">{item.summary}</p>
        <button type="button" className={linkStyle} onClick={() => onOpenChat(item.threadId, item.messageId)}>
          {item.messageId ? 'Open result' : 'Open chat'} <ArrowUpRight size={12} aria-hidden />
        </button>
      </li>
    );
  }

  const sections = [
    { title: 'Needs attention', items: [...signIns.map(reconnectRow), ...pausedMail.map(mailRow), ...needsAttention.filter(({ run }) => !signInRuns.has(run.threadId ?? '')).map(runRow), ...blockedWatches.map(watchRow), ...delegated.filter((item) => item.stage === 'attention').map(delegationRow)] },
    { title: 'In progress', items: [...working.map(runRow), ...activeWatches.map(watchRow), ...delegated.filter((item) => item.stage === 'running').map(delegationRow)] },
    { title: 'Recent results', items: [
      ...finished.map(({ routine, run }) => ({ at: run.finishedAt ?? run.startedAt, item: runRow({ routine, run }) })),
      ...delegated.filter((item) => item.stage === 'finished').map((item) => ({ at: item.at, item: delegationRow(item) })),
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
      <div className="-mx-1.5">
        <button type="button" aria-expanded={watching} onClick={() => setWatching((v) => !v)}
          className="flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer">
          <GitPullRequest className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">Watch a pull request</span>
          <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-fg-faint transition-transform ${watching ? 'rotate-90' : ''}`} aria-hidden />
        </button>
        <Reveal open={watching} className="px-2.5 pb-2 pt-1">
        <form className="space-y-3" onSubmit={async (event) => {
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
            <span>GitHub link</span>
            <input type="url" value={url} required onChange={(event) => setUrl(event.target.value)} maxLength={512}
              placeholder="https://github.com/owner/repo/pull/123"
              className="w-full rounded-xl border border-hairline bg-input px-3 py-2 text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
          </label>
          <label className="block space-y-1 text-xs text-fg-muted">
            <span>Report when</span>
            <select value={readiness ? 'readiness' : 'checks'} onChange={(event) => setReadiness(event.target.value === 'readiness')}
              className="w-full rounded-xl border border-hairline bg-input px-3 py-2 text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <option value="readiness">Ready for review and merge</option>
              <option value="checks">CI checks pass</option>
            </select>
          </label>
          <button type="submit" disabled={saving || !url.trim()}
            className="rounded-full bg-fg px-3.5 py-1.5 text-[12.5px] font-medium text-canvas transition hover:opacity-90 disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            {saving ? 'Starting…' : 'Start watch'}
          </button>
          {notice && <p role="status" className="break-words text-xs text-fg-muted">{notice}</p>}
        </form>
        </Reveal>
      </div>
      {!runs.length && !watches.length && !receipts.size && !delegated.length && !signIns.length && !pausedMail.length && <p className="px-1 text-[12.5px] leading-snug text-fg-muted">Nothing running. Routines, team work and pull requests show up here.</p>}
      {recoveryNotice && <p role="status" className="text-xs text-fg-muted">{recoveryNotice}</p>}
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

function completedWatches(threads: Thread[]) {
  const receipts = new Map<string, { threadId: string; messageId: string; title: string; summary: string; at: string }>();
  for (const thread of threads) {
    for (const message of thread.messages) {
      const receipt = message.prWatch;
      if (!receipt?.finished || receipts.has(receipt.watchId)) continue;
      receipts.set(receipt.watchId, {
        threadId: thread.id, messageId: message.id, title: prTitle(receipt.url),
        summary: message.content.split('\n')[0].replaceAll('`', ''), at: message.createdAt,
      });
    }
  }
  return receipts;
}

interface DelegatedWork {
  id: string;
  stage: 'attention' | 'running' | 'finished';
  title: string;
  summary: string;
  threadId: string;
  messageId?: string;
  at: string;
}

function delegatedWork(threads: Thread[], jobs: LeadJob[], handoffs: Handoff[]): DelegatedWork[] {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const grouped = new Set(jobs.flatMap((job) => job.handoffIds));
  const rows: DelegatedWork[] = [];
  for (const job of jobs) {
    const thread = byId.get(job.leadThreadId);
    if (!thread) continue;
    const waiting = handoffs.find((handoff) => handoff.jobId === job.id && handoff.status === 'waiting' && handoff.waitingOn !== 'background');
    const receipt = thread.messages.findLast((message) => message.orchestration?.leadJobId === job.id);
    const pending = receipt?.orchestration?.antigravity;
    const needsUser = Boolean(waiting || replyNeedsUser(receipt));
    const stage = needsUser || receipt?.orchestration?.qc.status === 'error' ? 'attention'
      : job.status === 'in_progress' || pending?.pending ? 'running' : 'finished';
    rows.push({
      id: job.id, title: job.goal || 'Bot team', stage,
      summary: needsUser ? 'A bot needs your input.' : job.update || 'Delegated work finished.',
      threadId: waiting?.toThreadId || thread.id,
      messageId: waiting ? undefined : receipt?.id,
      at: receipt?.createdAt ?? job.finishedAt ?? job.createdAt,
    });
  }
  for (const handoff of handoffs) {
    if (grouped.has(handoff.id)) continue;
    const thread = byId.get(handoff.fromThreadId);
    if (!thread) continue;
    const worker = handoff.toThreadId ? byId.get(handoff.toThreadId) : undefined;
    const status = handoffStatus(handoff, worker && lastTurnMessage(worker));
    const stage = handoff.status === 'refused' || status?.tone === 'attention' ? 'attention'
      : status?.tone === 'working' ? 'running' : 'finished';
    const receipt = thread.messages.findLast((message) =>
      (message.handoff?.id === handoff.id || (handoff.joinedTo && message.handoff?.id === handoff.joinedTo)) &&
      (message.handoff?.event === 'reply' || message.handoff?.event === 'refused' || message.handoff?.event === 'failed') &&
      !message.handoff.relay);
    const showWorker = worker && (stage === 'running' || handoff.status === 'waiting');
    rows.push({
      id: handoff.id, title: handoff.task, stage,
      summary: handoff.reason || status?.label || 'Handoff closed.',
      threadId: showWorker ? worker.id : thread.id,
      messageId: showWorker ? undefined : receipt?.id,
      at: handoff.finishedAt ?? handoff.createdAt,
    });
  }
  return rows;
}
