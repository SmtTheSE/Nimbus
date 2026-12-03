import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Check,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  ExternalLink,
  Play,
  RefreshCw,
} from 'lucide-react';
import type {
  AntigravityStatus,
  HotkeyStatus,
  InstallStatus,
  NimbusSettings,
  PermissionsStatus,
} from '../types';
import { BOT_TEMPLATES } from '../../shared/bot-templates.ts';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { tint } from './BotAvatar';

interface Props {
  open: boolean;
  onClose: () => void;
  platform: string;
  settings: NimbusSettings;
  install: InstallStatus | null;
  permissions: PermissionsStatus | null;
  hotkeyStatus: HotkeyStatus | null;
  antigravity: AntigravityStatus | null;
  onInstallApp: () => Promise<void>;
  onUpdateHotkeys: (payload: { globalShortcut?: string; studioShortcut?: string }) => Promise<void>;
  onToggleLoginItem: (enabled: boolean) => Promise<void>;
  onRefreshPermissions: () => Promise<void>;
  onOpenPrivacy: (pane: 'accessibility' | 'screen') => Promise<void>;
  onRegisterAntigravity: () => Promise<void>;
  onRefreshAntigravity: () => Promise<void>;
  onLaunchAntigravity: () => Promise<void>;
  onRunLiveTest: () => Promise<string>;
  onCompleteOnboarding: () => Promise<void>;
  onAddBotTemplate?: (templateId: string) => Promise<void>;
  onTryPrompt?: (prompt: string) => void;
}

const TOTAL_STEPS = 3; // 0: Connect Antigravity, 1: Pick a bot, 2: Try a starter prompt

const STARTER_PROMPTS = [
  {
    title: 'See what’s on my screen',
    desc: 'Take a quick look and summarize what is open.',
    prompt: 'Take a quick look at my screen and summarize what I have open.',
  },
  {
    title: 'Check connected apps',
    desc: 'List the Google and MCP tools Nimbus can use right now.',
    prompt: 'What Google & MCP integrations are connected right now?',
  },
  {
    title: 'Organize my open apps',
    desc: 'Show running apps and open windows cleanly.',
    prompt: 'List my running apps and open windows.',
  },
];

export const InstallWizardModal: React.FC<Props> = ({
  open,
  onClose,
  platform,
  install,
  permissions,
  antigravity,
  onRegisterAntigravity,
  onRefreshAntigravity,
  onLaunchAntigravity,
  onCompleteOnboarding,
  onAddBotTemplate,
  onTryPrompt,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const [connecting, setConnecting] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [addingBotId, setAddingBotId] = useState<string | null>(null);
  const [pickedBotId, setPickedBotId] = useState<string | null>(null);

  const isMac = platform === 'darwin';
  const agReady = Boolean(antigravity?.ready || antigravity?.conversationServiceReady || antigravity?.mcpRegistered);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      setStep(0);
      el.showModal();
    }
    if (!open && el.open) el.close();
  }, [open]);

  // Poll Antigravity status on Step 0 while waiting
  useEffect(() => {
    if (!open || step !== 0 || agReady) return;
    const id = window.setInterval(() => {
      onRefreshAntigravity().catch(() => {});
    }, 2500);
    return () => window.clearInterval(id);
  }, [open, step, agReady, onRefreshAntigravity]);

  const skipAndClose = async () => {
    await onCompleteOnboarding();
    onClose();
  };

  const handleConnect = async () => {
    setConnecting(true);
    try {
      await onRegisterAntigravity();
      await onRefreshAntigravity();
    } finally {
      setConnecting(false);
    }
  };

  const handleLaunch = async () => {
    setLaunching(true);
    try {
      await onLaunchAntigravity();
      window.setTimeout(() => {
        onRefreshAntigravity().catch(() => {});
      }, 2000);
    } finally {
      window.setTimeout(() => setLaunching(false), 1600);
    }
  };

  const handlePickTemplate = async (templateId: string) => {
    if (!onAddBotTemplate) {
      setPickedBotId(templateId);
      setStep(2);
      return;
    }
    setAddingBotId(templateId);
    try {
      await onAddBotTemplate(templateId);
      setPickedBotId(templateId);
      setStep(2);
    } finally {
      setAddingBotId(null);
    }
  };

  const handleRunStarter = async (prompt: string) => {
    await onCompleteOnboarding();
    onClose();
    onTryPrompt?.(prompt);
  };

  const checklist = [
    { label: 'Connect Antigravity', done: agReady },
    { label: 'Pick a bot', done: Boolean(pickedBotId) },
    { label: isMac ? 'Permissions ready' : 'App ready on Windows', done: !isMac || Boolean(permissions?.accessibility && permissions?.screenRecording) || Boolean(install?.appInstalled) },
  ];

  return (
    <dialog
      ref={ref}
      aria-label="Nimbus Setup"
      onCancel={(e) => {
        e.preventDefault();
        void skipAndClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) void skipAndClose();
      }}
      className="nimbus-dialog max-w-[560px]"
    >
      <div className="flex flex-col">
        {/* Step indicator + Skip/Close */}
        <div className="flex items-center justify-between px-6 pt-5 pb-2">
          <span className="text-xs font-medium text-fg-muted">Step {step + 1} of {TOTAL_STEPS}</span>
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Onboarding steps">
            {[0, 1, 2].map((idx) => (
              <button
                key={idx}
                type="button"
                role="tab"
                aria-selected={step === idx}
                aria-label={`Step ${idx + 1}`}
                onClick={() => setStep(idx)}
                className={`h-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                  step === idx ? 'w-6 bg-accent' : step > idx ? 'w-2 bg-fg-muted' : 'w-2 bg-hover'
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => void skipAndClose()}
            aria-label="Skip setup"
            className="flex h-7 w-7 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer"
          >
            <X className="h-4 w-4 stroke-[1.75]" />
          </button>
        </div>

        {/* Step 0: Connect Antigravity */}
        {step === 0 && (
          <div className="px-6 pt-2 pb-6 space-y-5 animate-nimbus-msg-in">
            <div className="flex flex-col items-center text-center space-y-2">
              <CloudMascotAvatar mood={agReady ? 'success' : 'idle'} size={84} interactive />
              <h2 className="text-xl font-semibold tracking-tight text-fg">Connect Antigravity</h2>
              <p className="text-sm text-fg-muted max-w-sm">
                Nimbus uses your signed-in Antigravity account and connected tools automatically.
              </p>
            </div>

            <div className="rounded-2xl border border-hairline bg-raised p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${agReady ? 'bg-success ring-4 ring-success-tint' : 'bg-warning animate-pulse'}`} />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-fg truncate">
                      {agReady ? 'Antigravity is connected' : 'Waiting for Antigravity'}
                    </div>
                    <div className="text-xs text-fg-muted truncate">
                      {agReady ? 'Your account session is ready.' : 'Open Antigravity to sign in — Nimbus detects it automatically.'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onRefreshAntigravity()}
                  title="Refresh connection"
                  aria-label="Refresh connection"
                  className="rounded-full p-1.5 text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4 stroke-[1.75]" />
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {!agReady && (
                  <button
                    type="button"
                    disabled={launching}
                    onClick={() => void handleLaunch()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-hover transition cursor-pointer"
                  >
                    <ExternalLink className="h-4 w-4 stroke-[1.75]" />
                    {launching ? 'Opening…' : 'Open Antigravity'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={connecting}
                  onClick={() => void handleConnect()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent hover:opacity-90 transition cursor-pointer"
                >
                  <Sparkles className="h-4 w-4 stroke-[1.75]" />
                  {connecting ? 'Connecting…' : agReady ? 'Re-sync Connection' : 'Connect Nimbus'}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => void skipAndClose()}
                className="rounded-full px-3 py-1.5 text-xs font-medium text-fg-muted hover:text-fg transition cursor-pointer"
              >
                Skip for now
              </button>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-on-accent hover:opacity-90 transition cursor-pointer"
              >
                <span>Next: Pick a bot</span>
                <ArrowRight className="h-4 w-4 stroke-[1.75]" />
              </button>
            </div>
          </div>
        )}

        {/* Step 1: Pick a bot */}
        {step === 1 && (
          <div className="px-6 pt-2 pb-6 space-y-4 animate-nimbus-msg-in">
            <div className="text-center space-y-1">
              <h2 className="text-xl font-semibold tracking-tight text-fg">Pick a bot</h2>
              <p className="text-sm text-fg-muted">
                Start with Nimbus as-is, or add a specialist bot with its own tools and memory.
              </p>
            </div>

            <div className="grid max-h-[42vh] grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2">
              {BOT_TEMPLATES.slice(0, 6).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  disabled={addingBotId !== null}
                  onClick={() => void handlePickTemplate(t.id)}
                  className="flex items-start gap-2.5 rounded-2xl border border-hairline bg-raised p-3 text-left transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 cursor-pointer"
                >
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: tint(t.accent, 0.16) }}
                  >
                    <CloudMascotAvatar size={34} accent={t.accent} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-fg truncate">
                      {addingBotId === t.id ? `Adding ${t.name}…` : t.name}
                    </div>
                    <div className="text-xs text-fg-muted line-clamp-2">{t.tagline}</div>
                  </div>
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setStep(0)}
                className="inline-flex items-center gap-1 rounded-full px-3.5 py-2 text-xs font-medium text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4 stroke-[1.75]" /> Back
              </button>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-on-accent hover:opacity-90 transition cursor-pointer"
              >
                <span>Keep default Nimbus</span>
                <ArrowRight className="h-4 w-4 stroke-[1.75]" />
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Try a starter prompt + Setup checklist */}
        {step === 2 && (
          <div className="px-6 pt-2 pb-6 space-y-4 animate-nimbus-msg-in">
            <div className="text-center space-y-1">
              <h2 className="text-xl font-semibold tracking-tight text-fg">Try your first request</h2>
              <p className="text-sm text-fg-muted">
                Click any prompt below to run it right away, or jump straight into chat.
              </p>
            </div>

            <div className="space-y-2">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => void handleRunStarter(item.prompt)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-hairline bg-raised px-4 py-3 text-left transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-fg">{item.title}</div>
                    <div className="text-xs text-fg-muted truncate">{item.desc}</div>
                  </div>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-tint text-accent-text">
                    <Play className="h-4 w-4 stroke-[1.75]" />
                  </span>
                </button>
              ))}
            </div>

            {/* Live Setup Checklist */}
            <div className="rounded-2xl border border-hairline bg-raised px-4 py-3 space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Setup Checklist</div>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {checklist.map((c) => (
                  <div key={c.label} className="inline-flex items-center gap-1.5 text-xs">
                    <span className={`flex h-4 w-4 items-center justify-center rounded-full ${c.done ? 'bg-success-tint text-success-text' : 'border border-hairline bg-surface'}`}>
                      {c.done && <Check className="h-3 w-3 stroke-[2.5]" />}
                    </span>
                    <span className={c.done ? 'text-fg-muted' : 'text-fg'}>{c.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1 rounded-full px-3.5 py-2 text-xs font-medium text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4 stroke-[1.75]" /> Back
              </button>
              <button
                type="button"
                onClick={() => void skipAndClose()}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-on-accent hover:opacity-90 transition cursor-pointer"
              >
                <span>Open Studio</span>
                <ArrowRight className="h-4 w-4 stroke-[1.75]" />
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
};
