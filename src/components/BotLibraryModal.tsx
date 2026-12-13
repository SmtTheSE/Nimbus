import { Skeleton } from './Skeleton';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AddBotFromLink } from './AddBotFromLink';
import type { BotCard } from '../../shared/bot-card.ts';
import {
  Check,
  Clock,
  Eye,
  Folder,
  Info,
  Mail,
  MessageSquare,
  MousePointerClick,
  Search,
  Send,
  Terminal,
  X,
  type LucideIcon,
} from 'lucide-react';
import { BOT_TEMPLATES, type BotTemplate } from '../../shared/bot-templates.ts';
import { BOT_TEAMS, teamTemplates } from '../../shared/bot-teams.ts';
import { describeSchedule } from '../../shared/schedule.ts';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { ConnectorLogo } from './ConnectorLogo';
import { tint } from './BotAvatar';
import { useModalRef } from './Modals';

/** Display-only short descriptions (3–6 words, complete phrases, never cut off). */
const BOT_DESCRIPTIONS: Record<string, string> = {
  'inbox-manager': 'Sorts mail, drafts replies',
  'research-analyst': 'Answers questions with sources',
  'meeting-prep': 'Briefs you before meetings',
  'desktop-pilot': 'Uses your apps for you',
  'docs-writer': 'Turns notes into documents',
  'files-keeper': 'Keeps your files tidy',
  'chief-of-staff': 'Runs your team of bots',
  'deal-manager': 'Moves your sales forward',
  'creative-strategist': 'Makes posts and content',
  'finance-reports': 'Tracks invoices and spending',
  'customer-support': 'Answers your customers',
  'constraint-finder': "Finds what's slowing you down",
  'brand-builder': 'Grows your reputation',
  'social-manager': 'Posts to your social pages',
  'bug-reproducer': 'Tries every bug report',
  'feedback-scout': 'Turns feedback into briefs',
};

function botDescription(t: BotTemplate): string {
  return BOT_DESCRIPTIONS[t.id] || t.tagline;
}

type ScopeChipMeta = { kind: string; label: string; tooltip: string; Icon: LucideIcon };

const SCOPE_CHIP_META: Record<string, ScopeChipMeta> = {
  'mail.read': { kind: 'mail', label: 'Mail', tooltip: 'Can read your email', Icon: Mail },
  'mail.send': { kind: 'sends', label: 'Sends', tooltip: 'Can send email, but only after you say yes', Icon: Send },
  'messages.read': { kind: 'messages', label: 'Messages', tooltip: 'Can read your messages', Icon: MessageSquare },
  'messages.send': { kind: 'sends', label: 'Sends', tooltip: 'Can send messages, but only after you say yes', Icon: Send },
  'files.read': { kind: 'files', label: 'Files', tooltip: 'Can read or edit files on your computer', Icon: Folder },
  'files.change': { kind: 'files', label: 'Files', tooltip: 'Can read or edit files on your computer', Icon: Folder },
  'computer.see': { kind: 'screen', label: 'Screen', tooltip: 'Can see what is on your screen', Icon: Eye },
  'computer.control': { kind: 'mouse', label: 'Mouse', tooltip: 'Can use your mouse and keyboard', Icon: MousePointerClick },
  'shell.run': { kind: 'commands', label: 'Commands', tooltip: 'Can run commands on your computer', Icon: Terminal },
};

const CONNECTOR_TOOLTIPS: Record<string, string> = {
  Gmail: 'Works with your Gmail',
  Calendar: 'Works with your Google Calendar',
  Docs: 'Works with your Google Docs',
  Sheets: 'Works with your Google Sheets',
  Drive: 'Works with your Google Drive',
};

type AccessBadge = { key: string; label: string; tooltip: string; Icon?: LucideIcon; connector?: string };

function accessBadges(t: BotTemplate): AccessBadge[] {
  const out: AccessBadge[] = [];
  const seenKinds = new Set<string>();
  const hay = `${t.id} ${t.name} ${t.tagline} ${t.scope.join(' ')} ${(t.integrations || []).join(' ')}`.toLowerCase();

  for (const s of t.scope) {
    const meta = SCOPE_CHIP_META[s];
    if (meta && !seenKinds.has(meta.kind)) {
      seenKinds.add(meta.kind);
      const tooltip =
        meta.kind === 'files' && !t.scope.includes('files.change')
          ? 'Can read files on your computer'
          : meta.tooltip;
      out.push({ key: meta.kind, label: meta.label, tooltip, Icon: meta.Icon });
    }
  }
  const connectors: Array<[RegExp, string]> = [
    [/\bgmail\b/, 'Gmail'],
    [/\bcalendar\b|\bgcalendar\b|\bmeeting/, 'Calendar'],
    [/\bdocs\b|\bgdocs\b/, 'Docs'],
    [/\bsheets\b|\bgsheets\b/, 'Sheets'],
    [/\bdrive\b|\bgdrive\b/, 'Drive'],
  ];
  for (const [re, name] of connectors) {
    const kind = `conn:${name.toLowerCase()}`;
    if (re.test(hay) && !seenKinds.has(kind)) {
      seenKinds.add(kind);
      out.push({
        key: kind,
        label: name,
        tooltip: CONNECTOR_TOOLTIPS[name] || `Works with ${name}`,
        connector: name,
      });
    }
  }
  return out;
}

function shortLine(text: string, maxWords = 6): string {
  const clean = text.replace(/\.+$/, '').trim();
  const words = clean.split(/\s+/);
  if (words.length <= maxWords) return clean;
  return words.slice(0, maxWords).join(' ');
}

type Category = 'All' | 'Mail' | 'Files' | 'Sales' | 'Meetings';
const CATEGORIES: Category[] = ['All', 'Mail', 'Files', 'Sales', 'Meetings'];

function matchesCategory(t: BotTemplate, cat: Category): boolean {
  if (cat === 'All') return true;
  const hay = `${t.id} ${t.name} ${t.tagline} ${t.scope.join(' ')}`.toLowerCase();
  if (cat === 'Mail') return /mail|inbox|reply|triage/.test(hay);
  if (cat === 'Files') return /file|folder|doc|drive|sheet|clean|organi/.test(hay);
  if (cat === 'Sales') return /sales|lead|outreach|crm|growth|marketing|deal/.test(hay);
  if (cat === 'Meetings') return /meet|calendar|schedule|note|brief|chief/.test(hay);
  return true;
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
  /** Adds a bot someone shared as a link; when set, the Library shows "Add from link". */
  onAddFromCard?: (card: BotCard) => Promise<void>;
  /** Optional Manage tab body; receives a callback to switch back to Library / Add. */
  renderManage?: (openLibrary: () => void) => React.ReactNode;
  /** Optional Mascot customizer tab body. */
  renderMascot?: () => React.ReactNode;
  initialTab?: BotsTab;
}

/** The unified Bots dialog: visual org-chart teams, icon-grid bot picker + detail panel, manage, and mascot customizer. */
export function BotLibraryModal({
  open,
  onClose,
  onAdd,
  onAddTeam,
  onScratch,
  onAddFromCard,
  renderManage,
  renderMascot,
  initialTab = 'library',
}: Props) {
  const { ref, handleBackdropClick, handleCancel, handleKeyDown } = useModalRef(open, onClose);
  const [adding, setAdding] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string>>(() => new Set());
  const [tab, setTab] = useState<BotsTab>(initialTab);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>('All');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [routineOn, setRoutineOn] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const tabRefs = useRef<Record<BotsTab, HTMLButtonElement | null>>({ library: null, manage: null, mascot: null });
  const baseId = useId();

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setQuery('');
      setCategory('All');
      setSelectedId(null);
      setRoutineOn(false);
      setLinkOpen(false);
    }
  }, [open, initialTab]);

  const filteredBots = useMemo(() => {
    const q = query.trim().toLowerCase();
    return BOT_TEMPLATES.filter((t) => {
      if (!matchesCategory(t, category)) return false;
      if (!q) return true;
      return `${t.name} ${t.tagline} ${t.scope.join(' ')}`.toLowerCase().includes(q);
    });
  }, [query, category]);

  const detailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (tab !== 'library' || !selectedId) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const el = detailRef.current;
    const getFocusable = () =>
      el
        ? Array.from(
            el.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((n) => n.offsetParent !== null)
        : [];
    const timer = requestAnimationFrame(() => {
      getFocusable()[0]?.focus();
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setSelectedId(null);
        return;
      }
      if (e.key === 'Tab' && el) {
        const focusable = getFocusable();
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !el.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(timer);
      window.removeEventListener('keydown', onKey, true);
      prevFocus?.focus?.();
    };
  }, [tab, selectedId]);

  const selectedBot = useMemo(
    () => BOT_TEMPLATES.find((t) => t.id === selectedId) ?? null,
    [selectedId],
  );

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

  const handleAddBot = async (templateId: string) => {
    setAdding(templateId);
    try {
      await onAdd(templateId);
      setAddedIds((prev) => new Set(prev).add(templateId));
      onClose();
    } finally {
      setAdding(null);
    }
  };

  const handleAddTeam = async (teamId: string) => {
    if (!onAddTeam) return;
    const id = `team:${teamId}`;
    setAdding(id);
    try {
      await onAddTeam(teamId);
      setAddedIds((prev) => new Set(prev).add(id));
      onClose();
    } finally {
      setAdding(null);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-label="Bots"
      onCancel={(e) => {
        if (selectedId) {
          e.preventDefault();
          setSelectedId(null);
          return;
        }
        handleCancel(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && selectedId) {
          e.preventDefault();
          e.stopPropagation();
          setSelectedId(null);
          return;
        }
        handleKeyDown(e);
      }}
      onClick={handleBackdropClick}
      className="nimbus-dialog overflow-hidden"
      style={{ maxWidth: tab === 'mascot' ? 860 : 820 }}
    >
      <div className="relative">
      <div className="max-h-[88vh] overflow-y-auto p-5">
        {/* Header */}
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-[16px] font-semibold text-fg">
              {tab === 'manage'
                ? 'Manage bots'
                : tab === 'mascot'
                  ? 'Customize mascot'
                  : 'Pick a bot'}
            </h2>
            <p className="text-[13px] text-fg-muted">
              {tab === 'manage'
                ? 'Edit instructions, knowledge, and settings.'
                : tab === 'mascot'
                  ? 'Pick a shape, colour, name, or image.'
                  : 'It asks before anything outside its job.'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {tab === 'library' && onAddFromCard && (
              <button
                type="button"
                aria-expanded={linkOpen}
                onClick={() => setLinkOpen((v) => !v)}
                className="rounded-full px-3 py-1.5 text-[13px] font-medium text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
              >
                Add from link
              </button>
            )}
            {tab === 'library' && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onScratch();
                }}
                className="rounded-full px-3 py-1.5 text-[13px] font-medium text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
              >
                Start from scratch
              </button>
            )}
            <button
              type="button"
              aria-label="Close bots dialog"
              onClick={onClose}
              className="rounded-full p-1.5 text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {adding && <Skeleton avatar lines={2} label="Adding bot" />}
        {/* Tabs */}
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

        {/* Library tab */}
        {tab === 'library' && (
          <div
            id={`${baseId}-panel-library`}
            role={hasTabs ? 'tabpanel' : undefined}
            aria-labelledby={hasTabs ? `${baseId}-tab-library` : undefined}
            className="space-y-5"
          >
            {linkOpen && onAddFromCard && (
              <AddBotFromLink
                onAdd={async (card) => {
                  await onAddFromCard(card);
                  onClose();
                }}
              />
            )}
            {/* Teams (C): Visual org-chart cards */}
            {onAddTeam && BOT_TEAMS.length > 0 && (
              <section aria-label="Teams" className="space-y-2.5">
                <h3 className="text-[13px] font-semibold text-fg">Teams</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {BOT_TEAMS.map((team) => {
                    const bots = teamTemplates(team);
                    const lead = bots[0];
                    const members = bots.slice(1);
                    const teamKey = `team:${team.id}`;
                    const isAdded = addedIds.has(teamKey);
                    return (
                      <div
                        key={team.id}
                        className="flex flex-col justify-between rounded-2xl border border-hairline bg-raised p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[14px] font-semibold text-fg">{team.name}</span>
                              {team.forWho && (
                                <button
                                  type="button"
                                  title={team.forWho}
                                  aria-label={`About ${team.name}: ${team.forWho}`}
                                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-fg-faint hover:bg-hover hover:text-fg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                >
                                  <Info className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                            <p className="truncate text-[13px] text-fg-muted">{shortLine(team.tagline, 6)}</p>
                          </div>
                          <button
                            type="button"
                            disabled={adding !== null}
                            onClick={() => void handleAddTeam(team.id)}
                            className="shrink-0 rounded-full bg-accent px-3.5 py-1.5 text-[12.5px] font-semibold text-on-accent transition hover:opacity-95 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 cursor-pointer"
                          >
                            {adding === teamKey ? 'Adding…' : isAdded ? 'Added ✓' : 'Add team'}
                          </button>
                        </div>

                        {/* Visual org chart: lead centered on top, connector branching down, members in a row */}
                        {lead && (
                          <div className="mt-3 flex flex-col items-center">
                            <div className="flex flex-col items-center">
                              <span
                                className="flex h-10 w-10 items-center justify-center rounded-2xl"
                                style={{ backgroundColor: tint(lead.accent, 0.16) }}
                              >
                                <CloudMascotAvatar size={34} accent={lead.accent} idleLoop seed={`${team.id}-${lead.id}`} bare />
                              </span>
                              <span className="mt-1 text-[12px] font-medium text-fg">{lead.name}</span>
                            </div>

                            {members.length > 0 && (
                              <>
                                <div aria-hidden className="h-3 w-px bg-hairline" />
                                <div
                                  className="grid w-full items-start"
                                  style={{ gridTemplateColumns: `repeat(${members.length}, minmax(0, 1fr))` }}
                                >
                                  {members.map((m, idx) => {
                                    const isFirst = idx === 0;
                                    const isLast = idx === members.length - 1;
                                    return (
                                    <div key={m.id} className="relative flex flex-col items-center px-1 pt-2.5">
                                      {members.length > 1 && (
                                        <span
                                          aria-hidden
                                          className={`pointer-events-none absolute top-0 h-px bg-hairline ${isFirst ? 'left-1/2 right-0' : isLast ? 'left-0 right-1/2' : 'left-0 right-0'}`}
                                        />
                                      )}
                                      <span
                                        aria-hidden
                                        className="pointer-events-none absolute top-0 left-1/2 h-2.5 w-px -translate-x-1/2 bg-hairline"
                                      />
                                      <span
                                        className="flex h-8 w-8 items-center justify-center rounded-xl"
                                        style={{ backgroundColor: tint(m.accent, 0.14) }}
                                      >
                                        <CloudMascotAvatar size={26} accent={m.accent} idleLoop seed={`${team.id}-${m.id}`} bare />
                                      </span>
                                      <span className="mt-1 max-w-full truncate text-[12px] text-fg-muted">
                                        {m.name}
                                      </span>
                                    </div>
                                    );
                                  })}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Bots (A): Search + filter chips + visual icon grid + detail panel */}
            <section aria-label="Bots" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-fg">Bots</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 rounded-xl bg-subtle px-2.5 py-1 focus-within:ring-2 focus-within:ring-accent">
                    <Search aria-hidden className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      aria-label="Search bots"
                      placeholder="Search bots"
                      className="w-32 bg-transparent text-[13px] text-fg placeholder:text-fg-muted focus:outline-none sm:w-40"
                    />
                    {query && (
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => setQuery('')}
                        className="text-fg-muted hover:text-fg"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div className="inline-flex flex-wrap items-center gap-1" role="group" aria-label="Filter bots">
                    {CATEGORIES.map((cat) => {
                      const active = category === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setCategory(cat)}
                          className={`rounded-full px-2.5 py-1 text-[12px] font-medium transition cursor-pointer ${
                            active
                              ? 'bg-fg text-canvas'
                              : 'bg-subtle text-fg-muted hover:bg-hover hover:text-fg'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 2-column compact horizontal card grid */}
              {filteredBots.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-fg-muted">No bots match that filter.</p>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {filteredBots.map((t) => {
                    const selected = selectedId === t.id;
                    const isAdded = addedIds.has(t.id);
                    const allBadges = accessBadges(t);
                    const visibleBadges = allBadges.slice(0, 4);
                    const overflowBadges = allBadges.slice(4);
                    return (
                      <div
                        key={t.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={selected}
                        onClick={() => {
                          setSelectedId(selected ? null : t.id);
                          setRoutineOn(false);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedId(selected ? null : t.id);
                            setRoutineOn(false);
                          }
                        }}
                        className={`group flex flex-col gap-2 rounded-2xl border p-3 text-left transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                          selected
                            ? 'border-accent bg-surface ring-2 ring-accent'
                            : 'border-hairline bg-raised hover:bg-hover/60'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                            style={{ backgroundColor: tint(t.accent, 0.14) }}
                          >
                            <CloudMascotAvatar size={36} accent={t.accent} idleLoop seed={t.id} bare />
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="text-[14px] font-medium text-fg leading-snug">{t.name}</div>
                            <p className="text-[12.5px] text-fg-muted leading-snug">{botDescription(t)}</p>
                          </div>

                          <div className="shrink-0">
                            {isAdded ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-success-tint px-2.5 py-1 text-xs font-medium text-success-text">
                                <Check className="h-3 w-3" />
                                Added
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={adding !== null}
                                aria-label={`Add ${t.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleAddBot(t.id);
                                }}
                                className="rounded-full bg-accent px-3 py-1 text-xs font-medium text-on-accent transition hover:opacity-95 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 cursor-pointer"
                              >
                                {adding === t.id ? 'Adding…' : 'Add'}
                              </button>
                            )}
                          </div>
                        </div>

                        {visibleBadges.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {visibleBadges.map((b) => (
                              <span
                                key={b.key}
                                title={b.tooltip}
                                className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface px-2 py-0.5 text-[11.5px] font-medium text-fg-muted"
                              >
                                {b.connector ? (
                                  <ConnectorLogo name={b.connector} size={16} />
                                ) : b.Icon ? (
                                  <b.Icon className="h-4 w-4 shrink-0 stroke-[1.75]" aria-hidden />
                                ) : null}
                                <span>{b.label}</span>
                              </span>
                            ))}
                            {overflowBadges.length > 0 && (
                              <span
                                title={overflowBadges.map((b) => `${b.label}: ${b.tooltip}`).join(' · ')}
                                className="inline-flex items-center rounded-full border border-hairline bg-subtle px-2 py-0.5 text-[11.5px] font-medium text-fg-muted"
                              >
                                +{overflowBadges.length}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* Manage tab */}
        {renderManage && tab === 'manage' && (
          <div
            id={`${baseId}-panel-manage`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-manage`}
            className="pt-1"
          >
            {renderManage(() => setTab('library'))}
          </div>
        )}

        {/* Mascot tab */}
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

      {/* Centred detail popover over the grid (never appended below the list) */}
      {tab === 'library' && selectedBot && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedBot.name} details`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedId(null);
          }}
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]"
        >
          <div ref={detailRef} className="w-full max-w-lg rounded-2xl border border-hairline bg-surface p-5 shadow-2xl">
            <div className="flex items-start gap-4">
              <span
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl"
                style={{ backgroundColor: tint(selectedBot.accent, 0.15) }}
              >
                <CloudMascotAvatar
                  size={56}
                  accent={selectedBot.accent}
                  idleLoop
                  lively
                  seed={selectedBot.id}
                  bare
                />
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-[16px] font-semibold text-fg">{selectedBot.name}</h4>
                    <p className="mt-0.5 text-[13.5px] text-fg-muted leading-snug">{selectedBot.tagline}</p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close bot details"
                    onClick={() => setSelectedId(null)}
                    className="shrink-0 rounded-full p-1.5 text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Access chips with 16px icons, labels, and plain tooltips */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {accessBadges(selectedBot).map((b) => (
                    <span
                      key={b.key}
                      title={b.tooltip}
                      className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-raised px-2.5 py-1 text-[12px] font-medium text-fg-muted"
                    >
                      {b.connector ? (
                        <ConnectorLogo name={b.connector} size={16} />
                      ) : b.Icon ? (
                        <b.Icon className="h-4 w-4 shrink-0 stroke-[1.75]" aria-hidden />
                      ) : null}
                      <span>{b.label}</span>
                    </span>
                  ))}
                </div>

                {/* Default routine preview badge (read-only until routine wiring is added) */}
                {selectedBot.routines[0] && (
                  <div className="mt-3">
                    <span
                      title="You can enable or edit this routine in Settings → Routines after adding the bot."
                      className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-raised px-2.5 py-1 text-[12px] text-fg-muted"
                    >
                      <Clock className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
                      <span>
                        {describeSchedule(selectedBot.routines[0].schedule)} · {selectedBot.routines[0].name}
                      </span>
                    </span>
                  </div>
                )}

                <div className="mt-4 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="rounded-full px-3.5 py-1.5 text-[13px] font-medium text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={adding !== null}
                    onClick={() => void handleAddBot(selectedBot.id)}
                    className="rounded-full bg-accent px-4 py-1.5 text-[13px] font-semibold text-on-accent transition hover:opacity-95 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 cursor-pointer"
                  >
                    {adding === selectedBot.id
                      ? 'Adding…'
                      : addedIds.has(selectedBot.id)
                        ? 'Added ✓'
                        : 'Add'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </dialog>
  );
}
