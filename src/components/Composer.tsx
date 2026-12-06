import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, Clock, CornerDownRight, MonitorPlay, Paperclip, Pause, Pencil, Play, Plus, Sparkles, Square, X } from 'lucide-react';
import { DictateButton } from './DictateButton';
import { appendTranscript } from '../../shared/prompt-voice.ts';
import type { BotSkill, FileAttachment, ModelOption, TeachSessionStatus } from '../types';
import type { QueuedMessage } from '../lib/turnControls';
import { matchSlashSuggestions } from '../../shared/skill-slash.ts';

interface Props {
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  botName: string;
  files: FileAttachment[];
  onFiles: (files: FileList | null) => void;
  /** Files pasted with no text (a screenshot, a copied picture). */
  onPasteFiles?: (files: File[]) => void;
  onRemoveFile: (index: number) => void;
  running: boolean;
  /** Show a Stop control even when the composer is free (background lead run). */
  canStop?: boolean;
  dragging: boolean;
  onSend: () => void;
  onSteer?: () => void;
  onQueue?: () => void;
  onSteerQueued?: (id: string, text: string) => void;
  onStop: () => void;
  queue?: QueuedMessage[];
  onEditQueued?: (id: string, nextText: string) => void;
  onRemoveQueued?: (id: string) => void;
  pausedQueuePrompt?: boolean;
  onSendQueuedNow?: () => void;
  onClearQueue?: () => void;
  model: string;
  models: Pick<ModelOption, 'id' | 'label'>[];
  onModelChange: (model: string) => void;
  modelBusy: boolean;
  onTeachTask?: () => void;
  teachStatus?: TeachSessionStatus | null;
  onTeachPauseToggle?: () => void;
  onTeachStop?: () => void;
  onTeachCancel?: () => void;
  skillsVersion?: number;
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

function ComposerPlusMenu({
  onAttachClick,
  onTeachTask,
  teachingActive,
  disabled,
}: {
  onAttachClick: () => void;
  onTeachTask?: () => void;
  teachingActive: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();

  const items = [
    {
      id: 'attach',
      label: 'Attach files',
      Icon: Paperclip,
      action: onAttachClick,
      highlight: false,
    },
    ...(onTeachTask
      ? [
          {
            id: 'teach',
            label: teachingActive ? 'Stop teaching' : 'Teach a task',
            Icon: teachingActive ? Square : MonitorPlay,
            action: onTeachTask,
            highlight: teachingActive,
          },
        ]
      : []),
  ];

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [open]);

  useEffect(() => {
    if (open) itemRefs.current[activeIndex]?.focus();
  }, [open, activeIndex]);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const choose = (index: number) => {
    const item = items[index];
    setOpen(false);
    item?.action();
  };

  return (
    <div
      ref={wrapRef}
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-label="Add files or teach a task"
        title="Attach files or teach a task"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (open) {
            close();
          } else {
            setActiveIndex(0);
            setOpen(true);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            setActiveIndex(0);
            setOpen(true);
          }
        }}
        className={`${iconButton} text-fg-muted hover:text-fg ${open ? 'bg-hover text-fg' : ''} cursor-pointer`}
      >
        <Plus aria-hidden className={`h-[var(--d-icon)] w-[var(--d-icon)] transition-transform ${open ? 'rotate-45' : ''}`} />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Composer actions"
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              close();
            } else if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              choose(activeIndex);
            } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
              event.preventDefault();
              setActiveIndex((i) =>
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? items.length - 1
                    : (i + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length,
              );
            }
          }}
          className="nimbus-rollout absolute bottom-full left-0 z-50 mb-2 w-52 max-w-[calc(100vw-3rem)] rounded-2xl border border-hairline bg-surface p-1.5 text-fg shadow-lg"
        >
          {items.map((item, i) => {
            const Icon = item.Icon;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
                type="button"
                role="menuitem"
                tabIndex={i === activeIndex ? 0 : -1}
                onFocus={() => setActiveIndex(i)}
                onMouseMove={() => setActiveIndex(i)}
                onClick={() => choose(i)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium outline-none transition cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
                  i === activeIndex ? 'bg-accent-tint' : 'hover:bg-hover'
                } ${item.highlight ? 'text-danger-text' : 'text-fg'}`}
              >
                <Icon aria-hidden className={`h-4 w-4 shrink-0 ${item.highlight ? 'fill-current text-danger-text' : 'text-fg-muted'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function formatTeachElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function Composer({
  inputRef,
  value,
  onChange,
  botName,
  files,
  onFiles,
  onPasteFiles,
  onRemoveFile,
  running,
  canStop,
  dragging,
  onSend,
  onSteer,
  onQueue,
  onSteerQueued,
  onStop,
  queue = [],
  onEditQueued,
  onRemoveQueued,
  pausedQueuePrompt = false,
  onSendQueuedNow,
  onClearQueue,
  model,
  models,
  onModelChange,
  modelBusy,
  onTeachTask,
  teachStatus,
  onTeachPauseToggle,
  onTeachStop,
  onTeachCancel,
  skillsVersion = 0,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const queueEditRef = useRef<HTMLInputElement>(null);
  const [skills, setSkills] = useState<Pick<BotSkill, 'name' | 'description'>[]>([]);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [queueExpanded, setQueueExpanded] = useState(false);
  const [editingQueueId, setEditingQueueId] = useState<string | null>(null);
  const [editingQueueText, setEditingQueueText] = useState('');

  useEffect(() => {
    window.nimbus?.listSkills?.().then((list) => Array.isArray(list) && setSkills(list)).catch(() => {});
  }, [skillsVersion]);

  useEffect(() => {
    if (/^\/[a-z0-9_-]*$/i.test(value)) {
      setSlashDismissed(false);
      if (value === '/') {
        window.nimbus?.listSkills?.().then((list) => Array.isArray(list) && setSkills(list)).catch(() => {});
      }
    }
  }, [value]);

  useEffect(() => {
    if (queue.length <= 1) setQueueExpanded(false);
    if (editingQueueId && !queue.some((item) => item.id === editingQueueId)) {
      setEditingQueueId(null);
      setEditingQueueText('');
    }
  }, [queue, editingQueueId]);

  useEffect(() => {
    if (editingQueueId) {
      queueEditRef.current?.focus();
      queueEditRef.current?.select();
    }
  }, [editingQueueId]);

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

  const hasText = Boolean(value.trim());
  const canSendIdle = !running && !modelBusy && (hasText || files.length > 0);
  const canQueueWhileRunning = running && hasText;

  const startQueueEdit = (item: QueuedMessage) => {
    setEditingQueueId(item.id);
    setEditingQueueText(item.text);
  };

  const closeQueueEdit = () => {
    setEditingQueueId(null);
    setEditingQueueText('');
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const saveQueueEdit = (id: string) => {
    const trimmed = editingQueueText.trim();
    if (!trimmed) {
      onRemoveQueued?.(id);
    } else {
      onEditQueued?.(id, trimmed);
    }
    setEditingQueueId(null);
    setEditingQueueText('');
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const renderQueueItemRow = (item: QueuedMessage, showPrefixLabel: boolean) => {
    const isEditing = editingQueueId === item.id;
    return (
      <div
        key={item.id}
        data-queue-chip={item.id}
        className="nimbus-queue-chip flex min-h-8 w-full items-center gap-2 rounded-2xl border border-hairline bg-surface px-3 py-1 text-[13px] text-fg shadow-xs"
      >
        <Clock aria-hidden className="h-3.5 w-3.5 shrink-0 text-accent-text" />
        {showPrefixLabel && (
          <span className="shrink-0 text-xs font-medium text-fg-muted">Up next</span>
        )}
        {isEditing ? (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <input
              ref={queueEditRef}
              type="text"
              aria-label="Edit queued message"
              value={editingQueueText}
              onChange={(event) => setEditingQueueText(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  closeQueueEdit();
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  event.stopPropagation();
                  saveQueueEdit(item.id);
                }
              }}
              className="min-w-0 flex-1 rounded-lg border border-accent bg-input px-2 py-0.5 text-[13px] text-fg focus:outline-none"
            />
            <button
              type="button"
              onClick={() => saveQueueEdit(item.id)}
              aria-label="Save queued message"
              title="Save (Enter)"
              className={`inline-flex h-6 items-center rounded-full bg-accent px-2.5 text-xs font-medium text-on-accent transition hover:opacity-90 cursor-pointer ${focus}`}
            >
              Save
            </button>
            <button
              type="button"
              onClick={closeQueueEdit}
              aria-label="Cancel editing queued message"
              title="Cancel (Esc)"
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg cursor-pointer ${focus}`}
            >
              <X aria-hidden className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => startQueueEdit(item)}
              title={`Click to edit: ${item.text}`}
              className={`min-w-0 flex-1 truncate rounded-md px-1 py-0.5 text-left text-[13px] text-fg transition hover:bg-hover cursor-text ${focus}`}
            >
              {item.text}
            </button>
            <div className="flex shrink-0 items-center gap-1">
              {running && onSteerQueued && (
                <button
                  type="button"
                  onClick={() => onSteerQueued(item.id, item.text)}
                  title="Steer the current reply with this message now"
                  className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-accent-tint px-2.5 text-[11.5px] font-medium text-accent-text transition hover:opacity-90 active:scale-95 cursor-pointer ${focus}`}
                >
                  <CornerDownRight aria-hidden className="h-3 w-3 stroke-[1.75]" />
                  <span>Steer now</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => startQueueEdit(item)}
                aria-label="Edit queued message"
                title="Edit"
                className={`flex h-6 w-6 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg cursor-pointer ${focus}`}
              >
                <Pencil aria-hidden className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onRemoveQueued?.(item.id)}
                aria-label="Remove queued message"
                title="Remove"
                className={`flex h-6 w-6 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg cursor-pointer ${focus}`}
              >
                <X aria-hidden className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="mx-auto w-full max-w-[640px] space-y-1.5">
      {(teachStatus?.state === 'recording' || teachStatus?.state === 'paused') && (
        <div
          role="status"
          aria-label="Teaching task recording status"
          className="flex min-h-9 w-full items-center justify-between gap-2 rounded-2xl border border-hairline bg-surface px-3 py-1.5 text-xs text-fg shadow-xs"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                teachStatus.state === 'paused' ? 'bg-warning' : 'bg-danger animate-pulse'
              }`}
              aria-hidden
            />
            <span className="truncate font-medium">
              {teachStatus.state === 'paused' ? 'Paused teaching' : teachStatus.title || 'Teaching a task'}
            </span>
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-fg-muted">
              {formatTeachElapsed(teachStatus.elapsedMs)} · {teachStatus.eventCount} step{teachStatus.eventCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onTeachPauseToggle && (
              <button
                type="button"
                onClick={onTeachPauseToggle}
                className="inline-flex h-6 items-center gap-1 rounded-full border border-hairline bg-raised px-2.5 text-[11px] font-medium text-fg hover:bg-hover cursor-pointer"
              >
                {teachStatus.state === 'paused' ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                <span>{teachStatus.state === 'paused' ? 'Resume' : 'Pause'}</span>
              </button>
            )}
            {onTeachStop && (
              <button
                type="button"
                onClick={onTeachStop}
                className="inline-flex h-6 items-center gap-1 rounded-full bg-danger px-2.5 text-[11px] font-semibold text-on-accent hover:opacity-90 cursor-pointer"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>Stop &amp; review</span>
              </button>
            )}
            {onTeachCancel && (
              <button
                type="button"
                onClick={onTeachCancel}
                aria-label="Cancel teaching"
                title="Cancel teaching"
                className="flex h-6 w-6 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Up next queue chips — full width, 32px tall, with Steer now + inline edit + remove */}
      {queue.length > 0 && (
        <div role="region" aria-label="Queued messages" className="w-full space-y-1">
          {pausedQueuePrompt && !running && (
            <div
              role="status"
              className="flex min-h-8 w-full items-center justify-between gap-2 rounded-2xl border border-hairline bg-surface px-3 py-1 text-[13px] text-fg"
            >
              <span className="flex items-center gap-1.5 text-fg-muted">
                <Clock aria-hidden className="h-3.5 w-3.5 shrink-0 text-accent-text" />
                <span>Send queued?</span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSendQueuedNow?.()}
                  className={`rounded-full bg-accent px-2.5 py-0.5 text-xs font-medium text-on-accent transition hover:opacity-90 cursor-pointer ${focus}`}
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => onClearQueue?.()}
                  className={`rounded-full border border-hairline bg-raised px-2.5 py-0.5 text-xs font-medium text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer ${focus}`}
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {queue.length === 1 ? (
            renderQueueItemRow(queue[0], true)
          ) : !queueExpanded ? (
            <button
              type="button"
              aria-expanded={false}
              onClick={() => setQueueExpanded(true)}
              className={`nimbus-queue-chip flex min-h-8 w-full items-center gap-2 rounded-2xl border border-hairline bg-surface px-3 py-1 text-left text-[13px] text-fg transition hover:bg-hover cursor-pointer ${focus}`}
            >
              <Clock aria-hidden className="h-3.5 w-3.5 shrink-0 text-accent-text" />
              <span className="shrink-0 text-xs font-medium text-fg-muted">Up next · {queue.length}</span>
              <span className="min-w-0 flex-1 truncate text-fg">{queue[0].text}</span>
              <ChevronDown aria-hidden className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
            </button>
          ) : (
            <div className="space-y-1">
              <button
                type="button"
                aria-expanded={true}
                onClick={() => setQueueExpanded(false)}
                className={`flex min-h-8 w-full items-center gap-2 rounded-xl px-2.5 py-1 text-left text-xs font-medium text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer ${focus}`}
              >
                <Clock aria-hidden className="h-3.5 w-3.5 shrink-0 text-accent-text" />
                <span>Up next · {queue.length}</span>
                <ChevronDown aria-hidden className="ml-auto h-3.5 w-3.5 shrink-0 rotate-180" />
              </button>
              {queue.map((item) => renderQueueItemRow(item, false))}
            </div>
          )}
        </div>
      )}

      <form
        aria-label="Message composer"
        onSubmit={(event) => {
          event.preventDefault();
          if (running) {
            if (canQueueWhileRunning) onQueue?.();
          } else if (canSendIdle) {
            onSend();
          }
        }}
        className={`nimbus-composer-form nimbus-density-transition relative w-full rounded-[22px] border bg-raised transition-[border-color,box-shadow] focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-tint ${dragging ? 'border-accent ring-2 ring-accent-tint' : 'border-hairline'}`}
      >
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
        <input ref={fileRef} type="file" multiple className="hidden" onChange={(event) => { onFiles(event.target.files); event.target.value = ''; }} />
        {files.length > 0 && <ul aria-label="Attachments" className="mb-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto px-1">
          {files.map((file, index) => <li key={`${file.name}-${index}`} className="flex max-w-full items-center gap-1.5 rounded-full border border-hairline bg-surface py-1 pl-2.5 pr-1 text-xs text-fg">
            <Paperclip aria-hidden className="h-3.5 w-3.5 shrink-0 text-fg-muted" /><span className="max-w-44 truncate" title={file.name}>{file.name}</span>
            <button type="button" aria-label={`Remove ${file.name}`} onClick={() => onRemoveFile(index)} className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg ${focus}`}><X aria-hidden className="h-3.5 w-3.5" /></button>
          </li>)}
        </ul>}
        {dragging && <p role="status" className="mb-2 px-2 text-sm text-accent-text">Drop files to attach</p>}
        <div className="nimbus-composer-body">
          <textarea
            ref={inputRef}
            rows={1}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onPaste={(event) => {
              // A screenshot or copied picture: attach it. Text (even with a picture alongside) pastes as text.
              const files = Array.from(event.clipboardData?.files || []);
              if (!onPasteFiles || !files.length || event.clipboardData.getData('text/plain').trim()) return;
              event.preventDefault();
              onPasteFiles(files);
            }}
            aria-label={running ? 'Add a message' : `Message ${botName}`}
            placeholder={running ? 'Add a message…' : `Message ${botName} (or type / for skills)`}
            title={
              running
                ? 'Enter to queue · Shift+Enter for a new line'
                : 'Enter to send · Shift+Enter for a new line · / for skills'
            }
            onKeyDown={(event) => {
              if (event.key === 'Escape' && editingQueueId) {
                event.preventDefault();
                closeQueueEdit();
                return;
              }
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
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                if (running) {
                  event.preventDefault();
                  if (!hasText) return;
                  if (event.altKey) {
                    onSteer?.();
                  } else {
                    onQueue?.();
                  }
                } else if (!event.altKey) {
                  event.preventDefault();
                  if (canSendIdle) onSend();
                }
              }
            }}
            className="nimbus-composer-input nimbus-density-transition block min-h-7 max-h-40 w-full resize-none bg-transparent px-2 py-1 text-[var(--d-text)] leading-[var(--d-leading)] text-fg placeholder:text-fg-muted focus:outline-none"
          />
          <div className="nimbus-composer-toolbar">
            <div className="nimbus-composer-left flex min-w-0 items-center gap-1.5">
              <ComposerPlusMenu
                onAttachClick={() => fileRef.current?.click()}
                onTeachTask={onTeachTask}
                teachingActive={teachStatus?.state === 'recording' || teachStatus?.state === 'paused'}
              />
              <ModelPicker model={model} models={models} onModelChange={onModelChange} running={running} modelBusy={modelBusy} />
            </div>
            <div className="nimbus-composer-right relative flex shrink-0 items-center gap-1.5">
              <DictateButton
                inputRef={inputRef}
                onTranscript={(spoken) => onChange(appendTranscript(value, spoken))}
                className={`${iconButton} text-fg-muted hover:text-fg`}
              />
              {running ? (
                <>
                  <button
                    type="submit"
                    disabled={!canQueueWhileRunning}
                    aria-label="Queue message"
                    title="Add to queue"
                    className={`flex h-[var(--d-row-h)] w-[var(--d-row-h)] shrink-0 items-center justify-center rounded-full bg-accent text-on-accent nimbus-density-transition transition hover:opacity-90 active:scale-95 disabled:bg-subtle disabled:text-fg-muted disabled:opacity-60 cursor-pointer disabled:cursor-default ${focus}`}
                  >
                    <ArrowUp aria-hidden className="h-[var(--d-icon)] w-[var(--d-icon)] stroke-[1.75]" />
                  </button>
                  <button
                    type="button"
                    onClick={onStop}
                    aria-label="Stop"
                    title="Stop"
                    className={`nimbus-stop-btn flex h-[var(--d-row-h)] w-[var(--d-row-h)] shrink-0 items-center justify-center rounded-full nimbus-density-transition transition active:scale-95 cursor-pointer ${focus}`}
                  >
                    <svg className="nimbus-stop-ring" viewBox="0 0 36 36" aria-hidden>
                      <circle className="nimbus-stop-ring-arc" cx="18" cy="18" r="16.5" />
                    </svg>
                    <Square aria-hidden className="relative h-3 w-3 fill-current" />
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  disabled={!canSendIdle}
                  aria-label="Send"
                  title="Send message"
                  className={`flex h-[var(--d-row-h)] w-[var(--d-row-h)] shrink-0 items-center justify-center rounded-full bg-accent text-on-accent nimbus-density-transition transition hover:opacity-90 active:scale-95 disabled:bg-subtle disabled:text-fg-muted disabled:opacity-60 cursor-pointer ${focus}`}
                >
                  <ArrowUp aria-hidden className="h-[var(--d-icon)] w-[var(--d-icon)] stroke-[1.75]" />
                </button>
              )}
              {!running && canStop && (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Stop background work"
                  title="Stop background work"
                  className={`flex h-[var(--d-row-h)] w-[var(--d-row-h)] shrink-0 items-center justify-center rounded-full border border-hairline bg-raised text-fg nimbus-density-transition transition hover:bg-hover active:scale-95 cursor-pointer ${focus}`}
                >
                  <Square aria-hidden className="h-3 w-3 fill-current" />
                </button>
              )}
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
