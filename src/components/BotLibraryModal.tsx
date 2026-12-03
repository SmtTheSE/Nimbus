import React, { useState } from 'react';
import { X } from 'lucide-react';
import { BOT_TEMPLATES, type BotTemplate } from '../../shared/bot-templates.ts';
import { describeSchedule } from '../../shared/schedule.ts';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { tint } from './BotAvatar';
import { useModalRef } from './Modals';

/** Plain words for a scope entry. */
const SCOPE_WORDS: Record<string, string> = {
  'mail.read': 'Reads mail',
  'mail.send': 'Sends mail after you approve',
  'messages.read': 'Reads messages',
  'messages.send': 'Sends messages after you approve',
  'files.read': 'Reads files',
  'files.change': 'Moves and writes files',
  'computer.see': 'Sees the screen',
  'computer.control': 'Uses mouse and keyboard',
  'shell.run': 'Runs any command',
};

export function scopeWords(t: Pick<BotTemplate, 'scope'>): string[] {
  const tools = t.scope.map((s) => /^command\(([^\s)]+)/.exec(s)?.[1]).filter(Boolean);
  const words = t.scope.filter((s) => SCOPE_WORDS[s]).map((s) => SCOPE_WORDS[s]);
  if (tools.length) words.push(`Uses ${tools.join(', ')}`);
  return words;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Adds the bot; resolves when it exists. */
  onAdd: (templateId: string) => Promise<void>;
  onScratch: () => void;
}

/** The bot library: pick a ready-made bot for a job, add it in one click. */
export function BotLibraryModal({ open, onClose, onAdd, onScratch }: Props) {
  const { ref, handleBackdropClick } = useModalRef(open, onClose);
  const [adding, setAdding] = useState<string | null>(null);

  return (
    <dialog ref={ref} onCancel={onClose} onClick={handleBackdropClick} className="nimbus-dialog" style={{ maxWidth: 760 }}>
      <div className="p-5">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold text-fg">Pick a bot, give it a job</h2>
            <p className="text-xs text-fg-muted">
              Each bot comes with its role, the access its job needs, and routines you can switch on later. Anything outside its job, it asks first.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-fg-muted hover:bg-hover">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid max-h-[62vh] grid-cols-1 gap-2.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
          {BOT_TEMPLATES.map((t) => (
            <div key={t.id} className="flex flex-col rounded-2xl border-[0.8px] border-hairline bg-surface p-3.5">
              <div className="mb-2 flex items-center gap-2.5">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ backgroundColor: tint(t.accent, 0.15) }}>
                  <CloudMascotAvatar size={38} accent={t.accent} />
                </span>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold text-fg">{t.name}</div>
                  <div className="text-[11.5px] leading-snug text-fg-muted">{t.tagline}</div>
                </div>
              </div>
              <div className="mb-2 flex flex-wrap gap-1">
                {scopeWords(t).map((w) => (
                  <span key={w} className="rounded-full bg-subtle px-2 py-0.5 text-[10.5px] text-fg-muted">
                    {w}
                  </span>
                ))}
              </div>
              {t.routines.length > 0 && (
                <p className="mb-2 text-[11px] text-fg-muted">
                  Suggested routine: {t.routines.map((r) => `${r.name} (${describeSchedule(r.schedule).toLowerCase()})`).join(', ')} (off until you switch it on)
                </p>
              )}
              <button
                type="button"
                disabled={adding !== null}
                onClick={async () => {
                  setAdding(t.id);
                  try {
                    await onAdd(t.id);
                    onClose();
                  } finally {
                    setAdding(null);
                  }
                }}
                className="mt-auto self-start rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-white transition active:scale-95 disabled:opacity-50"
                style={{ backgroundColor: t.accent }}
              >
                {adding === t.id ? 'Adding…' : `Add ${t.name}`}
              </button>
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-hairline pt-3.5">
          <span className="text-[11px] text-fg-faint">Each bot gets its own threads and memory.</span>
          <button
            type="button"
            onClick={() => {
              onClose();
              onScratch();
            }}
            className="rounded-full border-[0.8px] border-hairline px-4 py-1.5 text-xs font-medium text-fg hover:bg-hover"
          >
            Start from scratch
          </button>
        </div>
      </div>
    </dialog>
  );
}
