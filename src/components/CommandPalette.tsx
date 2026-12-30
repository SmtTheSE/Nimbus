import React, { useEffect, useId, useRef, useState } from "react";
import { Keyboard, MessageSquare, Search } from "lucide-react";
import type { Project, Thread } from "../types";
import { searchThreads, threadTitle, type ThreadMetadata } from "../threadMeta";
import { ShortcutsHelp } from "./ShortcutsHelp";

export interface PaletteCommand {
  id: string;
  label: string;
  /** Section it is listed under; none for what comes first. */
  group?: string;
  icon?: React.ReactNode;
  /** Its shortcut, as written on this computer. */
  keys?: string;
  detail?: string;
  /** The bot already open. */
  current?: boolean;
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
        group: "Change",
        icon: <Keyboard />,
        keys: window.nimbus?.platform === "darwin" ? "⌘/" : "Ctrl /",
        run: () => setHelpOpen(true),
      },
    ].filter((c) =>
      words.every((w) =>
        `${c.label} ${c.group || ""}`.toLocaleLowerCase().includes(w),
      ),
    ),
    ...searchThreads(threads, metadata, query).slice(0, words.length ? 30 : 5).map((t) => ({
      id: `chat:${t.id}`,
      group: "Chats",
      icon: <MessageSquare />,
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
        className="nimbus-palette fixed inset-x-0 top-[14vh] bottom-auto m-auto w-[min(34rem,calc(100vw-2rem))] overflow-hidden rounded-[22px] border border-hairline bg-surface p-0 text-fg shadow-2xl backdrop:bg-black/25"
      >
        <div className="flex h-14 items-center gap-3 px-5">
          <Search aria-hidden className="h-[18px] w-[18px] shrink-0 stroke-[1.75] text-fg-muted" />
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
            placeholder="Search bots, chats and actions"
            className="min-w-0 flex-1 bg-transparent py-1 text-[15px] text-fg placeholder:text-fg-muted focus:outline-none"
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
        </div>
        <div
          id={listId}
          role="listbox"
          aria-label="Commands and chats"
          className="max-h-[min(54vh,30rem)] overflow-y-auto px-2 pb-2"
        >
          {results.map((c, i) => (
            <React.Fragment key={c.id}>
              {c.group && c.group !== results[i - 1]?.group && (
                <div aria-hidden className="px-3 pb-1 pt-3 text-xs text-fg-muted">
                  {c.group}
                </div>
              )}
              <div
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === selected}
                aria-disabled={c.disabled}
                onMouseMove={() => setIndex(i)}
                onClick={() => choose(c)}
                className={`nimbus-palette-row ${c.disabled ? "opacity-50" : ""}`}
              >
                <span aria-hidden className="nimbus-palette-icon">
                  {c.icon}
                </span>
                <span className="min-w-0 flex-1 truncate">{c.label}</span>
                {(c.keys || c.detail || c.current) && (
                  <span className="max-w-40 shrink-0 truncate text-xs text-fg-muted">
                    {c.keys || c.detail || "Open now"}
                  </span>
                )}
              </div>
            </React.Fragment>
          ))}
        </div>
        {!results.length && (
          <p role="status" className="px-5 pb-6 pt-2 text-sm text-fg-muted">
            Nothing matches “{query.trim()}”.
          </p>
        )}
      </dialog>
    </>
  );
}
