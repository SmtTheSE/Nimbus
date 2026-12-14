import React, { useEffect, useId, useState } from "react";
import { ChevronRight } from "lucide-react";
const LIMITS = { about: 4000, bot: 6000 };
const PRIMARY =
  "rounded-full bg-accent px-3 py-1 text-[11px] font-medium text-on-accent disabled:opacity-40";
function preview(text: string, empty: string): string {
  const line = text.trim().split(/\r?\n/)[0] || "";
  if (!line) return empty;
  return line.length > 32
    ? `${line.slice(0, 32).replace(/\s+\S*$/, "")}…`
    : line;
}

/** Edits one memory file: the shared "about me" one (no projectId) or one bot's own. */
function MemoryEditor({
  projectId,
  label,
  hint,
  limit,
}: {
  projectId?: string;
  label: string;
  hint: string;
  limit: number;
}) {
  const id = useId();
  const [saved, setSaved] = useState("");
  const [hash, setHash] = useState("");
  const [newer, setNewer] = useState<string | null>(null); // a bot's version that landed while editing
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    window.nimbus
      ?.getMemory(projectId)
      .then((m) => {
        if (!live) return;
        setSaved(m.text);
        setHash(m.hash);
        setText(m.text);
        setNewer(null);
      })
      .catch((err: Error) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [projectId]);

  const save = async () => {
    setStatus("saving");
    setError("");
    try {
      const m = await window.nimbus!.setMemory(text, hash, projectId);
      setHash(m.hash);
      if (!m.ok) {
        // Keep the user's edit; show what changed so they can merge, then Save again to replace it
        setSaved(m.text);
        setNewer(m.text);
        setError(
          "A bot changed this while you were editing. Its version is below; merge it in, then Save again.",
        );
        setStatus("idle");
        return;
      }
      setSaved(m.text);
      setNewer(null);
      setStatus("saved");
    } catch (err) {
      setError((err as Error).message);
      setStatus("idle");
    }
  };

  return (
    <div>
      <button
        type="button"
        id={`${id}-toggle`}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => setOpen(!open)}
        className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover aria-expanded:bg-hover/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
      >
        <span className="min-w-0 truncate text-[13px] font-medium text-fg">{label}</span>
        <span className="flex min-w-0 max-w-[50%] items-center gap-1.5">
          <span className={`truncate text-[11.5px] ${newer !== null ? 'text-warning-text' : 'text-fg-muted'}`}>{newer !== null ? 'Changed by a bot' : preview(saved, 'Empty')}</span>
          <ChevronRight aria-hidden className={`w-3.5 h-3.5 shrink-0 text-fg-faint transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} />
        </span>
      </button>
      {open && <div id={`${id}-panel`} aria-labelledby={`${id}-toggle`} className="pb-3.5 pt-1">
      <div className="space-y-1.5">
        <label
          htmlFor={id}
          className="block text-[10.5px] font-normal text-fg-faint"
        >
          {hint}
        </label>
        <textarea
          id={id}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setStatus("idle");
          }}
          rows={5}
          maxLength={limit}
          placeholder="Nothing yet. Say “remember …” in any thread, or write it here."
          className="w-full rounded-xl border border-hairline bg-raised p-2.5 text-[12px] leading-relaxed text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
        />
        {newer !== null && (
          <pre className="max-h-32 overflow-auto whitespace-pre-wrap rounded-xl border border-hairline bg-surface p-2 text-[11px] text-fg-muted">
            {newer || "(now empty)"}
          </pre>
        )}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] text-fg-faint" aria-live="polite">
            {error ? (
              <span className="text-danger-text">{error}</span>
            ) : status === "saved" ? (
              "Saved"
            ) : (
              `${text.length.toLocaleString()} / ${limit.toLocaleString()}`
            )}
          </span>
          <button
            type="button"
            className={PRIMARY}
            disabled={text === saved || status === "saving"}
            onClick={save}
          >
            {status === "saving" ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
      </div>}
    </div>
  );
}

export function MemoryPanel({
  projectId,
  botName,
}: {
  projectId?: string;
  botName: string;
}) {
  if (!window.nimbus?.getMemory) return <p className="text-xs text-fg-muted">Memory is unavailable. Reopen Nimbus to try again.</p>;
  return (
    <div className="pl-3 divide-y divide-hairline">
      <MemoryEditor
        label="About me"
        hint="Every bot reads this. Name, time zone, tone, people you work with."
        limit={LIMITS.about}
      />
      {projectId && (
        <MemoryEditor
          key={projectId}
          projectId={projectId}
          label={`Notes for ${botName}`}
          hint="Rules for this bot's job."
          limit={LIMITS.bot}
        />
      )}
    </div>
  );
}
