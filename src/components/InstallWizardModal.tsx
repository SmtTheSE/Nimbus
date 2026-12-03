import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Check,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Laptop,
  ShieldCheck,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  Zap,
  AppWindow,
  Eye,
  Keyboard,
} from 'lucide-react';
import type {
  AntigravityBotStatus,
  AntigravityStatus,
  ApprovalGateStatus,
  BackgroundRunnerStatus,
  HotkeyStatus,
  InstallStatus,
  MascotMood,
  NimbusSettings,
  PermissionsStatus,
} from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { ThinkingDots } from './OrchestrationCard';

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
}

const MASCOT_SHORTCUTS = [
  { accel: 'CommandOrControl+I', mac: ['⌘', 'I'], win: ['Ctrl', 'I'], tag: 'Recommended' },
  { accel: 'CommandOrControl+Shift+Space', mac: ['⌘', '⇧', 'Space'], win: ['Ctrl', 'Shift', 'Space'], tag: 'Spotlight' },
  { accel: 'Alt+Space', mac: ['⌥', 'Space'], win: ['Alt', 'Space'], tag: 'Compact' },
];

const TOTAL_STEPS = 5; // 0: Welcome, 1: Antigravity, 2: Install & Prefs, 3: Permissions, 4: Ready

/** Tactile Apple-style pill switch (never raw HTML checkboxes). */
const PillSwitch: React.FC<{
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}> = ({ checked, disabled, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint disabled:opacity-45 cursor-pointer ${
      checked ? 'bg-accent' : 'bg-subtle border border-hairline hover:bg-hover'
    }`}
  >
    <span
      className={`inline-block h-5 w-5 rounded-full shadow-xs transition-transform duration-200 ${
        checked ? 'translate-x-[22px] bg-on-accent' : 'translate-x-[1px] bg-fg-muted'
      }`}
    />
  </button>
);

/** Sculpted physical keycap pill. */
const Keycaps: React.FC<{ keys: string[]; dark?: boolean }> = ({ keys, dark }) => (
  <span className="inline-flex items-center gap-1">
    {keys.map((k) => (
      <kbd
        key={k}
        className={`inline-flex min-w-[24px] items-center justify-center rounded-lg px-1.5 py-0.5 font-sans text-[11.5px] font-semibold tracking-tight transition ${
          dark
            ? 'bg-on-accent/15 text-on-accent border border-on-accent/25'
            : 'bg-surface text-fg border border-hairline shadow-2xs'
        }`}
      >
        {k}
      </kbd>
    ))}
  </span>
);

/** Converts raw OS test output into a warm, human-readable confirmation. */
function summarizeLiveTest(raw: string, isMac: boolean): { ok: boolean; headline: string; detail: string } {
  const text = (raw || '').trim();
  if (!text || /unavailable|error|failed/i.test(text)) {
    return {
      ok: false,
      headline: 'Almost there',
      detail: 'Allow the permissions above, then try the check again.',
    };
  }
  try {
    const parsed = JSON.parse(text);
    const host = parsed.hostname || parsed.computerName || (isMac ? 'your Mac' : 'your PC');
    const osLabel =
      parsed.platform === 'darwin'
        ? `macOS${parsed.release ? ` ${String(parsed.release).split('.')[0]}` : ''}`
        : parsed.platform === 'win32'
          ? 'Windows'
          : parsed.platform || (isMac ? 'macOS' : 'Windows');
    const cpu = parsed.arch ? ` · ${parsed.arch}` : '';
    return {
      ok: true,
      headline: 'Everything is working smoothly',
      detail: `Connected to ${host} (${osLabel}${cpu})`,
    };
  } catch {
    return {
      ok: true,
      headline: 'Everything is working smoothly',
      detail: `Nimbus is connected and ready on ${isMac ? 'your Mac' : 'your PC'}.`,
    };
  }
}

export const InstallWizardModal: React.FC<Props> = ({
  open,
  onClose,
  platform,
  settings,
  install,
  permissions,
  hotkeyStatus,
  antigravity,
  onInstallApp,
  onUpdateHotkeys,
  onToggleLoginItem,
  onRefreshPermissions,
  onOpenPrivacy,
  onRegisterAntigravity,
  onRefreshAntigravity,
  onLaunchAntigravity,
  onRunLiveTest,
  onCompleteOnboarding,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const [expressRunning, setExpressRunning] = useState(false);
  const [expressPhase, setExpressPhase] = useState('');
  const [installing, setInstalling] = useState(false);
  const [connectingAg, setConnectingAg] = useState(false);
  const [launchingAg, setLaunchingAg] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testSummary, setTestSummary] = useState<{ ok: boolean; headline: string; detail: string } | null>(null);
  const [botStatus, setBotStatus] = useState<AntigravityBotStatus | null>(null);
  const [bgRunner, setBgRunner] = useState<BackgroundRunnerStatus | null>(null);
  const [approvalGate, setApprovalGate] = useState<ApprovalGateStatus | null>(null);
  const [togglingBg, setTogglingBg] = useState(false);
  const [togglingGate, setTogglingGate] = useState(false);

  const isMac = platform === 'darwin';
  const mascotAccel = settings.globalShortcut || 'CommandOrControl+I';

  // Open/close native <dialog> smoothly and load live auxiliary statuses
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      setStep(0);
      setTestSummary(null);
      el.showModal();
      window.nimbus?.getAntigravityBotStatus?.().then(setBotStatus).catch(() => {});
      window.nimbus?.getBackgroundRunner?.().then(setBgRunner).catch(() => {});
      window.nimbus?.getApprovalGate?.().then(setApprovalGate).catch(() => {});
    }
    if (!open && el.open) el.close();
  }, [open]);

  // Auto-poll Antigravity status on Step 1 while waiting for the user to open Antigravity
  useEffect(() => {
    if (!open || step !== 1) return;
    if (antigravity?.conversationServiceReady) return;
    const id = window.setInterval(() => {
      onRefreshAntigravity().catch(() => {});
      window.nimbus?.getAntigravityBotStatus?.().then(setBotStatus).catch(() => {});
    }, 2500);
    return () => window.clearInterval(id);
  }, [open, step, antigravity?.conversationServiceReady, onRefreshAntigravity]);

  // Auto-poll macOS permissions every 2s on Step 3 so toggles flip green the moment user returns
  useEffect(() => {
    if (!open || step !== 3 || !isMac) return;
    if (permissions?.accessibility && permissions?.screenRecording) return;
    const id = window.setInterval(() => {
      onRefreshPermissions().catch(() => {});
    }, 2000);
    return () => window.clearInterval(id);
  }, [open, step, isMac, permissions?.accessibility, permissions?.screenRecording, onRefreshPermissions]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === ref.current && !expressRunning) onClose();
  };

  // One-Click Express Setup for non-technical users: does everything automatically in seconds!
  const handleExpressSetup = async () => {
    setExpressRunning(true);
    try {
      setExpressPhase(isMac ? 'Adding Nimbus to your Mac…' : 'Adding Nimbus to your PC…');
      if (!install?.appInstalled) {
        await onInstallApp();
      }

      setExpressPhase('Connecting to your Antigravity account…');
      await onRegisterAntigravity();
      await window.nimbus?.importMcpConfig?.('antigravity').catch(() => {});

      setExpressPhase('Setting up instant startup…');
      if (!settings.launchAtLogin) {
        await onToggleLoginItem(true);
      }

      await onRefreshPermissions();
      await onRefreshAntigravity();
      const freshPerms = (await window.nimbus?.getPermissionsStatus?.().catch(() => null)) || permissions;

      const needsMacPerms = isMac && (!freshPerms?.accessibility || !freshPerms?.screenRecording);
      setStep(needsMacPerms ? 3 : 4);
    } finally {
      setExpressRunning(false);
      setExpressPhase('');
    }
  };

  const handleConnectAntigravity = async () => {
    setConnectingAg(true);
    try {
      await onRegisterAntigravity();
      await window.nimbus?.importMcpConfig?.('antigravity').catch(() => {});
      const bs = await window.nimbus?.getAntigravityBotStatus?.().catch(() => null);
      if (bs) setBotStatus(bs);
    } finally {
      setConnectingAg(false);
    }
  };

  const handleLaunchAntigravity = async () => {
    setLaunchingAg(true);
    try {
      await onLaunchAntigravity();
      window.setTimeout(() => {
        onRefreshAntigravity().catch(() => {});
        window.nimbus?.getAntigravityBotStatus?.().then(setBotStatus).catch(() => {});
      }, 2200);
    } finally {
      window.setTimeout(() => setLaunchingAg(false), 1800);
    }
  };

  const handleToggleBackgroundRunner = async (enabled: boolean) => {
    if (!window.nimbus?.setBackgroundRunner) return;
    setTogglingBg(true);
    try {
      const res = await window.nimbus.setBackgroundRunner(enabled);
      setBgRunner(res);
    } finally {
      setTogglingBg(false);
    }
  };

  const handleToggleApprovalGate = async (enabled: boolean) => {
    if (!window.nimbus?.setApprovalGate) return;
    setTogglingGate(true);
    try {
      const res = await window.nimbus.setApprovalGate(enabled);
      setApprovalGate(res);
    } finally {
      setTogglingGate(false);
    }
  };

  const handleFinish = async () => {
    await onCompleteOnboarding();
    onClose();
  };

  // Friendly account label if Antigravity returned user details
  const accountLabel =
    (typeof botStatus?.account?.email === 'string' && botStatus.account.email) ||
    (typeof botStatus?.account?.name === 'string' && botStatus.account.name) ||
    null;

  // Connected consumer-friendly apps from Antigravity
  const connectedIntegrations = (antigravity?.integrations || [])
    .filter((i) => i.connected)
    .slice(0, 6);

  const mascotMood: MascotMood =
    expressRunning || installing || connectingAg || testing
      ? 'orchestrating'
      : step === 4 || (step === 1 && Boolean(antigravity?.mcpRegistered && antigravity?.conversationServiceReady))
        ? 'success'
        : step === 3 && isMac && (!permissions?.accessibility || !permissions?.screenRecording)
          ? 'approval'
          : 'idle';

  const activeShortcutDef =
    MASCOT_SHORTCUTS.find((s) => s.accel === mascotAccel) || MASCOT_SHORTCUTS[0];

  const allMacPermsGranted = !isMac || Boolean(permissions?.accessibility && permissions?.screenRecording);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        if (expressRunning) e.preventDefault();
        else onClose();
      }}
      onClick={handleBackdropClick}
      className="nimbus-dialog max-w-[540px]"
    >
      <div className="relative flex flex-col">
        {/* Top Minimal Step Dots & Close */}
        <div className="flex items-center justify-between px-6 pt-5 pb-1">
          <div className="w-7" />
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Setup steps">
            {Array.from({ length: TOTAL_STEPS }).map((_, idx) => {
              const active = step === idx;
              const passed = step > idx;
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={expressRunning}
                  onClick={() => setStep(idx)}
                  aria-label={`Step ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    active
                      ? 'w-6 bg-accent'
                      : passed
                        ? 'w-2 bg-fg-faint hover:bg-fg-muted'
                        : 'w-2 bg-hover hover:bg-fg-faint'
                  }`}
                />
              );
            })}
          </div>
          <button
            type="button"
            disabled={expressRunning}
            onClick={onClose}
            aria-label="Close setup"
            className="w-7 h-7 rounded-full flex items-center justify-center text-fg-faint hover:text-fg hover:bg-hover transition disabled:opacity-30"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* STEP 0: WELCOME + ONE-CLICK EXPRESS SETUP */}
        {step === 0 && (
          <div className="px-7 pt-3 pb-7 space-y-6 animate-nimbus-msg-in">
            <div className="flex flex-col items-center text-center space-y-2.5">
              <CloudMascotAvatar mood={mascotMood} size={102} interactive />
              <div className="space-y-1">
                <h2 className="text-[22px] font-semibold tracking-tight text-fg">Meet Nimbus</h2>
                <p className="text-[13.5px] text-fg-muted max-w-sm leading-relaxed">
                  Your personal desktop assistant for {isMac ? 'Mac' : 'Windows'}, powered by your Antigravity account.
                </p>
              </div>
            </div>

            {/* 3 Clean Consumer Highlights */}
            <div className="space-y-2.5">
              {[
                {
                  icon: Sparkles,
                  tint: 'bg-accent-tint text-accent-text',
                  title: 'Uses your Antigravity plan',
                  desc: 'Connects automatically with your Google apps — no API keys or extra accounts.',
                },
                {
                  icon: Laptop,
                  tint: 'bg-success-tint text-success-text',
                  title: `Works right on your ${isMac ? 'Mac' : 'PC'}`,
                  desc: 'Opens apps, reads documents, creates sheets, and handles everyday tasks for you.',
                },
                {
                  icon: Keyboard,
                  tint: 'bg-accent-tint text-accent-text',
                  title: 'Always one shortcut away',
                  desc: `Press ${isMac ? '⌘I' : 'Ctrl+I'} over any window to summon your floating cloud companion.`,
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex items-start gap-3.5 rounded-2xl border border-hairline bg-raised px-4 py-3"
                  >
                    <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${item.tint}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-fg">{item.title}</div>
                      <div className="text-[12px] text-fg-muted leading-snug mt-0.5">{item.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Express Setup Action */}
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={expressRunning}
                onClick={handleExpressSetup}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-accent hover:opacity-90 disabled:opacity-80 py-3 px-5 text-[13.5px] font-semibold text-on-accent shadow-md transition active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
              >
                {expressRunning ? (
                  <>
                    <span>{expressPhase || 'Setting up Nimbus…'}</span>
                    <ThinkingDots className="ml-0.5 [&>span]:bg-on-accent" />
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4" />
                    <span>Set Up Automatically</span>
                  </>
                )}
              </button>

              <div className="flex items-center justify-center gap-4">
                <button
                  type="button"
                  disabled={expressRunning}
                  onClick={() => setStep(1)}
                  className="text-[12px] font-medium text-fg-muted hover:text-fg transition py-1 cursor-pointer"
                >
                  Customize step by step
                </button>
                {settings.onboardingCompleted && (
                  <button
                    type="button"
                    disabled={expressRunning}
                    onClick={onClose}
                    className="text-[12px] text-fg-faint hover:text-fg transition py-1 cursor-pointer"
                  >
                    Close
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* STEP 1: CONNECT ANTIGRAVITY ACCOUNT & APPS */}
        {step === 1 && (
          <div className="px-7 pt-3 pb-6 space-y-5 animate-nimbus-msg-in">
            <div className="flex flex-col items-center text-center space-y-2">
              <CloudMascotAvatar mood={mascotMood} size={76} interactive />
              <div className="space-y-1">
                <h2 className="text-[19px] font-semibold tracking-tight text-fg">Connect Antigravity</h2>
                <p className="text-[13px] text-fg-muted max-w-sm leading-relaxed">
                  Nimbus uses your signed-in Antigravity account and connected apps automatically.
                </p>
              </div>
            </div>

            {/* Antigravity Live Status Card */}
            <div className="rounded-2xl border border-hairline bg-raised p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                      antigravity?.conversationServiceReady
                        ? 'bg-success ring-4 ring-success-tint'
                        : 'bg-warning animate-pulse'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-fg truncate">
                      {antigravity?.conversationServiceReady
                        ? 'Antigravity is active'
                        : 'Waiting for Antigravity'}
                    </div>
                    <div className="text-[11.5px] text-fg-muted truncate">
                      {accountLabel
                        ? `Signed in as ${accountLabel}`
                        : antigravity?.conversationServiceReady
                          ? 'Your account session is ready to link'
                          : 'Open Antigravity to sign in — Nimbus detects it automatically'}
                    </div>
                  </div>
                </div>

                {antigravity?.mcpRegistered && antigravity?.conversationServiceReady ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success-tint border border-success/40 px-2.5 py-1 text-[11px] font-semibold text-success-text shrink-0">
                    <Check className="w-3 h-3 stroke-[2.5]" /> Linked
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onRefreshAntigravity()}
                    title="Check again"
                    className="p-1.5 rounded-full text-fg-faint hover:text-fg hover:bg-surface transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Connected Apps Preview Chips */}
              {connectedIntegrations.length > 0 && (
                <div className="pt-2 border-t border-hairline space-y-2">
                  <div className="text-[11px] font-medium text-fg-muted">Available apps from your Antigravity</div>
                  <div className="flex flex-wrap gap-1.5">
                    {connectedIntegrations.map((app) => (
                      <span
                        key={app.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-2.5 py-1 text-[11.5px] font-medium text-fg"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-success" />
                        {app.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex items-center gap-2 pt-0.5">
                {!antigravity?.conversationServiceReady && (
                  <button
                    type="button"
                    disabled={launchingAg}
                    onClick={handleLaunchAntigravity}
                    className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface hover:bg-hover px-4 py-2 text-xs font-semibold text-fg shadow-2xs transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {launchingAg ? 'Opening…' : 'Open Antigravity'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={connectingAg}
                  onClick={handleConnectAntigravity}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer ${
                    antigravity?.mcpRegistered
                      ? 'border border-hairline bg-surface hover:bg-hover text-fg-muted hover:text-fg'
                      : 'bg-accent hover:opacity-90 text-on-accent'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {connectingAg
                    ? 'Connecting…'
                    : antigravity?.mcpRegistered
                      ? 'Refresh Connection'
                      : 'Connect Nimbus'}
                </button>
              </div>
            </div>

            <StepFooter
              onBack={() => setStep(0)}
              onNext={() => setStep(2)}
              nextLabel="Continue"
            />
          </div>
        )}

        {/* STEP 2: INSTALL TO COMPUTER + ALWAYS-READY PREFERENCES + SHORTCUT */}
        {step === 2 && (
          <div className="px-7 pt-3 pb-6 space-y-4 animate-nimbus-msg-in">
            <div className="text-center space-y-1">
              <h2 className="text-[19px] font-semibold tracking-tight text-fg">
                Add Nimbus to your {isMac ? 'Mac' : 'PC'}
              </h2>
              <p className="text-[13px] text-fg-muted">
                Install like a native app and pick your favorite summon shortcut.
              </p>
            </div>

            {/* Native App Install Card */}
            <div className="rounded-2xl border border-hairline bg-raised p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-surface border border-hairline shadow-xs">
                  <CloudMascotAvatar mood={installing ? 'orchestrating' : install?.appInstalled ? 'success' : 'idle'} size={36} />
                </div>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold text-fg">
                    {isMac ? 'Nimbus in Applications' : 'Nimbus on Start Menu & Desktop'}
                  </div>
                  <div className="text-[11.5px] text-fg-muted leading-snug">
                    {isMac
                      ? 'Open anytime from Spotlight, Launchpad, or your Dock.'
                      : 'Launch anytime from Start Menu or your Desktop.'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={installing}
                onClick={async () => {
                  setInstalling(true);
                  try {
                    await onInstallApp();
                  } finally {
                    setInstalling(false);
                  }
                }}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-95 cursor-pointer ${
                  install?.appInstalled
                    ? 'bg-success-tint border border-success/40 text-success-text hover:bg-success-tint'
                    : 'bg-accent hover:opacity-90 text-on-accent'
                }`}
              >
                {installing ? (
                  <span>Installing…</span>
                ) : install?.appInstalled ? (
                  <>
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Installed</span>
                  </>
                ) : (
                  <span>Install</span>
                )}
              </button>
            </div>

            {/* Clean Apple-Style Preference Toggles */}
            <div className="rounded-2xl border border-hairline bg-raised divide-y divide-hairline">
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <div className="text-[13px] font-medium text-fg">Start when I sign in</div>
                  <div className="text-[11.5px] text-fg-muted">Keep your floating cloud ready automatically.</div>
                </div>
                <PillSwitch
                  checked={Boolean(settings.launchAtLogin)}
                  onChange={(next) => onToggleLoginItem(next)}
                  label="Start when I sign in"
                />
              </div>

              {bgRunner?.supported && (
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <div className="text-[13px] font-medium text-fg">Keep working when closed</div>
                    <div className="text-[11.5px] text-fg-muted">Finish routines and background replies even if the window is closed.</div>
                  </div>
                  <PillSwitch
                    checked={Boolean(bgRunner.installed)}
                    disabled={togglingBg}
                    onChange={handleToggleBackgroundRunner}
                    label="Keep working when closed"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <div className="text-[13px] font-medium text-fg">Ask before big actions</div>
                  <div className="text-[11.5px] text-fg-muted">Confirm before sending emails or modifying important files.</div>
                </div>
                <PillSwitch
                  checked={Boolean(approvalGate?.installed)}
                  disabled={togglingGate}
                  onChange={handleToggleApprovalGate}
                  label="Ask before big actions"
                />
              </div>
            </div>

            {/* Tactile Shortcut Keycap Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[12px] font-medium text-fg-muted">Summon shortcut</span>
                <span
                  className={`text-[11px] font-medium ${
                    hotkeyStatus?.globalShortcut?.registered ? 'text-success-text' : 'text-warning-text'
                  }`}
                >
                  {hotkeyStatus?.globalShortcut?.registered ? 'Active' : 'Choose another'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {MASCOT_SHORTCUTS.map((sc) => {
                  const selected = mascotAccel === sc.accel;
                  return (
                    <button
                      key={sc.accel}
                      type="button"
                      onClick={() => onUpdateHotkeys({ globalShortcut: sc.accel })}
                      className={`rounded-2xl border p-2.5 flex flex-col items-center gap-1.5 transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer ${
                        selected
                          ? 'border-accent bg-accent text-on-accent shadow-sm'
                          : 'border-hairline bg-raised hover:bg-hover text-fg'
                      }`}
                    >
                      <Keycaps keys={isMac ? sc.mac : sc.win} dark={selected} />
                      <span className={`text-[10.5px] ${selected ? 'text-on-accent/80' : 'text-fg-muted'}`}>
                        {sc.tag}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <StepFooter
              onBack={() => setStep(1)}
              onNext={() => setStep(3)}
              nextLabel="Continue"
            />
          </div>
        )}

        {/* STEP 3: PERMISSIONS & FRIENDLY HEALTH CHECK */}
        {step === 3 && (
          <div className="px-7 pt-3 pb-6 space-y-5 animate-nimbus-msg-in">
            <div className="flex flex-col items-center text-center space-y-2">
              <CloudMascotAvatar mood={mascotMood} size={74} interactive />
              <div className="space-y-1">
                <h2 className="text-[19px] font-semibold tracking-tight text-fg">
                  {isMac ? 'Allow Nimbus to help' : 'Ready on Windows'}
                </h2>
                <p className="text-[13px] text-fg-muted max-w-sm leading-relaxed">
                  {isMac
                    ? 'Toggle these on in System Settings — Nimbus detects them automatically the moment you switch back.'
                    : 'Windows doesn’t require extra privacy toggles. Run a quick check if you like.'}
                </p>
              </div>
            </div>

            {isMac ? (
              <div className="space-y-2.5">
                {[
                  {
                    key: 'accessibility' as const,
                    icon: AppWindow,
                    title: 'Control Apps & Windows',
                    desc: 'Switch apps, organize windows, and help inside apps.',
                    granted: Boolean(permissions?.accessibility),
                  },
                  {
                    key: 'screen' as const,
                    icon: Eye,
                    title: 'See Your Screen',
                    desc: 'Look at what’s open when you ask Nimbus about your screen.',
                    granted: Boolean(permissions?.screenRecording),
                  },
                ].map((perm) => {
                  const Icon = perm.icon;
                  return (
                    <div
                      key={perm.key}
                      className={`rounded-2xl border p-4 flex items-center justify-between gap-3 transition ${
                        perm.granted
                          ? 'border-success/40 bg-success-tint'
                          : 'border-hairline bg-raised'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                            perm.granted ? 'bg-surface border border-success/30 text-success-text' : 'bg-subtle text-fg-muted'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-fg">{perm.title}</div>
                          <div className="text-[11.5px] text-fg-muted leading-snug mt-0.5">{perm.desc}</div>
                        </div>
                      </div>

                      {perm.granted ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-surface border border-success/40 text-success-text px-2.5 py-1 text-[11px] font-semibold shrink-0">
                          <Check className="w-3 h-3 stroke-[2.75]" /> Allowed
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenPrivacy(perm.key)}
                          className="shrink-0 inline-flex items-center gap-1 rounded-full bg-accent hover:opacity-90 px-3.5 py-1.5 text-[11.5px] font-semibold text-on-accent transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
                        >
                          Allow
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-success/40 bg-success-tint p-4 flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface border border-success/30 text-success-text">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[13px] font-semibold text-success-text">All permissions ready</div>
                  <div className="text-[12px] text-success-text">
                    Nimbus can help with your Windows apps and files right away.
                  </div>
                </div>
              </div>
            )}

            {/* Friendly One-Click Check (never dumps raw JSON) */}
            <div className="rounded-2xl border border-hairline bg-raised p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                {testSummary ? (
                  <div className="flex items-center gap-2">
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${testSummary.ok ? 'text-success-text' : 'text-warning-text'}`}
                    />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-fg truncate">{testSummary.headline}</div>
                      <div className="text-[11px] text-fg-muted truncate">{testSummary.detail}</div>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="text-[12.5px] font-medium text-fg">Quick check</div>
                    <div className="text-[11px] text-fg-muted">Make sure Nimbus can talk to your {isMac ? 'Mac' : 'PC'}.</div>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={testing}
                onClick={async () => {
                  setTesting(true);
                  try {
                    await onRefreshPermissions();
                    const res = await onRunLiveTest();
                    setTestSummary(summarizeLiveTest(res, isMac));
                  } finally {
                    setTesting(false);
                  }
                }}
                className="shrink-0 rounded-full border border-hairline bg-surface hover:bg-hover px-3.5 py-1.5 text-[11.5px] font-semibold text-fg shadow-2xs transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
              >
                {testing ? 'Checking…' : testSummary ? 'Check again' : 'Test now'}
              </button>
            </div>

            <StepFooter
              onBack={() => setStep(2)}
              onNext={() => setStep(4)}
              nextLabel={allMacPermsGranted ? 'Finish Setup' : 'Continue anyway'}
            />
          </div>
        )}

        {/* STEP 4: CELEBRATION & READY TO TALK */}
        {step === 4 && (
          <div className="px-7 pt-3 pb-7 space-y-6 animate-nimbus-msg-in">
            <div className="flex flex-col items-center text-center space-y-2.5">
              <CloudMascotAvatar mood="success" size={104} interactive />
              <div className="space-y-1">
                <h2 className="text-[22px] font-semibold tracking-tight text-fg">You&apos;re all set!</h2>
                <p className="text-[13.5px] text-fg-muted max-w-sm leading-relaxed">
                  Nimbus is ready on your {isMac ? 'Mac' : 'PC'}. Ask anything or drop in a file to get started.
                </p>
              </div>
            </div>

            {/* Clean Readiness Summary */}
            <div className="grid grid-cols-2 gap-2.5">
              {[
                {
                  label: 'Antigravity',
                  value: antigravity?.mcpRegistered ? 'Connected' : 'Ready to connect',
                  ok: Boolean(antigravity?.mcpRegistered),
                },
                {
                  label: isMac ? 'Applications' : 'Start Menu',
                  value: install?.appInstalled ? 'Installed' : 'Optional',
                  ok: Boolean(install?.appInstalled),
                },
                {
                  label: 'Permissions',
                  value: allMacPermsGranted ? 'Allowed' : 'Can allow later',
                  ok: allMacPermsGranted,
                },
                {
                  label: 'Quick Summon',
                  value: (isMac ? activeShortcutDef.mac : activeShortcutDef.win).join(' '),
                  ok: Boolean(hotkeyStatus?.globalShortcut?.registered ?? true),
                },
              ].map((card) => (
                <div
                  key={card.label}
                  className="rounded-2xl border border-hairline bg-raised px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] text-fg-muted">{card.label}</div>
                    <div className="text-[12.5px] font-semibold text-fg truncate">{card.value}</div>
                  </div>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                      card.ok ? 'bg-success-tint border border-success/40 text-success-text' : 'bg-subtle text-fg-muted'
                    }`}
                  >
                    <Check className="w-3 h-3 stroke-[2.75]" />
                  </span>
                </div>
              ))}
            </div>

            {/* Friendly Shortcut Tip */}
            <div className="rounded-2xl border border-hairline bg-raised px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-[12px] text-fg-muted">Summon your floating cloud anytime</span>
              <Keycaps keys={isMac ? activeShortcutDef.mac : activeShortcutDef.win} />
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={handleFinish}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-accent hover:opacity-90 py-3 px-5 text-[13.5px] font-semibold text-on-accent shadow-md transition active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
              >
                <span>Start Chatting with Nimbus</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
};

const StepFooter: React.FC<{
  onBack: () => void;
  onNext: () => void;
  nextLabel: string;
}> = ({ onBack, onNext, nextLabel }) => (
  <div className="flex items-center justify-between pt-2">
    <button
      type="button"
      onClick={onBack}
      className="inline-flex items-center gap-1 rounded-full px-3.5 py-2 text-xs font-medium text-fg-muted hover:text-fg hover:bg-hover transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
    >
      <ArrowLeft className="w-3.5 h-3.5" />
      <span>Back</span>
    </button>
    <button
      type="button"
      onClick={onNext}
      className="inline-flex items-center gap-1.5 rounded-full bg-accent hover:opacity-90 px-5 py-2 text-xs font-semibold text-on-accent transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
    >
      <span>{nextLabel}</span>
      <ArrowRight className="w-3.5 h-3.5" />
    </button>
  </div>
);
