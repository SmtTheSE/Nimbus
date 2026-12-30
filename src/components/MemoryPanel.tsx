import React, { useCallback, useEffect, useId, useState } from "react";
import { ChevronRight, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { Reveal } from './Reveal';
import type { MemoryBankEntry, MemorySelectionState, TopicCard } from "../types";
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
        className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
      >
        <span className="min-w-0 truncate text-[13px] text-fg">{label}</span>
        <span className="flex min-w-0 max-w-[50%] items-center gap-1.5">
          <span className={`truncate text-[11.5px] ${newer !== null ? 'text-warning-text' : 'text-fg-muted'}`}>{newer !== null ? 'Changed by a bot' : preview(saved, 'Empty')}</span>
          <ChevronRight aria-hidden className={`w-3.5 h-3.5 shrink-0 text-fg-faint transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} />
        </span>
      </button>
      <Reveal open={open} id={`${id}-panel`} aria-labelledby={`${id}-toggle`} className="px-2.5 pb-3.5 pt-1">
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
      </Reveal>
    </div>
  );
}

function SavedFactsSection({ projectId }: { projectId: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<MemoryBankEntry[]>([]);
  const [selection, setSelection] = useState<MemorySelectionState | null>(null);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(() => {
    window.nimbus?.listBotMemories?.(projectId)
      .then((res) => {
        if (!res) return;
        setEntries(res.entries || []);
        setSelection(res.selection || null);
      })
      .catch(() => {});
  }, [projectId]);

  useEffect(() => {
    load();
    const unsubState = window.nimbus?.onStateUpdate?.(() => load());
    const unsubEvent = window.nimbus?.onOrchestratorEvent?.((ev) => {
      const e = ev as { type?: string; botId?: string; changes?: Array<{ action: string }> };
      if (e.type === "memory_updated" && (!e.botId || e.botId === projectId)) {
        load();
        const added = (e.changes || []).filter((c) => c.action === "added").length;
        const updated = (e.changes || []).filter((c) => c.action === "updated").length;
        const forgotten = (e.changes || []).filter((c) => c.action === "forgotten").length;
        const parts = [
          added ? `+${added} saved` : "",
          updated ? `${updated} updated` : "",
          forgotten ? `${forgotten} forgotten` : "",
        ].filter(Boolean);
        if (parts.length) setNote(`Updated live: ${parts.join(" · ")}`);
      }
    });
    return () => {
      unsubState?.();
      unsubEvent?.();
    };
  }, [load, open, projectId]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !window.nimbus?.addBotMemory) return;
    setBusy(true);
    setNote("");
    try {
      await window.nimbus.addBotMemory(projectId, text);
      setDraft("");
      load();
    } catch (err) {
      setNote((err as Error).message || "Could not save memory.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleInclusion = async (entry: MemoryBankEntry) => {
    if (!window.nimbus?.setBotMemoryInclusion) return;
    setNote("");
    const next = entry.inclusion === "essential" ? "searchable" : "essential";
    try {
      await window.nimbus.setBotMemoryInclusion(projectId, entry.id, next, entry.revision);
      load();
    } catch (err) {
      setNote((err as Error).message || "Could not update memory tier.");
    }
  };

  const handleDelete = async (memoryId: string) => {
    if (!window.nimbus?.deleteBotMemory) return;
    setNote("");
    try {
      await window.nimbus.deleteBotMemory(projectId, memoryId);
      load();
    } catch (err) {
      setNote((err as Error).message || "Could not delete memory.");
    }
  };

  const handleReviewNow = async () => {
    if (!window.nimbus?.runMemoryReview || busy) return;
    setBusy(true);
    setNote("");
    try {
      const res = await window.nimbus.runMemoryReview(projectId);
      load();
      if (res.changes.length > 0) {
        setNote(`Updated ${res.changes.length} ${res.changes.length === 1 ? "fact" : "facts"} from recent chat.`);
      } else {
        setNote("No new durable facts found in recent turns.");
      }
    } catch (err) {
      setNote((err as Error).message || "Memory review failed.");
    } finally {
      setBusy(false);
    }
  };

  const q = query.trim().toLowerCase();
  const visible = q ? entries.filter((e) => e.text.toLowerCase().includes(q) || (e.site || "").toLowerCase().includes(q)) : entries;
  const pct = selection ? Math.min(100, Math.round((selection.usedBytes / Math.max(1, selection.budgetBytes)) * 100)) : 0;

  return (
    <div>
      <button
        type="button"
        id={`${id}-toggle`}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => setOpen(!open)}
        className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
      >
        <span className="min-w-0 truncate text-[13px] text-fg">Saved facts</span>
        <span className="flex min-w-0 max-w-[55%] items-center gap-1.5">
          <span className="truncate text-[11.5px] text-fg-muted">
            {entries.length ? `${entries.length} · ${selection?.essentialCount ?? 0} essential` : "None yet"}
          </span>
          <ChevronRight aria-hidden className={`w-3.5 h-3.5 shrink-0 text-fg-faint transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`} />
        </span>
      </button>
      <Reveal open={open} id={`${id}-panel`} aria-labelledby={`${id}-toggle`} className="px-2.5 pb-3.5 pt-1 space-y-2.5">
          {selection && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-fg-faint">
                <span>Essential prompt budget</span>
                <span>{selection.usedBytes.toLocaleString()} / {selection.budgetBytes.toLocaleString()} B ({pct}%)</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                <div
                  className={`h-full rounded-full transition-all ${pct >= 85 ? "bg-warning" : "bg-accent"}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          <form onSubmit={handleAdd} className="flex items-center gap-1.5">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={500}
              placeholder="Add a durable fact (e.g. Prefers concise bullets)…"
              className="min-w-0 flex-1 rounded-xl border border-hairline bg-raised px-2.5 py-1.5 text-[11.5px] text-fg focus:outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={!draft.trim() || busy}
              title="Add saved fact"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent disabled:opacity-40 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>

          <div className="flex items-center justify-between gap-2">
            {entries.length > 4 ? (
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter facts…"
                className="min-w-0 flex-1 rounded-lg border border-hairline bg-surface px-2 py-1 text-[11px] text-fg focus:outline-none focus:border-accent"
              />
            ) : (
              <span className="text-[10.5px] text-fg-faint">Auto-learns on idle, 20 turns, or New topic.</span>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleReviewNow()}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-hairline bg-surface px-2.5 py-1 text-[10.5px] font-medium text-fg-muted hover:bg-hover hover:text-fg disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} />
              <span>Review chat</span>
            </button>
          </div>

          {note && <p className="text-[10.5px] text-fg-muted" aria-live="polite">{note}</p>}

          {visible.length === 0 ? (
            <p className="rounded-xl border border-hairline bg-surface px-2.5 py-2 text-[11.5px] text-fg-muted">
              {entries.length === 0 ? "No saved facts yet. Add one above or click Review chat." : "No facts match your filter."}
            </p>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-auto">
              {visible.map((entry) => (
                <div key={entry.id} className="rounded-xl border border-hairline bg-surface px-2.5 py-2 space-y-1.5">
                  <p className="text-[11.5px] leading-snug text-fg">{entry.text}</p>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleInclusion(entry)}
                        title={entry.inclusion === "essential" ? "Always loaded in prompt. Click to move to Searchable." : "Loaded on demand via search. Click to pin as Essential."}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium cursor-pointer transition ${
                          entry.inclusion === "essential"
                            ? "bg-accent-tint text-accent-text"
                            : "bg-subtle text-fg-muted hover:text-fg"
                        }`}
                      >
                        {entry.inclusion === "essential" ? "Essential" : "Searchable"}
                      </button>
                      <span className="text-[10px] text-fg-faint">
                        {entry.origin === "manual" ? "Manual" : "Auto"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDelete(entry.id)}
                      aria-label="Forget fact"
                      title="Forget fact"
                      className="rounded p-0.5 text-fg-faint hover:bg-hover hover:text-danger-text cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
      </Reveal>
    </div>
  );
}

function TopicsMemorySection({ projectId }: { projectId: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [topics, setTopics] = useState<TopicCard[]>([]);

  useEffect(() => {
    let live = true;
    const refresh = () => {
      window.nimbus?.listBotTopics?.(projectId)
        .then((list) => {
          if (live && Array.isArray(list)) setTopics(list);
        })
        .catch(() => {});
    };
    refresh();
    const unsub = window.nimbus?.onStateUpdate?.(() => refresh());
    return () => {
      live = false;
      unsub?.();
    };
  }, [projectId, open]);

  return (
    <div>
      <button
        type="button"
        id={`${id}-toggle`}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => setOpen(!open)}
        className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
      >
        <span className="min-w-0 inline-flex items-center gap-1.5 truncate text-[13px] text-fg">
          <Sparkles aria-hidden className="w-3.5 h-3.5 shrink-0 text-accent" />
          <span className="truncate">Remembered topics</span>
        </span>
        <span className="flex min-w-0 max-w-[50%] items-center gap-1.5">
          <span className="truncate text-[11.5px] text-fg-muted">
            {topics.length ? `${topics.length} archived` : 'None yet'}
          </span>
          <ChevronRight aria-hidden className={`w-3.5 h-3.5 shrink-0 text-fg-faint transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} />
        </span>
      </button>
      <Reveal open={open} id={`${id}-panel`} aria-labelledby={`${id}-toggle`} className="px-2.5 pb-3.5 pt-1 space-y-2">
          <p className="text-[10.5px] text-fg-faint">
            Past projects and compacted checkpoints recalled automatically when you bring them up.
          </p>
          {topics.length === 0 ? (
            <p className="rounded-xl border border-hairline bg-surface px-2.5 py-2 text-[11.5px] text-fg-muted">
              No archived topics yet. Use “New topic” or keep chatting—Nimbus compacts older work automatically.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-60 overflow-auto">
              {topics.slice(0, 12).map((card) => (
                <div key={card.id} className="rounded-xl border border-hairline bg-surface px-2.5 py-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-fg truncate">{card.topic}</span>
                    <span className="shrink-0 text-[10px] text-fg-faint">{card.updatedAt.slice(0, 10)}</span>
                  </div>
                  <p className="text-[11px] leading-snug text-fg-muted line-clamp-3">{card.summary}</p>
                  {card.files.length > 0 && (
                    <p className="text-[10px] text-fg-faint truncate">Files: {card.files.slice(0, 3).join(', ')}</p>
                  )}
                </div>
              ))}
            </div>
          )}
      </Reveal>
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
    <div className="space-y-0.5 pl-5">
      <MemoryEditor
        label="About me"
        hint="Every bot reads this. Name, time zone, tone, people you work with."
        limit={LIMITS.about}
      />
      {projectId && <SavedFactsSection key={`facts-${projectId}`} projectId={projectId} />}
      {projectId && (
        <MemoryEditor
          key={projectId}
          projectId={projectId}
          label={`Manual notes for ${botName}`}
          hint="Markdown notes the bot edits directly (memory.md)."
          limit={LIMITS.bot}
        />
      )}
      {projectId && <TopicsMemorySection key={`topics-${projectId}`} projectId={projectId} />}
    </div>
  );
}
