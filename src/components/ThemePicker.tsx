import React, { useEffect, useId, useRef, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { THEME_LABELS, useTheme, type ThemePreference } from '../theme';

const OPTIONS: { id: ThemePreference; tooltip: string; Icon: typeof Sun }[] = [
  { id: 'system', tooltip: 'System (follows your computer)', Icon: Monitor },
  { id: 'light', tooltip: 'Light', Icon: Sun },
  { id: 'dark', tooltip: 'Dark', Icon: Moon },
];

const SEGMENT_PX = 32;

interface ThemePickerProps {
  className?: string;
}

/**
 * Single 36px rail icon button showing the current theme (Monitor / Sun / Moon).
 * Clicking rolls out a horizontal segmented pill to the right with a sliding thumb.
 * Picking a theme, clicking outside, or pressing Esc closes it and restores focus.
 */
export function ThemePicker({ className = '' }: ThemePickerProps) {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const popupId = useId();

  const activeIndex = Math.max(0, OPTIONS.findIndex((o) => o.id === theme));
  const current = OPTIONS[activeIndex] || OPTIONS[0];
  const CurrentIcon = current.Icon;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      itemRefs.current[activeIndex]?.focus();
    }
  }, [open]);

  const closeAndRefocus = () => {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const pick = (id: ThemePreference, shouldClose = true) => {
    setTheme(id);
    if (shouldClose) closeAndRefocus();
  };

  const onRadioKeyDown = (e: React.KeyboardEvent) => {
    const n = OPTIONS.length;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeAndRefocus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      closeAndRefocus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = (activeIndex + 1) % n;
      setTheme(OPTIONS[next].id);
      itemRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = (activeIndex - 1 + n) % n;
      setTheme(OPTIONS[prev].id);
      itemRefs.current[prev]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      setTheme(OPTIONS[0].id);
      itemRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      setTheme(OPTIONS[n - 1].id);
      itemRefs.current[n - 1]?.focus();
    }
  };

  return (
    <div ref={wrapRef} className={`relative flex items-center justify-center ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        data-theme-trigger
        onClick={() => (open ? closeAndRefocus() : setOpen(true))}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        title={THEME_LABELS[theme]}
        aria-label={THEME_LABELS[theme]}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? popupId : undefined}
        className={`w-9 h-9 rounded-full flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
          open ? 'bg-accent-tint text-accent-text' : 'text-fg-muted hover:bg-hover hover:text-fg'
        }`}
      >
        <CurrentIcon className="w-4 h-4 stroke-[1.75]" />
      </button>

      {open && (
        <div
          id={popupId}
          role="radiogroup"
          aria-label="Theme"
          aria-orientation="horizontal"
          onKeyDown={onRadioKeyDown}
          className="nimbus-rollout absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 inline-flex flex-row items-center rounded-full border-[0.8px] border-hairline bg-raised p-[2px] shadow-lg select-none"
        >
          {/* Sliding active thumb */}
          <span
            aria-hidden
            style={{ transform: `translateX(${activeIndex * SEGMENT_PX}px)` }}
            className="nimbus-theme-thumb pointer-events-none absolute top-[2px] left-[2px] h-8 w-8 rounded-full bg-surface shadow-xs"
          />

          {OPTIONS.map((opt, idx) => {
            const selected = idx === activeIndex;
            const Icon = opt.Icon;
            return (
              <button
                key={opt.id}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={opt.tooltip}
                title={opt.tooltip}
                tabIndex={selected ? 0 : -1}
                onClick={() => pick(opt.id, true)}
                className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent cursor-pointer ${
                  selected ? 'text-accent-text' : 'text-fg-muted hover:text-fg'
                }`}
              >
                <Icon className="h-4 w-4 stroke-[1.75]" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
