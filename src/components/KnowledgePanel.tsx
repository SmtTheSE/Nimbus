import { useRef, useState, type FormEvent } from 'react';
import { FileText, Folder, Link2, Paperclip, StickyNote, X } from 'lucide-react';
import { MAX_NOTE, MAX_NOTES, MAX_PATHS, readKept } from '../../shared/knowledge';
import type { Project } from '../types';

interface Props {
  project: Project;
  onUpdate: (patch: Partial<Project>) => void;
  /** Shows a kept folder in the file list. */
  onOpenPath: (path: string) => void;
}

const LINK = /^https?:\/\/\S+$/i;
const nameOf = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
const ROW = 'nimbus-enter-rise group/kept flex min-h-[34px] items-center gap-2.5 rounded-xl px-2.5 py-1.5 transition-colors duration-150 hover:bg-hover';

/** What a bot always has at hand: notes, links, files and folders, added in one box and removed with one click. */
export function KnowledgePanel({ project, onUpdate, onOpenPath }: Props) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const notes = project.knowledgeNotes || [];
  const paths = project.pinnedPaths || [];
  const used = notes.reduce((n, x) => n + x.content.length, 0);

  const addPaths = (added: string[]) => {
    const all = [...new Set([...paths, ...added.filter(Boolean)])];
    setError(all.length > MAX_PATHS ? `A bot can keep ${MAX_PATHS} files and folders. Remove one first.` : '');
    if (all.length > paths.length && all.length <= MAX_PATHS) onUpdate({ pinnedPaths: all });
  };
  const addFiles = (files: FileList | null) => {
    addPaths(Array.from(files ?? []).map((f) => {
      try {
        return window.nimbus?.pathForFile(f) || '';
      } catch {
        return '';
      }
    }));
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    const kept = readKept(text);
    if (!kept) return;
    if ('path' in kept) addPaths([kept.path]);
    else if (used + kept.content.length > MAX_NOTES) {
      setError('That is more than a bot can keep in mind. Add it as a file instead, or remove a note.');
      return;
    } else {
      setError('');
      onUpdate({ knowledgeNotes: [...notes, { id: `note_${Date.now()}`, ...kept }] });
    }
    setText('');
  };

  const remove = (label: string, onClick: () => void) => (
    <button
      type="button"
      aria-label={`Remove ${label}`}
      onClick={onClick}
      className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-full text-fg-faint opacity-0 transition hover:text-danger-text focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent group-hover/kept:opacity-100"
    >
      <X aria-hidden className="h-3.5 w-3.5" />
    </button>
  );

  return (
    <div
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); setDropping(true); } }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setDropping(false); addFiles(e.dataTransfer.files); }}
      className={`rounded-2xl transition-shadow ${dropping ? 'ring-2 ring-accent' : ''}`}
    >
      <p className="px-2.5 pb-2 text-[12px] leading-snug text-fg-muted">What you add here, {project.name} has at hand in every chat.</p>
      <ul>
        {notes.map((n) => (
          <li key={n.id} className={ROW}>
            {LINK.test(n.content.trim()) ? <Link2 aria-hidden className="h-4 w-4 shrink-0 text-fg-muted" /> : <StickyNote aria-hidden className="h-4 w-4 shrink-0 text-fg-muted" />}
            <span className="min-w-0 flex-1 truncate text-[13px] text-fg" title={n.content}>{n.title}</span>
            {remove(n.title, () => onUpdate({ knowledgeNotes: notes.filter((x) => x.id !== n.id) }))}
          </li>
        ))}
        {paths.map((p) => {
          const file = /\.[a-z0-9]{1,8}$/i.test(nameOf(p));
          const Icon = file ? FileText : Folder;
          return (
            <li key={p} className={ROW}>
              <Icon aria-hidden className="h-4 w-4 shrink-0 text-fg-muted" />
              {file ? (
                <span className="min-w-0 flex-1 truncate text-[13px] text-fg" title={p}>{nameOf(p)}</span>
              ) : (
                <button type="button" title={p} onClick={() => onOpenPath(p)} className="min-w-0 flex-1 cursor-pointer truncate rounded text-left text-[13px] text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">{nameOf(p)}</button>
              )}
              {remove(nameOf(p), () => onUpdate({ pinnedPaths: paths.filter((x) => x !== p) }))}
            </li>
          );
        })}
      </ul>
      <form onSubmit={add} className="mt-1.5 flex items-end gap-1 rounded-2xl bg-input py-1 pl-3 pr-1 focus-within:ring-2 focus-within:ring-accent-tint">
        <textarea
          value={text}
          rows={1}
          maxLength={MAX_NOTE}
          aria-label={`Something for ${project.name} to keep`}
          placeholder="A note, link or folder path"
          onChange={(e) => { setText(e.target.value); setError(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) add(e); }}
          className="max-h-32 min-h-8 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[13px] leading-5 text-fg [field-sizing:content] placeholder:text-fg-faint focus:outline-none"
        />
        {text.trim() ? (
          <button type="submit" className="h-8 shrink-0 cursor-pointer rounded-full px-3 text-[12.5px] font-medium text-accent-text hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Add</button>
        ) : (
          <button type="button" aria-label="Add files" title="Add files" onClick={() => picker.current?.click()} className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <Paperclip aria-hidden className="h-4 w-4" />
          </button>
        )}
        <input ref={picker} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
      </form>
      {error && <p role="alert" className="px-2.5 pt-2 text-[12px] text-danger-text">{error}</p>}
    </div>
  );
}
