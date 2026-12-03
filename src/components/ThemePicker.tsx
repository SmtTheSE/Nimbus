import React, { useEffect, useRef, useState } from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { THEME_LABELS, useTheme, type ThemePreference } from '../theme';

const OPTIONS: { id: ThemePreference; label: string; hint?: string; Icon: typeof Sun }[] = [
  { id: 'system', label: 'System', hint: 'Follows your computer', Icon: Monitor },
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
];

/**
 * Rail button that rolls out a small menu to its right with System / Light / Dark.
 * Keyboard: arrows move, Enter/Space pick, Esc or Tab close. Click outside closes.
 */
export function ThemePicker() {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [focusIdx, setFocusIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const current = OPTIONS.find((o) => o.id === theme) || OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (open) itemRefs.current[focusIdx]?.focus();
  }, [open, focusIdx]);

  const openMenu = () => {
    setFocusIdx(Math.max(0, OPTIONS.findIndex((o) => o.id === theme)));
    setOpen(true);
  };

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  const choose = (id: ThemePreference) => {
    setTheme(id);
    close();
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    const n = OPTIONS.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      setFocusIdx((i) => (i + 1) % n);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setFocusIdx((i) => (i - 1 + n) % n);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setFocusIdx(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setFocusIdx(n - 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      close(false);
    }
  };

  const CurrentIcon = current.Icon;

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowRight')) {
            e.preventDefault();
            openMenu();
          }
        }}
        title={THEME_LABELS[theme]}
        aria-label={THEME_LABELS[theme]}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`w-9 h-9 rounded-full flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
          open ? 'bg-hover text-fg' : 'hover:bg-hover text-fg-muted hover:text-fg'
        }`}
      >
        <CurrentIcon className="w-4 h-4 stroke-[1.75]" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Theme"
          onKeyDown={onMenuKey}
          className="nimbus-rollout absolute left-full bottom-0 ml-3 z-50 w-52 rounded-2xl border-[0.8px] border-hairline bg-surface p-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.18)]"
        >
          <div className="px-2.5 pt-1 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-fg-muted">Theme</div>
          {OPTIONS.map((o, i) => {
            const selected = o.id === theme;
            const Icon = o.Icon;
            return (
              <button
                key={o.id}
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                tabIndex={i === focusIdx ? 0 : -1}
                onClick={() => choose(o.id)}
                onMouseEnter={() => setFocusIdx(i)}
                className={`w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[14px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  selected ? 'bg-accent-tint text-fg' : 'text-fg hover:bg-hover focus:bg-hover'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 stroke-[1.75] ${selected ? 'text-accent-text' : 'text-fg-muted'}`} />
                <span className="flex-1 min-w-0">
                  <span className="block font-medium leading-tight">{o.label}</span>
                  {o.hint && <span className="block text-[11.5px] leading-tight text-fg-muted">{o.hint}</span>}
                </span>
                {selected && <Check className="w-4 h-4 shrink-0 text-accent-text stroke-[2.25]" aria-hidden />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
