import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { BOT_TEMPLATES, type BotTemplate } from '../../shared/bot-templates.ts';
import { BOT_TEAMS, teamTemplates } from '../../shared/bot-teams.ts';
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

export type BotsTab = 'library' | 'manage' | 'mascot';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Adds the bot; resolves when it exists. */
  onAdd: (templateId: string) => Promise<void>;
  /** Adds a whole team (a lead plus specialists); resolves when they exist. */
  onAddTeam?: (teamId: string) => Promise<void>;
  onScratch: () => void;
  /** Optional Manage tab body; receives a callback to switch back to Library / Add. */
  renderManage?: (openLibrary: () => void) => React.ReactNode;
  /** Optional Mascot customizer tab body. */
  renderMascot?: () => React.ReactNode;
  initialTab?: BotsTab;
}

/** The unified Bots dialog: pick a ready-made bot, manage existing bots, or customize mascots. */
export function BotLibraryModal({
  open,
  onClose,
  onAdd,
  onAddTeam,
  onScratch,
  renderManage,
  renderMascot,
  initialTab = 'library',
}: Props) {
  const { ref, handleBackdropClick, handleCancel, handleKeyDown } = useModalRef(open, onClose);
  const [adding, setAdding] = useState<string | null>(null);
  const [tab, setTab] = useState<BotsTab>(initialTab);
  const tabRefs = useRef<Record<BotsTab, HTMLButtonElement | null>>({ library: null, manage: null, mascot: null });
  const baseId = useId();

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const tabs: { id: BotsTab; label: string }[] = [
    { id: 'library', label: 'Library' },
    ...(renderManage ? [{ id: 'manage' as const, label: 'Manage' }] : []),
    ...(renderMascot ? [{ id: 'mascot' as const, label: 'Mascot' }] : []),
  ];
  const hasTabs = tabs.length > 1;

  const onTabKeyDown = (e: React.KeyboardEvent) => {
    if (!hasTabs) return;
    const idx = tabs.findIndex((t) => t.id === tab);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const nextIdx =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? tabs.length - 1
            : (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      const next = tabs[nextIdx].id;
      setTab(next);
      tabRefs.current[next]?.focus();
    }
  };

  return (
    <dialog
      ref={ref}
      aria-label="Bots"
      onCancel={handleCancel}
      onKeyDown={handleKeyDown}
      onClick={handleBackdropClick}
      className="nimbus-dialog"
      style={{ maxWidth: tab === 'mascot' ? 860 : 760 }}
    >
      <div className="max-h-[88vh] overflow-y-auto p-5">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-fg">
              {tab === 'manage'
                ? 'Manage bots'
                : tab === 'mascot'
                  ? 'Customize mascot'
                  : 'Pick a bot, give it a job'}
            </h2>
            <p className="text-xs text-fg-muted">
              {tab === 'manage'
                ? 'Choose a bot to edit its instructions, knowledge, and settings.'
                : tab === 'mascot'
                  ? 'Pick a shape, colour, name, or custom image for any bot.'
                  : 'Each bot comes with its role, the access its job needs, and routines you can switch on later. Anything outside its job, it asks first.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close bots dialog"
            onClick={onClose}
            className="rounded-full p-1.5 text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {hasTabs && (
          <div
            role="tablist"
            aria-label="Bots sections"
            onKeyDown={onTabKeyDown}
            className="mb-4 inline-flex items-center gap-0.5 rounded-full border border-hairline bg-raised p-0.5"
          >
            {tabs.map((t) => {
              const selected = tab === t.id;
              return (
                <button
                  key={t.id}
                  id={`${baseId}-tab-${t.id}`}
                  ref={(el) => {
                    tabRefs.current[t.id] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`${baseId}-panel-${t.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setTab(t.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                    selected ? 'bg-surface text-fg shadow-xs' : 'text-fg-muted hover:text-fg'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        )}

        {tab === 'library' && (
          <div
            id={`${baseId}-panel-library`}
            role={hasTabs ? 'tabpanel' : undefined}
            aria-labelledby={hasTabs ? `${baseId}-tab-library` : undefined}
          >
            <div className="max-h-[58vh] space-y-4 overflow-y-auto pr-0.5">
            {onAddTeam && (
              <section aria-label="Bot teams" className="space-y-2">
                <div>
                  <div className="text-[12px] font-semibold uppercase tracking-wider text-fg-muted">Teams for your business</div>
                  <p className="text-[11.5px] text-fg-muted">You talk to the Chief of Staff. It hands each job to the right bot and reports back. Bots draft; you approve anything that goes out.</p>
                </div>
                {BOT_TEAMS.map((team) => {
                  const bots = teamTemplates(team);
                  const id = `team:${team.id}`;
                  return (
                    <div key={team.id} className="rounded-2xl border-[0.8px] border-hairline bg-raised p-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-[13.5px] font-semibold text-fg">{team.name}</div>
                          <div className="text-[11.5px] leading-snug text-fg-muted">{team.tagline}</div>
                          <div className="mt-1 text-[11px] text-fg-faint">{team.forWho}</div>
                        </div>
                        <button
                          type="button"
                          disabled={adding !== null}
                          onClick={async () => {
                            setAdding(id);
                            try {
                              await onAddTeam(team.id);
                              onClose();
                            } finally {
                              setAdding(null);
                            }
                          }}
                          className="shrink-0 rounded-full bg-accent px-3.5 py-1.5 text-[12px] font-semibold text-on-accent transition hover:opacity-90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 cursor-pointer"
                        >
                          {adding === id ? 'Adding team…' : 'Add team'}
                        </button>
                      </div>
                      {/* The layers: the lead on top, specialists below it */}
                      <div className="mt-3 flex flex-col items-start gap-1.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold" style={{ backgroundColor: tint(bots[0].accent, 0.14) }}>
                          <CloudMascotAvatar size={16} accent={bots[0].accent} /> {bots[0].name} <span className="font-normal text-fg-muted">· leads</span>
                        </span>
                        <div className="ml-3 flex flex-wrap gap-1.5 border-l border-hairline pl-3">
                          {bots.slice(1).map((b) => (
                            <span key={b.id} title={b.tagline} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium text-fg" style={{ backgroundColor: tint(b.accent, 0.12) }}>
                              <CloudMascotAvatar size={14} accent={b.accent} /> {b.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="pt-1 text-[12px] font-semibold uppercase tracking-wider text-fg-muted">Or add one bot</div>
              </section>
            )}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {BOT_TEMPLATES.map((t) => (
                <div key={t.id} className="flex flex-col rounded-2xl border-[0.8px] border-hairline bg-raised p-3.5">
                  <div className="mb-2 flex items-center gap-2.5">
                    <span
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: tint(t.accent, 0.15) }}
                    >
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
                    className="mt-auto self-start rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-on-accent transition hover:opacity-90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 cursor-pointer"
                    style={{ backgroundColor: t.accent }}
                  >
                    {adding === t.id ? 'Adding…' : `Add ${t.name}`}
                  </button>
                </div>
              ))}
            </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-hairline pt-3.5">
              <span className="text-[11px] text-fg-muted">Each bot gets its own threads and memory.</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onScratch();
                }}
                className="rounded-full border-[0.8px] border-hairline bg-raised px-4 py-1.5 text-xs font-medium text-fg hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
              >
                Start from scratch
              </button>
            </div>
          </div>
        )}

        {renderManage && tab === 'manage' && (
          <div
            id={`${baseId}-panel-manage`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-manage`}
          >
            {renderManage(() => setTab('library'))}
          </div>
        )}

        {renderMascot && tab === 'mascot' && (
          <div
            id={`${baseId}-panel-mascot`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-mascot`}
            className="pt-1"
          >
            {renderMascot()}
          </div>
        )}
      </div>
    </dialog>
  );
}
