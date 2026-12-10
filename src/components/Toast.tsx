import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastInput {
  text: string;
  action?: ToastAction;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
  durationMs?: number;
}

export interface ToastItem extends ToastInput {
  id: string;
  closing?: boolean;
}

type Listener = (items: ToastItem[]) => void;

const listeners = new Set<Listener>();
const timers = new Map<string, number>();
const remaining = new Map<string, number>();
const deadlines = new Map<string, number>();
let toasts: ToastItem[] = [];
let seq = 0;

function emit() {
  const snapshot = [...toasts];
  listeners.forEach((fn) => fn(snapshot));
}

function clearTimer(id: string) {
  const t = timers.get(id);
  if (t !== undefined) {
    window.clearTimeout(t);
    timers.delete(id);
  }
}

function scheduleDismiss(id: string, durationMs: number) {
  if (durationMs <= 0) return;
  clearTimer(id);
  remaining.set(id, durationMs);
  deadlines.set(id, Date.now() + durationMs);
  const t = window.setTimeout(() => dismissToast(id), durationMs);
  timers.set(id, t);
}

export function dismissToast(id: string): void {
  clearTimer(id);
  remaining.delete(id); deadlines.delete(id);
  const target = toasts.find((item) => item.id === id);
  if (!target || target.closing) return;
  toasts = toasts.map((item) => (item.id === id ? { ...item, closing: true } : item));
  emit();
  window.setTimeout(() => {
    toasts = toasts.filter((item) => item.id !== id);
    emit();
  }, 160);
}

/**
 * Push a pill toast onto the bottom stack.
 * Supports an optional action slot (e.g. Undo on chat delete).
 */
export function showToast(input: ToastInput): string {
  const id = `toast_${Date.now()}_${++seq}`;
  const durationMs = 4000;
  const next: ToastItem = { ...input, id, durationMs };
  for (const item of toasts.slice(0, -1)) { clearTimer(item.id); remaining.delete(item.id); deadlines.delete(item.id); }
  toasts = [...toasts.slice(-1), next];
  emit();
  scheduleDismiss(id, durationMs);
  return id;
}

export function useToasts(): ToastItem[] {
  const [items, setItems] = useState<ToastItem[]>(toasts);
  useEffect(() => {
    listeners.add(setItems);
    setItems([...toasts]);
    return () => {
      listeners.delete(setItems);
    };
  }, []);
  return items;
}

const TONE_DOT: Record<NonNullable<ToastInput['tone']>, string> = {
  neutral: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
};

export const ToastStack: React.FC = () => {
  const items = useToasts();
  if (items.length === 0) return null;

  // Over every sheet and dialog: a notice about what you did there must not sit behind it
  return createPortal(
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 left-1/2 z-[110] flex -translate-x-1/2 flex-col items-center gap-2 px-4"
    >
      {items.map((item) => {
        const tone = item.tone ?? 'neutral';
        return (
          <div
            key={item.id}
            role="status"
            onMouseEnter={() => { remaining.set(item.id, Math.max(1, (deadlines.get(item.id) ?? Date.now()) - Date.now())); clearTimer(item.id); }}
            onMouseLeave={() => { if (!item.closing) scheduleDismiss(item.id, remaining.get(item.id) ?? 4000); }}
            className={`pointer-events-auto inline-flex max-w-[min(92vw,460px)] items-center gap-2.5 rounded-full border border-hairline bg-surface px-4 py-2 text-xs text-fg shadow-lg transition-all motion-reduce:transition-none motion-reduce:animate-none ${
              item.closing ? 'animate-nimbus-hud-out' : 'animate-nimbus-hud-in'
            }`}
          >
            <span className={`h-2 w-2 shrink-0 rounded-full ${TONE_DOT[tone]}`} aria-hidden />
            <span className="truncate font-medium">{item.text}</span>
            {item.action && (
              <button
                type="button"
                onClick={() => {
                  item.action?.onClick();
                  dismissToast(item.id);
                }}
                className="shrink-0 rounded-full bg-accent-tint px-2.5 py-0.5 text-[11px] font-semibold text-accent-text transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
              >
                {item.action.label}
              </button>
            )}
            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              aria-label="Dismiss notification"
              className="ml-0.5 shrink-0 rounded-full p-0.5 text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>,
    document.body,
  );
};
