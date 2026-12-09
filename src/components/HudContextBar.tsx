import React from 'react';
import { AppWindow, ClipboardPaste, Copy, Lightbulb, Link2, ListChecks, PenLine, Reply, X } from 'lucide-react';
import { SELECTION_ACTIONS, type ContextParts, type DesktopContext, type SelectionActionId } from '../../shared/desktop-context.ts';

const ACTION_ICON: Record<SelectionActionId, React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = {
  explain: Lightbulb,
  rewrite: PenLine,
  reply: Reply,
  summarize: ListChecks,
};

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\d?\./, '');
  } catch {
    return url;
  }
};

function Chip({ icon: Icon, label, title, onRemove, removeLabel }: { icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>; label: string; title: string; onRemove: () => void; removeLabel: string }) {
  return (
    <span title={title} className="inline-flex max-w-[260px] items-center gap-1 rounded-full border border-hairline bg-raised py-0.5 pl-2 pr-1 text-[10.5px] text-fg-muted">
      <Icon aria-hidden className="h-3 w-3 shrink-0 text-fg-faint" />
      <span className="truncate">{label}</span>
      <button
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
        className="grid h-4 w-4 shrink-0 cursor-pointer place-items-center rounded-full text-fg-faint transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <X className="h-2.5 w-2.5" />
      </button>
    </span>
  );
}

/**
 * What you were looking at when you pressed ⌘I or the selection hotkey: each part is a chip you can
 * remove before sending. With highlighted text, quick actions ask about it in one click.
 */
export function HudContextBar({
  ctx,
  parts,
  onParts,
  onClear,
  onAction,
  disabled,
}: {
  ctx: DesktopContext;
  parts: ContextParts;
  onParts: (next: ContextParts) => void;
  onClear: () => void;
  onAction: (id: SelectionActionId) => void;
  disabled: boolean;
}) {
  const showWindow = parts.window && Boolean(ctx.app);
  const showPage = parts.page && Boolean(ctx.url);
  const showSelection = parts.selection && Boolean(ctx.selectedText);
  const noSelectionRead = ctx.selection && !ctx.selectedText;
  if (!showWindow && !showPage && !showSelection && !noSelectionRead) return null;

  return (
    <div className="nimbus-enter-rise space-y-2" aria-label="From your screen">
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase tracking-wider text-fg-faint">From your screen</span>
        <span className="h-px flex-1 bg-hairline" aria-hidden />
        <button
          type="button"
          onClick={onClear}
          className="cursor-pointer rounded-full px-1.5 text-[10.5px] text-fg-faint transition hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Don't include
        </button>
      </div>

      {(showWindow || showPage) && (
        <div className="flex flex-wrap gap-1.5">
          {showWindow && (
            <Chip
              icon={AppWindow}
              label={ctx.windowTitle ? `${ctx.app} · ${ctx.windowTitle}` : ctx.app!}
              title={ctx.windowTitle ? `${ctx.app}: ${ctx.windowTitle}` : ctx.app!}
              removeLabel="Don't include the window"
              onRemove={() => onParts({ ...parts, window: false })}
            />
          )}
          {showPage && (
            <Chip
              icon={Link2}
              label={hostOf(ctx.url!)}
              title={ctx.url!}
              removeLabel="Don't include the page address"
              onRemove={() => onParts({ ...parts, page: false })}
            />
          )}
        </div>
      )}

      {showSelection && (
        <div className="relative rounded-xl border border-hairline bg-raised py-1.5 pl-3 pr-7">
          <span aria-hidden className="absolute inset-y-1.5 left-1.5 w-[3px] rounded-full bg-accent/70" />
          <p className="line-clamp-3 whitespace-pre-wrap break-words text-[11.5px] leading-snug text-fg" title={ctx.selectedText}>
            {ctx.selectedText}
          </p>
          <button
            type="button"
            aria-label="Don't include the selected text"
            onClick={() => onParts({ ...parts, selection: false })}
            className="absolute right-1 top-1 grid h-5 w-5 cursor-pointer place-items-center rounded-full text-fg-faint transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {noSelectionRead && (
        <p className="text-[10.5px] text-fg-muted">
          No highlighted text came through from {ctx.app}. Some apps don't share it; copy it and paste it here instead.
        </p>
      )}

      {showSelection && (
        <div role="group" aria-label="Quick actions for the selected text" className="flex flex-wrap gap-1.5">
          {SELECTION_ACTIONS.map((a) => {
            const Icon = ACTION_ICON[a.id];
            return (
              <button
                key={a.id}
                type="button"
                disabled={disabled}
                onClick={() => onAction(a.id)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-fg transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Icon aria-hidden className="h-3 w-3 text-fg-muted" />
                {a.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** After a reply to text from another app: put it back there, or copy it. */
export function PasteBackRow({ app, onPaste, onCopy }: { app: string; onPaste: () => void; onCopy: () => void }) {
  return (
    <div className="nimbus-enter-rise flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={onPaste}
        title={`Pastes the reply into ${app}. It also stays on your clipboard.`}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-fg px-3 py-1 text-[11px] font-semibold text-canvas transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <ClipboardPaste aria-hidden className="h-3.5 w-3.5" />
        Paste into {app}
      </button>
      <button
        type="button"
        onClick={onCopy}
        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-fg transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Copy aria-hidden className="h-3 w-3 text-fg-muted" />
        Copy
      </button>
    </div>
  );
}
