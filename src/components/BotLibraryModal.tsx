import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronLeft, X } from 'lucide-react';
import type { BotCard } from '../../shared/bot-card.ts';
import { AddBotFromLink } from './AddBotFromLink';
import { BotGallery, type GalleryPage, type OwnedBots } from './BotGallery';
import { useModalRef } from './Modals';

export type BotsTab = 'library' | 'manage' | 'mascot';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Library bots the person already has. */
  owned: OwnedBots;
  /** Adds the bot; resolves when it exists. */
  onAdd: (templateId: string) => Promise<void>;
  /** Adds a whole team (a lead plus specialists); resolves when they exist. */
  onAddTeam?: (teamId: string) => Promise<void>;
  /** Opens a bot the person has. */
  onOpenBot?: (botId: string) => Promise<void>;
  onScratch: () => void;
  /** Adds a bot someone shared as a link; when set, the library shows "Add from link". */
  onAddFromCard?: (card: BotCard) => Promise<void>;
  /** Optional Manage tab body; receives a callback to switch back to the library. */
  renderManage?: (openLibrary: () => void) => React.ReactNode;
  /** Optional Mascot customizer tab body. */
  renderMascot?: () => React.ReactNode;
  initialTab?: BotsTab;
}

const HOME: GalleryPage = { kind: 'home' };
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

/** The Bots window: the gallery of ready-made bots and teams, your own bots, and the mascot customizer. */
export function BotLibraryModal({ open, onClose, owned, onAdd, onAddTeam, onOpenBot, onScratch, onAddFromCard, renderManage, renderMascot, initialTab = 'library' }: Props) {
  // Built only while it is on screen (and while it fades out), so its mascots cost nothing the rest of the time
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (open) return setLeaving(true);
    const timer = window.setTimeout(() => setLeaving(false), 220);
    return () => window.clearTimeout(timer);
  }, [open]);
  const shown = open || leaving;

  const [page, setPage] = useState<GalleryPage>(HOME);
  const [linkOpen, setLinkOpen] = useState(false);
  const [tab, setTab] = useState<BotsTab>(initialTab);
  const [adding, setAdding] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const inside = tab === 'library' && (linkOpen || page.kind !== 'home');
  const back = () => {
    setLinkOpen(false);
    setPage(HOME);
  };

  const { ref, handleBackdropClick, handleKeyDown } = useModalRef(open, onClose);
  const tabRefs = useRef<Record<BotsTab, HTMLButtonElement | null>>({ library: null, manage: null, mascot: null });
  const scroller = useRef<HTMLDivElement>(null);
  const baseId = useId();

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setPage(HOME);
    setLinkOpen(false);
    setProblem('');
  }, [open, initialTab]);

  const tabs: { id: BotsTab; label: string }[] = [
    { id: 'library', label: 'Library' },
    ...(renderManage ? [{ id: 'manage' as const, label: 'Your bots' }] : []),
    ...(renderMascot ? [{ id: 'mascot' as const, label: 'Mascot' }] : []),
  ];

  const openTab = (next: BotsTab) => {
    if (next === tab) return back();
    back();
    setProblem('');
    setTab(next);
    scroller.current?.scrollTo({ top: 0 });
  };

  const onTabKeyDown = (e: React.KeyboardEvent) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const idx = tabs.findIndex((t) => t.id === tab);
    const nextIdx = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    openTab(tabs[nextIdx].id);
    tabRefs.current[tabs[nextIdx].id]?.focus();
  };

  const run = async (id: string, work: () => Promise<void>, failed: string) => {
    setAdding(id);
    setProblem('');
    try {
      await work();
      onClose();
    } catch {
      setProblem(failed);
    } finally {
      setAdding(null);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-label="Bots"
      onCancel={(e) => {
        e.preventDefault();
        if (inside) back();
        else onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && inside) {
          e.preventDefault();
          e.stopPropagation();
          back();
          return;
        }
        handleKeyDown(e);
      }}
      onClick={handleBackdropClick}
      className="nimbus-dialog overflow-hidden"
      style={{ maxWidth: 1080 }}
    >
      {shown && (
        <div className="relative flex h-[min(86vh,820px)] flex-col bg-canvas">
          <div className="flex shrink-0 items-center justify-between gap-4 px-5 pb-2 pt-4 sm:px-8">
            <div role="tablist" aria-label="Bots sections" onKeyDown={onTabKeyDown} className="-ml-3 flex items-center gap-0.5">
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
                    aria-controls={`${baseId}-panel`}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => openTab(t.id)}
                    className={`h-8 rounded-full px-3 text-[13.5px] transition cursor-pointer ${FOCUS} ${selected ? 'font-medium text-fg' : 'text-fg-muted hover:text-fg'}`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
            <button type="button" aria-label="Close bots" onClick={onClose} className={`-mr-2 flex h-8 w-8 items-center justify-center rounded-full text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer ${FOCUS}`}>
              <X aria-hidden className="h-4 w-4 stroke-[1.75]" />
            </button>
          </div>

          <div ref={scroller} id={`${baseId}-panel`} role="tabpanel" aria-labelledby={`${baseId}-tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pb-12 pt-4 sm:px-8">
            {tab === 'library' &&
              (linkOpen && onAddFromCard ? (
                <div className="nimbus-enter-fade mx-auto max-w-[560px]">
                  <button type="button" onClick={back} className={`-ml-2 mb-6 inline-flex h-8 items-center gap-1 rounded-full pl-1.5 pr-3 text-[13.5px] text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer ${FOCUS}`}>
                    <ChevronLeft aria-hidden className="h-4 w-4 stroke-[1.75]" />
                    All bots
                  </button>
                  <h2 className="text-[28px] font-medium tracking-[-0.025em] text-fg">Add from a link</h2>
                  <p className="mb-5 mt-1 text-[14px] text-fg-muted">Paste a bot someone shared with you. You can read it in full first.</p>
                  <AddBotFromLink
                    onAdd={async (card) => {
                      await onAddFromCard(card);
                      onClose();
                    }}
                  />
                </div>
              ) : (
                <BotGallery
                  page={page}
                  onPage={setPage}
                  scroller={scroller}
                  adding={adding}
                  owned={owned}
                  onAdd={(id) => void run(id, () => onAdd(id), 'Could not add this bot. Try again.')}
                  onAddTeam={onAddTeam && ((id) => void run(`team:${id}`, () => onAddTeam(id), 'Could not add this team. Try again.'))}
                  onOpenBot={onOpenBot && ((id) => void run(`open:${id}`, () => onOpenBot(id), 'Could not open this bot. Try again.'))}
                  onScratch={() => {
                    onClose();
                    onScratch();
                  }}
                  onFromLink={onAddFromCard && (() => setLinkOpen(true))}
                />
              ))}
            {tab === 'manage' && renderManage && <div className="nimbus-enter-fade">{renderManage(() => openTab('library'))}</div>}
            {tab === 'mascot' && renderMascot && (
              <div className="nimbus-enter-fade max-w-[920px]">
                <h2 className="text-[28px] font-medium tracking-[-0.025em] text-fg">Mascot</h2>
                <p className="mb-6 mt-1 text-[14px] text-fg-muted">Pick a shape, colour, name or image for each bot.</p>
                {renderMascot()}
              </div>
            )}
          </div>

          {problem && (
            <p role="alert" className="nimbus-enter-pop-up absolute inset-x-0 bottom-5 mx-auto w-fit rounded-full bg-fg px-4 py-2 text-[13px] text-canvas shadow-lg">
              {problem}
            </p>
          )}
        </div>
      )}
    </dialog>
  );
}
