import React, { useState } from 'react';
import { ArrowUpRight, KeyRound, EyeOff } from 'lucide-react';
import type { SignInRequest } from '../../shared/sign-in.ts';
import { signInAnswer } from '../../shared/sign-in.ts';

interface Props {
  request: SignInRequest;
  /** Only the latest message's card can still be answered. */
  active: boolean;
  disabled?: boolean;
  /** Sends the person's answer as their next message. */
  onAnswer: (text: string) => void;
}

/**
 * "Sign in once" (shared/sign-in.ts): the bot reached a login. The person opens the page in their own
 * browser and types the password and any code there; Nimbus never sees either, and no bot may look at
 * the screen until they answer. The sign-in stays in that browser for the bot's next runs.
 */
export function SignInCard({ request, active, disabled, onAnswer }: Props) {
  const [opened, setOpened] = useState(false);
  const open = () => {
    setOpened(true);
    void window.nimbus?.openExternal?.(request.url);
  };
  const primary = 'rounded-full bg-fg text-canvas hover:opacity-90 px-3.5 py-1.5 text-[13px] font-medium disabled:opacity-40 transition cursor-pointer';
  const secondary = 'rounded-full border border-hairline bg-surface hover:bg-hover px-3.5 py-1.5 text-[13px] font-medium text-fg disabled:opacity-40 transition cursor-pointer';

  return (
    <div className="mt-3 max-w-[380px] rounded-[20px] border border-hairline bg-surface p-4 text-sm text-fg shadow-[0_10px_30px_rgba(15,23,42,0.08)] space-y-2.5 animate-nimbus-msg-in">
      <div>
        <span className="inline-flex items-center gap-1.5 text-[12px] text-fg-muted">
          <KeyRound className="h-3.5 w-3.5 shrink-0 stroke-[1.75]" aria-hidden />
          Sign in yourself
        </span>
        <div className="mt-1 flex items-center gap-2 min-w-0">
          <span className="text-[14.5px] font-medium text-fg truncate">{request.site}</span>
          <span className="shrink-0 rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium text-fg-muted">{request.host}</span>
        </div>
        {request.why && <p className="mt-0.5 text-[13px] text-fg-muted">{request.why}</p>}
      </div>

      {active && (
        <p className="flex items-start gap-1.5 text-[12px] leading-snug text-fg-muted">
          <EyeOff className="mt-px h-3.5 w-3.5 shrink-0 stroke-[1.75]" aria-hidden />
          <span>Type the password and any code in your browser. Nimbus never sees them, and bots can&apos;t look at your screen until you&apos;re done.</span>
        </p>
      )}

      {active ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {opened ? (
            <>
              <button type="button" disabled={disabled} onClick={() => onAnswer(signInAnswer(request.site, 'done'))} className={primary}>
                I&apos;m signed in
              </button>
              <button type="button" disabled={disabled} onClick={open} className={`${secondary} inline-flex items-center gap-1`}>
                Open again <ArrowUpRight className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
              </button>
            </>
          ) : (
            <>
              <button type="button" disabled={disabled} onClick={open} className={`${primary} inline-flex items-center gap-1`}>
                Open sign-in page <ArrowUpRight className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
              </button>
              <button type="button" disabled={disabled} onClick={() => onAnswer(signInAnswer(request.site, 'done'))} className={secondary}>
                I&apos;m signed in
              </button>
            </>
          )}
          <button type="button" disabled={disabled} onClick={() => onAnswer(signInAnswer(request.site, 'skip'))} className={`${secondary} text-fg-muted`}>
            Skip
          </button>
        </div>
      ) : (
        <p className="text-xs text-fg-muted">Answered.</p>
      )}
    </div>
  );
}
