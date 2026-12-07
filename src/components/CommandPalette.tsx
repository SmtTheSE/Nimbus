import React, { useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import type { Project, Thread } from "../types";
import { searchThreads, threadTitle, type ThreadMetadata } from "../threadMeta";
import { ShortcutsHelp } from "./ShortcutsHelp";

export interface PaletteCommand {
  id: string;
  label: string;
  detail?: string;
  disabled?: boolean;
  run: () => void | Promise<void>;
}
interface Props {
  open: boolean;
  onClose: () => void;
  commands: PaletteCommand[];
  threads: Thread[];
  projects: Project[];
  metadata: ThreadMetadata;
  disabled: boolean;
  onSelect: (thread: Thread) => Promise<void>;
  onError: (text: string) => void;
}
export function CommandPalette({
  open,
  onClose,
  commands,
  threads,
  projects,
  metadata,
  disabled,
  onSelect,
  onError,
}: Props) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const results: PaletteCommand[] = [
    ...[
      ...commands,
      {
        id: "keyboard-shortcuts",
        label: "Keyboard shortcuts",
        detail: "Ctrl / ⌘ + /",
        run: () => setHelpOpen(true),
      },
    ].filter((c) =>
      words.every((w) =>
        `${c.label} ${c.detail || ""}`.toLocaleLowerCase().includes(w),
      ),
    ),
    ...searchThreads(threads, metadata, query).map((t) => ({
      id: `chat:${t.id}`,
      label: threadTitle(t, metadata[t.id]),
      detail: `${projects.find((p) => p.id === t.projectId)?.name || "Chat"}${metadata[t.id]?.archived ? " · Archived" : ""}`,
      disabled,
      run: () => onSelect(t),
    })),
  ];
  const selected = Math.min(index, Math.max(0, results.length - 1));
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setIndex(0);
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.showModal();
    inputRef.current?.focus();
    return () => {
      dialogRef.current?.close();
      if (document.activeElement === document.body) previous?.focus();
    };
  }, [open]);
  useEffect(() => {
    dialogRef.current
      ?.querySelector(`#${CSS.escape(`${listId}-${selected}`)}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected, query, listId]);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.code !== "Slash") return;
      if (
        document.querySelector("dialog[open]") &&
        !dialogRef.current?.open &&
        !helpOpen
      )
        return;
      e.preventDefault();
      onClose();
      setHelpOpen((v) => !v);
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [onClose, helpOpen]);
  const choose = (c?: PaletteCommand) => {
    if (!c || c.disabled) return;
    dialogRef.current?.close();
    onClose();
    requestAnimationFrame(() => {
      Promise.resolve()
        .then(c.run)
        .catch(() => onError("Could not complete that command. Try again."));
    });
  };
  return (
    <>
      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
      <dialog
        ref={dialogRef}
        aria-label="Command palette"
        onCancel={(e) => {
          e.preventDefault();
          onClose();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="fixed inset-0 m-auto w-[min(36rem,calc(100vw-2rem))] max-h-[75vh] overflow-hidden rounded-2xl border border-hairline bg-surface p-0 text-fg shadow-xl backdrop:bg-fg/20"
      >
        <div className="flex items-center gap-3 border-b border-hairline px-4 py-3">
          <Search aria-hidden className="h-5 w-5 shrink-0 text-fg-muted" />
          <input
            ref={inputRef}
            role="combobox"
            aria-label="Search commands and chats"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={
              results.length ? `${listId}-${selected}` : undefined
            }
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            placeholder="Search commands and chats…"
            className="min-w-0 flex-1 bg-transparent py-1 text-base text-fg placeholder:text-fg-muted focus:outline-none"
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault();
                choose(results[selected]);
              } else if (
                results.length &&
                ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)
              ) {
                e.preventDefault();
                setIndex(
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? results.length - 1
                      : (selected +
                          (e.key === "ArrowDown" ? 1 : -1) +
                          results.length) %
                        results.length,
                );
              }
            }}
          />
          <button
            type="button"
            aria-label="Close command palette"
            onClick={onClose}
            className="rounded-full p-1.5 text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
        <div
          id={listId}
          role="listbox"
          aria-label="Commands and chats"
          className="max-h-[50vh] overflow-y-auto p-2"
        >
          {results.map((c, i) => (
            <div
              key={c.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === selected}
              aria-disabled={c.disabled}
              onMouseMove={() => setIndex(i)}
              onClick={() => choose(c)}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm ${i === selected ? "bg-accent-tint" : ""} ${c.disabled ? "opacity-50" : ""}`}
            >
              <span className="min-w-0 truncate font-medium">{c.label}</span>
              <span className="max-w-40 shrink-0 truncate text-xs text-fg-muted">
                {c.detail}
              </span>
            </div>
          ))}
        </div>
        {!results.length && (
          <p role="status" className="px-5 py-6 text-sm text-fg-muted">
            No matching commands or chats.
          </p>
        )}
        <div className="border-t border-hairline px-4 py-2 text-xs text-fg-muted">
          Arrow keys to browse · Enter to choose · Esc to close
        </div>
      </dialog>
    </>
  );
}
