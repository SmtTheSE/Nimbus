import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Check, ChevronDown, GitBranch, MessageSquare, MoreHorizontal, PanelLeftClose, Pin, Search, SquarePen, X } from 'lucide-react';
import type { Thread } from '../types';
import type { ThreadWithBranch } from '../lib/turnControls';
import { findThreadMatchSnippet, searchThreads, threadGroup, threadPreview, threadTitle, updateThreadMeta, type ThreadMetadata } from '../threadMeta';
import { showToast } from './Toast';

interface Props {
  open: boolean;
  pinned: boolean;
  onPinnedChange: (pinned: boolean) => void;
  onClose: () => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
  threads: ThreadWithBranch[];
  metadata: ThreadMetadata;
  activeThreadId?: string;
  botName?: string;
  disabled: boolean;
  onSelect: (thread: Thread) => Promise<void>;
  onSetUnread: (thread: Thread) => Promise<void>;
  onNewChat: () => void;
  onDelete: (thread: Thread) => void;
  onError: (text: string) => void;
}

const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const iconButton = `h-7 w-7 shrink-0 rounded-full inline-flex items-center justify-center text-fg-muted hover:bg-hover hover:text-fg ${focus}`;
const groups = ['Pinned', 'Today', 'Yesterday', 'Previous 7 days', 'Older', 'Archived'];

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function stripPreviewMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/\*\*|__|~~/g, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shortRelativeTime(iso?: string): string {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days}d`;
  return `${Math.floor(days / 30)}mo`;
}

interface ThreadNode {
  thread: ThreadWithBranch;
  depth: number;
}

function buildGroupedTree(
  visible: ThreadWithBranch[],
  metadata: ThreadMetadata,
): Map<string, ThreadNode[]> {
  const byId = new Map<string, ThreadWithBranch>(visible.map((t) => [t.id, t]));
  const childrenByParent = new Map<string, ThreadWithBranch[]>();
  const attachedIds = new Set<string>();

  for (const thread of visible) {
    const parentId = thread.parentThreadId;
    if (!parentId || parentId === thread.id) continue;
    const parent = byId.get(parentId);
    if (!parent) continue;
    const threadArchived = Boolean(metadata[thread.id]?.archived);
    const parentArchived = Boolean(metadata[parent.id]?.archived);
    if (threadArchived !== parentArchived) continue;
    // Cycle guard
    let cur: ThreadWithBranch | undefined = parent;
    let hasCycle = false;
    const seen = new Set<string>([thread.id]);
    while (cur?.parentThreadId) {
      if (seen.has(cur.parentThreadId)) { hasCycle = true; break; }
      seen.add(cur.parentThreadId);
      cur = byId.get(cur.parentThreadId);
    }
    if (hasCycle) continue;
    attachedIds.add(thread.id);
    const list = childrenByParent.get(parentId) || [];
    list.push(thread);
    childrenByParent.set(parentId, list);
  }

  const flattenFrom = (root: ThreadWithBranch, depth: number, out: ThreadNode[]) => {
    out.push({ thread: root, depth });
    const kids = childrenByParent.get(root.id);
    if (!kids) return;
    for (const child of kids) {
      flattenFrom(child, depth + 1, out);
    }
  };

  const result = new Map<string, ThreadNode[]>();
  for (const group of groups) {
    const roots = visible.filter(
      (thread) => !attachedIds.has(thread.id) && threadGroup(thread, metadata[thread.id]) === group,
    );
    const nodes: ThreadNode[] = [];
    for (const root of roots) {
      flattenFrom(root, 0, nodes);
    }
    if (nodes.length) result.set(group, nodes);
  }
  return result;
}

export function ThreadHistory({ open, pinned, onPinnedChange, onClose, searchRef, threads, metadata, activeThreadId, botName, disabled, onSelect, onSetUnread, onNewChat, onDelete, onError }: Props) {
  const [query, setQuery] = useState('');
  const [archivedOpen, setArchivedOpen] = useState(false);
  // Chats whose branches are expanded (option B: collapsible "N branches").
  const [openBranchRoots, setOpenBranchRoots] = useState<Set<string>>(() => new Set());
  const toggleBranchRoot = (id: string) =>
    setOpenBranchRoots((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  const [menuId, setMenuId] = useState<string | null>(null);
  const [menuFlipUp, setMenuFlipUp] = useState(false);
  const [menuActiveIdx, setMenuActiveIdx] = useState(0);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const renameRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const actionRefs = useRef(new Map<string, HTMLButtonElement>());
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());

  const visible = useMemo(
    () => searchThreads(threads.filter((thread) => thread.unread || thread.messages.length || thread.id === activeThreadId), metadata, query) as ThreadWithBranch[],
    [threads, activeThreadId, metadata, query],
  );

  const groupedTree = useMemo(
    () => buildGroupedTree(visible, metadata),
    [visible, metadata],
  );

  const shown = useMemo(
    () =>
      groups.flatMap((group) => {
        if (group === 'Archived' && !archivedOpen && !query.trim()) return [];
        // Skip branches folded under a closed "N branches" toggle, so arrow keys only land on visible rows.
        const out: ThreadWithBranch[] = [];
        let root = '';
        let rootOpen = false;
        for (const n of groupedTree.get(group) || []) {
          if (n.depth === 0) {
            root = n.thread.id;
            rootOpen = openBranchRoots.has(root) || Boolean(query.trim());
            out.push(n.thread);
          } else if (rootOpen || n.thread.id === activeThreadId) {
            out.push(n.thread);
          }
        }
        return out;
      }),
    [groupedTree, archivedOpen, query, openBranchRoots, activeThreadId],
  );

  useEffect(() => { if (editingId) { renameRef.current?.focus(); renameRef.current?.select(); } }, [editingId]);
  useEffect(() => {
    if (!menuId) return;
    const outside = (event: MouseEvent) => {
      if (!panelRef.current?.querySelector(`[data-thread-actions="${CSS.escape(menuId)}"]`)?.contains(event.target as Node)) setMenuId(null);
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [menuId]);
  useEffect(() => {
    if (menuId) menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[menuActiveIdx]?.focus();
  }, [menuId, menuActiveIdx]);

  const closeMenu = (id: string) => { setMenuId(null); actionRefs.current.get(id)?.focus(); };
  const patch = (id: string, value: Parameters<typeof updateThreadMeta>[1]) => {
    const prev = metadata[id] || {};
    try {
      updateThreadMeta(id, value);
      closeMenu(id);
      if (typeof value.archived === 'boolean') {
        showToast({
          text: value.archived ? 'Archived chat' : 'Restored chat from archive',
          durationMs: 6000,
          action: {
            label: 'Undo',
            onClick: () => {
              try { updateThreadMeta(id, { archived: prev.archived }); } catch { /* ignore */ }
            },
          },
        });
      }
    } catch {
      onError('Could not save chat details. Check local storage and try again.');
    }
  };
  const saveTitle = (id: string) => {
    if (!title.trim()) { onError('Enter a name for this chat.'); renameRef.current?.focus(); return; }
    const prevTitle = metadata[id]?.title;
    try {
      updateThreadMeta(id, { title: title.trim() });
      setEditingId(null);
      requestAnimationFrame(() => rowRefs.current.get(id)?.focus());
      showToast({
        text: `Renamed to “${title.trim()}”`,
        durationMs: 6000,
        action: {
          label: 'Undo',
          onClick: () => {
            try { updateThreadMeta(id, { title: prevTitle }); } catch { /* ignore */ }
          },
        },
      });
    } catch {
      onError('Could not rename this chat. Try again.');
    }
  };

  return (
    <>
      {open && (
        <div
          aria-hidden
          onClick={onClose}
          className="fixed inset-0 z-30 bg-fg/20 backdrop-blur-[1px] min-[900px]:hidden"
        />
      )}
      <div
        className={`nimbus-rail-transition shrink-0 overflow-hidden max-[899px]:fixed max-[899px]:inset-y-0 max-[899px]:left-[52px] max-[899px]:z-40 max-[899px]:shadow-2xl ${open ? 'w-[200px]' : 'w-0'}`}
        inert={!open}
      >
      <aside ref={panelRef} id="chat-history" aria-label={botName?.trim() ? `${botName.trim()} chat history` : 'Chat history'} className="flex h-full w-[200px] flex-col border-r border-hairline bg-rail text-fg" onKeyDown={(event) => {
        if (event.key === 'Escape' && !editingId && !menuId && !confirmId) { event.stopPropagation(); onClose(); }
      }}>
        <div className="flex h-[var(--d-header-h)] shrink-0 items-center justify-between gap-1 px-2.5 nimbus-density-transition">
          <h2
            className="min-w-0 truncate text-[13px] font-medium text-fg"
            title={botName?.trim() ? `${botName.trim()} chats` : 'Chats'}
          >
            {botName?.trim() ? `${botName.trim()} chats` : 'Chats'}
          </h2>
          <div className="flex shrink-0 gap-0.5">
            <button type="button" disabled={disabled} className={`${iconButton} disabled:opacity-50`} aria-label="New chat" title={isMac ? 'New chat (⌘⇧O)' : 'New chat (Ctrl+Shift+O)'} onClick={onNewChat}><SquarePen aria-hidden className="h-4 w-4" /></button>
            <button type="button" className={iconButton} aria-label={pinned ? 'Unpin history sidebar' : 'Keep history sidebar open'} aria-pressed={pinned} title={pinned ? 'Unpin sidebar' : 'Keep sidebar open'} onClick={() => onPinnedChange(!pinned)}><Pin aria-hidden className={`h-4 w-4 ${pinned ? 'text-accent-text fill-accent-tint' : ''}`} /></button>
            <button type="button" className={iconButton} aria-label="Close chat history" title="Close sidebar" onClick={onClose}><PanelLeftClose aria-hidden className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="px-3 pb-2.5">
          <div className="flex items-center gap-2 rounded-xl bg-subtle px-2.5 transition-[box-shadow] focus-within:ring-2 focus-within:ring-accent">
            <Search aria-hidden className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
            <input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search chats" title={isMac ? 'Search chats (⌘K)' : 'Search chats (Ctrl+K)'} placeholder="Search chats" className="min-w-0 flex-1 bg-transparent py-[var(--d-pad-y)] text-[var(--d-ui-text)] text-fg placeholder:text-fg-muted focus:outline-none nimbus-density-transition" onKeyDown={(event) => {
              if (event.key === 'ArrowDown') { event.preventDefault(); rowRefs.current.get(shown[0]?.id)?.focus(); }
            }} />
            {query && <button type="button" className={`rounded-full text-fg-muted ${focus}`} aria-label="Clear chat search" onClick={() => { setQuery(''); searchRef.current?.focus(); }}><X aria-hidden className="h-3.5 w-3.5" /></button>}
          </div>
        </div>
        <nav aria-label="Chats" aria-busy={selecting} className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {visible.length === 0 && <div role="status" className="px-3 py-6 text-center text-sm text-fg-muted"><MessageSquare aria-hidden className="mx-auto mb-2 h-5 w-5" />{query ? 'No chats match your search.' : 'Your conversations will appear here.'}</div>}
          {groups.map((group) => {
            const nodes = groupedTree.get(group);
            if (!nodes || !nodes.length) return null;
            const archived = group === 'Archived';
            // Option B: branches fold under a "N branches" toggle below their chat.
            const rootOf = new Map<string, string>();
            const branchCount = new Map<string, number>();
            let currentRoot = '';
            for (const n of nodes) {
              if (n.depth === 0) currentRoot = n.thread.id;
              else {
                rootOf.set(n.thread.id, currentRoot);
                branchCount.set(currentRoot, (branchCount.get(currentRoot) || 0) + 1);
              }
            }
            const activeRoot = activeThreadId ? rootOf.get(activeThreadId) : undefined;
            const isOpen = (rootId: string | undefined) =>
              Boolean(rootId && (openBranchRoots.has(rootId) || rootId === activeRoot || query.trim()));
            const rows = nodes.map((n) => ({
              ...n,
              branchTotal: n.depth === 0 ? branchCount.get(n.thread.id) || 0 : 0,
              open: n.depth === 0 ? isOpen(n.thread.id) : isOpen(rootOf.get(n.thread.id)),
            }));
            return <section key={group} aria-label={group} className={archived ? 'mt-4 border-t border-hairline pt-2' : 'mt-2'}>
              {archived ? <button type="button" aria-expanded={archivedOpen || !!query.trim()} onClick={() => setArchivedOpen(!archivedOpen)} className={`flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-fg-muted hover:bg-hover ${focus}`}><Archive aria-hidden className="h-3.5 w-3.5" />Archived ({nodes.length})<ChevronDown aria-hidden className={`ml-auto h-3.5 w-3.5 ${archivedOpen || query.trim() ? 'rotate-180' : ''}`} /></button> : <h3 className="px-3 py-1.5 text-xs font-medium text-fg-muted">{group}</h3>}
              {(!archived || archivedOpen || query.trim()) && rows.map(({ thread, depth, branchTotal, open: branchesOpen }) => {
                if (depth > 0 && !branchesOpen) return null;
                const meta = metadata[thread.id] || {};
                const isBranch = Boolean(thread.parentThreadId);
                const parent = isBranch ? threads.find((t) => t.id === thread.parentThreadId) : undefined;
                const parentName = parent ? (metadata[parent.id]?.title?.trim() || threadTitle(parent, metadata[parent.id] || {})) : '';
                const rawBranchTitle = thread.title?.trim() || '';
                const name = meta.title?.trim()
                  ? meta.title.trim()
                  : isBranch && rawBranchTitle && !/^new chat\b/i.test(rawBranchTitle)
                    ? rawBranchTitle
                    : isBranch && parentName
                      ? parentName.replace(/\s*\(branch\)\s*$/i, '')
                      : threadTitle(thread, meta);
                const relTime = shortRelativeTime(thread.updatedAt || thread.createdAt);
                const isActive = thread.id === activeThreadId;
                const indentPx = depth > 0 ? Math.min(depth, 3) * 14 : 0;
                return <React.Fragment key={thread.id}><div
                  data-branch-depth={depth}
                  style={indentPx ? { marginLeft: `${indentPx}px` } : undefined}
                  className={`group relative mb-0.5 rounded-[var(--d-radius)] nimbus-density-transition ${depth > 0 ? 'nimbus-branch-row' : ''} ${isActive ? 'bg-subtle text-fg' : 'hover:bg-hover'}`}
                >
                  {editingId === thread.id ? <form className="flex items-center gap-1 p-2" onSubmit={(event) => { event.preventDefault(); saveTitle(thread.id); }}>
                    <input ref={renameRef} aria-label="Chat name" maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setEditingId(null); rowRefs.current.get(thread.id)?.focus(); } }} className={`min-w-0 flex-1 rounded-lg border border-hairline bg-input p-1.5 text-sm ${focus}`} />
                    <button type="submit" className={`rounded-full px-2 py-1 text-xs text-accent-text hover:bg-hover ${focus}`}>Save</button>
                    <button type="button" aria-label="Cancel rename" className={iconButton} onClick={() => { setEditingId(null); searchRef.current?.focus(); }}><X aria-hidden className="h-3.5 w-3.5" /></button>
                  </form> : <div className="flex items-start">
                    <button type="button" ref={(el) => { if (el) rowRefs.current.set(thread.id, el); else rowRefs.current.delete(thread.id); }} aria-current={!selectMode && thread.id === activeThreadId ? 'page' : undefined} disabled={disabled || selecting} onClick={async (event) => {
                      if (selectMode || event.ctrlKey || event.metaKey || event.shiftKey) {
                        event.preventDefault();
                        setMenuId(null);
                        setConfirmId(null);
                        if (!selectMode) setSelectMode(true);
                        if (event.shiftKey && lastClickedId) {
                          const a = shown.findIndex((t) => t.id === lastClickedId);
                          const b = shown.findIndex((t) => t.id === thread.id);
                          if (a !== -1 && b !== -1) {
                            const [lo, hi] = a < b ? [a, b] : [b, a];
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              for (let i = lo; i <= hi; i++) next.add(shown[i].id);
                              return next;
                            });
                            setLastClickedId(thread.id);
                            return;
                          }
                        }
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(thread.id)) next.delete(thread.id);
                          else next.add(thread.id);
                          return next;
                        });
                        setLastClickedId(thread.id);
                        return;
                      }
                      setSelecting(true);
                      try { await onSelect(thread); if (!pinned) onClose(); }
                      catch { onError('Could not open this chat. Try again.'); }
                      finally { setSelecting(false); }
                    }} onKeyDown={(event) => {
                      if (event.key === 'Escape' && selectMode) {
                        event.preventDefault();
                        setSelectMode(false);
                        setSelectedIds(new Set());
                        return;
                      }
                      const index = shown.findIndex((item) => item.id === thread.id);
                      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                        event.preventDefault();
                        const next = event.key === 'Home' ? 0 : event.key === 'End' ? shown.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
                        rowRefs.current.get(shown[next]?.id)?.focus();
                      }
                    }} className={`flex min-w-0 flex-1 min-h-[var(--d-row-h)] items-center gap-2 rounded-[var(--d-radius)] px-[var(--d-pad-x)] py-[var(--d-pad-y)] text-left disabled:opacity-50 nimbus-density-transition ${selectMode && selectedIds.has(thread.id) ? 'bg-accent-tint/50' : ''} ${focus}`}>
                      {selectMode && (
                        <span
                          aria-hidden="true"
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                            selectedIds.has(thread.id)
                              ? 'border-accent bg-accent text-on-accent'
                              : 'border-fg-faint/60 bg-transparent'
                          }`}
                        >
                          {selectedIds.has(thread.id) && <Check className="h-2.5 w-2.5 stroke-[2.75]" />}
                        </span>
                      )}
                      <span className="flex min-w-0 flex-1 flex-col justify-center">
                      <span className="flex items-center justify-between gap-2 min-w-0">
                        <span className="flex min-w-0 items-center gap-1.5">
                          {thread.unread && <>
                            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-accent" />
                            <span className="sr-only">Unread</span>
                          </>}
                          {isBranch && (
                            <GitBranch aria-label={parentName ? `Branched from ${parentName}` : 'Branch'} className="h-3.5 w-3.5 shrink-0 stroke-[1.75] text-fg-faint" />
                          )}
                          <span className={`truncate text-[var(--d-ui-text)] nimbus-density-transition ${isBranch ? (isActive ? 'text-fg' : 'text-fg-muted') : 'font-medium'}`} title={isBranch && parentName ? `${name}, branched from ${parentName}` : name}>{name}</span>
                        </span>
                        {relTime && (
                          <span className={`shrink-0 text-[11px] tabular-nums text-fg-faint transition-opacity duration-150 motion-reduce:transition-none group-hover:opacity-0 group-focus-within:opacity-0 nimbus-comfortable-only ${menuId === thread.id ? 'opacity-0' : ''}`}>
                            {relTime}
                          </span>
                        )}
                      </span>
                      {(() => {
                        const snippet = query.trim() ? findThreadMatchSnippet(thread, query, meta) : null;
                        if (snippet) {
                          return (
                            <span
                              data-search-snippet="true"
                              className="block truncate text-xs text-fg-muted"
                            >
                              {snippet.before}
                              <mark className="rounded bg-accent-tint px-0.5 font-medium text-fg">
                                {snippet.match}
                              </mark>
                              {snippet.after}
                            </span>
                          );
                        }
                        if (!isBranch) {
                          return (
                            <span className="nimbus-comfortable-only block truncate text-xs text-fg-muted">
                              {stripPreviewMarkdown(threadPreview(thread))}
                            </span>
                          );
                        }
                        return null;
                      })()}
                      </span>
                    </button>
                    {!selectMode && confirmId !== thread.id && (
                    <div
                      data-thread-actions={thread.id}
                      style={{
                        background: isActive
                          ? 'linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--bg-rail) 92%, var(--fg) 8%) 48%, color-mix(in srgb, var(--bg-rail) 92%, var(--fg) 8%) 100%)'
                          : 'linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--bg-rail) 90%, var(--fg) 10%) 48%, color-mix(in srgb, var(--bg-rail) 90%, var(--fg) 10%) 100%)',
                      }}
                      className={`pointer-events-none absolute inset-y-0 right-0 flex items-center rounded-r-xl pl-10 pr-1.5 transition-opacity duration-150 motion-reduce:transition-none ${
                        menuId === thread.id
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                      }`}
                    >
                      <button type="button" ref={(el) => { if (el) actionRefs.current.set(thread.id, el); else actionRefs.current.delete(thread.id); }} disabled={disabled} aria-label={`Actions for ${name}`} aria-haspopup="menu" aria-expanded={menuId === thread.id} onClick={(event) => {
                        setConfirmId(null);
                        setMenuActiveIdx(0);
                        if (menuId === thread.id) {
                          setMenuId(null);
                        } else {
                          const rect = event.currentTarget.getBoundingClientRect();
                          setMenuFlipUp(rect.bottom + 210 > window.innerHeight);
                          setMenuId(thread.id);
                        }
                      }} className={`flex h-6 w-6 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-50 cursor-pointer ${focus} ${menuId === thread.id ? 'pointer-events-auto bg-hover text-fg' : 'pointer-events-none group-hover:pointer-events-auto group-focus-within:pointer-events-auto'}`}><MoreHorizontal aria-hidden className="h-4 w-4" /></button>
                      {menuId === thread.id && <div ref={menuRef} role="menu" aria-label={`Actions for ${name}`} className={`${menuFlipUp ? '[--menu-origin:bottom_right] bottom-full mb-1' : '[--menu-origin:top_right] top-full mt-1'} pointer-events-auto absolute right-1.5 z-20 w-40 rounded-xl border border-hairline bg-surface p-1 shadow-lg`} onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return;
                        const count = event.currentTarget.querySelectorAll('[role="menuitem"]').length;
                        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(thread.id); }
                        else if (count && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                          event.preventDefault();
                          setMenuActiveIdx((i) => event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : (i + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
                        }
                      }} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setMenuId(null); }}>
                        {[
                          { label: 'Rename', action: () => { setTitle(name); setEditingId(thread.id); setMenuId(null); } },
                          { label: meta.pinned ? 'Unpin' : 'Pin', action: () => patch(thread.id, { pinned: !meta.pinned }) },
                          { label: thread.unread ? 'Mark as read' : 'Mark as unread', action: () => {
                            closeMenu(thread.id);
                            void onSetUnread(thread).catch(() => onError('Could not update this chat. Try again.'));
                          } },
                          { label: meta.archived ? 'Unarchive' : 'Archive', action: () => { patch(thread.id, { archived: !meta.archived }); searchRef.current?.focus(); } },
                          { label: 'Select chats', action: () => { setMenuId(null); setSelectMode(true); setSelectedIds(new Set([thread.id])); setLastClickedId(thread.id); } },
                          { label: 'Delete', action: () => { setMenuId(null); setConfirmId(thread.id); } },
                        ].map((item, i) => <button key={item.label} type="button" role="menuitem" tabIndex={i === menuActiveIdx ? 0 : -1} onFocus={() => setMenuActiveIdx(i)} onMouseMove={() => setMenuActiveIdx(i)} onClick={item.action} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${i === menuActiveIdx ? 'bg-hover' : ''} ${item.label === 'Delete' ? 'text-danger-text' : 'text-fg'} ${focus}`}>{item.label}</button>)}
                      </div>}
                    </div>
                    )}
                  </div>}
                  {confirmId === thread.id && <div role="group" aria-label={`Confirm deletion of ${name}`} className="mx-2.5 mb-2 border-t border-hairline pt-2 flex items-center justify-between text-[11.5px]" onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setConfirmId(null); actionRefs.current.get(thread.id)?.focus(); } }}>
                    <span className="text-fg-muted">Delete?</span>
                    <div className="flex items-center gap-1.5">
                      <button type="button" autoFocus className={`rounded-md px-2 py-0.5 text-fg-muted hover:bg-hover hover:text-fg cursor-pointer ${focus}`} onClick={() => { setConfirmId(null); actionRefs.current.get(thread.id)?.focus(); }}>No</button>
                      <button type="button" className={`rounded-md bg-danger-tint px-2.5 py-0.5 font-semibold text-danger-text hover:bg-hover cursor-pointer ${focus}`} onClick={() => { onDelete(thread); setConfirmId(null); searchRef.current?.focus(); }}>Delete</button>
                    </div>
                  </div>}
                </div>
                {depth === 0 && branchTotal > 0 && (
                  <button
                    type="button"
                    aria-expanded={branchesOpen}
                    onClick={() => toggleBranchRoot(thread.id)}
                    className={`nimbus-branch-toggle ${focus}`}
                  >
                    <GitBranch aria-hidden className="h-3.5 w-3.5 stroke-[1.75]" />
                    <span>{branchTotal === 1 ? '1 branch' : `${branchTotal} branches`}</span>
                    <ChevronDown aria-hidden className={`h-3 w-3 transition-transform ${branchesOpen ? 'rotate-180' : ''}`} />
                  </button>
                )}
                </React.Fragment>;
              })}
            </section>;
          })}
        </nav>
        {selectMode && (
          <div className="shrink-0 border-t border-hairline bg-surface px-2.5 pb-2.5 pt-3 space-y-2">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="font-medium text-fg tabular-nums">
                {selectedIds.size} selected
              </span>
              {shown.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (selectedIds.size === shown.length) setSelectedIds(new Set());
                    else setSelectedIds(new Set(shown.map((t) => t.id)));
                  }}
                  className={`text-fg-muted hover:text-fg hover:underline cursor-pointer rounded px-0.5 ${focus}`}
                >
                  {selectedIds.size === shown.length ? 'Deselect all' : 'Select all'}
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => { setSelectMode(false); setSelectedIds(new Set()); }}
                className={`rounded-lg bg-subtle py-1.5 text-[12px] font-medium text-fg hover:bg-hover cursor-pointer ${focus}`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => {
                  const targets = shown.filter((t) => selectedIds.has(t.id));
                  for (const t of targets) onDelete(t);
                  setSelectMode(false);
                  setSelectedIds(new Set());
                }}
                className={`rounded-lg bg-danger-tint py-1.5 text-[12px] font-semibold text-danger-text hover:bg-hover disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${focus}`}
              >
                {selectedIds.size > 0 ? `Delete (${selectedIds.size})` : 'Delete'}
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
    </>
  );
}
