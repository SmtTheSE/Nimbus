import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { DEFAULT_POINT_SHORTCUT } from "../../shared/point.ts";

export function ShortcutsHelp({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const mod = window.nimbus?.platform === "darwin" ? "⌘" : "Ctrl";
  const [globalKeys, setGlobalKeys] = useState({ popup: `${mod} + I`, studio: `${mod} + Shift + I`, point: '' });
  useEffect(() => {
    if (!open) return;
    let live = true;
    const format = (value: string) => value.replace(/CommandOrControl|CmdOrCtrl/gi, mod).replace(/\+/g, " + ");
    window.nimbus?.getBootstrap().then(({ state }) => {
      if (live) setGlobalKeys({ popup: format(state.settings?.globalShortcut || `${mod}+I`), studio: format(state.settings?.studioShortcut || `${mod}+Shift+I`), point: format(state.settings?.pointShortcut ?? DEFAULT_POINT_SHORTCUT).replace('Control', mod === '⌘' ? '⌃' : 'Ctrl').replace('Alt', mod === '⌘' ? '⌥' : 'Alt') });
    }).catch(() => {});
    return () => { live = false; };
  }, [open, mod]);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => {
      ref.current?.close();
      previous?.focus();
    };
  }, [open]);
  const groups = [
    [
      "Chat",
      [
        ["Send message", "Enter"],
        ["New line", "Shift + Enter"],
        ["New topic", `${mod} + Shift + O`],
        ["Find in chat", `${mod} + F`],
        ["Command palette", `${mod} + K`],
        ["Browse commands or skills", "↑ / ↓ · Enter"],
      ],
    ],
    [
      "Bots",
      [
        ["Show bot list", `${mod} + B`],
        ["Previous / next bot", `${mod} + ${mod === "⌘" ? "⌥" : "Alt"} + ↑ / ↓`],
        ["Reorder pinned bot", "Alt + ↑ / ↓"],
        ["Switch bot in popup", "Ctrl + Tab"],
        ["Previous bot in popup", "Ctrl + Shift + Tab"],
      ],
    ],
    [
      "Panels",
      [
        ["Overview of all bots", `${mod} + Shift + E`],
        ["Show inspector", `${mod} + .`],
        ["Open floating popup", globalKeys.popup],
        ["Open Studio", globalKeys.studio],
        ...(globalKeys.point ? [["Point at the screen", globalKeys.point]] : []),
        ["Command palette", `${mod} + P`],
        ["Keyboard shortcuts", `${mod} + /`],
        ["Close panel or menu", "Esc"],
      ],
    ],
  ] as const;
  return (
    <dialog
      ref={ref}
      aria-label="Keyboard shortcuts"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 m-auto w-[min(28rem,calc(100vw-2rem))] max-h-[80vh] overflow-y-auto rounded-2xl border border-hairline bg-surface p-5 text-fg shadow-xl backdrop:bg-black/25"
    >
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold">Keyboard shortcuts</h2>
        <button
          autoFocus
          onClick={onClose}
          aria-label="Close shortcuts"
          className="rounded-full p-2 hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {groups.map(([title, rows]) => (
        <section key={title} className="mb-4">
          <h3 className="mb-2 text-xs font-semibold text-fg-muted">{title}</h3>
          <dl className="space-y-2">
            {rows.map(([label, keys]) => (
              <div
                key={label}
                className="flex items-center justify-between gap-4 text-sm"
              >
                <dt>{label}</dt>
                <dd>
                  <kbd className="whitespace-nowrap rounded border border-hairline bg-hover px-1.5 py-0.5 text-xs">
                    {keys}
                  </kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </dialog>
  );
}
