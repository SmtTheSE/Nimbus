import React, { useEffect, useState } from 'react';
import type { AntigravityApproval } from '../types';

type Decision = 'Allow once' | 'Always allow' | 'Deny';

/** What the card sends when the user rewrote the draft (the backend parses this prefix). */
export const EDITED_DRAFT_PREFIX = 'Edited draft:';

interface Props {
  approval: AntigravityApproval;
  /** Only the latest message's approval can still be answered. */
  active: boolean;
  disabled?: boolean;
  /** A button's decision, or `Edited draft:\n<text>` after Edit draft. */
  onDecide: (decision: Decision | string) => void;
}

const minutesLeft = (iso: string) => Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 60000));

/**
 * An action Antigravity is holding until the user says so: shows exactly what will run,
 * with Allow once / Always allow / Deny, or Edit draft to rewrite the text before it goes out
 * (the original is then denied and never runs). Unanswered approvals expire as "Deny".
 */
export function ApprovalCard({ approval, active, disabled, onDecide }: Props) {
  const [left, setLeft] = useState(() => minutesLeft(approval.expiresAt));
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setLeft(minutesLeft(approval.expiresAt)), 30000);
    return () => clearInterval(t);
  }, [active, approval.expiresAt]);

  const [editing, setEditing] = useState(false);
  const draft = approval.draft ?? approval.target;
  const [text, setText] = useState(draft);
  const expired = left === 0;
  const changed = text.trim() !== draft.trim();
  const mismatch = approval.draftCheck && !approval.draftCheck.matches;
  const title = approval.description || (approval.action === 'command' ? 'Run a command' : approval.action);

  return (
    <div className="mt-3 rounded-2xl border-[0.8px] border-warning bg-warning-tint p-3 text-[13px] text-fg">
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <span className="font-semibold"><span className="text-warning-text">Needs your OK</span> · {title}</span>
        {active && !expired && <span className="text-[11px] text-fg-muted">expires in {left} min</span>}
      </div>
      {approval.target && (
        <pre className="mb-2 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg border-[0.8px] border-hairline bg-canvas px-2.5 py-2 font-mono text-[12px] text-fg">
          {approval.target}
        </pre>
      )}
      {approval.reason && <p className="mb-2 text-[12px] text-fg-muted">{approval.reason}</p>}
      {approval.draftCheck && (
        <p className={`mb-2 text-[12px] font-medium ${mismatch ? 'text-danger-text' : 'text-success-text'}`}>
          {mismatch ? 'This is not the text you wrote. Check it before you allow it, or edit it again.' : 'Carries your edited text.'}
        </p>
      )}
      {active && !expired && editing ? (
        <div className="space-y-2">
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={Math.min(10, Math.max(3, text.split('\n').length + 1))}
            className="w-full resize-y rounded-lg border-[0.8px] border-hairline bg-input px-2.5 py-2 text-[13px] leading-relaxed text-fg outline-none focus:border-fg-muted"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              disabled={disabled || !text.trim()}
              onClick={() => onDecide(changed ? `${EDITED_DRAFT_PREFIX}\n${text.trim()}` : 'Allow once')}
              className="rounded-full bg-accent hover:opacity-90 px-3 py-1.5 text-[12px] font-medium text-on-accent disabled:opacity-40 transition"
            >
              {changed ? 'Use my version' : 'Send as is'}
            </button>
            <button
              disabled={disabled}
              onClick={() => {
                setEditing(false);
                setText(draft);
              }}
              className="rounded-full border-[0.8px] border-hairline bg-canvas hover:bg-hover px-3 py-1.5 text-[12px] font-medium text-fg disabled:opacity-40 transition"
            >
              Cancel
            </button>
            <span className="text-[11px] text-fg-muted">The original is not sent. Your version comes back here for a final OK.</span>
          </div>
        </div>
      ) : active && !expired ? (
        <div className="flex flex-wrap gap-2">
          <button
            disabled={disabled}
            onClick={() => onDecide('Allow once')}
            className="rounded-full bg-accent hover:opacity-90 px-3 py-1.5 text-[12px] font-medium text-on-accent disabled:opacity-40 transition"
          >
            {mismatch ? 'Allow anyway' : 'Allow once'}
          </button>
          <button
            disabled={disabled}
            onClick={() => setEditing(true)}
            className="rounded-full border-[0.8px] border-hairline bg-canvas hover:bg-hover px-3 py-1.5 text-[12px] font-medium text-fg disabled:opacity-40 transition"
          >
            Edit draft
          </button>
          <button
            disabled={disabled || !approval.pattern}
            title={approval.pattern ? `Saves the rule ${approval.pattern}` : undefined}
            onClick={() => onDecide('Always allow')}
            className="rounded-full border-[0.8px] border-hairline bg-canvas hover:bg-hover px-3 py-1.5 text-[12px] font-medium text-fg disabled:opacity-40 transition"
          >
            Always allow
          </button>
          <button
            disabled={disabled}
            onClick={() => onDecide('Deny')}
            className="rounded-full border-[0.8px] border-hairline bg-canvas hover:bg-danger-tint px-3 py-1.5 text-[12px] font-medium text-danger-text disabled:opacity-40 transition"
          >
            Deny
          </button>
          <span className="self-center text-[11px] text-fg-muted">or reply with what to do instead</span>
        </div>
      ) : (
        <p className="text-[11px] text-fg-muted">{expired && active ? 'Expired: not run.' : 'Answered.'}</p>
      )}
    </div>
  );
}
