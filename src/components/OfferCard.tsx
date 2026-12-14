import React from 'react';
import { Loader2 } from 'lucide-react';

/**
 * The one look for everything a bot offers in the chat (connect an app, sign in, set up a routine),
 * GrokBot-style: an app tile, a title with one line under it, and the one action on the right.
 * Anything more (a note, a second choice, a small form) sits under that row.
 */
export function OfferCard({
  tile,
  title,
  line,
  action,
  children,
  label,
  ...data
}: {
  /** The app's logo or an icon, shown in a soft square. */
  tile: React.ReactNode;
  title: React.ReactNode;
  line?: React.ReactNode;
  /** The main button, a status ("Connected") or nothing. */
  action?: React.ReactNode;
  children?: React.ReactNode;
  /** Names the card for screen readers. */
  label?: string;
} & Record<`data-${string}`, string>) {
  return (
    <section aria-label={label} {...data} className="mt-3 max-w-[460px] animate-nimbus-msg-in rounded-3xl border border-hairline bg-surface text-fg">
      <div className="flex items-center gap-3.5 px-4 py-3.5">
        <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-subtle text-fg-muted">
          {tile}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium text-fg">{title}</div>
          {line && <div className="text-[12.5px] leading-snug text-fg-muted" role="status">{line}</div>}
        </div>
        {action}
      </div>
      {children && <div className="space-y-2.5 px-4 pb-3.5 -mt-1">{children}</div>}
    </section>
  );
}

const pill =
  'shrink-0 inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition cursor-pointer disabled:cursor-default disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1';

/** The card's one main action: filled, like GrokBot's. */
export function OfferButton({ busy, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} className={`${pill} bg-fg text-canvas hover:opacity-90`}>
      {busy && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}

/** A quieter second choice. */
export function OfferQuietButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className={`${pill} border border-hairline bg-surface text-fg hover:bg-hover`} />;
}

/** A text link under the row ("Skip", "Open Connectors"). */
export const offerLink =
  'rounded text-[12.5px] text-fg-muted underline-offset-2 transition hover:text-fg hover:underline cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
