import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { BotCardView } from './BotCardView';
import { readBotCardLink } from '../../shared/bot-card.ts';
import type { BotCard } from '../../shared/bot-card.ts';

const DOWNLOAD_URL = 'https://github.com/SmtTheSE/Nimbus/releases/latest';
const HOME_URL = 'https://nimbusbot.tech/';

/**
 * The page a shared bot link opens (https://nimbusbot.tech/#bot=...). Minimal: the bot,
 * one button to get Nimbus, one to copy the link. The bot is read from the #fragment in this
 * browser; the site never receives it.
 */
export function BotCardPage() {
  const [card, setCard] = useState<BotCard | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    readBotCardLink(window.location.href)
      .then((c) => {
        setCard(c);
        document.title = `${c.name} · Nimbus bot`;
      })
      .catch((err) => setError((err as Error).message));
    return () => clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the address bar still has it */
    }
  };

  return (
    <main className="flex min-h-screen flex-col bg-white text-[#0a0a0a]">
      <header className="px-6 py-5">
        <a href={HOME_URL} className="text-[14px] font-semibold tracking-tight">
          Nimbus
        </a>
      </header>

      <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-6 pb-24">
        {error && (
          <div className="text-center">
            <h1 className="text-[20px] font-semibold tracking-tight">This bot link doesn't work</h1>
            <p className="mt-2 text-[14px] text-zinc-500">{error}</p>
          </div>
        )}

        {card && (
          <>
            <div className="text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-zinc-100 text-[30px]" aria-hidden>
                {card.emoji}
              </div>
              <h1 className="mt-5 text-[28px] font-semibold tracking-tight">{card.name}</h1>
              {card.tagline && <p className="mx-auto mt-2 max-w-[360px] text-[15px] leading-snug text-zinc-500">{card.tagline}</p>}
            </div>

            <div className="mt-8 flex flex-col gap-2">
              <a
                href={DOWNLOAD_URL}
                target="_blank"
                rel="noreferrer"
                className="rounded-full bg-[#0a0a0a] px-5 py-3 text-center text-[15px] font-medium text-white transition hover:bg-zinc-800"
              >
                Get Nimbus
              </a>
              <button
                type="button"
                onClick={copy}
                aria-live="polite"
                className="inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-[15px] font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-[#0a0a0a] cursor-pointer"
              >
                {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                {copied ? 'Copied' : 'Copy link'}
              </button>
            </div>
            <p className="mt-3 text-center text-[12.5px] text-zinc-400">In Nimbus, open Bots, then Add from link.</p>

            <div className="mt-10 border-t border-zinc-100 pt-6">
              <BotCardView card={card} header={false} />
            </div>
          </>
        )}
      </div>

      <footer className="px-6 py-5 text-center text-[12px] text-zinc-400">Runs on your computer, on your own Antigravity or ChatGPT plan. Free and open source under MIT.</footer>
    </main>
  );
}
