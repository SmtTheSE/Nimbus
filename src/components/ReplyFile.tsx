import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Eye, File, FileArchive, FileImage, FileMusic, FileSpreadsheet, FileText, FileVideo, Folder, FolderOpen } from 'lucide-react';
import type { FileAttachment } from '../types';
import { extOf, type FilePreview } from '../../shared/output-files.ts';
import { FileViewer, PdfPages } from './FileViewer';
import { showToast } from './Toast';

export const bytes = (n: number): string => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

function iconOf(name: string, info?: FilePreview) {
  if (info?.folder) return Folder;
  if (['xlsx', 'xls', 'csv', 'tsv', 'numbers'].includes(extOf(name))) return FileSpreadsheet;
  const byKind = { image: FileImage, video: FileVideo, audio: FileMusic, archive: FileArchive, text: FileText, document: FileText, other: File };
  return byKind[info?.kind ?? 'other'];
}

export const ACTION =
  'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

/** A file a bot made, under its reply: a preview where there is one, and buttons to open, save and find it. */
export const ReplyFile: React.FC<{ file: FileAttachment; quietIfMissing?: boolean }> = ({ file, quietIfMissing }) => {
  const [info, setInfo] = useState<FilePreview>();
  const [full, setFull] = useState(false);
  const path = file.path || '';

  useEffect(() => {
    let live = true;
    setInfo(undefined);
    void Promise.resolve(window.nimbus?.filePreview?.(path))
      .then((next) => live && setInfo(next ?? { exists: true, size: file.size ?? 0, kind: 'other', canOpen: false }))
      .catch(() => live && setInfo({ exists: false, size: 0, kind: 'other', canOpen: false }));
    return () => {
      live = false;
    };
  }, [path, file.size]);

  if (quietIfMissing && !info?.exists) return null;
  const Icon = iconOf(file.name, info);
  const missing = info?.exists === false;

  const run = async (action: 'openFile' | 'revealFile' | 'saveFile') => {
    const res = await window.nimbus?.[action]?.(path).catch((err: Error) => ({ ok: false as const, error: err.message }));
    if (res && !res.ok && 'error' in res && res.error) showToast({ text: res.error, tone: 'danger' });
    if (res?.ok && action === 'saveFile') showToast({ text: `Saved ${file.name}`, tone: 'success' });
  };

  return (
    <figure data-reply-file={file.name} className="w-full max-w-[460px] overflow-hidden rounded-2xl border-[0.8px] border-hairline bg-raised">
      {info?.image && (
        <button type="button" onClick={() => setFull(true)} aria-label={`View ${file.name}`} className="block w-full cursor-zoom-in bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
          <img src={info.image} alt={file.name} className="mx-auto block max-h-[320px] max-w-full object-contain" onError={() => setInfo({ ...info, image: undefined })} />
        </button>
      )}
      {info?.url && info.kind === 'video' && <video onError={() => setInfo({ ...info, url: undefined })} src={info.url} controls preload="metadata" aria-label={file.name} className="block max-h-[320px] w-full bg-black" />}
      {info?.url && info.kind === 'audio' && <audio src={info.url} controls preload="metadata" aria-label={file.name} className="block w-full px-4 pt-4" />}
      {extOf(file.name) === 'pdf' && info?.exists && !info.image && (
        <button type="button" onClick={() => setFull(true)} aria-label={`View ${file.name}`} className="block max-h-[320px] w-full cursor-zoom-in overflow-hidden bg-subtle empty:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
          <PdfPages path={path} only={1} />
        </button>
      )}
      {info?.text && (
        <button type="button" onClick={() => setFull(true)} aria-label={`View ${file.name}`} className="block w-full cursor-zoom-in border-b border-hairline bg-subtle text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
          <pre className="max-h-[140px] overflow-hidden whitespace-pre-wrap px-4 py-3 font-mono text-[12px] leading-relaxed text-fg-muted [overflow-wrap:anywhere]">{info.text.slice(0, 1500)}</pre>
        </button>
      )}
      <figcaption className="flex items-center gap-3 px-4 py-3">
        <Icon className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden />
        <div className="min-w-0 flex-1" title={path}>
          <div className="truncate text-[13px] font-medium text-fg">{file.name}</div>
          <div className="mt-0.5 text-[11.5px] text-fg-muted">
            {missing ? 'Moved or deleted' : info?.folder ? 'Folder' : [extOf(file.name).toUpperCase(), bytes(info?.size || file.size || 0)].filter(Boolean).join(' · ')}
          </div>
        </div>
        {info?.exists && (
          <div className="flex shrink-0 items-center gap-1">
            {info.viewable && !info.image && !info.text && <button type="button" onClick={() => setFull(true)} className={ACTION} aria-label={`View ${file.name}`}><Eye className="h-3.5 w-3.5" aria-hidden />View</button>}
            {info.canOpen && <button type="button" onClick={() => void run('openFile')} className={ACTION} aria-label={`Open ${file.name}`}><ExternalLink className="h-3.5 w-3.5" aria-hidden />Open</button>}
            {!info.folder && <button type="button" onClick={() => void run('saveFile')} className={ACTION} aria-label={`Download ${file.name}`}><Download className="h-3.5 w-3.5" aria-hidden />Download</button>}
            <button type="button" onClick={() => void run('revealFile')} className={ACTION} title="Show in folder" aria-label={`Show ${file.name} in its folder`}><FolderOpen className="h-3.5 w-3.5" aria-hidden /></button>
          </div>
        )}
      </figcaption>
      {full && info && <FileViewer name={file.name} path={path} info={info} onClose={() => setFull(false)} onOpen={() => void run('openFile')} onSave={() => void run('saveFile')} />}
    </figure>
  );
};
