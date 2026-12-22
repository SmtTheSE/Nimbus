import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Download, ExternalLink, File, FileArchive, FileImage, FileMusic, FileSpreadsheet, FileText, FileVideo, Folder, FolderOpen, Maximize2 } from 'lucide-react';
import type { FileAttachment } from '../types';
import { extOf, type FilePreview } from '../../shared/output-files.ts';
import { FileViewer, PdfPages } from './FileViewer';
import { showToast } from './Toast';

export const bytes = (n: number): string => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

export function iconOf(name: string, info?: FilePreview) {
  if (info?.folder) return Folder;
  if (['xlsx', 'xls', 'csv', 'tsv', 'numbers'].includes(extOf(name))) return FileSpreadsheet;
  const byKind = { image: FileImage, video: FileVideo, audio: FileMusic, archive: FileArchive, text: FileText, document: FileText, other: File };
  return byKind[info?.kind ?? 'other'];
}

export const ACTION =
  'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

const ICON_ACTION =
  'inline-flex h-8 w-8 items-center justify-center rounded-full text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

const keyOf = (f: FileAttachment) => f.path || f.name;
/** A picture, film or sound is the answer itself: it shows at once. Everything else waits behind its name. */
const showsAtOnce = (info?: FilePreview) => Boolean(info?.exists && ((info.kind === 'image' && info.image) || (info.url && (info.kind === 'video' || info.kind === 'audio'))));
/** More files than this in one reply fold behind "N more". */
const SHOWN = 6;

/** The files a bot made, under its reply: one small button each, and the details of the one you press. */
export function ReplyFiles({ files, quietIfMissing }: { files: FileAttachment[]; quietIfMissing?: boolean }) {
  const [infos, setInfos] = useState<Record<string, FilePreview>>({});
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const panelId = useId();
  const wanted = JSON.stringify(files.map((f) => [f.path || '', keyOf(f), f.size ?? 0]));

  useEffect(() => {
    let live = true;
    for (const [path, key, size] of JSON.parse(wanted) as [string, string, number][]) {
      void Promise.resolve(window.nimbus?.filePreview?.(path))
        .then((next) => next ?? { exists: true, size, kind: 'other' as const, canOpen: false })
        .catch(() => ({ exists: false, size: 0, kind: 'other' as const, canOpen: false }))
        .then((info) => live && setInfos((cur) => ({ ...cur, [key]: info })));
    }
    return () => {
      live = false;
    };
  }, [wanted]);

  const known = quietIfMissing ? files.filter((f) => infos[keyOf(f)]?.exists) : files;
  if (!known.length) return null;
  const media = known.filter((f) => showsAtOnce(infos[keyOf(f)]));
  const rest = known.filter((f) => !media.includes(f));
  const shown = all || rest.length <= SHOWN + 1 ? rest : rest.slice(0, SHOWN);
  const open = shown.find((f) => keyOf(f) === openKey);

  return (
    <div className="flex flex-col gap-3 py-2">
      {media.map((f) => <FileDetail key={keyOf(f)} file={f} info={infos[keyOf(f)]} named />)}
      {shown.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {shown.map((f) => {
            const info = infos[keyOf(f)];
            const on = f === open;
            const missing = info?.exists === false;
            const Icon = iconOf(f.name, info);
            return (
              <button
                key={keyOf(f)}
                type="button"
                data-reply-file={f.name}
                aria-label={missing ? `${f.name}, moved or deleted` : f.name}
                aria-expanded={on}
                aria-controls={on ? panelId : undefined}
                disabled={missing}
                title={missing ? `${f.name} was moved or deleted` : f.path}
                onClick={() => setOpenKey(on ? null : keyOf(f))}
                className={`nimbus-press inline-flex h-9 min-w-0 max-w-[260px] items-center gap-2 rounded-full pl-3 pr-3.5 text-[13px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  missing ? 'text-fg-faint line-through' : on ? 'bg-rail-selected text-fg cursor-pointer' : 'bg-raised text-fg hover:bg-hover cursor-pointer'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0 stroke-[1.75] text-fg-muted" aria-hidden />
                <FileName name={f.name} />
              </button>
            );
          })}
          {shown.length < rest.length && (
            <button type="button" onClick={() => setAll(true)} className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-[13px] text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              {rest.length - shown.length} more
              <ChevronDown className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
      )}
      {open && <FileDetail key={keyOf(open)} id={panelId} file={open} info={infos[keyOf(open)]} />}
    </div>
  );
}

/** Cut in the middle of a long name, so the ending that says what it is stays. */
function FileName({ name }: { name: string }) {
  const ext = extOf(name);
  const tail = ext && name.length > ext.length + 1 ? name.slice(-(ext.length + 1)) : '';
  return (
    <span className="flex min-w-0">
      <span className="truncate">{tail ? name.slice(0, -tail.length) : name}</span>
      {tail && <span className="shrink-0">{tail}</span>}
    </span>
  );
}

/** One file, opened: what is inside, its size, and icons to view, open, save and find it. */
function FileDetail({ file, info: given, id, named }: { file: FileAttachment; info?: FilePreview; id?: string; named?: boolean }) {
  const [full, setFull] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const [broken, setBroken] = useState(false); // the picture or film could not be shown
  const path = file.path || '';
  const info = given && broken ? { ...given, image: undefined, url: undefined } : given;

  // Opened low in the chat, it comes up from under the text box
  useEffect(() => {
    if (!named) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [named]);

  const run = async (action: 'openFile' | 'revealFile' | 'saveFile') => {
    const res = await window.nimbus?.[action]?.(path).catch((err: Error) => ({ ok: false as const, error: err.message }));
    if (res && !res.ok && 'error' in res && res.error) showToast({ text: res.error, tone: 'danger' });
    if (res?.ok && action === 'saveFile') showToast({ text: `Saved ${file.name}`, tone: 'success' });
  };
  const peek = (children: ReactNode, className = '') => (
    <button type="button" onClick={() => setFull(true)} aria-label={`View ${file.name}`} className={`block w-full cursor-zoom-in empty:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${className}`}>
      {children}
    </button>
  );
  const action = (label: string, Icon: typeof File, onClick: () => void, name: string) => (
    <button type="button" onClick={onClick} className={ICON_ACTION} title={label} aria-label={name}><Icon className="h-4 w-4 stroke-[1.75]" aria-hidden /></button>
  );
  const about = info?.folder ? 'Folder' : [extOf(file.name).toUpperCase(), bytes(info?.size || file.size || 0)].filter(Boolean).join(' · ');

  return (
    <figure ref={ref} id={id} data-file-detail={file.name} className="nimbus-enter-pop w-full max-w-[460px] origin-top-left scroll-mb-36 overflow-hidden rounded-[20px] bg-raised">
      {info?.image && peek(<img src={info.image} alt={file.name} className="mx-auto block max-h-[320px] max-w-full object-contain" onError={() => setBroken(true)} />)}
      {info?.url && info.kind === 'video' && <video onError={() => setBroken(true)} src={info.url} controls preload="metadata" aria-label={file.name} className="block max-h-[320px] w-full bg-black" />}
      {info?.url && info.kind === 'audio' && <audio src={info.url} controls preload="metadata" aria-label={file.name} className="block w-full px-4 pt-4" />}
      {extOf(file.name) === 'pdf' && info?.exists && !info.image && peek(<PdfPages path={path} only={1} />, 'max-h-[320px] overflow-hidden')}
      {info?.text && peek(
        <pre className="max-h-[176px] overflow-hidden whitespace-pre-wrap px-4 pt-4 font-mono text-[12px] leading-relaxed text-fg-muted [mask-image:linear-gradient(to_bottom,#000_60%,transparent)] [overflow-wrap:anywhere]">{info.text.slice(0, 1500)}</pre>,
        'text-left',
      )}
      <figcaption className="flex items-center gap-2 py-1.5 pl-4 pr-2">
        <span className="min-w-0 flex-1 truncate text-[12px] text-fg-muted" title={path}>{named ? `${file.name} · ${bytes(info?.size || file.size || 0)}` : about}</span>
        {info?.viewable && action('View', Maximize2, () => setFull(true), `View ${file.name} in full`)}
        {info?.canOpen && action('Open', ExternalLink, () => void run('openFile'), `Open ${file.name}`)}
        {info?.exists && !info.folder && action('Download', Download, () => void run('saveFile'), `Download ${file.name}`)}
        {info?.exists && action('Show in folder', FolderOpen, () => void run('revealFile'), `Show ${file.name} in its folder`)}
      </figcaption>
      {full && info && <FileViewer name={file.name} path={path} info={info} onClose={() => setFull(false)} onOpen={() => void run('openFile')} onSave={() => void run('saveFile')} />}
    </figure>
  );
}
