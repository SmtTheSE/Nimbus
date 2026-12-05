import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, Paperclip, Plus, Sparkles, Square, X } from 'lucide-react';
import { DictateButton } from './DictateButton';
import type { BotSkill, FileAttachment, ModelOption } from '../types';
import { matchSlashSuggestions } from '../../shared/skill-slash.ts';

interface Props {
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  botName: string;
  files: FileAttachment[];
  onFiles: (files: FileList | null) => void;
  onRemoveFile: (index: number) => void;
  running: boolean;
  dragging: boolean;
  onSend: () => void;
  onStop: () => void;
  model: string;
  models: Pick<ModelOption, 'id' | 'label'>[];
  onModelChange: (model: string) => void;
  modelBusy: boolean;
}

const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-input';
const iconButton = `flex h-[var(--d-row-h)] w-[var(--d-row-h)] shrink-0 items-center justify-center rounded-full nimbus-density-transition transition hover:bg-hover active:scale-95 ${focus}`;

function ModelPicker({ model, models, onModelChange, running, modelBusy }: Pick<Props, 'model' | 'models' | 'onModelChange' | 'running' | 'modelBusy'>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const options = models.some((option) => option.id === model) ? models : [{ id: model, label: model || 'Default model' }, ...models];
  const selectedIndex = Math.max(0, options.findIndex((option) => option.id === model));
  const disabled = running || modelBusy;

  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => { if (!wrapRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [open]);
  useEffect(() => { if (open) itemRefs.current[activeIndex]?.focus(); }, [open, activeIndex]);

  const close = () => { setOpen(false); buttonRef.current?.focus(); };
  const openMenu = () => { if (!disabled) { setActiveIndex(selectedIndex); setOpen(true); } };
  const choose = (id: string) => { if (!disabled) { close(); if (id !== model) onModelChange(id); } };
  const hints: Record<string, string> = { auto: 'Picks the model for each task', fast: 'Quickest replies', max: 'Strongest reasoning' };

  return <div ref={wrapRef} className="relative min-w-0 max-w-56" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
  }}>
    <button ref={buttonRef} type="button" aria-label="Model or tier" title="Choose the model or routing tier" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} disabled={disabled} onClick={() => open ? close() : openMenu()} onKeyDown={(event) => {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); openMenu(); }
    }} className={`inline-flex h-8 max-w-full items-center gap-2 rounded-full border border-hairline bg-raised px-3 text-xs font-medium text-fg-muted hover:bg-hover hover:text-fg disabled:opacity-50 ${focus}`}>
      <span className="truncate">{options[selectedIndex]?.label}</span><ChevronDown aria-hidden className={`h-3 w-3 shrink-0 ${open ? 'rotate-180' : ''}`} />
    </button>
    {open && <div id={menuId} role="menu" aria-label="Model or tier" onMouseLeave={() => setActiveIndex(selectedIndex)} onKeyDown={(event) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(options[activeIndex]?.id ?? model); }
      else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        setActiveIndex((i) => event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (i + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
      }
    }} className="nimbus-rollout absolute bottom-full left-0 z-50 mb-2 max-h-[min(50vh,24rem)] w-64 max-w-[calc(100vw-3rem)] overflow-y-auto rounded-2xl border border-hairline bg-surface p-1.5 text-fg shadow-lg">
      {options.map((option, i) => <button key={option.id} ref={(element) => { itemRefs.current[i] = element; }} type="button" role="menuitemradio" aria-checked={option.id === model} tabIndex={i === activeIndex ? 0 : -1} onFocus={() => setActiveIndex(i)} onMouseMove={() => setActiveIndex(i)} onClick={() => choose(option.id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${i === activeIndex ? 'bg-accent-tint' : ''}`}>
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{hints[option.id] ? option.id[0].toUpperCase() + option.id.slice(1) : option.label}</span><span className="block truncate text-xs text-fg-muted">{hints[option.id] || `Use ${option.label}`}</span></span>
        {option.id === model && <Check aria-hidden className="h-4 w-4 shrink-0 text-accent-text" />}
      </button>)}
    </div>}
  </div>;
}

export function Composer({ inputRef, value, onChange, botName, files, onFiles, onRemoveFile, running, dragging, onSend, onStop, model, models, onModelChange, modelBusy }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [skills, setSkills] = useState<Pick<BotSkill, 'name' | 'description'>[]>([]);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);

  useEffect(() => {
    window.nimbus?.listSkills?.().then((list) => Array.isArray(list) && setSkills(list)).catch(() => {});
  }, []);

  useEffect(() => {
    if (/^\/[a-z0-9_-]*$/i.test(value)) {
      setSlashDismissed(false);
      if (value === '/') {
        window.nimbus?.listSkills?.().then((list) => Array.isArray(list) && setSkills(list)).catch(() => {});
      }
    }
  }, [value]);

  const slashSuggestions = useMemo(
    () => (running || slashDismissed ? [] : matchSlashSuggestions(value, skills)),
    [running, slashDismissed, value, skills],
  );

  useEffect(() => {
    setSlashIndex(0);
  }, [slashSuggestions.length, value]);

  const applySlash = (command: string) => {
    onChange(`${command} `);
    setSlashDismissed(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const resize = () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
      input.style.overflowY = input.scrollHeight > 160 ? 'auto' : 'hidden';
    };
    resize();
    if (typeof ResizeObserver === 'undefined') return;
    let width = input.clientWidth;
    const observer = new ResizeObserver(() => {
      if (input.clientWidth !== width) { width = input.clientWidth; resize(); }
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [value, inputRef]);

<<<<<<< HEAD
  return <form aria-label="Message composer" onSubmit={(event) => { event.preventDefault(); if (!running && !modelBusy && (value.trim() || files.length)) onSend(); }} className={`nimbus-composer-form nimbus-density-transition rounded-[24px] border bg-surface shadow-[0_2px_10px_rgba(15,23,42,0.05)] transition-[border-color,box-shadow] focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-tint ${dragging ? 'border-accent ring-2 ring-accent-tint' : 'border-hairline'}`}>
=======
  return <form aria-label="Message composer" onSubmit={(event) => { event.preventDefault(); if (!running && !modelBusy && (value.trim() || files.length)) onSend(); }} className={`nimbus-composer-form nimbus-density-transition relative border bg-input transition-[border-color,box-shadow] focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-tint ${dragging ? 'border-accent ring-2 ring-accent-tint' : 'border-hairline'}`}>
    {slashSuggestions.length > 0 && (
      <div role="listbox" aria-label="Slash skills and commands" className="nimbus-rollout absolute bottom-full left-0 right-0 z-50 mb-2 max-h-60 overflow-y-auto rounded-2xl border border-hairline bg-surface p-1.5 text-fg shadow-lg">
        {slashSuggestions.map((item, idx) => (
          <button
            key={item.command}
            type="button"
            role="option"
            aria-selected={idx === slashIndex}
            onMouseEnter={() => setSlashIndex(idx)}
            onMouseDown={(e) => { e.preventDefault(); applySlash(item.command); }}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition cursor-pointer ${idx === slashIndex ? 'bg-accent-tint text-fg' : 'text-fg hover:bg-hover'}`}
          >
            <Sparkles aria-hidden className="h-3.5 w-3.5 shrink-0 text-accent-text" />
            <span className="font-mono font-semibold text-accent-text">{item.command}</span>
            <span className="min-w-0 flex-1 truncate text-fg-muted">{item.description}</span>
          </button>
        ))}
      </div>
    )}
>>>>>>> origin/main
    <input ref={fileRef} type="file" multiple className="hidden" onChange={(event) => { onFiles(event.target.files); event.target.value = ''; }} />
    {files.length > 0 && <ul aria-label="Attachments" className="mb-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto px-1">
      {files.map((file, index) => <li key={`${file.name}-${index}`} className="flex max-w-full items-center gap-1.5 rounded-full border border-hairline bg-raised py-1 pl-2.5 pr-1 text-xs text-fg">
        <Paperclip aria-hidden className="h-3.5 w-3.5 shrink-0 text-fg-muted" /><span className="max-w-44 truncate" title={file.name}>{file.name}</span>
        <button type="button" aria-label={`Remove ${file.name}`} onClick={() => onRemoveFile(index)} className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg ${focus}`}><X aria-hidden className="h-3.5 w-3.5" /></button>
      </li>)}
    </ul>}
    {dragging && <p role="status" className="mb-2 px-2 text-sm text-accent-text">Drop files to attach</p>}
    <div className="nimbus-composer-body">
      <textarea ref={inputRef} rows={1} value={value} onChange={(event) => onChange(event.target.value)} aria-label={`Message ${botName}`} placeholder={`Message ${botName} (or type / for skills)`} title="Enter to send · Shift+Enter for a new line · / for skills" onKeyDown={(event) => {
        if (slashSuggestions.length > 0 && !event.nativeEvent.isComposing) {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setSlashIndex((i) => (i + 1) % slashSuggestions.length);
            return;
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            setSlashIndex((i) => (i - 1 + slashSuggestions.length) % slashSuggestions.length);
            return;
          }
          if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) {
            event.preventDefault();
            applySlash(slashSuggestions[slashIndex]?.command || slashSuggestions[0].command);
            return;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            setSlashDismissed(true);
            return;
          }
        }
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !running) {
          event.preventDefault();
          if (!modelBusy && (value.trim() || files.length)) onSend();
        }
      }} className="nimbus-composer-input nimbus-density-transition block min-h-7 max-h-40 w-full resize-none bg-transparent px-2 py-1 text-[var(--d-text)] leading-[var(--d-leading)] text-fg placeholder:text-fg-muted focus:outline-none" />
      <div className="nimbus-composer-toolbar">
        <div className="nimbus-composer-left flex min-w-0 items-center gap-1.5">
          <button type="button" onClick={() => fileRef.current?.click()} aria-label="Attach file" title="Attach files" className={`${iconButton} border border-hairline bg-surface text-fg-muted hover:text-fg`}><Plus aria-hidden className="h-[var(--d-icon)] w-[var(--d-icon)]" /></button>
          <ModelPicker model={model} models={models} onModelChange={onModelChange} running={running} modelBusy={modelBusy} />
        </div>
        <div className="nimbus-composer-right relative flex shrink-0 items-center gap-1">
          <DictateButton inputRef={inputRef} className={`${iconButton} text-fg-muted hover:text-fg`} />
          {running ? <button type="button" onClick={onStop} aria-label="Stop" title="Stop reply" className={`flex h-[var(--d-row-h)] w-[var(--d-row-h)] shrink-0 items-center justify-center rounded-full nimbus-brand-running nimbus-density-transition text-on-accent shadow-xs transition hover:opacity-90 active:scale-95 ${focus}`}><Square aria-hidden className="h-3.5 w-3.5 fill-current" /></button> : <button type="submit" disabled={modelBusy || (!value.trim() && !files.length)} aria-label="Send" title="Send message" className={`flex h-[var(--d-row-h)] w-[var(--d-row-h)] shrink-0 items-center justify-center rounded-full bg-fg text-canvas nimbus-density-transition transition hover:opacity-90 active:scale-95 disabled:bg-subtle disabled:text-fg-muted disabled:opacity-60 ${focus}`}><ArrowUp aria-hidden className="h-[var(--d-icon)] w-[var(--d-icon)] stroke-[1.75]" /></button>}
        </div>
      </div>
    </div>
  </form>;
}
