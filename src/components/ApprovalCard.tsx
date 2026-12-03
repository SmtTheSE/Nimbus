import React, { useEffect, useState } from 'react';
import { ShieldAlert, Undo2, AlertTriangle } from 'lucide-react';
import type { AntigravityApproval } from '../types';
import { EDITED_DRAFT_PREFIX } from '../../shared/approval-text.ts';

type Decision = 'Allow once' | 'Always allow' | 'Deny';

interface Props {
  approval: AntigravityApproval;
  /** Only the latest message's approval can still be answered. */
  active: boolean;
  disabled?: boolean;
  /** A button's decision, or `Edited draft:\n<text>` after Edit draft. */
  onDecide: (decision: Decision | string) => void;
}

const minutesLeft = (iso: string) => Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 60000));

function classifyApproval(approval: AntigravityApproval): {
  kind: 'Send' | 'Delete' | 'Run' | 'Action';
  reversibility: string;
  permanent: boolean;
} {
  const hay = `${approval.action} ${approval.description || ''} ${approval.target || ''}`.toLowerCase();
  if (/send|mail|email|message|post|publish|tweet|slack|share/.test(hay)) {
    return { kind: 'Send', reversibility: 'Cannot be undone once sent', permanent: true };
  }
  if (/delete|remove|rm\b|rmdir|unlink|shred/.test(hay)) {
    const isTrash = /trash|recycle/.test(hay);
    return {
      kind: 'Delete',
      reversibility: isTrash ? 'Moves to Trash (can be undone)' : 'May not be undoable',
      permanent: !isTrash,
    };
  }
  if (approval.action === 'command' || /shell|exec|script|run/.test(hay)) {
    return { kind: 'Run', reversibility: 'Runs on your computer — review first', permanent: false };
  }
  return { kind: 'Action', reversibility: 'Review before approving', permanent: false };
}

/**
 * Unified approval card for send, delete, and run actions:
 * Shows WHAT it will do, TO WHOM / WHERE, and WHETHER it can be undone.
 * Buttons: Approve, Edit, Deny, plus Always allow for this bot (when supported).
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
  const meta = classifyApproval(approval);

  return (
    <div className="mt-3 rounded-2xl border border-warning/70 bg-warning-tint p-3.5 text-sm text-fg space-y-2.5">
      {/* Header: What + Expiry */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldAlert className="h-4 w-4 shrink-0 text-warning-text stroke-[1.75]" aria-hidden />
          <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-warning-text border border-warning/40">
            {meta.kind}
          </span>
          <span className="font-semibold text-fg truncate">{title}</span>
        </div>
        {active && !expired && (
          <span className="shrink-0 text-xs text-fg-muted tabular-nums">expires in {left}m</span>
        )}
      </div>

      {/* Where / To whom */}
      {approval.target && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-fg-muted">
            {meta.kind === 'Send' ? 'Destination & content' : meta.kind === 'Delete' ? 'Target path' : 'Command / target'}
          </div>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-hairline bg-canvas px-3 py-2 font-mono text-xs text-fg">
            {approval.target}
          </pre>
        </div>
      )}

      {/* Reversibility + Reason */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium ${
            meta.permanent ? 'bg-danger-tint text-danger-text' : 'bg-surface text-fg-muted border border-hairline'
          }`}
        >
          {meta.permanent ? (
            <AlertTriangle className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
          ) : (
            <Undo2 className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
          )}
          {meta.reversibility}
        </span>
        {approval.reason && <span className="text-fg-muted">{approval.reason}</span>}
      </div>

      {approval.draftCheck && (
        <p className={`text-xs font-medium ${mismatch ? 'text-danger-text' : 'text-success-text'}`}>
          {mismatch ? 'This is not the text you wrote. Check it before you approve, or edit it again.' : 'Carries your edited text.'}
        </p>
      )}

      {/* Actions */}
      {active && !expired && editing ? (
        <div className="space-y-2 pt-0.5">
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={Math.min(10, Math.max(3, text.split('\n').length + 1))}
            className="w-full resize-y rounded-xl border border-hairline bg-input px-3 py-2 text-sm leading-relaxed text-fg outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={disabled || !text.trim()}
              onClick={() => onDecide(changed ? `${EDITED_DRAFT_PREFIX}\n${text.trim()}` : 'Allow once')}
              className="rounded-full bg-accent hover:opacity-90 px-3.5 py-1.5 text-xs font-semibold text-on-accent disabled:opacity-40 transition cursor-pointer"
            >
              {changed ? 'Use my version' : 'Send as is'}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setEditing(false);
                setText(draft);
              }}
              className="rounded-full border border-hairline bg-canvas hover:bg-hover px-3.5 py-1.5 text-xs font-medium text-fg disabled:opacity-40 transition cursor-pointer"
            >
              Cancel
            </button>
            <span className="text-xs text-fg-muted">The original is not sent. Your version comes back for a final OK.</span>
          </div>
        </div>
      ) : active && !expired ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onDecide('Allow once')}
            className="rounded-full bg-accent hover:opacity-90 px-4 py-1.5 text-xs font-semibold text-on-accent disabled:opacity-40 transition cursor-pointer"
          >
            {mismatch ? 'Approve anyway' : 'Approve'}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setEditing(true)}
            className="rounded-full border border-hairline bg-canvas hover:bg-hover px-3.5 py-1.5 text-xs font-medium text-fg disabled:opacity-40 transition cursor-pointer"
          >
            Edit
          </button>
          {approval.pattern && (
            <button
              type="button"
              disabled={disabled}
              title={`Saves the rule ${approval.pattern}`}
              onClick={() => onDecide('Always allow')}
              className="rounded-full border border-hairline bg-canvas hover:bg-hover px-3.5 py-1.5 text-xs font-medium text-fg disabled:opacity-40 transition cursor-pointer"
            >
              Always allow for this bot
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => onDecide('Deny')}
            className="rounded-full border border-danger/40 bg-canvas hover:bg-danger-tint px-3.5 py-1.5 text-xs font-medium text-danger-text disabled:opacity-40 transition cursor-pointer"
          >
            Deny
          </button>
        </div>
      ) : (
        <p className="text-xs text-fg-muted">{expired && active ? 'Expired: not run.' : 'Answered.'}</p>
      )}
    </div>
  );
}
