import React, { useEffect, useRef, useState } from 'react';
import { X, Check, Download, Keyboard, ShieldCheck, Plug, ArrowRight, RefreshCw } from 'lucide-react';
import type {
  AntigravityStatus,
  HotkeyStatus,
  InstallStatus,
  NimbusSettings,
  PermissionsStatus,
} from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';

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
  onRunLiveTest: () => Promise<string>;
  onCompleteOnboarding: () => Promise<void>;
}

const MASCOT_HOTKEYS = [
  { accel: 'CommandOrControl+I', mac: '⌘I', win: 'Ctrl+I', note: 'Recommended' },
  { accel: 'CommandOrControl+Shift+Space', mac: '⌘⇧Space', win: 'Ctrl+Shift+Space', note: 'Spotlight style' },
  { accel: 'Alt+Space', mac: '⌥Space', win: 'Alt+Space', note: 'Compact' },
];

const STUDIO_HOTKEYS = [
  { accel: 'CommandOrControl+Shift+I', mac: '⌘⇧I', win: 'Ctrl+Shift+I', note: 'Recommended' },
  { accel: 'CommandOrControl+Alt+I', mac: '⌘⌥I', win: 'Ctrl+Alt+I', note: 'Alternate' },
  { accel: 'CommandOrControl+Shift+N', mac: '⌘⇧N', win: 'Ctrl+Shift+N', note: 'Window toggle' },
];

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
  onRunLiveTest,
  onCompleteOnboarding,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const [installing, setInstalling] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const isMac = platform === 'darwin';

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === ref.current) onClose();
  };

  const steps = [
    { label: 'Install App', icon: Download },
    { label: isMac ? 'Hotkeys (⌘I)' : 'Hotkeys (Ctrl+I)', icon: Keyboard },
    { label: 'Permissions', icon: ShieldCheck },
    { label: 'Antigravity Pro', icon: Plug },
  ];

  const mascotAccel = settings.globalShortcut || 'CommandOrControl+I';
  const studioAccel = settings.studioShortcut || 'CommandOrControl+Shift+I';

  return (
    <dialog ref={ref} onCancel={onClose} onClick={handleBackdropClick} className="nimbus-dialog max-w-[600px]">
      <div className="p-6 space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <CloudMascotAvatar mood={installing || testing ? 'orchestrating' : 'idle'} size={58} />
            <div>
              <h2 className="text-base font-semibold tracking-tight text-zinc-950">
                Install &amp; Configure Nimbus
              </h2>
              <p className="text-xs text-zinc-500">
                {isMac ? 'macOS' : 'Windows'} native app, instant {isMac ? '⌘I' : 'Ctrl+I'} mascot summon &amp; OS MCP setup.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-100 text-zinc-400 hover:text-zinc-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Pill Bar */}
        <div className="grid grid-cols-4 gap-1.5 rounded-2xl bg-zinc-100 p-1">
          {steps.map((s, idx) => {
            const Icon = s.icon;
            const active = step === idx;
            return (
              <button
                key={s.label}
                type="button"
                onClick={() => setStep(idx)}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11px] font-medium transition ${
                  active
                    ? 'bg-white text-zinc-950 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </div>

        {/* STEP 0: Native App Install */}
        {step === 0 && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-zinc-950">
                    {isMac ? 'Install Nimbus.app to ~/Applications' : 'Install Nimbus to Start Menu & Desktop'}
                  </div>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {isMac
                      ? 'Creates a Spotlight & Launchpad app bundle plus the `nimbus` terminal command (no sudo needed).'
                      : 'Creates Start Menu & Desktop shortcuts plus the `nimbus` CLI command.'}
                  </p>
                </div>
                {install?.appInstalled && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 shrink-0">
                    <Check className="w-3 h-3" /> Installed
                  </span>
                )}
              </div>

              {install && (
                <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 font-mono text-[11px] text-zinc-600 space-y-1">
                  <div className="truncate">App: {install.appPath}</div>
                  <div className="truncate">CLI: {install.cliPath}</div>
                </div>
              )}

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
                className="inline-flex items-center gap-2 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition"
              >
                <Download className="w-3.5 h-3.5" />
                {installing
                  ? 'Installing…'
                  : install?.appInstalled
                    ? 'Reinstall / Update Native App'
                    : isMac
                      ? 'Install Nimbus.app Now'
                      : 'Install Windows App Shortcuts'}
              </button>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-zinc-950">Launch Nimbus at Login</div>
                <div className="text-[11.5px] text-zinc-500">
                  Keep your Floating Cloud Mascot &amp; {isMac ? '⌘I' : 'Ctrl+I'} hotkey ready whenever you sign in.
                </div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(settings.launchAtLogin)}
                onChange={(e) => onToggleLoginItem(e.target.checked)}
                className="accent-zinc-950 w-4 h-4 cursor-pointer"
              />
            </div>
          </div>
        )}

        {/* STEP 1: Global Hotkeys (⌘I & ⌘⇧I) */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-zinc-950">Summon Floating Cloud Mascot &amp; Command HUD</div>
                  <div className="text-[11px] text-zinc-500">Works globally over any macOS or Windows app.</div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                    hotkeyStatus?.globalShortcut?.registered
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}
                >
                  {hotkeyStatus?.globalShortcut?.registered ? 'Active' : 'Conflict / Inactive'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {MASCOT_HOTKEYS.map((h) => {
                  const selected = mascotAccel === h.accel;
                  return (
                    <button
                      key={h.accel}
                      type="button"
                      onClick={() => onUpdateHotkeys({ globalShortcut: h.accel })}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        selected
                          ? 'border-zinc-950 bg-zinc-950 text-white'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-zinc-400'
                      }`}
                    >
                      <div className="font-mono text-sm font-semibold">{isMac ? h.mac : h.win}</div>
                      <div className={`text-[10px] mt-0.5 ${selected ? 'text-zinc-300' : 'text-zinc-500'}`}>
                        {h.note}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-zinc-950">Toggle Full Studio IDE Interface</div>
                  <div className="text-[11px] text-zinc-500">Show or hide the workspace-free Projects &amp; Threads window.</div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                    hotkeyStatus?.studioShortcut?.registered
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}
                >
                  {hotkeyStatus?.studioShortcut?.registered ? 'Active' : 'Inactive'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {STUDIO_HOTKEYS.map((h) => {
                  const selected = studioAccel === h.accel;
                  return (
                    <button
                      key={h.accel}
                      type="button"
                      onClick={() => onUpdateHotkeys({ studioShortcut: h.accel })}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        selected
                          ? 'border-zinc-950 bg-zinc-950 text-white'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-zinc-400'
                      }`}
                    >
                      <div className="font-mono text-sm font-semibold">{isMac ? h.mac : h.win}</div>
                      <div className={`text-[10px] mt-0.5 ${selected ? 'text-zinc-300' : 'text-zinc-500'}`}>
                        {h.note}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: OS Permissions & Live Test */}
        {step === 2 && (
          <div className="space-y-3">
            {isMac ? (
              <>
                <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-zinc-950">macOS Accessibility</div>
                    <div className="text-[11px] text-zinc-500">Required for window snapping, app control &amp; UI typing.</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[11px] font-semibold ${
                        permissions?.accessibility ? 'text-emerald-600' : 'text-amber-600'
                      }`}
                    >
                      {permissions?.accessibility ? 'Granted' : 'Needs Access'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenPrivacy('accessibility')}
                      className="rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-3 py-1 text-[11px] font-medium text-zinc-800"
                    >
                      Open Settings
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-zinc-950">macOS Screen Recording</div>
                    <div className="text-[11px] text-zinc-500">Required for live desktop screenshot capture.</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[11px] font-semibold ${
                        permissions?.screenRecording ? 'text-emerald-600' : 'text-amber-600'
                      }`}
                    >
                      {permissions?.screenRecording ? 'Granted' : 'Needs Access'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenPrivacy('screen')}
                      className="rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-3 py-1 text-[11px] font-medium text-zinc-800"
                    >
                      Open Settings
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900">
                Windows native Win32 &amp; PowerShell OS control is ready without extra privacy toggles.
              </div>
            )}

            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-950">Verify Whole-OS MCP Live</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onRefreshPermissions}
                    className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11px] text-zinc-700 hover:bg-zinc-100"
                  >
                    <RefreshCw className="w-3 h-3" /> Re-check
                  </button>
                  <button
                    type="button"
                    disabled={testing}
                    onClick={async () => {
                      setTesting(true);
                      try {
                        setTestResult(await onRunLiveTest());
                      } finally {
                        setTesting(false);
                      }
                    }}
                    className="rounded-full bg-zinc-950 hover:bg-zinc-800 px-3 py-1 text-[11px] font-semibold text-white"
                  >
                    {testing ? 'Testing…' : 'Run Live OS Test'}
                  </button>
                </div>
              </div>
              {testResult && (
                <pre className="max-h-28 overflow-auto rounded-xl border border-zinc-200 bg-white p-2.5 font-mono text-[10.5px] text-zinc-800">
                  {testResult}
                </pre>
              )}
            </div>
          </div>
        )}

        {/* STEP 3: Antigravity Pro */}
        {step === 3 && (
          <div className="space-y-3.5">
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-zinc-950">Connect Antigravity Pro Account</div>
                {antigravity?.mcpRegistered && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <Check className="w-3 h-3" /> Connected
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Registers Nimbus&apos;s 24 cross-platform OS control tools directly into your Antigravity Pro MCP config (
                <code className="font-mono text-[11px]">{antigravity?.mcpConfigPath || '~/.gemini/antigravity/mcp_config.json'}</code>
                ) with zero Gemini API key required.
              </p>
              <button
                type="button"
                onClick={onRegisterAntigravity}
                className="inline-flex items-center gap-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 px-4 py-2 text-xs font-semibold text-white"
              >
                <Plug className="w-3.5 h-3.5" />
                {antigravity?.mcpRegistered ? 'Re-sync OS MCP to Antigravity Pro' : 'Connect OS MCP to Antigravity Pro'}
              </button>
            </div>
            <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 text-xs text-zinc-600 leading-relaxed">
              Press <kbd className="rounded border border-zinc-300 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-900">{isMac ? '⌘I' : 'Ctrl+I'}</kbd> anywhere to summon your Floating Cloud Mascot, or{' '}
              <kbd className="rounded border border-zinc-300 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-900">{isMac ? '⌘⇧I' : 'Ctrl+Shift+I'}</kbd> to toggle Studio IDE.
            </div>
          </div>
        )}

        {/* Footer Nav */}
        <div className="flex items-center justify-between border-t border-zinc-200 pt-4">
          <button
            type="button"
            onClick={() => (step > 0 ? setStep(step - 1) : onClose())}
            className="rounded-full px-4 py-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-950"
          >
            {step > 0 ? 'Back' : 'Skip for now'}
          </button>

          {step < steps.length - 1 ? (
            <button
              type="button"
              onClick={() => setStep(step + 1)}
              className="inline-flex items-center gap-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 px-5 py-2 text-xs font-semibold text-white"
            >
              Continue <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={async () => {
                await onCompleteOnboarding();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 px-5 py-2 text-xs font-semibold text-white"
            >
              <Check className="w-3.5 h-3.5" /> Start Nimbus
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
};
