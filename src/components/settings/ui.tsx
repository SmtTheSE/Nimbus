import React from 'react';
import { Info, type LucideIcon } from 'lucide-react';

export const controlClass =
  'rounded-full px-3 py-1.5 text-xs font-medium transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40';
export const inputClass =
  'w-full rounded-[var(--d-radius)] border border-hairline bg-input px-[var(--d-pad-x)] py-[var(--d-pad-y)] text-[var(--d-ui-text)] text-fg placeholder:text-fg-muted focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint nimbus-density-transition';
export const groupClass = 'nimbus-setting-group divide-y divide-hairline nimbus-density-transition';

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
          <h2 className="text-lg font-semibold text-fg">{title}</h2>
          {hint && <InfoTip content={hint} />}
        </div>
        <p className="nimbus-comfortable-only mt-1 text-xs text-fg-muted">{hint}</p>
      </div>
      {children && <div className="shrink-0">{children}</div>}
    </header>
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
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${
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
}: {
  label: string;
  value: T;
  options: { value: T; label: string; Icon: LucideIcon; hint?: string }[];
  onChange: (value: T) => void;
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
      className="relative inline-flex items-center rounded-full border border-[var(--segmented-track-border)] bg-[var(--segmented-track-bg)] p-[3px]"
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
            tabIndex={selected ? 0 : -1}
            title={hint}
            onClick={() => onChange(id)}
            onKeyDown={(event) => {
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
            className={`relative z-10 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs transition-colors focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
              selected
                ? 'font-semibold text-fg'
                : 'font-normal text-fg-muted hover:bg-[var(--segmented-hover-bg)] hover:text-fg'
            }`}
          >
            <Icon aria-hidden size={14} className={selected ? 'text-accent' : ''} />
            <span>{text}</span>
          </button>
        );
      })}
    </div>
  );
}
