import React from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronRight, Info, Search, type LucideIcon } from 'lucide-react';
import { Reveal } from '../Reveal';

export const controlClass =
  'rounded-full px-3 py-1.5 text-xs font-medium transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40';
export const inputClass =
  'w-full rounded-[var(--d-radius)] border border-hairline bg-input px-[var(--d-pad-x)] py-[var(--d-pad-y)] text-[var(--d-ui-text)] text-fg placeholder:text-fg-muted focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint nimbus-density-transition';
export const groupClass = 'nimbus-setting-group divide-y divide-hairline/60 nimbus-density-transition';

function InfoTip({ content }: { content: React.ReactNode }) {
  const tipId = React.useId();
  const text = typeof content === 'string' ? content : undefined;
  return (
    <button
      type="button"
      className="nimbus-compact-only nimbus-info-tip shrink-0 items-center justify-center rounded-full p-0.5 text-fg-faint hover:text-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-help"
      title={text}
      aria-label={text ?? 'More information'}
      aria-describedby={tipId}
    >
      <Info className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
      <span id={tipId} role="tooltip" className="nimbus-info-tip-bubble text-left">
        {content}
      </span>
    </button>
  );
}

export function PaneHeader({ title, hint, children }: { title: string; hint: string; children?: React.ReactNode }) {
  return (
    <header className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <h2 className="text-xl font-semibold tracking-tight text-fg">{title}</h2>
          {hint && <InfoTip content={hint} />}
        </div>
        {hint && <p className="nimbus-comfortable-only mt-1 text-[13px] text-fg-muted">{hint}</p>}
      </div>
      {children && <div className="shrink-0">{children}</div>}
    </header>
  );
}

/** A quiet heading above a group of rows. */
export const GroupTitle = ({ children }: { children: React.ReactNode }) => <h3 className="pb-1 pt-4 text-[13px] font-medium text-fg-muted">{children}</h3>;

/** One of several choices, as a row with a check on the chosen one. */
export function ChoiceRow({ label, hint, selected, disabled, onSelect }: { label: string; hint?: string; selected: boolean; disabled?: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      className="-mx-3 flex min-h-[52px] w-[calc(100%+1.5rem)] items-center gap-4 rounded-xl px-3 py-2 text-left transition-colors hover:bg-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent cursor-pointer"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-fg">{label}</span>
        {hint && <span className="block text-xs text-fg-muted">{hint}</span>}
      </span>
      {selected && <Check aria-hidden className="h-4 w-4 shrink-0 stroke-[2] text-fg" />}
    </button>
  );
}

export function SettingRow({
  label,
  hint,
  title,
  children,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="flex min-h-[calc(var(--d-row-h)+18px)] items-center justify-between gap-[var(--d-gap)] px-[var(--d-pad-x)] py-[var(--d-pad-y)] nimbus-density-transition"
      title={title}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="truncate text-[var(--d-ui-text)] font-medium text-fg nimbus-density-transition">
            {label}
          </div>
          {hint && <InfoTip content={hint} />}
        </div>
        {hint && <div className="nimbus-comfortable-only mt-0.5 text-xs text-fg-muted">{hint}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${
        checked ? 'bg-accent' : 'bg-fg-faint'
      }`}
    >
      <span
        aria-hidden
        className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-4' : ''
        }`}
      />
    </button>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  size = 'default',
}: {
  label: string;
  value: T;
  options: { value: T; label: string; Icon?: LucideIcon; hint?: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  size?: 'default' | 'compact';
}) {
  const trackRef = React.useRef<HTMLDivElement>(null);
  const itemRefs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const [pill, setPill] = React.useState<{ left: number; width: number } | null>(null);
  const [animate, setAnimate] = React.useState(false);

  const activeIndex = options.findIndex((option) => option.value === value);

  const measure = React.useCallback(() => {
    const activeEl = activeIndex >= 0 ? itemRefs.current[activeIndex] : null;
    if (!activeEl) {
      setPill(null);
      return;
    }
    const left = activeEl.offsetLeft;
    const width = activeEl.offsetWidth;
    setPill((prev) => (prev && prev.left === left && prev.width === width ? prev : { left, width }));
  }, [activeIndex]);

  React.useLayoutEffect(() => {
    measure();
  }, [measure, options]);

  React.useEffect(() => {
    if (!pill || animate) return;
    const frame = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(frame);
  }, [pill, animate]);

  React.useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(track);
    itemRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [measure, options]);

  return (
    <div
      ref={trackRef}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={`relative inline-flex items-center rounded-full border border-[var(--segmented-track-border)] bg-[var(--segmented-track-bg)] p-[3px] ${
        disabled ? 'opacity-50' : ''
      }`}
    >
      {pill && (
        <span
          aria-hidden
          style={{
            width: `${pill.width}px`,
            transform: `translateX(${pill.left}px)`,
          }}
          className={`pointer-events-none absolute top-[3px] bottom-[3px] left-0 rounded-full bg-[var(--segmented-pill-bg)] [box-shadow:var(--segmented-pill-shadow)] ${
            animate ? 'nimbus-segmented-pill' : ''
          }`}
        />
      )}
      {options.map(({ value: id, label: text, Icon, hint }, index) => {
        const selected = value === id;
        return (
          <button
            key={id}
            ref={(el) => {
              itemRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            tabIndex={selected || (activeIndex < 0 && index === 0) ? 0 : -1}
            title={hint}
            onClick={() => onChange(id)}
            onKeyDown={(event) => {
              if (disabled) return;
              const offset =
                event.key === 'ArrowRight' || event.key === 'ArrowDown'
                  ? 1
                  : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                    ? -1
                    : 0;
              if (!offset && event.key !== 'Home' && event.key !== 'End') return;
              event.preventDefault();
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? options.length - 1
                    : (index + offset + options.length) % options.length;
              onChange(options[next].value);
              itemRefs.current[next]?.focus();
            }}
            className={`relative z-10 inline-flex items-center gap-1.5 rounded-full transition focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed cursor-pointer ${
              size === 'compact' ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
            } ${
              selected
                ? 'font-semibold text-fg'
                : 'font-normal text-fg-muted hover:bg-[var(--segmented-hover-bg)] hover:text-fg'
            }`}
          >
            {Icon && <Icon aria-hidden size={size === 'compact' ? 12 : 14} className={selected ? 'text-accent' : ''} />}
            <span>{text}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface SelectMenuOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  group?: string;
  disabled?: boolean;
}

/**
 * Shared Nimbus-style dropdown menu (Section 53 A & B).
 * Matches the composer model menu: pill trigger + rounded bg-surface card,
 * soft grey hover/selected rows, check mark on current choice, no blue fill.
 * Portal-rendered with automatic upward flip so it never clips in scroll panes.
 */
export function SelectMenu<T extends string = string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  placeholder = 'Choose…',
  searchable = false,
  searchPlaceholder = 'Search…',
  className = '',
  menuWidthClass = 'min-w-[220px] max-w-[320px]',
  align = 'end',
  id,
}: {
  label: string;
  value: T;
  options: SelectMenuOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  className?: string;
  menuWidthClass?: string;
  align?: 'start' | 'end';
  id?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [pos, setPos] = React.useState<{ top: number; left: number; minWidth: number; maxHeight: number; upward: boolean } | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const itemRefs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const typeaheadRef = React.useRef<{ buf: string; timer: number | null }>({ buf: '', timer: null });
  const listId = React.useId();

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!searchable || !q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.hint && o.hint.toLowerCase().includes(q)) ||
        (o.group && o.group.toLowerCase().includes(q)) ||
        o.value.toLowerCase().includes(q),
    );
  }, [options, query, searchable]);

  const selectedOption = options.find((o) => o.value === value);

  const computePos = React.useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const margin = 8;
    const gap = 6;
    const spaceBelow = window.innerHeight - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;

    // Measure actual rendered menu height when mounted; fall back to full list estimate on first frame.
    const menuEl = menuRef.current;
    let naturalHeight = filtered.length * 52 + (searchable ? 48 : 16);
    if (menuEl) {
      const scroller = menuEl.querySelector<HTMLElement>('[data-select-scroll]');
      const searchH = searchable ? 46 : 0;
      const chromeH = 14;
      if (scroller) {
        naturalHeight = scroller.scrollHeight + searchH + chromeH;
      } else {
        naturalHeight = menuEl.scrollHeight;
      }
    }

    const desiredHeight = Math.min(naturalHeight, 440);
    const upward = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
    const available = Math.max(120, upward ? spaceAbove : spaceBelow);
    const maxHeight = Math.min(440, available);
    const minWidth = Math.max(rect.width, 220);
    const measuredWidth = menuEl ? menuEl.offsetWidth : 0;
    const estWidth = measuredWidth > 0 ? measuredWidth : Math.min(320, Math.max(minWidth, 250));
    let left = align === 'end' ? rect.right - estWidth : rect.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - estWidth - margin));
    const top = upward ? rect.top - gap : rect.bottom + gap;
    setPos({ top, left, minWidth, maxHeight, upward });
  }, [align, filtered.length, searchable]);

  const close = React.useCallback((returnFocus = false) => {
    setOpen(false);
    setQuery('');
    if (returnFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const openMenu = React.useCallback(() => {
    if (disabled) return;
    const idx = Math.max(0, options.findIndex((o) => o.value === value && !o.disabled));
    setActiveIndex(idx);
    setQuery('');
    computePos();
    setOpen(true);
  }, [computePos, disabled, options, value]);

  React.useLayoutEffect(() => {
    if (!open) return;
    computePos();
  }, [open, computePos]);

  React.useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      if (searchable) {
        searchRef.current?.focus();
      } else {
        itemRefs.current[activeIndex]?.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [open, searchable]);

  React.useEffect(() => {
    if (!open || searchable) return;
    itemRefs.current[activeIndex]?.focus();
  }, [activeIndex, open, searchable]);

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close(false);
    };
    const onScrollOrResize = (e: Event) => {
      if (e.type === 'scroll' && menuRef.current?.contains(e.target as Node | null)) return;
      computePos();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, close, computePos]);

  const choose = (opt: SelectMenuOption<T> | undefined) => {
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    close(true);
  };

  const moveActive = (dir: 1 | -1 | 'home' | 'end') => {
    if (!filtered.length) return;
    if (dir === 'home') {
      const first = filtered.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
      return;
    }
    if (dir === 'end') {
      for (let i = filtered.length - 1; i >= 0; i--) {
        if (!filtered[i].disabled) {
          setActiveIndex(i);
          return;
        }
      }
      return;
    }
    let next = activeIndex;
    for (let step = 0; step < filtered.length; step++) {
      next = (next + dir + filtered.length) % filtered.length;
      if (!filtered[next].disabled) {
        setActiveIndex(next);
        return;
      }
    }
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      close(false);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
      return;
    }
    if (event.key === 'Home' && (!searchable || event.target !== searchRef.current)) {
      event.preventDefault();
      moveActive('home');
      return;
    }
    if (event.key === 'End' && (!searchable || event.target !== searchRef.current)) {
      event.preventDefault();
      moveActive('end');
      return;
    }
    if (event.key === 'Enter' || (event.key === ' ' && !searchable)) {
      event.preventDefault();
      choose(filtered[activeIndex]);
      return;
    }
    if (!searchable && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const ta = typeaheadRef.current;
      ta.buf = (ta.buf + event.key.toLowerCase()).slice(0, 12);
      if (ta.timer !== null) window.clearTimeout(ta.timer);
      ta.timer = window.setTimeout(() => {
        ta.buf = '';
        ta.timer = null;
      }, 650);
      const start = (activeIndex + 1) % filtered.length;
      for (let offset = 0; offset < filtered.length; offset++) {
        const idx = (start + offset) % filtered.length;
        const opt = filtered[idx];
        if (!opt.disabled && opt.label.toLowerCase().startsWith(ta.buf)) {
          setActiveIndex(idx);
          return;
        }
      }
    }
  };

  // Group rows while preserving original flat index for keyboard navigation
  const hasGroups = filtered.some((o) => Boolean(o.group));
  const renderedRows: React.ReactNode[] = [];
  let lastGroup: string | undefined;
  filtered.forEach((opt, i) => {
    if (hasGroups && opt.group && opt.group !== lastGroup) {
      lastGroup = opt.group;
      renderedRows.push(
        <div
          key={`grp-${opt.group}-${i}`}
          role="presentation"
          className={`px-3 pb-1 text-[11px] font-medium tracking-wide text-fg-faint select-none ${
            renderedRows.length > 0 ? 'mt-1.5 border-t border-hairline pt-2' : 'pt-1'
          }`}
        >
          {opt.group}
        </div>,
      );
    }
    const isSelected = opt.value === value;
    const isActive = i === activeIndex;
    renderedRows.push(
      <button
        key={opt.value}
        ref={(el) => {
          itemRefs.current[i] = el;
        }}
        type="button"
        role="option"
        aria-selected={isSelected}
        disabled={opt.disabled}
        tabIndex={isActive && !searchable ? 0 : -1}
        onMouseMove={() => {
          if (activeIndex !== i) setActiveIndex(i);
        }}
        onClick={() => choose(opt)}
        className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left outline-none transition disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${
          isActive ? 'bg-hover' : isSelected ? 'bg-subtle' : ''
        }`}
      >
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[var(--d-ui-text)] ${isSelected ? 'font-medium text-fg' : 'text-fg'}`}>
            {opt.label}
          </span>
          {opt.hint && <span className="block truncate text-xs text-fg-muted">{opt.hint}</span>}
        </span>
        {isSelected && <Check aria-hidden className="h-4 w-4 shrink-0 text-fg" />}
      </button>,
    );
  });

  const menuNode =
    open && pos
      ? createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            aria-label={label}
            onKeyDown={handleMenuKeyDown}
            style={{
              position: 'fixed',
              left: `${pos.left}px`,
              top: pos.upward ? undefined : `${pos.top}px`,
              bottom: pos.upward ? `${window.innerHeight - pos.top}px` : undefined,
              minWidth: `${pos.minWidth}px`,
              maxHeight: `${pos.maxHeight}px`,
            }}
            className={`nimbus-rollout z-[120] flex flex-col overflow-hidden rounded-2xl border border-hairline bg-surface p-1.5 text-fg shadow-lg ${menuWidthClass}`}
          >
            {searchable && (
              <div className="mb-1 flex items-center gap-2 rounded-xl border border-hairline bg-input px-2.5 py-1.5">
                <Search aria-hidden className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  className="min-w-0 flex-1 bg-transparent text-xs text-fg placeholder:text-fg-muted focus:outline-none"
                />
              </div>
            )}
            <div data-select-scroll className="overflow-y-auto pr-0.5">
              {renderedRows.length > 0 ? (
                renderedRows
              ) : (
                <div className="px-3 py-2.5 text-xs text-fg-muted">No matching options</div>
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openMenu();
          }
        }}
        className={`inline-flex h-[var(--d-row-h)] max-w-full items-center justify-between gap-2 rounded-full border border-hairline bg-raised px-3 text-[var(--d-ui-text)] font-medium text-fg transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer nimbus-density-transition ${className}`}
      >
        <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        <ChevronDown
          aria-hidden
          className={`h-3.5 w-3.5 shrink-0 text-fg-muted transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {menuNode}
    </>
  );
}

/**
 * One-line row with a plain status on the right ("Asks first ›"). Click (or Enter/Space) opens the
 * details underneath. `trailing` sits outside the toggle button (e.g. a Switch), so it never opens the row.
 */
export function DetailRow({
  label,
  status,
  statusTone = 'muted',
  open,
  onToggle,
  trailing,
  leading,
  title,
  children,
}: {
  label: React.ReactNode;
  status?: React.ReactNode;
  statusTone?: 'muted' | 'accent' | 'warning' | 'danger';
  open: boolean;
  onToggle: () => void;
  trailing?: React.ReactNode;
  leading?: React.ReactNode;
  title?: string;
  children?: React.ReactNode;
}) {
  const panelId = React.useId();
  const tone =
    statusTone === 'accent'
      ? 'text-accent-text'
      : statusTone === 'warning'
        ? 'text-warning-text'
        : statusTone === 'danger'
          ? 'text-danger-text'
          : 'text-fg-muted';
  return (
    <div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          title={title}
          className="flex min-h-[calc(var(--d-row-h)+14px)] min-w-0 flex-1 items-center gap-3 py-[var(--d-pad-y)] pl-[var(--d-pad-x)] last:pr-[var(--d-pad-x)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent cursor-pointer nimbus-density-transition"
        >
          {leading}
          <span className="min-w-[40%] flex-1 truncate text-[var(--d-ui-text)] font-medium text-fg">{label}</span>
          {status != null && status !== '' && (
            <span className={`min-w-0 max-w-[55%] shrink truncate text-right text-xs ${tone}`}>{status}</span>
          )}
          <ChevronRight
            aria-hidden
            className={`h-3.5 w-3.5 shrink-0 text-fg-faint transition-transform duration-150 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
          />
        </button>
        {trailing && <div className="flex shrink-0 items-center gap-2 pr-[var(--d-pad-x)]">{trailing}</div>}
      </div>
      <Reveal open={open} id={panelId} className="space-y-3 px-[var(--d-pad-x)] pb-5 pt-1">
        {children}
      </Reveal>
    </div>
  );
}
