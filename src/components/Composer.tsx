import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, Cloud, Clock, CornerDownRight, Cpu, Folder, Gauge, MonitorPlay, Paperclip, Pause, Pencil, Play, Plus, Sparkles, Square, X } from 'lucide-react';
import { DictateButton, type VoicePhase } from './DictateButton';
import type { BotSkill, FileAttachment, TeachSessionStatus } from '../types';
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
  /** Optional tooltip describing what the background run is doing. */
  backgroundStatusText?: string;
  /** Stop handler for the background working chip. */
  onStopBackground?: () => void;
  dragging: boolean;
  onSend: () => void;
  onStop: () => void;
  modelBusy: boolean;
  /** Reply speed (Auto/Fast/Max), offered inside the + menu. */
  model?: string;
  models?: { id: string; label: string }[];
  /** The engine bots run on, and the ones the user can switch to (Antigravity, ChatGPT). */
  engine?: string;
  engines?: { id: string; label: string }[];
  onEngineChange?: (id: string) => void;
  onModelChange?: (id: string) => void;
  driveConnected?: boolean;
  onTakeScreenshot?: () => void;
  onAttachFolder?: () => void;
  seasonalEffects?: boolean;
  sendShakeCount?: number;
  onTeachTask?: () => void;
  teachStatus?: TeachSessionStatus | null;
  onTeachPauseToggle?: () => void;
  onTeachStop?: () => void;
  onTeachCancel?: () => void;
  skillsVersion?: number;
}

const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-input';
const iconButton = `flex h-[var(--d-row-h)] w-[var(--d-row-h)] shrink-0 items-center justify-center rounded-full nimbus-density-transition transition hover:bg-hover active:scale-95 ${focus}`;

const isMacPlatform = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);

interface AttachMenuProps {
  driveConnected?: boolean;
  onPickFiles: () => void;
  onTakeScreenshot: () => void;
  onAddFolder: () => void;
  onFromGoogleDrive: () => void;
  onUseSkill: () => void;
  onTeachTask?: () => void;
  teachingActive?: boolean;
  speed?: string;
  speedOptions?: { id: string; label: string }[];
  onSpeedChange?: (id: string) => void;
  /** Antigravity / ChatGPT, offered only when the user has both. */
  engine?: string;
  engines?: { id: string; label: string }[];
  onEngineChange?: (id: string) => void;
  /** Locks speed & engine rows in a disabled state while a run is active. */
  runControlsLocked?: boolean;
}

function AttachMenu({
  driveConnected = false,
  onPickFiles,
  onTakeScreenshot,
  onAddFolder,
  onFromGoogleDrive,
  onUseSkill,
  onTeachTask,
  teachingActive = false,
  speed,
  speedOptions = [],
  onSpeedChange,
  engine,
  engines = [],
  onEngineChange,
  runControlsLocked = false,
}: AttachMenuProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [view, setView] = useState<'main' | 'speed' | 'engine'>('main');
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();

  const items = useMemo(() => {
    const list: {
      id: string;
      label: string;
      icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
      hint?: string;
      /** A second line under the label (choices in a sub-menu). */
      sub?: string;
      /** The current choice: a check on the right instead of an icon. */
      selected?: boolean;
      /** The sub-menu's title row, which also goes back. */
      header?: boolean;
      chevron?: boolean;
      keepOpen?: boolean;
      disabled?: boolean;
      action: () => void;
    }[] = [
      { id: 'files', label: 'Files or photos', icon: Paperclip, hint: isMacPlatform ? '⌘U' : 'Ctrl+U', action: onPickFiles },
      { id: 'screenshot', label: 'Take a screenshot', icon: Camera, action: onTakeScreenshot },
      { id: 'folder', label: 'Add a folder', icon: Folder, action: onAddFolder },
    ];
    if (driveConnected) {
      list.push({ id: 'drive', label: 'From Google Drive', icon: Cloud, action: onFromGoogleDrive });
    }
    if (onTeachTask) {
      list.push({ id: 'teach', label: teachingActive ? 'Stop teaching' : 'Teach a task', icon: teachingActive ? Square : MonitorPlay, action: onTeachTask });
    }
    list.push({ id: 'skill', label: 'Use a skill', icon: Sparkles, chevron: true, action: onUseSkill });
    // Only the plain speed tiers are offered, never engine or model names.
    const tiers = speedOptions.filter((o) => ['auto', 'fast', 'max'].includes(o.id));
    if (onSpeedChange && tiers.length > 0) {
      const names: Record<string, string> = { auto: 'Auto', fast: 'Fast', max: 'Max' };
      const subs: Record<string, string> = {
        auto: 'Picks the speed for each message',
        fast: 'Quick answers for everyday jobs',
        max: 'Thinks longest, for hard work',
      };
      if (view === 'speed') {
        return [
          { id: 'speed-back', label: 'Reply speed', icon: ChevronLeft, header: true, keepOpen: true, action: () => { setView('main'); setActiveIndex(0); } },
          ...tiers.map((o) => ({ id: `speed-${o.id}`, label: names[o.id], sub: subs[o.id], selected: o.id === (speed || 'auto'), icon: Gauge, action: () => { if (o.id !== speed) onSpeedChange(o.id); } })),
        ] as typeof list;
      }
      list.push({
        id: 'speed',
        label: `Reply speed: ${names[speed || 'auto'] || 'Auto'}`,
        icon: Gauge,
        hint: runControlsLocked ? 'Busy' : undefined,
        chevron: !runControlsLocked,
        keepOpen: true,
        disabled: runControlsLocked,
        action: () => { if (!runControlsLocked) { setView('speed'); setActiveIndex(1); } },
      });
    }
    // Antigravity or ChatGPT: only for someone who has both
    if (onEngineChange && engines.length > 1) {
      if (view === 'engine') {
        return [
          { id: 'engine-back', label: 'Runs on', icon: ChevronLeft, header: true, keepOpen: true, action: () => { setView('main'); setActiveIndex(0); } },
          ...engines.map((e) => ({ id: `engine-${e.id}`, label: e.label, selected: e.id === (engine || engines[0].id), icon: Cpu, action: () => { if (e.id !== engine) onEngineChange(e.id); } })),
        ] as typeof list;
      }
      const current = engines.find((e) => e.id === engine)?.label || engines[0].label;
      list.push({
        id: 'engine',
        label: `Runs on: ${current}`,
        icon: Cpu,
        hint: runControlsLocked ? 'Busy' : undefined,
        chevron: !runControlsLocked,
        keepOpen: true,
        disabled: runControlsLocked,
        action: () => { if (!runControlsLocked) { setView('engine'); setActiveIndex(1); } },
      });
    }
    return list;
  }, [driveConnected, onPickFiles, onTakeScreenshot, onAddFolder, onFromGoogleDrive, onUseSkill, onTeachTask, teachingActive, view, speed, speedOptions, onSpeedChange, engine, engines, onEngineChange, runControlsLocked]);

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

  useEffect(() => {
    if (activeIndex >= items.length) setActiveIndex(Math.max(0, items.length - 1));
  }, [items.length, activeIndex]);

  const closeAndReturnFocus = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const openMenu = (startIndex = 0) => {
    setView('main');
    setActiveIndex(startIndex);
    setOpen(true);
  };

  const triggerItem = (item: (typeof items)[number] | undefined) => {
    if (!item) return;
    if (!item.keepOpen) setOpen(false);
    item.action();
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
        aria-label="Add to message"
        title="Add files, screenshot, folder, or skill"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? closeAndReturnFocus() : openMenu(0))}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            openMenu(0);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            openMenu(items.length - 1);
          }
        }}
        className={`${iconButton} nimbus-pill-btn cursor-pointer text-fg-muted hover:text-fg ${open ? 'is-open text-fg' : ''}`}
      >
        <Plus aria-hidden className="h-[var(--d-icon)] w-[var(--d-icon)] stroke-[1.9]" />
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Add to message"
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              closeAndReturnFocus();
            } else if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              triggerItem(items[activeIndex]);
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
          className={`nimbus-enter-pop-up [transform-origin:bottom_left] absolute bottom-full left-0 z-50 mb-2 ${view === 'main' ? 'w-60' : 'w-72'} max-w-[calc(100vw-3rem)] rounded-2xl border border-hairline bg-surface p-1.5 text-fg shadow-lg`}
        >
          {items.map((item, i) => {
            const Icon = item.icon;
            if (item.header) {
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[i] = el;
                  }}
                  type="button"
                  role="menuitem"
                  aria-label={`Back from ${item.label}`}
                  tabIndex={i === activeIndex ? 0 : -1}
                  onFocus={() => setActiveIndex(i)}
                  onMouseMove={() => setActiveIndex(i)}
                  onClick={() => triggerItem(item)}
                  className={`mb-1 flex w-full cursor-pointer items-center gap-1.5 rounded-xl px-2 py-1.5 text-left text-[12.5px] font-medium text-fg-muted outline-none transition hover:text-fg focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${i === activeIndex ? 'text-fg' : ''}`}
                >
                  <ChevronLeft aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            }
            if (item.selected !== undefined) {
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[i] = el;
                  }}
                  type="button"
                  role="menuitemradio"
                  aria-checked={item.selected}
                  tabIndex={i === activeIndex ? 0 : -1}
                  onFocus={() => setActiveIndex(i)}
                  onMouseMove={() => setActiveIndex(i)}
                  onClick={() => triggerItem(item)}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left outline-none transition focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${i === activeIndex ? 'bg-hover' : 'hover:bg-hover'}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium text-fg">{item.label}</span>
                    {item.sub && <span className="mt-0.5 block text-[12px] leading-snug text-fg-muted">{item.sub}</span>}
                  </span>
                  <Check aria-hidden className={`h-4 w-4 shrink-0 stroke-[2] text-fg ${item.selected ? 'opacity-100' : 'opacity-0'}`} />
                </button>
              );
            }
            return (
              <button
                key={item.id}
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                aria-disabled={item.disabled || undefined}
                tabIndex={i === activeIndex ? 0 : -1}
                onFocus={() => setActiveIndex(i)}
                onMouseMove={() => setActiveIndex(i)}
                onClick={() => { if (!item.disabled) triggerItem(item); }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
                  item.disabled
                    ? 'cursor-not-allowed text-fg-faint opacity-60'
                    : `cursor-pointer text-fg ${i === activeIndex ? 'bg-hover' : 'hover:bg-hover'}`
                }`}
              >
                <Icon aria-hidden className="h-4 w-4 shrink-0 text-fg-muted" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.hint && (
                  <span className="shrink-0 font-mono text-[11px] text-fg-muted">{item.hint}</span>
                )}
                {item.chevron && (
                  <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                )}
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
  backgroundStatusText,
  onStopBackground,
  dragging,
  onSend,
  onStop,
  modelBusy,
  model,
  models = [],
  engine,
  engines = [],
  onEngineChange,
  onModelChange,
  driveConnected = false,
  onTakeScreenshot,
  onAttachFolder,
  sendShakeCount = 0,
  onTeachTask,
  teachStatus,
  onTeachPauseToggle,
  onTeachStop,
  onTeachCancel,
  skillsVersion = 0,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle');
  const prevVoicePhaseRef = useRef<VoicePhase>('idle');
  const isVoiceActive = voicePhase !== 'idle';
  const [skills, setSkills] = useState<Pick<BotSkill, 'name' | 'description'>[]>([]);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);
  // iMessage-style squeeze on the send button each time a message leaves
  const [sendPop, setSendPop] = useState(false);
  useEffect(() => {
    if (!sendShakeCount) return;
    setSendPop(true);
    const t = window.setTimeout(() => setSendPop(false), 360);
    return () => window.clearTimeout(t);
  }, [sendShakeCount]);

  useEffect(() => {
    window.nimbus?.listSkills?.().then((list) => Array.isArray(list) && setSkills(list)).catch(() => {});
  }, [skillsVersion]);

  useEffect(() => {
    if (prevVoicePhaseRef.current !== 'idle' && voicePhase === 'idle') {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
    prevVoicePhaseRef.current = voicePhase;
  }, [voicePhase, inputRef]);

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

  const hasText = Boolean(value.trim());
  const canSend = !modelBusy && (hasText || files.length > 0);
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

      <form
        aria-label="Message composer"
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'u') {
            event.preventDefault();
            fileRef.current?.click();
          }
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (isVoiceActive) return;
          if (canSend) onSend();
        }}
        className={`nimbus-composer-form nimbus-composer-pill nimbus-density-transition relative w-full border transition-[border-color,box-shadow] ${
          isVoiceActive
            ? 'border-accent ring-2 ring-accent-tint'
            : dragging
              ? 'border-accent ring-2 ring-accent-tint'
              : 'border-hairline'
        }`}
      >
        {!isVoiceActive && slashSuggestions.length > 0 && (
          <div role="listbox" aria-label="Slash skills and commands" className="nimbus-enter-pop-up absolute bottom-full left-0 right-0 z-50 mb-2 max-h-60 overflow-y-auto rounded-2xl border border-hairline bg-surface p-1.5 text-fg shadow-lg">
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
        <input
          ref={folderRef}
          type="file"
          multiple
          {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
          className="hidden"
          onChange={(event) => {
            const picked = event.target.files;
            if (picked && picked.length > 0) {
              const first = picked[0];
              const fullPath = window.nimbus?.pathForFile?.(first) || '';
              const rel = (first as File & { webkitRelativePath?: string }).webkitRelativePath || '';
              if (fullPath && rel && rel.includes('/')) {
                const subPath = rel.split('/').slice(1).join('/');
                const normalizedFull = fullPath.replace(/\\/g, '/');
                if (normalizedFull.endsWith(`/${subPath}`)) {
                  const sep = fullPath.includes('\\') ? '\\' : '/';
                  const folderPath = fullPath.slice(0, fullPath.length - subPath.length - 1).replace(/\//g, sep);
                  if (folderPath && picked.length > 12) {
                    const prefix = value.trim() ? `${value.trimEnd()} ` : '';
                    onChange(`${prefix}${folderPath} `);
                    requestAnimationFrame(() => inputRef.current?.focus());
                    event.target.value = '';
                    return;
                  }
                }
              }
              onFiles(picked);
            }
            event.target.value = '';
          }}
        />
        {files.length > 0 && <ul aria-label="Attachments" className="mb-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto px-1">
          {files.map((file, index) => <li key={`${file.name}-${index}`} className="flex max-w-full items-center gap-1.5 rounded-full border border-hairline bg-surface py-1 pl-2.5 pr-1 text-xs text-fg">
            <Paperclip aria-hidden className="h-3.5 w-3.5 shrink-0 text-fg-muted" /><span className="max-w-44 truncate" title={file.name}>{file.name}</span>
            <button type="button" aria-label={`Remove ${file.name}`} onClick={() => onRemoveFile(index)} className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg ${focus}`}><X aria-hidden className="h-3.5 w-3.5" /></button>
          </li>)}
        </ul>}
        {!isVoiceActive && dragging && <p role="status" className="mb-2 px-2 text-sm text-accent-text">Drop files to attach</p>}
        <div className="nimbus-composer-body">
          {/* Stays in place while you talk (so the box does not jump), but cannot be used until you finish. */}
            <div className={`nimbus-composer-left flex min-w-0 items-center gap-1.5 ${isVoiceActive ? 'pointer-events-none opacity-40' : ''}`} aria-hidden={isVoiceActive || undefined}>
              <AttachMenu
                driveConnected={driveConnected}
                onPickFiles={() => fileRef.current?.click()}
                onTakeScreenshot={() => {
                  if (onTakeScreenshot) {
                    onTakeScreenshot();
                  } else {
                    onChange('Take a screenshot of my screen.');
                    requestAnimationFrame(() => inputRef.current?.focus());
                  }
                }}
                onAddFolder={() => {
                  if (onAttachFolder) {
                    onAttachFolder();
                  } else {
                    folderRef.current?.click();
                  }
                }}
                onFromGoogleDrive={() => {
                  onChange('Find and open a file from my Google Drive: ');
                  requestAnimationFrame(() => inputRef.current?.focus());
                }}
                speed={model}
                speedOptions={models}
                onSpeedChange={onModelChange}
                engine={engine}
                engines={engines}
                onEngineChange={onEngineChange}
                runControlsLocked={running || modelBusy}
                onTeachTask={onTeachTask}
                teachingActive={teachStatus?.state === 'recording' || teachStatus?.state === 'paused'}
                onUseSkill={() => {
                  setSlashDismissed(false);
                  onChange('/');
                  requestAnimationFrame(() => inputRef.current?.focus());
                }}
              />
            </div>
          <textarea
            ref={inputRef}
            rows={1}
            value={value}
            readOnly={isVoiceActive}
            onChange={(event) => onChange(event.target.value)}
            onPaste={(event) => {
              // A screenshot or copied picture: attach it. Text (even with a picture alongside) pastes as text.
              const files = Array.from(event.clipboardData?.files || []);
              if (!onPasteFiles || !files.length || event.clipboardData.getData('text/plain').trim()) return;
              event.preventDefault();
              onPasteFiles(files);
            }}
            aria-label={`Message ${botName}`}
            placeholder={isVoiceActive ? 'Listening…' : 'Send a message'}
            title={
              running
                ? 'Enter to send · Shift+Enter for a new line'
                : 'Enter to send · Shift+Enter for a new line · / for skills'
            }
            onKeyDown={(event) => {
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
                if (!event.altKey) {
                  event.preventDefault();
                  if (canSend) onSend();
                }
              }
            }}
            className={`nimbus-composer-input nimbus-density-transition min-h-7 max-h-40 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1.5 text-[var(--d-text)] leading-[var(--d-leading)] text-fg placeholder:text-fg-muted focus:outline-none block`}
          />
          {!isVoiceActive && !running && canStop && (
            <div
              role="status"
              data-working-chip="true"
              title={backgroundStatusText || 'Working in the background'}
              className="inline-flex h-8 min-w-0 shrink-0 items-center gap-1.5 rounded-full border border-hairline bg-surface pl-2.5 pr-1 text-xs text-fg-muted"
            >
              <span className="h-2 w-2 shrink-0 rounded-full bg-success" aria-hidden />
              <span className="truncate font-medium text-fg">Working…</span>
              <button
                type="button"
                onClick={onStopBackground || onStop}
                aria-label="Stop background work"
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer ${focus}`}
              >
                Stop
              </button>
            </div>
          )}
            <div className="nimbus-composer-right relative flex shrink-0 items-center gap-1.5">
              <DictateButton
                inputRef={inputRef}
                composer
                onPhaseChange={setVoicePhase}
                onText={onChange}
                className={`${iconButton} nimbus-pill-btn text-fg-muted hover:text-fg`}
              />
              {!isVoiceActive && (running ? (
                <>
                  <button
                    type="submit"
                    disabled={!canSend}
                    aria-label="Send"
                    title="Send message"
                    data-pop={sendPop ? 'true' : undefined}
                    className={`flex h-[var(--d-row-h)] w-[var(--d-row-h)] shrink-0 items-center justify-center nimbus-pill-send rounded-full bg-accent text-on-accent nimbus-density-transition disabled:opacity-45 cursor-pointer disabled:cursor-default ${focus}`}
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
                  disabled={!canSend}
                  aria-label="Send"
                  title="Send message"
                  data-pop={sendPop ? 'true' : undefined}
                    className={`flex h-[var(--d-row-h)] w-[var(--d-row-h)] shrink-0 items-center justify-center nimbus-pill-send rounded-full bg-accent text-on-accent nimbus-density-transition disabled:opacity-45 cursor-pointer disabled:cursor-default ${focus}`}
                >
                  <ArrowUp aria-hidden className="h-[var(--d-icon)] w-[var(--d-icon)] stroke-[1.75]" />
                </button>
              ))}
            </div>
        </div>
      </form>
    </div>
  );
}
