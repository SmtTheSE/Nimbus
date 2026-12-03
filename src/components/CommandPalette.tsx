import React, { useEffect, useId, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Project, Thread } from '../types';
import { searchThreads, threadTitle, type ThreadMetadata } from '../threadMeta';

export interface PaletteCommand {
  id: string;
  label: string;
  detail?: string;
  disabled?: boolean;
  run: () => void | Promise<void>;
}
interface Props {
  open: boolean;
  onClose: () => void;
  commands: PaletteCommand[];
  threads: Thread[];
  projects: Project[];
  metadata: ThreadMetadata;
  disabled: boolean;
  onSelect: (thread: Thread) => Promise<void>;
  onError: (text: string) => void;
}

export function CommandPalette({ open, onClose, commands, threads, projects, metadata, disabled, onSelect, onError }: Props) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const results: PaletteCommand[] = [
    ...commands.filter((command) => words.every((word) => `${command.label} ${command.detail || ''}`.toLocaleLowerCase().includes(word))),
    ...searchThreads(threads, metadata, query).map((thread) => ({
      id: `chat:${thread.id}`,
      label: threadTitle(thread, metadata[thread.id]),
      detail: `${projects.find((project) => project.id === thread.projectId)?.name || 'Chat'}${metadata[thread.id]?.archived ? ' · Archived' : ''}`,
      disabled,
      run: () => onSelect(thread),
    })),
  ];
  const selected = Math.min(index, Math.max(0, results.length - 1));

  useEffect(() => {
    if (!open) return;
    setQuery(''); setIndex(0);
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.showModal();
    inputRef.current?.focus();
    return () => {
      dialogRef.current?.close();
      if (document.activeElement === document.body) previous?.focus();
    };
  }, [open]);
  useEffect(() => { dialogRef.current?.querySelector(`#${CSS.escape(`${listId}-${selected}`)}`)?.scrollIntoView({ block: 'nearest' }); }, [selected, query, listId]);

  const choose = (command?: PaletteCommand) => {
    if (!command || command.disabled) return;
    dialogRef.current?.close();
    onClose();
    requestAnimationFrame(() => { Promise.resolve().then(command.run).catch(() => onError('Could not complete that command. Try again.')); });
  };

  return <dialog ref={dialogRef} aria-label="Command palette" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }} className="fixed inset-0 m-auto w-[min(36rem,calc(100vw-2rem))] max-h-[75vh] overflow-hidden rounded-2xl border border-hairline bg-surface p-0 text-fg shadow-xl backdrop:bg-fg/20">
    <div className="flex items-center gap-3 border-b border-hairline px-4 py-3">
      <Search aria-hidden className="h-5 w-5 shrink-0 text-fg-muted" />
      <input ref={inputRef} role="combobox" aria-label="Search commands and chats" aria-autocomplete="list" aria-expanded={open} aria-controls={listId} aria-activedescendant={results.length ? `${listId}-${selected}` : undefined} value={query} onChange={(event) => { setQuery(event.target.value); setIndex(0); }} placeholder="Search commands and chats…" className="min-w-0 flex-1 bg-transparent py-1 text-base text-fg placeholder:text-fg-muted focus:outline-none" onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); choose(results[selected]); }
        else if (results.length && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          setIndex(event.key === 'Home' ? 0 : event.key === 'End' ? results.length - 1 : (selected + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
        }
      }} />
      <button type="button" aria-label="Close command palette" onClick={onClose} className="rounded-full p-1.5 text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"><X aria-hidden className="h-4 w-4" /></button>
    </div>
    <div id={listId} role="listbox" aria-label="Commands and chats" className="max-h-[50vh] overflow-y-auto p-2">
      {results.map((command, i) => <div key={command.id} id={`${listId}-${i}`} role="option" aria-selected={i === selected} aria-disabled={command.disabled} onMouseMove={() => setIndex(i)} onClick={() => choose(command)} className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm ${i === selected ? 'bg-accent-tint' : ''} ${command.disabled ? 'opacity-50' : ''}`}>
        <span className="min-w-0 truncate font-medium">{command.label}</span><span className="max-w-40 shrink-0 truncate text-xs text-fg-muted">{command.detail}</span>
      </div>)}
    </div>
    {!results.length && <p role="status" className="px-5 py-6 text-sm text-fg-muted">No matching commands or chats.</p>}
    <div className="border-t border-hairline px-4 py-2 text-xs text-fg-muted">Arrow keys to browse · Enter to choose · Esc to close</div>
  </dialog>;
}
