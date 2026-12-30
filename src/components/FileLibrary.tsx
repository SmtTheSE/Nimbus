import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, MessageSquare, Search } from 'lucide-react';
import type { Thread } from '../types';
import type { FilePreview } from '../../shared/output-files.ts';
import { libraryGroupOf, matches, type LibraryGroup } from '../lib/botHistory';
import { madeFiles, type MadeFile } from '../lib/madeFiles';
import { FileViewer } from './FileViewer';
import { age } from './MadeByBotsShelf';
import { iconOf } from './ReplyFile';
import { ReportViewer } from './ReportViewer';
import { showToast } from './Toast';

type Report = { id: string; title: string; createdAt: string; projectId: string | null; threadId: string | null };
type Item = { at: string; name: string; group: LibraryGroup; bot: string | null } & ({ file: MadeFile } | { report: Report });

const GROUPS: { id: LibraryGroup | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'pictures', label: 'Pictures' },
  { id: 'documents', label: 'Documents' },
  { id: 'other', label: 'Other' },
];
const PAGE = 40;
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

export function SearchBox({ value, label, onChange }: { value: string; label: string; onChange: (value: string) => void }) {
  return (
    <label className="flex items-center gap-2 rounded-full bg-subtle px-3 py-1.5 focus-within:ring-2 focus-within:ring-accent">
      <Search className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        aria-label={label}
        className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-muted"
      />
    </label>
  );
}

/** What the bots made, newest first: one bot's when `botId` is given, otherwise everyone's with the maker's name. */
export function FileLibrary({ threads, botId, nameOf, empty, columns = 'grid-cols-2', onOpenChat }: {
  threads: Thread[];
  botId?: string;
  nameOf?: (botId: string) => string;
  empty: string;
  columns?: string;
  onOpenChat: (threadId: string, messageId?: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<LibraryGroup | 'all'>('all');
  const [shown, setShown] = useState(PAGE);
  const [reports, setReports] = useState<Report[]>([]);
  const [reportId, setReportId] = useState<string | null>(null);
  const files = useMemo(() => madeFiles({ threads: botId ? threads.filter((thread) => thread.projectId === botId) : threads }), [threads, botId]);

  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      void Promise.resolve(window.nimbus?.listReports?.())
        .then((list) => live && setReports((list ?? []).filter((report) => !botId || report.projectId === botId)))
        .catch(() => live && showToast({ text: 'Could not load reports.', tone: 'danger' }));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [botId, threads]);

  const items = useMemo<Item[]>(
    () => [
      ...files.map((file) => ({ at: file.createdAt, name: file.name, group: libraryGroupOf(file.name), bot: file.projectId, file })),
      ...reports.map((report) => ({ at: report.createdAt, name: report.title, group: 'documents' as const, bot: report.projectId, report })),
    ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
    [files, reports],
  );
  const by = (id: string | null) => (nameOf ? (id ? nameOf(id) : 'Nimbus') : undefined);
  const found = items.filter((item) => (group === 'all' || item.group === group) && matches(query, item.name, by(item.bot) ?? ''));

  return (
    <div className="space-y-3">
      <SearchBox value={query} label={nameOf ? 'Search files or bots' : 'Search files'} onChange={(value) => { setQuery(value); setShown(PAGE); }} />
      <div className="flex flex-wrap gap-1" role="group" aria-label="Kind of file">
        {GROUPS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={group === id}
            onClick={() => { setGroup(id); setShown(PAGE); }}
            className={`cursor-pointer rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors ${FOCUS} ${group === id ? 'bg-raised text-fg' : 'text-fg-muted hover:bg-hover hover:text-fg'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {!found.length && <p className="py-6 text-center text-[13px] text-fg-muted">{items.length ? 'Nothing matches.' : empty}</p>}
      <ul className={`grid gap-x-3 gap-y-4 ${columns}`}>
        {found.slice(0, shown).map((item) =>
          'file' in item
            ? <FileTile key={item.file.path} file={item.file} by={by(item.bot)} onOpenChat={() => onOpenChat(item.file.threadId, item.file.messageId)} />
            : (
                <Tile key={item.report.id} name={item.name} at={item.at} by={by(item.bot)} onOpen={() => setReportId(item.report.id)} onOpenChat={threads.some((thread) => thread.id === item.report.threadId) ? () => onOpenChat(item.report.threadId!) : undefined}>
                  <FileText className="h-6 w-6 stroke-[1.5] text-fg-muted" aria-hidden />
                  <span className="text-[11px] text-fg-muted">Report</span>
                </Tile>
              ),
        )}
      </ul>
      {found.length > shown && <ShowMore onClick={() => setShown((n) => n + PAGE)} />}
      {reportId && createPortal(<ReportViewer id={reportId} onClose={() => setReportId(null)} onToast={(text) => { showToast({ text }); }} />, document.body)}
    </div>
  );
}

export function ShowMore({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`w-full cursor-pointer rounded-full py-2 text-[12.5px] font-medium text-fg-muted transition-colors hover:bg-hover hover:text-fg ${FOCUS}`}>
      Show more
    </button>
  );
}

function Tile({ name, at, by, title, missing, onOpen, onOpenChat, children }: { name: string; at: string; by?: string; title?: string; missing?: boolean; onOpen: () => void; onOpenChat?: () => void; children: React.ReactNode }) {
  return (
    <li className="min-w-0">
      <button type="button" onClick={onOpen} disabled={missing} aria-label={missing ? `${name}, moved or deleted` : `Open ${name}`} title={title} className={`flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-hairline bg-subtle transition-colors enabled:cursor-pointer enabled:hover:bg-hover disabled:opacity-60 ${FOCUS}`}>
        {children}
      </button>
      <div className="mt-1 flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] font-medium text-fg" title={name}>{name}</div>
          <div className="truncate text-[11px] text-fg-muted">{by ? `${by} · ` : ''}{age(at)}</div>
        </div>
        {onOpenChat && (
          <button type="button" onClick={onOpenChat} title="Go to the chat" aria-label={`Go to the chat where ${name} was made`} className={`shrink-0 cursor-pointer rounded-full p-1.5 text-fg-muted transition-colors hover:bg-hover hover:text-fg ${FOCUS}`}>
            <MessageSquare className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
      </div>
    </li>
  );
}

function FileTile({ file, by, onOpenChat }: { file: MadeFile; by?: string; onOpenChat: () => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [info, setInfo] = useState<FilePreview>();
  const [full, setFull] = useState(false);

  // Previews hold whole pictures, so each is read only once its tile is about to be seen
  useEffect(() => {
    if (!ref.current) return;
    let live = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void Promise.resolve(window.nimbus?.filePreview?.(file.path))
        .then((next) => live && next && setInfo(next))
        .catch(() => live && setInfo({ exists: false, size: 0, kind: 'other', canOpen: false }));
    }, { rootMargin: '200px' });
    observer.observe(ref.current);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [file.path]);

  const run = async (action: 'openFile' | 'revealFile' | 'saveFile') => {
    const res = await window.nimbus?.[action]?.(file.path).catch((err: Error) => ({ ok: false as const, error: err.message }));
    if (res && !res.ok && 'error' in res && res.error) showToast({ text: res.error, tone: 'danger' });
    if (res?.ok && action === 'saveFile') showToast({ text: `Saved ${file.name}`, tone: 'success' });
  };
  const missing = info?.exists === false;
  const open = () => {
    if (info?.viewable || info?.image) setFull(true);
    else void run(info?.canOpen ? 'openFile' : 'revealFile');
  };
  const Icon = iconOf(file.name, info);

  return (
    <>
      <Tile name={file.name} at={file.createdAt} by={by} title={file.path} missing={missing} onOpen={open} onOpenChat={onOpenChat}>
        <span ref={ref} className="flex h-full w-full flex-col items-center justify-center gap-1.5">
          {info?.image
            ? <img src={info.image} alt="" className="h-full w-full object-cover object-top" />
            : info?.text
              ? <span className="h-full w-full overflow-hidden whitespace-pre-wrap p-2 text-left font-mono text-[8px] leading-[1.5] text-fg-muted [overflow-wrap:anywhere]">{info.text.slice(0, 500)}</span>
              : <Icon className="h-6 w-6 stroke-[1.5] text-fg-muted" aria-hidden />}
          {missing && <span className="text-[11px] text-fg-muted">Moved or deleted</span>}
        </span>
      </Tile>
      {full && info && <FileViewer name={file.name} path={file.path} info={info} onClose={() => setFull(false)} onOpen={() => void run('openFile')} onSave={() => void run('saveFile')} />}
    </>
  );
}
