import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, ExternalLink, File, Folder, X } from 'lucide-react';
import type { FilePreview, FileView } from '../../shared/output-files.ts';
import { MarkdownLite } from './MarkdownLite';
import { ACTION, bytes } from './ReplyFile';

const NOTE = 'px-6 py-10 text-center text-[13px] text-fg-muted';

/** A file, full window: the picture, or what is inside the document. */
export function FileViewer({ name, path, info, onClose, onOpen, onSave }: { name: string; path: string; info: FilePreview; onClose: () => void; onOpen: () => void; onSave: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<FileView>();
  const inside = Boolean(info.viewable);

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  useEffect(() => {
    if (!inside) return;
    let live = true;
    void Promise.resolve(window.nimbus?.fileView?.(path))
      .then((next) => live && setView(next ?? { type: 'none', why: 'Update Nimbus to see inside this file.' }))
      .catch(() => live && setView({ type: 'none', why: 'This file could not be read.' }));
    return () => {
      live = false;
    };
  }, [inside, path]);

  const picture = info.image && <img src={info.image} alt={name} className="mx-auto block max-h-[calc(92vh-96px)] max-w-full object-contain" />;
  return createPortal(
    <dialog
      ref={ref}
      aria-label={name}
      onClose={onClose}
      onKeyDown={(e) => e.key === 'Escape' && e.stopPropagation()}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      className="m-auto max-h-[92vh] max-w-[92vw] overflow-hidden rounded-2xl border border-hairline bg-surface p-0 text-fg [-webkit-app-region:no-drag] backdrop:bg-black/60"
    >
      <div className="flex items-center gap-2 border-b border-hairline py-2 pl-4 pr-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{name}</span>
        {info.canOpen && <button type="button" onClick={onOpen} className={ACTION}><ExternalLink className="h-3.5 w-3.5" aria-hidden />Open</button>}
        {!info.folder && <button type="button" onClick={onSave} className={ACTION}><Download className="h-3.5 w-3.5" aria-hidden />Download</button>}
        <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className={ACTION}><X className="h-4 w-4" aria-hidden /></button>
      </div>
      <div data-file-view={view?.type} className={`max-h-[calc(92vh-46px)] overflow-auto ${inside ? 'min-h-[200px] w-[min(900px,92vw)]' : ''}`}>
        {!inside ? picture : !view ? picture || <p className={NOTE}>Opening…</p> : view.type === 'none' && info.image ? picture : <Contents view={view} name={name} path={path} />}
      </div>
    </dialog>,
    document.body,
  );
}

const More: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="px-4 py-3 text-[12px] text-fg-muted">{children}</p>;

function Contents({ view, name, path }: { view: FileView; name: string; path: string }) {
  switch (view.type) {
    case 'pdf':
      return <PdfPages path={path} data={view.bytes} />;
    case 'sheets':
      return <Sheets sheets={view.sheets} />;
    case 'doc':
      return view.blocks.length ? <Doc blocks={view.blocks} /> : <p className={NOTE}>There is no text in this file.</p>;
    case 'list':
      return <List entries={view.entries} total={view.total} />;
    case 'markdown':
      return (
        <div className="px-6 py-5">
          <MarkdownLite content={view.text} whole />
          {view.truncated && <More>Open the file to see the rest.</More>}
        </div>
      );
    case 'html':
      // Drawn without scripts and without the network: a file a bot wrote must not be able to do anything here
      return (
        <>
          <iframe title={name} sandbox="" srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">${view.text}`} className="block h-[calc(92vh-90px)] w-full border-0 bg-white" />
          <More>Buttons and online pictures only work when you open the file.</More>
        </>
      );
    case 'text':
      return (
        <pre className="whitespace-pre-wrap p-4 font-mono text-[13px] leading-relaxed [overflow-wrap:anywhere]">
          {view.text}
          {view.truncated ? '\n\n… Open the file to see the rest.' : ''}
        </pre>
      );
    default:
      return <p className={NOTE}>{view.why}</p>;
  }
}

function Table({ rows, head }: { rows: string[][]; head?: boolean }) {
  const wide = Math.max(0, ...rows.map((r) => r.length));
  const cells = (r: string[]) => Array.from({ length: wide }, (_, i) => r[i] ?? '');
  const body = head ? rows.slice(1) : rows;
  return (
    <table className="w-full border-collapse text-left text-[13px]">
      {head && rows[0] && (
        <thead>
          <tr>{cells(rows[0]).map((c, i) => <th key={i} className="sticky top-0 whitespace-nowrap border-b border-hairline bg-raised px-3 py-2 font-semibold">{c}</th>)}</tr>
        </thead>
      )}
      <tbody>
        {body.map((r, i) => (
          <tr key={i} className="border-b border-hairline">{cells(r).map((c, j) => <td key={j} className="max-w-[360px] whitespace-pre-wrap px-3 py-1.5 align-top [overflow-wrap:anywhere]">{c}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

function Sheets({ sheets }: { sheets: Extract<FileView, { type: 'sheets' }>['sheets'] }) {
  const [at, setAt] = useState(0);
  const sheet = sheets[at];
  if (!sheet?.rows.length && sheets.length < 2) return <p className={NOTE}>This sheet is empty.</p>;
  return (
    <>
      {sheets.length > 1 && (
        <div className="flex flex-wrap gap-1 px-3 py-2">
          {sheets.map((s, i) => (
            <button key={i} type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={`${ACTION} ${i === at ? 'bg-hover text-fg' : ''}`}>{s.name || `Sheet ${i + 1}`}</button>
          ))}
        </div>
      )}
      {sheet.rows.length ? <Table rows={sheet.rows} head /> : <p className={NOTE}>This sheet is empty.</p>}
      {sheet.truncated && <More>Showing the first {sheet.rows.length} rows. Open the file to see the rest.</More>}
    </>
  );
}

function Doc({ blocks }: { blocks: Extract<FileView, { type: 'doc' }>['blocks'] }) {
  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-3 px-6 py-6 text-[14px] leading-relaxed [overflow-wrap:anywhere]">
      {blocks.map((b, i) => {
        if (b.t === 'img') return <img key={i} src={b.src} alt="" className="max-h-[70vh] max-w-full self-start rounded-lg object-contain" />;
        if (b.t === 'table') return <div key={i} className="overflow-x-auto rounded-lg border border-hairline"><Table rows={b.rows} /></div>;
        if (b.t === 'slide') return <div key={i} className={`text-[12px] font-medium text-fg-muted ${i ? 'mt-4 border-t border-hairline pt-4' : ''}`}>{b.text}</div>;
        if (b.t === 'h') return <h3 key={i} className={`font-semibold ${b.level <= 1 ? 'mt-2 text-[20px]' : b.level === 2 ? 'mt-2 text-[17px]' : 'text-[15px]'}`}>{b.text}</h3>;
        return <p key={i} className={`whitespace-pre-wrap ${b.t === 'li' ? 'flex gap-2 pl-2 before:content-["•"]' : ''}`}>{b.t === 'li' ? <span>{b.text}</span> : b.text}</p>;
      })}
    </div>
  );
}

function List({ entries, total }: { entries: { name: string; size?: number }[]; total: number }) {
  if (!entries.length) return <p className={NOTE}>There is nothing in it.</p>;
  return (
    <>
      <ul className="px-2 py-2">
        {entries.map((e, i) => {
          const Icon = e.name.endsWith('/') ? Folder : File;
          return (
            <li key={i} className="flex items-center gap-3 px-3 py-1.5 text-[13px]">
              <Icon className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden />
              <span className="min-w-0 flex-1 truncate" title={e.name}>{e.name.replace(/\/$/, '')}</span>
              {e.size !== undefined && <span className="shrink-0 text-[12px] text-fg-muted">{bytes(e.size)}</span>}
            </li>
          );
        })}
      </ul>
      {total > entries.length && <More>And {total - entries.length} more.</More>}
    </>
  );
}

type Pdf = import('pdfjs-dist').PDFDocumentProxy;

async function loadPdf(data: Uint8Array) {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs.getDocument({ data, isEvalSupported: false } as Parameters<typeof pdfjs.getDocument>[0]);
}

/** The pages of a PDF, each drawn when it is scrolled to. */
export function PdfPages({ path, data, only }: { path: string; data?: Uint8Array; only?: number }) {
  const [pdf, setPdf] = useState<Pdf>();
  const [ratio, setRatio] = useState(1.414);
  const [failed, setFailed] = useState('');

  useEffect(() => {
    let live = true;
    let task: Awaited<ReturnType<typeof loadPdf>> | undefined;
    void (async () => {
      const view = data ? ({ type: 'pdf', bytes: data } as const) : await window.nimbus?.fileView?.(path);
      if (view?.type !== 'pdf' || !live) return;
      // A copy: PDF.js takes the bytes over
      task = await loadPdf(view.bytes.slice());
      if (!live) return void task.destroy();
      const doc = await task.promise;
      const first = (await doc.getPage(1)).getViewport({ scale: 1 });
      if (!live) return;
      setRatio(first.height / first.width);
      setPdf(doc);
    })().catch((err: Error) => live && setFailed(err.name === 'PasswordException' ? 'This PDF is locked with a password. Open it to type the password.' : 'This PDF could not be shown. Open it instead.'));
    return () => {
      live = false;
      void task?.destroy();
    };
  }, [path, data]);

  if (only) return pdf ? <PdfPage pdf={pdf} n={1} ratio={ratio} /> : null;
  if (failed) return <p className={NOTE}>{failed}</p>;
  if (!pdf) return <p className={NOTE}>Opening…</p>;
  return (
    <div className="flex flex-col gap-3 bg-subtle p-3">
      {Array.from({ length: pdf.numPages }, (_, i) => <PdfPage key={i} pdf={pdf} n={i + 1} ratio={ratio} />)}
    </div>
  );
}

function PdfPage({ pdf, n, ratio }: { pdf: Pdf; n: number; ratio: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let job: { cancel: () => void } | undefined;
    let live = true;
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      void (async () => {
        const page = await pdf.getPage(n);
        if (!live) return;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(3, (canvas.clientWidth / base.width) * window.devicePixelRatio) });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.style.aspectRatio = `${base.width} / ${base.height}`;
        const render = page.render({ canvas, viewport });
        job = render;
        await render.promise;
      })().catch(() => {});
    }, { rootMargin: '400px' });
    seen.observe(canvas);
    return () => {
      live = false;
      seen.disconnect();
      job?.cancel();
    };
  }, [pdf, n]);
  return <canvas ref={ref} role="img" aria-label={`Page ${n}`} style={{ aspectRatio: `1 / ${ratio}` }} className="block w-full bg-white" />;
}
