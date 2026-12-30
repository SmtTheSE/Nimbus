import { useMemo, useState } from 'react';
import { Paperclip } from 'lucide-react';
import type { Thread } from '../types';
import { botJobs, byDay, matches, type BotJob, type JobOutcome } from '../lib/botHistory';
import { FileLibrary, SearchBox, ShowMore } from './FileLibrary';

interface Props {
  botId: string;
  botName: string;
  threads: Thread[];
  onOpenChat: (threadId: string, messageId?: string) => void;
}

type View = 'activity' | 'library';

const VIEWS: { id: View; label: string }[] = [
  { id: 'activity', label: 'Activity' },
  { id: 'library', label: 'Library' },
];
const OUTCOMES: Record<JobOutcome, { label: string; dot: string }> = {
  done: { label: 'Done', dot: 'bg-fg-faint' },
  working: { label: 'Working', dot: 'bg-accent' },
  waiting: { label: 'Waiting for you', dot: 'bg-accent' },
  stopped: { label: 'Stopped', dot: 'bg-fg-faint' },
  failed: { label: 'Did not finish', dot: 'bg-danger-text' },
  unanswered: { label: 'No result', dot: 'bg-fg-faint' },
};
const PAGE = 40;
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

/** What one bot did before (Activity) and what it made (Library), both leading back to the chat. */
export function BotHistoryPanel({ botId, botName, threads, onOpenChat }: Props) {
  const [view, setView] = useState<View>('activity');
  return (
    <div className="space-y-3">
      <div className="flex gap-4 border-b border-hairline" role="group" aria-label={`${botName} history`}>
        {VIEWS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => setView(id)}
            className={`-mb-px cursor-pointer border-b-2 pb-2 text-[13px] font-medium transition-colors ${FOCUS} ${view === id ? 'border-fg text-fg' : 'border-transparent text-fg-muted hover:text-fg'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {view === 'activity'
        ? <Activity key={botId} botId={botId} botName={botName} threads={threads} onOpenChat={onOpenChat} />
        : <FileLibrary key={botId} botId={botId} threads={threads} empty={`Files ${botName} makes appear here.`} onOpenChat={onOpenChat} />}
    </div>
  );
}

function Activity({ botId, botName, threads, onOpenChat }: Props) {
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const jobs = useMemo(() => botJobs(threads, botId), [threads, botId]);
  const found = jobs.filter((job) => matches(query, job.title, job.result, ...job.files));
  return (
    <>
      <SearchBox value={query} label="Search past work" onChange={(value) => { setQuery(value); setShown(PAGE); }} />
      {!found.length && <p className="py-6 text-center text-[13px] text-fg-muted">{jobs.length ? 'Nothing matches.' : `${botName} has not done any work yet.`}</p>}
      {byDay(found.slice(0, shown)).map((day) => (
        <section key={day.label} aria-label={day.label}>
          <h3 className="mb-1 text-[12px] font-medium text-fg-muted">{day.label}</h3>
          <ul className="-mx-2">
            {day.jobs.map((job) => <JobRow key={job.messageId} job={job} onOpen={() => onOpenChat(job.threadId, job.messageId)} />)}
          </ul>
        </section>
      ))}
      {found.length > shown && <ShowMore onClick={() => setShown((n) => n + PAGE)} />}
    </>
  );
}

function JobRow({ job, onOpen }: { job: BotJob; onOpen: () => void }) {
  const { label, dot } = OUTCOMES[job.outcome];
  const at = new Date(job.at);
  return (
    <li>
      <button type="button" onClick={onOpen} className={`block w-full cursor-pointer rounded-xl px-2 py-2 text-left transition-colors hover:bg-hover ${FOCUS}`}>
        <span className="line-clamp-2 text-[13px] font-medium text-fg [overflow-wrap:anywhere]">{job.title}</span>
        {job.result && <span className="mt-0.5 line-clamp-2 text-[12px] text-fg-muted [overflow-wrap:anywhere]">{job.result}</span>}
        <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-fg-muted">
          <span className="inline-flex items-center gap-1.5"><span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden />{label}</span>
          {!Number.isNaN(at.valueOf()) && <span>{clock.format(at)}</span>}
          {job.runs > 1 && <span>{job.runs} runs</span>}
          {job.files.length > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="h-3 w-3" aria-hidden />{job.files.length === 1 ? '1 file' : `${job.files.length} files`}</span>}
        </span>
      </button>
    </li>
  );
}
