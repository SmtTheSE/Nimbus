import { copyText } from '../lib/copyText';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, ExternalLink, Globe, Link2, X } from 'lucide-react';
import { useModalRef } from './Modals';
import { BotCardView } from './BotCardView';
import { botCardLink, cardFromBot, leftOut } from '../../shared/bot-card.ts';
import type { BotCard } from '../../shared/bot-card.ts';
import type { Project, Routine } from '../types';

const REDDIT_SUBMIT = 'https://www.reddit.com/submit';

/**
 * Share a bot as a link, in the same share panel as reports. The link carries only the bot's job
 * (see shared/bot-card.ts); nothing is uploaded. Anyone who opens it sees the bot and can add it.
 */
export function ShareBotDialog({
  bot,
  routines,
  onClose,
  onToast,
}: {
  bot: Project | null;
  routines: Routine[];
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const open = !!bot;
  const { ref, handleBackdropClick, handleCancel, handleKeyDown } = useModalRef(open, onClose);
  const [card, setCard] = useState<BotCard | null>(null);
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [peek, setPeek] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const mine = bot ? routines.filter((r) => r.projectId === bot.id) : [];

  useEffect(() => {
    if (!bot) return;
    let live = true;
    setCard(null);
    setLink('');
    setError('');
    setCopied(false);
    setPeek(false);
    try {
      const c = cardFromBot(bot, mine);
      setCard(c);
      botCardLink(c).then((l) => live && setLink(l)).catch((err) => live && setError((err as Error).message));
    } catch (err) {
      setError((err as Error).message);
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot?.id, bot?.updatedAt]);

  const copy = async () => {
    if (await copyText(link)) {
      setCopied(true);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
      onToast('Link copied. Anyone with it can add this bot.');
    } else {
      onToast('Could not copy. Click the link to select it, then copy it.');
    }
  };

  const openUrl = (url: string) => {
    if (window.nimbus?.openExternal) void window.nimbus.openExternal(url);
    else window.open(url, '_blank', 'noopener');
  };

  const quiet =
    'inline-flex items-center gap-1 rounded-full px-1 transition hover:text-fg disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

  return (
    <dialog
      ref={ref}
      aria-label={bot ? `Share ${bot.name}` : 'Share bot'}
      onCancel={handleCancel}
      onKeyDown={handleKeyDown}
      onClick={handleBackdropClick}
      className="nimbus-dialog overflow-hidden"
      style={{ maxWidth: 380 }}
    >
      {bot && (
        <div className="max-h-[88vh] overflow-y-auto p-4 text-fg">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">Share &ldquo;{bot.name}&rdquo;</div>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="-mr-1 rounded-full p-1 text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X size={15} aria-hidden />
            </button>
          </div>

          <div className="mt-3 flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-subtle text-[11px] font-semibold text-fg-muted">You</span>
            <span className="flex-1 text-[13px]">You</span>
            <span className="text-[12px] text-fg-muted">Owner</span>
          </div>

          <div className="mt-3 flex items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-subtle text-fg-muted">
              <Globe size={14} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium">Anyone with the link</div>
              <div className="text-[11.5px] text-fg-muted">Can see this bot and add it to their Nimbus.</div>
            </div>
          </div>

          {error && <div className="mt-3 rounded-xl bg-danger-tint px-3 py-2 text-[12px] text-danger-text">{error}</div>}

          {link && (
            <label className="mt-3 flex items-center gap-2 rounded-xl border-[0.8px] border-hairline bg-subtle px-3 py-2">
              <Link2 size={14} className="shrink-0 text-fg-muted" aria-hidden />
              <input
                readOnly
                value={link}
                aria-label="Bot link"
                onFocus={(e) => e.currentTarget.select()}
                className="min-w-0 flex-1 truncate bg-transparent text-[12px] text-fg-muted focus:outline-none"
              />
            </label>
          )}

          <button
            type="button"
            disabled={!link}
            onClick={copy}
            aria-live="polite"
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full bg-fg px-3 py-2 text-[13px] font-medium text-canvas transition hover:opacity-90 active:scale-[0.98] disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied ? 'Copied' : 'Copy link'}
          </button>

          <div className="mt-3 flex items-center justify-center gap-4 text-[12px] text-fg-muted">
            <button type="button" className={quiet} disabled={!link} onClick={() => openUrl(link)}>
              <ExternalLink size={12} aria-hidden /> Open page
            </button>
            <button
              type="button"
              className={quiet}
              disabled={!link || !card}
              onClick={() => card && openUrl(`${REDDIT_SUBMIT}?${new URLSearchParams({ url: link, title: `My ${card.name} bot for Nimbus: ${card.tagline || 'grab it'}` })}`)}
            >
              Post on Reddit
            </button>
            {card && (
              <button type="button" className={quiet} aria-expanded={peek} onClick={() => setPeek((v) => !v)}>
                What it shares <ChevronDown size={12} className={peek ? 'rotate-180 transition' : 'transition'} aria-hidden />
              </button>
            )}
          </div>

          {card && peek && (
            <div className="mt-4 space-y-3 border-t-[0.8px] border-hairline pt-4">
              <BotCardView card={card} />
              <p className="text-[11.5px] leading-snug text-fg-muted">
                Not shared: its {leftOut(mine).join(', ')}. Nothing is uploaded; the bot travels inside the link.
              </p>
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
