import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Copy,
  MoreHorizontal,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Project } from '../../types';
import { BotAvatar } from '../BotAvatar';
import { PaneHeader, controlClass, groupClass } from './ui';
import { StandingPermissions } from './StandingPermissions';

export interface BotsPaneProps {
  projects: Project[];
  onAddBot: () => void;
  onConfigureBot: (botId: string) => Promise<void> | void;
  onCustomizeMascot?: (botId: string) => void;
  onDuplicateBot?: (botId: string) => Promise<void> | void;
  onDeleteBot?: (botId: string) => Promise<void> | void;
}

/** Title-cases all-lowercase stored bot names ("nimbus" → "Nimbus", "code" → "Code", "ops" → "Ops"). */
function formatBotName(name: string): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return 'Bot';
  if (trimmed === trimmed.toLowerCase()) {
    return trimmed
      .split(/[\s_-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }
  return trimmed;
}

export const BotsPane: React.FC<BotsPaneProps> = ({
  projects,
  onAddBot,
  onConfigureBot,
  onCustomizeMascot,
  onDuplicateBot,
  onDeleteBot,
}) => {
  const [openMenuBotId, setOpenMenuBotId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenuBotId) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMenuBotId(null);
        setConfirmDeleteId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpenMenuBotId(null);
        setConfirmDeleteId(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [openMenuBotId]);

  const hasMenuActions = Boolean(onCustomizeMascot || onDuplicateBot || onDeleteBot);

  return (
    <div ref={rootRef} className="space-y-4">
      <PaneHeader title="Bots" hint="Each bot has its own chats, memory and tools.">
        <button
          type="button"
          onClick={onAddBot}
          className={`${controlClass} inline-flex items-center gap-1.5 bg-accent text-on-accent cursor-pointer`}
        >
          <Plus className="h-3.5 w-3.5 stroke-[2]" />
          <span>Add bot</span>
        </button>
      </PaneHeader>

      <div className={groupClass}>
        {projects.map((bot, idx) => {
          const displayName = formatBotName(bot.name);
          const menuOpen = openMenuBotId === bot.id;
          const confirmingDelete = confirmDeleteId === bot.id;
          const isFirst = idx === 0;
          const isLast = idx === projects.length - 1;
          const rowRadius =
            isFirst && isLast
              ? 'rounded-2xl'
              : isFirst
                ? 'rounded-t-2xl'
                : isLast
                  ? 'rounded-b-2xl'
                  : '';

          return (
            <div
              key={bot.id}
              data-bot-row={bot.id}
              className={`group/row relative flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 transition hover:bg-hover ${rowRadius}`}
            >
              {/* Whole row opens Configure */}
              <button
                type="button"
                onClick={() => void onConfigureBot(bot.id)}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
              >
                <BotAvatar
                  botId={bot.id}
                  accent={bot.accent}
                  status="idle"
                  size={32}
                  ring={false}
                  idleLoop
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-fg">{displayName}</div>
                  {bot.description && (
                    <div className="truncate text-xs text-fg-muted">{bot.description}</div>
                  )}
                </div>
              </button>

              {/* Right: hover ⋯ menu + chevron › */}
              <div className="flex shrink-0 items-center gap-1">
                {hasMenuActions && (
                  <div className="relative">
                    <button
                      type="button"
                      aria-label={`More actions for ${displayName}`}
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteId(null);
                        setOpenMenuBotId((cur) => (cur === bot.id ? null : bot.id));
                      }}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-fg-muted transition hover:bg-surface hover:text-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                        menuOpen ? 'opacity-100 bg-surface text-fg' : 'opacity-0 group-hover/row:opacity-100'
                      }`}
                    >
                      <MoreHorizontal className="h-4 w-4 stroke-[1.75]" />
                    </button>

                    {menuOpen && (
                      <div
                        role="menu"
                        aria-label={`${displayName} actions`}
                        className="[--menu-origin:top_right] absolute right-0 top-full mt-1 z-30 w-48 rounded-2xl border border-hairline bg-surface p-1.5 shadow-lg"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {onCustomizeMascot && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuBotId(null);
                              onCustomizeMascot(bot.id);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                          >
                            <Sparkles className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" />
                            <span>Customize mascot</span>
                          </button>
                        )}
                        {onDuplicateBot && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuBotId(null);
                              void onDuplicateBot(bot.id);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-fg hover:bg-hover transition cursor-pointer"
                          >
                            <Copy className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" />
                            <span>Duplicate</span>
                          </button>
                        )}
                        {onDeleteBot && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              if (!confirmingDelete) {
                                setConfirmDeleteId(bot.id);
                                return;
                              }
                              setOpenMenuBotId(null);
                              setConfirmDeleteId(null);
                              void onDeleteBot(bot.id);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-danger-text hover:bg-danger-tint transition cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5 stroke-[1.75]" />
                            <span>{confirmingDelete ? 'Confirm delete' : 'Delete'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <ChevronRight
                  aria-hidden
                  className="h-4 w-4 stroke-[1.75] text-fg-faint transition group-hover/row:text-fg-muted pointer-events-none"
                />
              </div>
            </div>
          );
        })}
      </div>
      <StandingPermissions projects={projects} />
    </div>
  );
};
