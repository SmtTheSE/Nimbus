import React, { useState } from 'react';
import { ArrowUpRight, KeyRound } from 'lucide-react';
import type { SignInRequest } from '../../shared/sign-in.ts';
import { signInAnswer } from '../../shared/sign-in.ts';

interface Props {
  request: SignInRequest;
  /** Only the latest message's card can still be answered. */
  active: boolean;
  disabled?: boolean;
  /** Sends the person's answer as their next message. */
  onAnswer: (text: string) => void;
  onOpen: () => Promise<void>;
}

/**
 * "Sign in once" (shared/sign-in.ts): the bot reached a login. The person opens the page in their own
 * browser and types the password and any code there; Nimbus never sees either, and no bot may look at
 * the screen until they answer. The sign-in stays in that browser for the bot's next runs.
 */
export function SignInCard({ request, active, disabled, onAnswer, onOpen }: Props) {
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState('');
  const open = async () => {
    setError('');
    try { await onOpen(); setOpened(true); }
    catch { setError('Could not open this sign-in page. Reopen the latest chat result and try again.'); }
  };
  const pill =
    'shrink-0 inline-flex items-center gap-1 rounded-full px-3 py-1 text-[12.5px] font-medium transition disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:cursor-default';
  const primary = `${pill} border border-hairline bg-raised text-fg hover:bg-hover`;
  const secondary = `${pill} border border-hairline text-fg hover:bg-hover`;
  const ghost = `${pill} text-fg-muted hover:bg-hover hover:text-fg`;

  const explanation = request.why
    ? `${request.why} Sign in in your browser — Nimbus never sees your password.`
    : 'Sign in in your browser — Nimbus never sees your password or watches your screen.';

  return (
    <div
      data-signin-card="true"
      className="mt-3 max-w-[460px] rounded-2xl border border-hairline bg-surface px-4 py-3 text-fg space-y-2 animate-nimbus-msg-in"
    >
      <div className="flex items-center gap-2 min-w-0">
        <KeyRound className="h-3.5 w-3.5 shrink-0 stroke-[1.75] text-fg-muted" aria-hidden />
        <span className="text-[13.5px] font-medium text-fg truncate">Sign in to {request.site}</span>
        {request.host && (
          <span className="shrink-0 text-[12px] text-fg-faint truncate">{request.host}</span>
        )}
      </div>

      {active ? (
        <>
          <p className="text-[12.5px] leading-snug text-fg-muted">{explanation}</p>
          {error && <p role="alert" className="text-xs text-danger-text">{error}</p>}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {opened ? (
              <>
                <button type="button" disabled={disabled} onClick={() => onAnswer(signInAnswer(request.site, 'done'))} className={primary}>
                  I&apos;m signed in
                </button>
                <button type="button" disabled={disabled} onClick={open} className={secondary}>
                  <span>Open again</span>
                  <ArrowUpRight className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
                </button>
              </>
            ) : (
              <>
                <button type="button" disabled={disabled} onClick={open} className={primary}>
                  <span>Open sign-in page</span>
                  <ArrowUpRight className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
                </button>
                <button type="button" disabled={disabled} onClick={() => onAnswer(signInAnswer(request.site, 'done'))} className={secondary}>
                  I&apos;m signed in
                </button>
              </>
            )}
            <button type="button" disabled={disabled} onClick={() => onAnswer(signInAnswer(request.site, 'skip'))} className={ghost}>
              Skip
            </button>
          </div>
        </>
      ) : (
        <p className="text-[12px] text-fg-faint">Answered.</p>
      )}
    </div>
  );
}
