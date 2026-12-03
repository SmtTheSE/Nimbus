import React, { useState } from 'react';
import { AudioLines } from 'lucide-react';

// First-pass UI for Phase 5 (dictation). TK to restyle.

/** Starts the operating system's dictation in the message box, or says which key does. */
export function DictateButton({ inputRef, className }: { inputRef: React.RefObject<HTMLTextAreaElement | null>; className: string }) {
  const [hint, setHint] = useState('');
  if (!window.nimbus?.startDictation) return null; // older main process
  const start = async () => {
    inputRef.current?.focus();
    try {
      const res = await window.nimbus!.startDictation();
      setHint(res.hint || '');
      if (res.hint) window.setTimeout(() => setHint(''), 6000);
    } catch (err) {
      setHint((err as Error).message);
    }
  };
  return (
    <>
      <button type="button" onClick={start} aria-label="Dictate" title="Dictate with your computer's own dictation" className={className}>
        <AudioLines aria-hidden className="h-4 w-4 stroke-[1.75]" />
      </button>
      {hint && (
        <span role="status" className="absolute -top-7 right-0 whitespace-nowrap rounded-full border border-hairline bg-surface px-2.5 py-1 text-[11px] text-fg-muted shadow-sm">
          {hint}
        </span>
      )}
    </>
  );
}
