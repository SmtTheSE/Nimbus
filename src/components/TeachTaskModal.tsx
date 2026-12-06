import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  History,
  Loader2,
  Mic,
  MonitorPlay,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useModalRef } from './Modals';
import { renderTeachDraftToSkillMarkdown, renameDraftParameter } from '../../shared/teach-segment.ts';
import type {
  SkillRunLogEntry,
  SkillVersionEntry,
  TeachParameter,
  TeachPermissionsStatus,
  TeachSkillDraft,
  TeachSkillStep,
} from '../types';

export type TeachModalMode = 'start' | 'analyzing' | 'review';

interface Props {
  open: boolean;
  mode: TeachModalMode;
  draft: TeachSkillDraft | null;
  editingSkillName: string | null;
  permissions: TeachPermissionsStatus | null;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onRefreshPermissions: () => Promise<void>;
  onOpenPrivacy: (pane: 'accessibility' | 'screen' | 'input' | 'microphone') => Promise<void>;
  onStartRecording: (opts: { title: string; micEnabled: boolean; lowFpsEnabled: boolean }) => Promise<void>;
  onDraftChange: (next: TeachSkillDraft) => void;
  onSave: (draft: TeachSkillDraft, opts: { deleteRaw: boolean; runAfter?: boolean }) => Promise<void>;
  onRollbackVersion: (skillName: string, versionId: string) => Promise<void>;
}

const inputCls =
  'w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-2 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint';

export function TeachTaskModal({
  open,
  mode,
  draft,
  editingSkillName,
  permissions,
  busy = false,
  error = null,
  onClose,
  onRefreshPermissions,
  onOpenPrivacy,
  onStartRecording,
  onDraftChange,
  onSave,
  onRollbackVersion,
}: Props) {
  const { ref, handleBackdropClick, handleCancel, handleKeyDown } = useModalRef(open, onClose);
  const [title, setTitle] = useState('');
  const [micEnabled, setMicEnabled] = useState(false);
  const [lowFpsEnabled, setLowFpsEnabled] = useState(true);
  const [deleteRaw, setDeleteRaw] = useState(true);
  const [reviewTab, setReviewTab] = useState<'editor' | 'markdown' | 'history'>('editor');
  const [renamingParam, setRenamingParam] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [newRule, setNewRule] = useState('');
  const [frameUrls, setFrameUrls] = useState<Record<string, string>>({});
  const [versions, setVersions] = useState<SkillVersionEntry[]>([]);
  const [runs, setRuns] = useState<SkillRunLogEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    if (mode === 'start') {
      setTitle('');
      void onRefreshPermissions();
    } else if (mode === 'review') {
      setReviewTab('editor');
      setDeleteRaw(draft?.deleteRawOnSave !== false);
      setRenamingParam(null);
      setRenameValue('');
    }
  }, [open, mode]);

  // Load keyframe thumbnails for steps in review
  useEffect(() => {
    if (!open || mode !== 'review' || !draft || !window.nimbus?.getTeachFrame) return;
    let cancelled = false;
    const needed = draft.steps
      .map((s) => s.keyframe)
      .filter((k): k is string => Boolean(k && !frameUrls[k]));
    if (!needed.length) return;
    void Promise.all(
      needed.map(async (filename) => {
        const url = await window.nimbus!.getTeachFrame!({
          sessionId: draft.sessionId,
          skillName: editingSkillName || undefined,
          filename,
        });
        return [filename, url] as const;
      }),
    ).then((pairs) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const [k, v] of pairs) {
        if (v) next[k] = v;
      }
      if (Object.keys(next).length) {
        setFrameUrls((cur) => ({ ...cur, ...next }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, mode, draft?.sessionId, draft?.steps, editingSkillName]);

  // Load version history & recent runs when opening History tab
  useEffect(() => {
    if (!open || mode !== 'review' || reviewTab !== 'history' || !editingSkillName || !window.nimbus) return;
    let cancelled = false;
    setHistoryLoading(true);
    void Promise.all([
      window.nimbus.listSkillVersions?.(editingSkillName) || Promise.resolve([]),
      window.nimbus.listSkillRuns?.(editingSkillName) || Promise.resolve([]),
    ])
      .then(([vers, runList]) => {
        if (cancelled) return;
        setVersions(vers || []);
        setRuns(runList || []);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, mode, reviewTab, editingSkillName]);

  const markdownPreview = useMemo(() => {
    if (!draft) return '';
    const rendered = renderTeachDraftToSkillMarkdown(draft);
    return `---\nname: nimbus-${rendered.name}\ndescription: >-\n  ${rendered.description}\n---\n\n${rendered.body}`;
  }, [draft]);

  const updateParam = (index: number, patch: Partial<TeachParameter>) => {
    if (!draft) return;
    const next = draft.parameters.map((p, i) => (i === index ? { ...p, ...patch } : p));
    onDraftChange({ ...draft, parameters: next });
  };

  const commitRenameParam = (oldName: string) => {
    if (!draft) return;
    if (renameValue.trim()) {
      onDraftChange(renameDraftParameter(draft, oldName, renameValue.trim()));
    }
    setRenamingParam(null);
    setRenameValue('');
  };

  const addParameter = () => {
    if (!draft) return;
    const base = `input_${draft.parameters.length + 1}`;
    onDraftChange({
      ...draft,
      parameters: [
        ...draft.parameters,
        { name: base, label: base.replace(/_/g, ' '), example: '', description: '', required: true },
      ],
    });
  };

  const removeParameter = (index: number) => {
    if (!draft) return;
    onDraftChange({ ...draft, parameters: draft.parameters.filter((_, i) => i !== index) });
  };

  const updateStep = (index: number, patch: Partial<TeachSkillStep>) => {
    if (!draft) return;
    const next = draft.steps.map((s, i) => (i === index ? { ...s, ...patch } : s));
    onDraftChange({ ...draft, steps: next });
  };

  const moveStep = (index: number, dir: -1 | 1) => {
    if (!draft) return;
    const target = index + dir;
    if (target < 0 || target >= draft.steps.length) return;
    const copy = [...draft.steps];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    onDraftChange({ ...draft, steps: copy });
  };

  const removeStep = (index: number) => {
    if (!draft) return;
    onDraftChange({ ...draft, steps: draft.steps.filter((_, i) => i !== index) });
  };

  const addStep = () => {
    if (!draft) return;
    onDraftChange({
      ...draft,
      steps: [
        ...draft.steps,
        {
          id: `step_${draft.steps.length + 1}`,
          intent: '',
          action: 'other',
          expectedState: 'Step completes as expected',
        },
      ],
    });
  };

  const isMac = permissions?.platform === 'darwin';
  const requiredPermsReady = !isMac || Boolean(permissions?.screenRecording && permissions?.accessibility && permissions?.inputMonitoring);
  const displayError = localError || error;

  const permRows: Array<{
    key: 'screen' | 'accessibility' | 'input' | 'microphone';
    label: string;
    detail: string;
    granted: boolean;
    required: boolean;
  }> = [
    {
      key: 'screen',
      label: 'Screen Recording',
      detail: 'Captures click keyframes and lets Nimbus verify screens',
      granted: Boolean(permissions?.screenRecording),
      required: true,
    },
    {
      key: 'accessibility',
      label: 'Accessibility',
      detail: 'Reads button and field labels so replay works anywhere',
      granted: Boolean(permissions?.accessibility),
      required: true,
    },
    {
      key: 'input',
      label: 'Input Monitoring',
      detail: 'Sees clicks and typing while teaching (never logs passwords)',
      granted: Boolean(permissions?.inputMonitoring),
      required: true,
    },
    {
      key: 'microphone',
      label: 'Microphone',
      detail: 'Optional voice narration to explain what changes per run',
      granted: Boolean(permissions?.microphone),
      required: false,
    },
  ];

  return (
    <dialog
      ref={ref}
      onCancel={handleCancel}
      onKeyDown={handleKeyDown}
      onClick={handleBackdropClick}
      className="nimbus-dialog nimbus-dialog-wizard"
    >
      <div className="flex max-h-[86vh] flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-hairline px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-tint text-accent-text">
              <MonitorPlay className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold text-fg">
                {mode === 'start'
                  ? 'Teach a task'
                  : mode === 'analyzing'
                    ? 'Drafting your skill'
                    : editingSkillName
                      ? 'Review & edit skill'
                      : 'Review taught skill'}
              </h2>
              <p className="truncate text-xs text-fg-muted">
                {mode === 'start'
                  ? 'Do the task once. Nimbus watches labels and saves a repeatable recipe.'
                  : mode === 'analyzing'
                    ? 'Grouping steps, finding variables, and removing any sensitive text.'
                    : 'Rename variables, adjust steps, and confirm what needs your OK.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-fg-muted hover:bg-hover hover:text-fg cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {mode === 'start' && (
            <>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-fg-muted">
                  What are you teaching? (optional)
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Send weekly invoice update, File expense receipt"
                  className={inputCls}
                />
              </div>

              <div className="space-y-2 rounded-2xl border border-hairline bg-raised p-3.5">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={micEnabled}
                    onChange={(e) => setMicEnabled(e.target.checked)}
                    className="mt-0.5 accent-[var(--accent)]"
                  />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-fg">
                      <Mic className="h-3.5 w-3.5 text-accent-text" aria-hidden />
                      Narrate with microphone (optional)
                    </span>
                    <span className="block text-[11px] text-fg-muted">
                      Talking through steps like &ldquo;pick whoever is on call&rdquo; helps Nimbus detect variables.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer pt-1 border-t border-hairline">
                  <input
                    type="checkbox"
                    checked={lowFpsEnabled}
                    onChange={(e) => setLowFpsEnabled(e.target.checked)}
                    className="mt-0.5 accent-[var(--accent)]"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-fg">
                      Capture low-FPS ambient screenshots alongside click keyframes
                    </span>
                    <span className="block text-[11px] text-fg-muted">
                      Raw ambient frames are deleted automatically after you save the skill.
                    </span>
                  </span>
                </label>
              </div>

              {isMac && (
                <div className="space-y-2.5 rounded-2xl border border-hairline bg-surface p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                      macOS permissions
                    </span>
                    <button
                      type="button"
                      onClick={() => void onRefreshPermissions()}
                      className="inline-flex items-center gap-1 rounded-full border border-hairline bg-raised px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:bg-hover hover:text-fg cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden />
                      Re-check
                    </button>
                  </div>
                  <div className="divide-y divide-hairline">
                    {permRows.map((row) => (
                      <div key={row.key} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-fg">
                            <span>{row.label}</span>
                            {!row.required && (
                              <span className="rounded-full bg-raised px-1.5 py-0.5 text-[10px] text-fg-muted">
                                Optional
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-fg-muted">{row.detail}</div>
                        </div>
                        {row.granted ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-tint px-2.5 py-1 text-[11px] font-medium text-success-text">
                            <Check className="h-3 w-3" aria-hidden />
                            Ready
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void onOpenPrivacy(row.key)}
                            className="shrink-0 rounded-full border border-hairline bg-raised px-3 py-1 text-[11px] font-medium text-fg hover:bg-hover cursor-pointer"
                          >
                            Open Settings
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {!requiredPermsReady && (
                    <p className="text-[11px] text-warning-text">
                      Turn on Screen Recording, Accessibility, and Input Monitoring for Nimbus, then click Re-check.
                    </p>
                  )}
                </div>
              )}

              <p className="text-[11px] leading-relaxed text-fg-muted">
                Nimbus skips password fields and password apps automatically. You can pause or stop anytime from the floating bar or shortcut.
              </p>
            </>
          )}

          {mode === 'analyzing' && (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-accent" aria-hidden />
              <div className="text-sm font-medium text-fg">Turning your recording into a skill…</div>
              <p className="max-w-sm text-xs text-fg-muted">
                Segmenting actions by app and page changes, matching Accessibility labels, and spotting variables.
              </p>
            </div>
          )}

          {mode === 'review' && draft && (
            <>
              {/* Tabs */}
              <div className="flex items-center gap-1.5 border-b border-hairline pb-2.5">
                <button
                  type="button"
                  onClick={() => setReviewTab('editor')}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                    reviewTab === 'editor' ? 'bg-accent text-on-accent' : 'bg-raised text-fg-muted hover:text-fg'
                  }`}
                >
                  Skill &amp; steps
                </button>
                <button
                  type="button"
                  onClick={() => setReviewTab('markdown')}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                    reviewTab === 'markdown' ? 'bg-accent text-on-accent' : 'bg-raised text-fg-muted hover:text-fg'
                  }`}
                >
                  SKILL.md preview
                </button>
                {editingSkillName && (
                  <button
                    type="button"
                    onClick={() => setReviewTab('history')}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                      reviewTab === 'history' ? 'bg-accent text-on-accent' : 'bg-raised text-fg-muted hover:text-fg'
                    }`}
                  >
                    <History className="h-3 w-3" aria-hidden />
                    History &amp; runs
                  </button>
                )}
              </div>

              {reviewTab === 'editor' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-fg-muted">
                        <span>Skill name</span>
                        <span className="font-mono text-[10.5px] text-accent-text">/{draft.slug || 'skill'}</span>
                      </label>
                      <input
                        value={draft.name}
                        onChange={(e) => {
                          const name = e.target.value;
                          const slug = name
                            .toLowerCase()
                            .replace(/^nimbus-/, '')
                            .replace(/[^a-z0-9]+/g, '-')
                            .replace(/^-+|-+$/g, '')
                            .slice(0, 44);
                          onDraftChange({ ...draft, name, slug: slug || draft.slug });
                        }}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-fg-muted">
                        Use this when…
                      </label>
                      <input
                        value={draft.useWhen}
                        onChange={(e) => onDraftChange({ ...draft, useWhen: e.target.value })}
                        placeholder="Describe when Nimbus should pick this skill"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  {/* Parameters */}
                  <div className="space-y-2 rounded-2xl border border-hairline bg-raised p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                        Parameters ({draft.parameters.length})
                      </span>
                      <button
                        type="button"
                        onClick={addParameter}
                        className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface px-2.5 py-0.5 text-[11px] font-medium text-fg hover:bg-hover cursor-pointer"
                      >
                        <Plus className="h-3 w-3" aria-hidden />
                        Add parameter
                      </button>
                    </div>
                    {draft.parameters.length === 0 ? (
                      <p className="text-[11px] text-fg-muted">
                        No variables yet. Add one if part of this task changes each run (like a recipient or date).
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {draft.parameters.map((param, idx) => (
                          <div key={`${param.name}-${idx}`} className="rounded-xl border border-hairline bg-surface p-2.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              {renamingParam === param.name ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    value={renameValue}
                                    onChange={(e) => setRenameValue(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        commitRenameParam(param.name);
                                      }
                                    }}
                                    placeholder="new_name"
                                    className="w-36 rounded-lg border border-accent bg-input px-2 py-0.5 font-mono text-xs text-fg focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => commitRenameParam(param.name)}
                                    className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-medium text-on-accent cursor-pointer"
                                  >
                                    Rename
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setRenamingParam(null)}
                                    className="text-[11px] text-fg-muted hover:text-fg cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <code className="rounded-md bg-accent-tint px-2 py-0.5 font-mono text-xs font-semibold text-accent-text">
                                    {`{${param.name}}`}
                                  </code>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRenamingParam(param.name);
                                      setRenameValue(param.name);
                                    }}
                                    className="text-[11px] text-fg-muted underline decoration-hairline underline-offset-2 hover:text-fg cursor-pointer"
                                  >
                                    Rename
                                  </button>
                                </div>
                              )}

                              <div className="flex items-center gap-2">
                                <label className="flex items-center gap-1 text-[11px] text-fg-muted cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={param.required}
                                    onChange={(e) => updateParam(idx, { required: e.target.checked })}
                                    className="accent-[var(--accent)]"
                                  />
                                  Required
                                </label>
                                <button
                                  type="button"
                                  onClick={() => removeParameter(idx)}
                                  aria-label={`Remove ${param.name}`}
                                  className="rounded-full p-1 text-fg-faint hover:bg-danger-tint hover:text-danger-text cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <input
                                value={param.example}
                                onChange={(e) => updateParam(idx, { example: e.target.value })}
                                placeholder="Example seen in recording"
                                className={inputCls}
                              />
                              <input
                                value={param.description}
                                onChange={(e) => updateParam(idx, { description: e.target.value })}
                                placeholder="How to fill this parameter"
                                className={inputCls}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Steps */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                        Steps ({draft.steps.length})
                      </span>
                      <button
                        type="button"
                        onClick={addStep}
                        className="inline-flex items-center gap-1 rounded-full border border-hairline bg-raised px-2.5 py-0.5 text-[11px] font-medium text-fg hover:bg-hover cursor-pointer"
                      >
                        <Plus className="h-3 w-3" aria-hidden />
                        Add step
                      </button>
                    </div>
                    <div className="space-y-2.5">
                      {draft.steps.map((step, idx) => (
                        <div key={`${step.id}-${idx}`} className="rounded-2xl border border-hairline bg-raised p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface text-[11px] font-semibold text-fg">
                                {idx + 1}
                              </span>
                              {step.app && (
                                <span className="rounded-full border border-hairline bg-surface px-2 py-0.5 text-[11px] font-medium text-fg">
                                  {step.app}
                                </span>
                              )}
                              {step.target?.label && (
                                <span className="truncate rounded-full bg-accent-tint px-2 py-0.5 text-[10.5px] font-medium text-accent-text">
                                  {step.target.role ? `${step.target.role.replace(/^AX/, '')} · ` : ''}
                                  {step.target.label}
                                </span>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  updateStep(idx, {
                                    sensitive: !step.sensitive,
                                    sensitiveReason: !step.sensitive ? step.sensitiveReason || 'Ask before running this step' : undefined,
                                  })
                                }
                                title="Mark as sensitive (ask before running)"
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium cursor-pointer ${
                                  step.sensitive
                                    ? 'bg-warning-tint text-warning-text'
                                    : 'border border-hairline bg-surface text-fg-muted hover:text-fg'
                                }`}
                              >
                                <Shield className="h-3 w-3" aria-hidden />
                                {step.sensitive ? 'Ask first' : 'Sensitive'}
                              </button>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveStep(idx, -1)}
                                aria-label="Move step up"
                                className="rounded-full p-1 text-fg-muted hover:bg-hover disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === draft.steps.length - 1}
                                onClick={() => moveStep(idx, 1)}
                                aria-label="Move step down"
                                className="rounded-full p-1 text-fg-muted hover:bg-hover disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeStep(idx)}
                                aria-label="Delete step"
                                className="rounded-full p-1 text-fg-faint hover:bg-danger-tint hover:text-danger-text cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>

                          <div className="flex gap-3">
                            {step.keyframe && frameUrls[step.keyframe] && (
                              <img
                                src={frameUrls[step.keyframe]}
                                alt={`Keyframe for step ${idx + 1}`}
                                className="h-16 w-24 shrink-0 rounded-xl border border-hairline object-cover"
                              />
                            )}
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <textarea
                                rows={2}
                                value={step.intent}
                                onChange={(e) => updateStep(idx, { intent: e.target.value })}
                                placeholder="Step intent (by element label, no coordinates)"
                                className={inputCls}
                              />
                              <input
                                value={step.expectedState}
                                onChange={(e) => updateStep(idx, { expectedState: e.target.value })}
                                placeholder="Expected state check after this step"
                                className={inputCls}
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Overall success check & stop rules */}
                  <div className="space-y-3 rounded-2xl border border-hairline bg-raised p-3.5">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-fg-muted">
                        Final success check
                      </label>
                      <input
                        value={draft.successCheck}
                        onChange={(e) => onDraftChange({ ...draft, successCheck: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-fg-muted">Stop rules</label>
                      {draft.stopRules.map((rule, idx) => (
                        <div key={`${idx}-${rule}`} className="flex items-center gap-2">
                          <input
                            value={rule}
                            onChange={(e) => {
                              const next = draft.stopRules.map((r, i) => (i === idx ? e.target.value : r));
                              onDraftChange({ ...draft, stopRules: next });
                            }}
                            className={inputCls}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              onDraftChange({
                                ...draft,
                                stopRules: draft.stopRules.filter((_, i) => i !== idx),
                              })
                            }
                            aria-label="Remove stop rule"
                            className="rounded-full p-1.5 text-fg-faint hover:bg-danger-tint hover:text-danger-text cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      <div className="flex gap-2">
                        <input
                          value={newRule}
                          onChange={(e) => setNewRule(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && newRule.trim()) {
                              e.preventDefault();
                              onDraftChange({ ...draft, stopRules: [...draft.stopRules, newRule.trim()] });
                              setNewRule('');
                            }
                          }}
                          placeholder="Add a stop rule (e.g. Ask before sending)"
                          className={inputCls}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!newRule.trim()) return;
                            onDraftChange({ ...draft, stopRules: [...draft.stopRules, newRule.trim()] });
                            setNewRule('');
                          }}
                          className="shrink-0 rounded-full border border-hairline bg-surface px-3 py-1 text-xs font-medium text-fg hover:bg-hover cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  </div>

                  {draft.sessionId && (
                    <label className="flex items-center gap-2 text-xs text-fg-muted cursor-pointer">
                      <input
                        type="checkbox"
                        checked={deleteRaw}
                        onChange={(e) => setDeleteRaw(e.target.checked)}
                        className="accent-[var(--accent)]"
                      />
                      <span>Delete raw capture files after saving (keep keyframes only)</span>
                    </label>
                  )}
                </div>
              )}

              {reviewTab === 'markdown' && (
                <pre className="max-h-[48vh] overflow-auto whitespace-pre-wrap rounded-2xl border border-hairline bg-raised p-3.5 font-mono text-[11.5px] leading-relaxed text-fg">
                  {markdownPreview}
                </pre>
              )}

              {reviewTab === 'history' && editingSkillName && (
                <div className="space-y-4">
                  {historyLoading ? (
                    <div className="flex items-center gap-2 py-6 text-xs text-fg-muted">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading versions and runs…
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                          Version history ({versions.length})
                        </div>
                        {versions.length === 0 ? (
                          <p className="text-xs text-fg-muted">No saved versions yet.</p>
                        ) : (
                          <div className="space-y-2">
                            {versions.map((ver, i) => (
                              <div
                                key={ver.id}
                                className="flex items-center justify-between gap-3 rounded-xl border border-hairline bg-raised p-2.5"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 text-xs font-medium text-fg">
                                    <span>v{ver.version}</span>
                                    <span className="truncate text-fg-muted">{ver.note}</span>
                                    {i === 0 && (
                                      <span className="rounded-full bg-accent-tint px-2 py-0.5 text-[10px] font-semibold text-accent-text">
                                        Current
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10.5px] text-fg-faint">
                                    {new Date(ver.createdAt).toLocaleString()}
                                  </div>
                                </div>
                                {i > 0 && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void onRollbackVersion(editingSkillName, ver.id)}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-hairline bg-surface px-3 py-1 text-[11px] font-medium text-fg hover:bg-hover cursor-pointer disabled:opacity-40"
                                  >
                                    <RotateCcw className="h-3 w-3" aria-hidden />
                                    Restore
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                          Recent runs ({runs.length})
                        </div>
                        {runs.length === 0 ? (
                          <p className="text-xs text-fg-muted">No recorded replay runs yet.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {runs.map((run) => (
                              <div
                                key={run.id}
                                className="flex items-start justify-between gap-2 rounded-xl border border-hairline bg-raised p-2.5 text-xs"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex items-center gap-1.5 font-medium">
                                    {run.status === 'succeeded' ? (
                                      <Check className="h-3.5 w-3.5 text-success-text" />
                                    ) : (
                                      <AlertTriangle className="h-3.5 w-3.5 text-danger-text" />
                                    )}
                                    <span className={run.status === 'succeeded' ? 'text-success-text' : 'text-danger-text'}>
                                      {run.status === 'succeeded' ? 'Succeeded' : 'Needs attention'}
                                    </span>
                                  </div>
                                  {run.failedStep && (
                                    <div className="text-[11px] text-fg-muted">Stopped at: {run.failedStep}</div>
                                  )}
                                </div>
                                <span className="shrink-0 text-[10.5px] text-fg-faint">
                                  {new Date(run.startedAt).toLocaleString()}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {displayError && (
            <p role="alert" className="rounded-xl border border-danger/30 bg-danger-tint px-3 py-2 text-xs text-danger-text">
              {displayError}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-hairline px-5 py-3.5">
          {mode === 'start' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full px-4 py-1.5 text-xs font-medium text-fg-muted hover:text-fg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !requiredPermsReady}
                onClick={() => {
                  setLocalError(null);
                  void onStartRecording({ title: title.trim(), micEnabled, lowFpsEnabled });
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MonitorPlay className="h-3.5 w-3.5" />}
                Start teaching
              </button>
            </>
          )}

          {mode === 'analyzing' && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-1.5 text-xs font-medium text-fg-muted hover:text-fg cursor-pointer"
            >
              Cancel
            </button>
          )}

          {mode === 'review' && draft && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="rounded-full px-4 py-1.5 text-xs font-medium text-fg-muted hover:text-fg cursor-pointer"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={busy || draft.steps.length === 0}
                onClick={() => {
                  if (!draft.name.trim()) {
                    setLocalError('Give this skill a short name before saving.');
                    return;
                  }
                  setLocalError(null);
                  void onSave(draft, { deleteRaw, runAfter: false });
                }}
                className="rounded-full border border-hairline bg-raised px-4 py-1.5 text-xs font-semibold text-fg hover:bg-hover disabled:opacity-45 cursor-pointer"
              >
                {busy ? 'Saving…' : 'Save skill'}
              </button>
              <button
                type="button"
                disabled={busy || draft.steps.length === 0}
                onClick={() => {
                  if (!draft.name.trim()) {
                    setLocalError('Give this skill a short name before saving.');
                    return;
                  }
                  setLocalError(null);
                  void onSave(draft, { deleteRaw, runAfter: true });
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-45 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                Save &amp; test replay
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
