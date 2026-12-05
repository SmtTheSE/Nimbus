import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { BotCardView } from './BotCardView';
import { readBotCardLink } from '../../shared/bot-card.ts';
import type { BotCard } from '../../shared/bot-card.ts';

const DOWNLOAD_URL = 'https://github.com/SmtTheSE/Nimbus/releases/latest';
const HOME_URL = 'https://smtthese.github.io/Nimbus/';

/**
 * The page a shared bot link opens (https://smtthese.github.io/Nimbus/#bot=...). The bot is read
 * from the link's #fragment in this browser; the site never receives it.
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
        document.title = `${c.name} · a Nimbus bot`;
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
    <main className="min-h-screen bg-[#fafafa] px-5 py-10 text-[#0a0a0a]">
      <div className="mx-auto max-w-[520px] space-y-5">
        <a href={HOME_URL} className="inline-flex items-center gap-2 text-[14px] font-semibold">
          <span className="inline-block h-5 w-5 rounded-md bg-[#2563eb]" aria-hidden /> Nimbus
        </a>

        {error && (
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 text-[14px]">
            <div className="font-semibold">This bot link doesn't work</div>
            <div className="mt-1 text-zinc-600">{error}</div>
          </div>
        )}

        {card && (
          <>
            <div>
              <h1 className="text-[24px] font-semibold tracking-tight">Someone shared a bot with you</h1>
              <p className="mt-1 text-[14.5px] text-zinc-600">
                It runs on your own computer, in Nimbus, using the Antigravity plan you already have. No API key.
              </p>
            </div>
            <BotCardView card={card} instructionsOpen />
            <ol className="space-y-2 rounded-2xl border border-zinc-200 bg-white p-4 text-[14px]">
              <li>
                <span className="font-semibold">1.</span> Get Nimbus for Mac or Windows (free).
              </li>
              <li>
                <span className="font-semibold">2.</span> Copy this link.
              </li>
              <li>
                <span className="font-semibold">3.</span> In Nimbus, open Bots, click <span className="font-medium">Add from link</span>, and paste it.
                You'll read the bot in full before adding it, and its routines start switched off.
              </li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <a
                href={DOWNLOAD_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-[#0a0a0a] px-5 py-2.5 text-[15px] font-medium text-white transition hover:bg-zinc-800"
              >
                <Download className="h-4 w-4" aria-hidden /> Get Nimbus
              </a>
              <button
                type="button"
                onClick={copy}
                aria-live="polite"
                className="inline-flex items-center gap-2 rounded-full border border-zinc-300 bg-white px-5 py-2.5 text-[15px] font-medium transition hover:bg-zinc-50 cursor-pointer"
              >
                {copied ? <Check className="h-4 w-4 text-[#16a34a]" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                {copied ? 'Copied' : 'Copy this link'}
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
