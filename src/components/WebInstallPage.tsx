import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  AppWindow,
  Keyboard,
  Laptop,
  ShieldCheck,
  Sparkles,
  Zap,
  ChevronDown,
  ChevronUp,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { MascotMood } from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { ThinkingDots } from './OrchestrationCard';

const REPO_URL = 'https://github.com/SmtTheSE/Nimbus';
const RELEASES_URL = 'https://github.com/SmtTheSE/Nimbus/releases/latest';

type OsTarget = 'mac' | 'win';

interface DemoScenario {
  id: string;
  chip: string;
  userPrompt: string;
  thinkingSteps: string[];
  checklist: string[];
  reply: string;
  badge: string;
}

const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: 'sheet',
    chip: 'Turn a spreadsheet into a crisp PDF',
    userPrompt: 'Turn my client pricing sheet into a clean one-page landscape PDF without cutting anything off.',
    thinkingSteps: [
      'Reading your spreadsheet',
      'Formatting columns to fit one landscape page',
      'Exporting high-resolution PDF',
    ],
    checklist: [
      'Read all 5 columns and verify formatting',
      'Fit cleanly onto one landscape page',
      'Save sharp text PDF beside your original file',
    ],
    reply:
      'Done! Every row and column fits cleanly on one landscape page with real searchable text — nothing truncated. Saved right next to your original file.',
    badge: 'Handled 3 actions · 2.4s',
  },
  {
    id: 'gdocs',
    chip: 'Summarize today’s Google Docs & Gmail',
    userPrompt: 'Check my unread Gmail and Google Docs notes from today and give me a quick summary.',
    thinkingSteps: [
      'Checking your connected Antigravity Gmail',
      'Reading today’s Google Docs notes',
      'Putting your summary together',
    ],
    checklist: [
      'Scan priority emails from today',
      'Pull action items from Google Docs',
      'Draft a short 3-bullet recap',
    ],
    reply:
      'You have 2 important updates: Design review moved to 3:00 PM, and Alex left 3 comments on your Q4 launch doc. Want me to draft a reply?',
    badge: 'Used Antigravity Google Workspace · 3.1s',
  },
  {
    id: 'desktop',
    chip: 'Organize my open apps & screen',
    userPrompt: 'Put Chrome on the left half of my screen and Notes on the right.',
    thinkingSteps: ['Checking open windows', 'Arranging Chrome & Notes side by side'],
    checklist: ['Snap Chrome to left half', 'Snap Notes to right half'],
    reply: 'All set — Chrome is snapped to the left and Notes is neatly on the right.',
    badge: 'Handled 2 actions · 0.6s',
  },
];

const SHORTCUT_OPTIONS = [
  { id: 'cmd-i', mac: ['⌘', 'I'], win: ['Ctrl', 'I'], label: 'Recommended' },
  { id: 'cmd-shift-space', mac: ['⌘', '⇧', 'Space'], win: ['Ctrl', 'Shift', 'Space'], label: 'Spotlight' },
  { id: 'alt-space', mac: ['⌥', 'Space'], win: ['Alt', 'Space'], label: 'Compact' },
];

const PillSwitch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string }> = ({
  checked,
  onChange,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
      checked ? 'bg-zinc-950' : 'bg-zinc-200 hover:bg-zinc-300'
    }`}
  >
    <span
      className={`inline-block h-5 w-5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.2)] transition-transform duration-200 ${
        checked ? 'translate-x-[22px]' : 'translate-x-[2px]'
      }`}
    />
  </button>
);

const Keycaps: React.FC<{ keys: string[]; dark?: boolean }> = ({ keys, dark }) => (
  <span className="inline-flex items-center gap-1">
    {keys.map((k) => (
      <kbd
        key={k}
        className={`inline-flex min-w-[24px] items-center justify-center rounded-lg px-1.5 py-0.5 font-sans text-[11.5px] font-semibold tracking-tight ${
          dark
            ? 'bg-white/15 text-white border border-white/20'
            : 'bg-white text-zinc-800 border border-zinc-200/90 shadow-[0_1px_0_rgba(9,9,11,0.08)]'
        }`}
      >
        {k}
      </kbd>
    ))}
  </span>
);

function detectInitialOs(): OsTarget {
  if (typeof navigator === 'undefined') return 'mac';
  const ua = `${navigator.userAgent} ${navigator.platform || ''}`.toLowerCase();
  return ua.includes('win') ? 'win' : 'mac';
}

export const WebInstallPage: React.FC = () => {
  const [os, setOs] = useState<OsTarget>(detectInitialOs);
  const [heroMood, setHeroMood] = useState<MascotMood>('idle');
  const [petNote, setPetNote] = useState<string | null>(null);

  // Interactive Setup Panel state (mirrors the real desktop Setup Wizard!)
  const [setupStep, setSetupStep] = useState(0);
  const [expressBusy, setExpressBusy] = useState(false);
  const [expressLabel, setExpressLabel] = useState('');
  const [agConnected, setAgConnected] = useState(false);
  const [appAdded, setAppAdded] = useState(false);
  const [launchLogin, setLaunchLogin] = useState(true);
  const [bgWork, setBgWork] = useState(true);
  const [askRisky, setAskRisky] = useState(true);
  const [shortcutId, setShortcutId] = useState('cmd-i');
  const [permApps, setPermApps] = useState(false);
  const [permScreen, setPermScreen] = useState(false);

  // Interactive Thinking & Chat preview state
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [demoPhase, setDemoPhase] = useState<'idle' | 'thinking' | 'done'>('done');
  const [demoStepIdx, setDemoStepIdx] = useState(0);

  // Quiet collapsible developer source-install helper
  const [devOpen, setDevOpen] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const isMac = os === 'mac';
  const activeShortcut = SHORTCUT_OPTIONS.find((s) => s.id === shortcutId) || SHORTCUT_OPTIONS[0];
  const activeScenario = DEMO_SCENARIOS[scenarioIdx];

  const sourceInstallCmd =
    'git clone https://github.com/SmtTheSE/Nimbus.git && cd Nimbus && npm install && npm run install:app && npm start';

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(sourceInstallCmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // Run realistic Express Setup animation inside the interactive Setup Panel
  const runInteractiveExpress = () => {
    if (expressBusy) return;
    setExpressBusy(true);
    setExpressLabel(isMac ? 'Adding Nimbus to Applications…' : 'Adding Nimbus to Start Menu…');
    window.setTimeout(() => {
      setAppAdded(true);
      setExpressLabel('Connecting your Antigravity account…');
    }, 850);
    window.setTimeout(() => {
      setAgConnected(true);
      setExpressLabel('Enabling quick summon shortcut…');
    }, 1700);
    window.setTimeout(() => {
      setExpressBusy(false);
      setExpressLabel('');
      setSetupStep(isMac ? 3 : 4);
    }, 2400);
  };

  // Run realistic GrokBot-style thinking sequence in the live preview
  const playScenario = (idx: number) => {
    setScenarioIdx(idx);
    setDemoPhase('thinking');
    setDemoStepIdx(0);
  };

  useEffect(() => {
    if (demoPhase !== 'thinking') return;
    const total = activeScenario.thinkingSteps.length;
    if (demoStepIdx < total - 1) {
      const t = window.setTimeout(() => setDemoStepIdx((i) => i + 1), 950);
      return () => window.clearTimeout(t);
    }
    const doneT = window.setTimeout(() => setDemoPhase('done'), 1050);
    return () => window.clearTimeout(doneT);
  }, [demoPhase, demoStepIdx, activeScenario]);

  const setupMascotMood: MascotMood = expressBusy
    ? 'orchestrating'
    : setupStep === 4 || (setupStep === 1 && agConnected)
      ? 'success'
      : setupStep === 3 && isMac && (!permApps || !permScreen)
        ? 'approval'
        : 'idle';

  const petMessages = [
    'Ready whenever you are!',
    'I live right on your desktop!',
    'Press ⌘I anytime to say hi.',
    'Connected with your Antigravity plan.',
  ];

  const handlePetHero = () => {
    const next = petMessages[Math.floor(Math.random() * petMessages.length)];
    setPetNote(next);
    window.setTimeout(() => setPetNote((cur) => (cur === next ? null : cur)), 2400);
  };

  return (
    <div className="min-h-screen bg-white text-zinc-950 selection:bg-zinc-900 selection:text-white">
      {/* STICKY MINIMAL APPLE/GROKBOT NAV */}
      <header className="sticky top-0 z-30 border-b border-zinc-100/90 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-5 sm:px-8">
          <a href="#top" className="inline-flex items-center gap-2.5 group">
            <CloudMascotAvatar mood="idle" size={32} />
            <span className="text-[15px] font-semibold tracking-tight text-zinc-950">Nimbus</span>
            <span className="hidden sm:inline-flex items-center rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10.5px] font-medium text-zinc-500">
              for Antigravity
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium text-zinc-500">
            <a href="#setup-panel" className="hover:text-zinc-950 transition">
              Setup Panel
            </a>
            <a href="#live-preview" className="hover:text-zinc-950 transition">
              Live Interaction
            </a>
            <a href="#install-guide" className="hover:text-zinc-950 transition">
              How It Works
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 px-3.5 py-1.5 text-xs font-medium text-zinc-700 transition"
            >
              <span>GitHub</span>
              <ExternalLink className="w-3 h-3 text-zinc-400" />
            </a>
            <a
              href="#install-guide"
              className="inline-flex items-center gap-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 px-4 py-1.5 text-xs font-semibold text-white transition active:scale-95"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Get Nimbus</span>
            </a>
          </div>
        </div>
      </header>

      <main id="top">
        {/* HERO SECTION */}
        <section className="mx-auto max-w-4xl px-5 sm:px-8 pt-14 pb-16 sm:pt-20 sm:pb-20 text-center">
          {/* Interactive Plush Cloud Mascot Hero */}
          <div className="relative inline-flex flex-col items-center">
            {petNote && (
              <div className="animate-nimbus-hud-in absolute -top-9 whitespace-nowrap rounded-full border border-zinc-200 bg-white px-3.5 py-1 text-xs font-medium text-zinc-700 shadow-[0_8px_24px_rgba(9,9,11,0.08)]">
                {petNote}
              </div>
            )}
            <CloudMascotAvatar mood={heroMood} size={118} interactive onPet={handlePetHero} />

            {/* Subtle mood tester dots so visitors can play with the mascot expressions */}
            <div className="mt-2 inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-zinc-50/80 p-1">
              {(
                [
                  { mood: 'idle', label: 'Say hi' },
                  { mood: 'thinking', label: 'Thinking' },
                  { mood: 'orchestrating', label: 'Working' },
                  { mood: 'success', label: 'Happy' },
                ] as { mood: MascotMood; label: string }[]
              ).map((m) => (
                <button
                  key={m.mood}
                  type="button"
                  onClick={() => setHeroMood(m.mood)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                    heroMood === m.mood
                      ? 'bg-white text-zinc-950 shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <h1 className="mt-7 text-[36px] sm:text-[52px] font-semibold tracking-[-0.03em] text-zinc-950 leading-[1.08]">
            Your personal desktop assistant,
            <br />
            <span className="text-zinc-400">powered by Antigravity.</span>
          </h1>

          <p className="mx-auto mt-4 max-w-xl text-[15.5px] sm:text-[17px] text-zinc-500 leading-relaxed">
            No terminal commands. No API keys. Nimbus connects right to your Antigravity account and helps across your
            apps, files, and Google Workspace with a friendly floating cloud companion.
          </p>

          {/* OS Segmented Toggle */}
          <div className="mt-7 inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 p-1">
            <button
              type="button"
              onClick={() => setOs('mac')}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
                isMac ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-500 hover:text-zinc-900'
              }`}
            >
              macOS (Apple Silicon &amp; Intel)
            </button>
            <button
              type="button"
              onClick={() => setOs('win')}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
                !isMac ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-500 hover:text-zinc-900'
              }`}
            >
              Windows 10 / 11
            </button>
          </div>

          {/* Primary Download & Interactive Setup CTAs */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <a
              href={RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-full bg-zinc-950 hover:bg-zinc-800 px-6 py-3 text-[14px] font-semibold text-white shadow-[0_12px_32px_rgba(9,9,11,0.18)] transition active:scale-[0.98]"
            >
              <Download className="w-4 h-4" />
              <span>{isMac ? 'Download Nimbus for Mac' : 'Download Nimbus for Windows'}</span>
            </a>
            <a
              href="#setup-panel"
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 px-5 py-3 text-[14px] font-semibold text-zinc-800 transition active:scale-[0.98]"
            >
              <span>Try the Setup Panel</span>
              <ArrowRight className="w-4 h-4 text-zinc-400" />
            </a>
          </div>

          <div className="mt-4 text-[12px] text-zinc-400">
            Free &amp; open-source (MIT) · Works with your existing Antigravity plan · macOS 13+ &amp; Windows 10/11
          </div>
        </section>

        {/* INTERACTIVE SETUP PANEL (Exact Consumer-Grade Onboarding Experience) */}
        <section id="setup-panel" className="border-y border-zinc-100 bg-[#fafafa] py-16 sm:py-20">
          <div className="mx-auto max-w-5xl px-5 sm:px-8">
            <div className="text-center max-w-xl mx-auto space-y-2 mb-10">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 text-[11.5px] font-medium text-zinc-600">
                <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                <span>Zero-CLI Setup Panel</span>
              </div>
              <h2 className="text-[26px] sm:text-[32px] font-semibold tracking-tight text-zinc-950">
                Set up in under a minute — no terminal needed
              </h2>
              <p className="text-[14px] text-zinc-500">
                Click through the interactive Nimbus setup panel below. Everything runs with one click when you open the app.
              </p>
            </div>

            {/* Interactive Consumer Setup Card */}
            <div className="mx-auto max-w-[540px] rounded-[28px] border border-zinc-200/90 bg-white shadow-[0_28px_80px_rgba(9,9,11,0.10),0_4px_16px_rgba(9,9,11,0.04)] overflow-hidden">
              {/* Top Step Dots + Reset */}
              <div className="flex items-center justify-between px-6 pt-5 pb-1">
                <span className="text-[11px] font-medium text-zinc-400">Interactive Preview</span>
                <div className="flex items-center gap-1.5">
                  {[0, 1, 2, 3, 4].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSetupStep(idx)}
                      aria-label={`Step ${idx + 1}`}
                      className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                        setupStep === idx
                          ? 'w-6 bg-zinc-950'
                          : setupStep > idx
                            ? 'w-2 bg-zinc-400'
                            : 'w-2 bg-zinc-200'
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSetupStep(0);
                    setAgConnected(false);
                    setAppAdded(false);
                    setPermApps(false);
                    setPermScreen(false);
                  }}
                  title="Reset preview"
                  className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Step 0: Meet Nimbus + Express Setup */}
              {setupStep === 0 && (
                <div className="px-7 pt-3 pb-7 space-y-5 animate-nimbus-msg-in">
                  <div className="flex flex-col items-center text-center space-y-2">
                    <CloudMascotAvatar mood={setupMascotMood} size={96} interactive />
                    <h3 className="text-[21px] font-semibold tracking-tight text-zinc-950">Meet Nimbus</h3>
                    <p className="text-[13px] text-zinc-500 max-w-sm">
                      Your personal assistant on {isMac ? 'Mac' : 'Windows'}, powered by your Antigravity account.
                    </p>
                  </div>

                  <div className="space-y-2">
                    {[
                      {
                        icon: Sparkles,
                        tint: 'bg-sky-50 text-sky-600',
                        title: 'Uses your Antigravity plan',
                        desc: 'Links automatically with Google Docs, Sheets, Gmail & Drive.',
                      },
                      {
                        icon: Laptop,
                        tint: 'bg-emerald-50 text-emerald-600',
                        title: `Works right on your ${isMac ? 'Mac' : 'PC'}`,
                        desc: 'Reads files, organizes apps, and handles tasks without leaving your workflow.',
                      },
                      {
                        icon: Keyboard,
                        tint: 'bg-violet-50 text-violet-600',
                        title: 'Always one shortcut away',
                        desc: `Press ${isMac ? '⌘I' : 'Ctrl+I'} over any app to summon your floating cloud.`,
                      },
                    ].map((row) => {
                      const Icon = row.icon;
                      return (
                        <div
                          key={row.title}
                          className="flex items-start gap-3 rounded-2xl border border-zinc-100 bg-zinc-50/70 px-4 py-3"
                        >
                          <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${row.tint}`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-[13px] font-semibold text-zinc-900">{row.title}</div>
                            <div className="text-[12px] text-zinc-500">{row.desc}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={expressBusy}
                      onClick={runInteractiveExpress}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-zinc-950 hover:bg-zinc-800 py-3 px-5 text-[13.5px] font-semibold text-white shadow-[0_8px_24px_rgba(9,9,11,0.16)] transition active:scale-[0.985] cursor-pointer"
                    >
                      {expressBusy ? (
                        <>
                          <span>{expressLabel}</span>
                          <ThinkingDots className="[&>span]:bg-white/80" />
                        </>
                      ) : (
                        <>
                          <Zap className="w-4 h-4" />
                          <span>Set Up Automatically</span>
                        </>
                      )}
                    </button>
                    <div className="text-center">
                      <button
                        type="button"
                        onClick={() => setSetupStep(1)}
                        className="text-[12px] font-medium text-zinc-500 hover:text-zinc-900 py-1 transition cursor-pointer"
                      >
                        Customize step by step
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Step 1: Connect Antigravity */}
              {setupStep === 1 && (
                <div className="px-7 pt-3 pb-6 space-y-5 animate-nimbus-msg-in">
                  <div className="flex flex-col items-center text-center space-y-1.5">
                    <CloudMascotAvatar mood={setupMascotMood} size={74} interactive />
                    <h3 className="text-[19px] font-semibold text-zinc-950">Connect Antigravity</h3>
                    <p className="text-[13px] text-zinc-500 max-w-sm">
                      Nimbus detects your signed-in Antigravity session and syncs your connected apps in one click.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-zinc-200/90 bg-zinc-50/70 p-4 space-y-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-[0_0_0_4px_rgba(16,185,129,0.15)]" />
                        <div>
                          <div className="text-[13.5px] font-semibold text-zinc-950">Antigravity is active</div>
                          <div className="text-[11.5px] text-zinc-500">Google AI Pro session detected automatically</div>
                        </div>
                      </div>
                      {agConnected && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                          <Check className="w-3 h-3 stroke-[2.5]" /> Linked
                        </span>
                      )}
                    </div>

                    <div className="pt-2 border-t border-zinc-200/70 space-y-2">
                      <div className="text-[11px] font-medium text-zinc-400">Available apps from your Antigravity</div>
                      <div className="flex flex-wrap gap-1.5">
                        {['Google Docs', 'Google Sheets', 'Gmail', 'Google Calendar', 'Google Drive'].map((app) => (
                          <span
                            key={app}
                            className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-zinc-700"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {app}
                          </span>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setAgConnected(true)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-95 cursor-pointer ${
                        agConnected
                          ? 'border border-zinc-200 bg-white text-zinc-700'
                          : 'bg-zinc-950 hover:bg-zinc-800 text-white'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {agConnected ? 'Connected ✓' : 'Connect Nimbus'}
                    </button>
                  </div>

                  <PanelFooter onBack={() => setSetupStep(0)} onNext={() => setSetupStep(2)} nextLabel="Continue" />
                </div>
              )}

              {/* Step 2: Add to Computer + Switches + Keycaps */}
              {setupStep === 2 && (
                <div className="px-7 pt-3 pb-6 space-y-4 animate-nimbus-msg-in">
                  <div className="text-center space-y-1">
                    <h3 className="text-[19px] font-semibold text-zinc-950">
                      Add Nimbus to your {isMac ? 'Mac' : 'PC'}
                    </h3>
                    <p className="text-[13px] text-zinc-500">
                      One-click native install, quiet background preferences, and your summon shortcut.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-zinc-200/90 bg-zinc-50/70 p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white border border-zinc-200/80 shadow-xs">
                        <CloudMascotAvatar mood={appAdded ? 'success' : 'idle'} size={34} />
                      </div>
                      <div>
                        <div className="text-[13.5px] font-semibold text-zinc-950">
                          {isMac ? 'Nimbus in Applications' : 'Nimbus on Start Menu & Desktop'}
                        </div>
                        <div className="text-[11.5px] text-zinc-500">
                          {isMac ? 'Launch from Spotlight, Launchpad, or Dock.' : 'Open from Start Menu or Desktop.'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAppAdded(true)}
                      className={`rounded-full px-4 py-2 text-xs font-semibold transition active:scale-95 cursor-pointer ${
                        appAdded
                          ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                          : 'bg-zinc-950 hover:bg-zinc-800 text-white'
                      }`}
                    >
                      {appAdded ? 'Installed ✓' : 'Install'}
                    </button>
                  </div>

                  <div className="rounded-2xl border border-zinc-200/90 bg-white divide-y divide-zinc-100">
                    <div className="flex items-center justify-between gap-3 px-4 py-3">
                      <div>
                        <div className="text-[13px] font-medium text-zinc-900">Start when I sign in</div>
                        <div className="text-[11.5px] text-zinc-400">Keep your floating cloud ready automatically.</div>
                      </div>
                      <PillSwitch checked={launchLogin} onChange={setLaunchLogin} label="Start when I sign in" />
                    </div>
                    <div className="flex items-center justify-between gap-3 px-4 py-3">
                      <div>
                        <div className="text-[13px] font-medium text-zinc-900">Keep working when closed</div>
                        <div className="text-[11.5px] text-zinc-400">Finish routines and replies even when the window is closed.</div>
                      </div>
                      <PillSwitch checked={bgWork} onChange={setBgWork} label="Keep working when closed" />
                    </div>
                    <div className="flex items-center justify-between gap-3 px-4 py-3">
                      <div>
                        <div className="text-[13px] font-medium text-zinc-900">Ask before big actions</div>
                        <div className="text-[11.5px] text-zinc-400">Confirm before sending emails or modifying key files.</div>
                      </div>
                      <PillSwitch checked={askRisky} onChange={setAskRisky} label="Ask before big actions" />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {SHORTCUT_OPTIONS.map((sc) => {
                      const selected = shortcutId === sc.id;
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setShortcutId(sc.id)}
                          className={`rounded-2xl border p-2.5 flex flex-col items-center gap-1.5 transition cursor-pointer ${
                            selected
                              ? 'border-zinc-950 bg-zinc-950 text-white'
                              : 'border-zinc-200 bg-zinc-50/70 hover:bg-zinc-100 text-zinc-800'
                          }`}
                        >
                          <Keycaps keys={isMac ? sc.mac : sc.win} dark={selected} />
                          <span className={`text-[10.5px] ${selected ? 'text-zinc-300' : 'text-zinc-400'}`}>
                            {sc.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <PanelFooter onBack={() => setSetupStep(1)} onNext={() => setSetupStep(3)} nextLabel="Continue" />
                </div>
              )}

              {/* Step 3: Permissions */}
              {setupStep === 3 && (
                <div className="px-7 pt-3 pb-6 space-y-4 animate-nimbus-msg-in">
                  <div className="flex flex-col items-center text-center space-y-1.5">
                    <CloudMascotAvatar mood={setupMascotMood} size={74} interactive />
                    <h3 className="text-[19px] font-semibold text-zinc-950">
                      {isMac ? 'Allow Nimbus to help' : 'Ready on Windows'}
                    </h3>
                    <p className="text-[13px] text-zinc-500 max-w-sm">
                      {isMac
                        ? 'Nimbus auto-detects macOS permissions the instant you flip them in System Settings.'
                        : 'No extra system toggles required on Windows.'}
                    </p>
                  </div>

                  {isMac ? (
                    <div className="space-y-2.5">
                      {[
                        {
                          icon: AppWindow,
                          title: 'Control Apps & Windows',
                          desc: 'Switch apps, organize windows, and help inside apps.',
                          granted: permApps,
                          onAllow: () => setPermApps(true),
                        },
                        {
                          icon: Eye,
                          title: 'See Your Screen',
                          desc: 'Look at what’s open when you ask Nimbus about your screen.',
                          granted: permScreen,
                          onAllow: () => setPermScreen(true),
                        },
                      ].map((p) => {
                        const Icon = p.icon;
                        return (
                          <div
                            key={p.title}
                            className={`rounded-2xl border p-4 flex items-center justify-between gap-3 transition ${
                              p.granted ? 'border-emerald-200 bg-emerald-50/40' : 'border-zinc-200 bg-white'
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <div
                                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                                  p.granted ? 'bg-emerald-100 text-emerald-700' : 'bg-zinc-100 text-zinc-600'
                                }`}
                              >
                                <Icon className="w-4 h-4" />
                              </div>
                              <div>
                                <div className="text-[13px] font-semibold text-zinc-950">{p.title}</div>
                                <div className="text-[11.5px] text-zinc-500">{p.desc}</div>
                              </div>
                            </div>
                            {p.granted ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 text-white px-2.5 py-1 text-[11px] font-semibold">
                                <Check className="w-3 h-3 stroke-[2.75]" /> Allowed
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={p.onAllow}
                                className="inline-flex items-center gap-1 rounded-full bg-zinc-950 hover:bg-zinc-800 px-3.5 py-1.5 text-[11.5px] font-semibold text-white transition cursor-pointer"
                              >
                                Allow <ArrowRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 flex items-center gap-3">
                      <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                      <div>
                        <div className="text-[13px] font-semibold text-emerald-950">All permissions ready</div>
                        <div className="text-[12px] text-emerald-800/80">Nimbus can help across your Windows apps right away.</div>
                      </div>
                    </div>
                  )}

                  <PanelFooter onBack={() => setSetupStep(2)} onNext={() => setSetupStep(4)} nextLabel="Finish Setup" />
                </div>
              )}

              {/* Step 4: Ready! */}
              {setupStep === 4 && (
                <div className="px-7 pt-3 pb-7 space-y-5 animate-nimbus-msg-in">
                  <div className="flex flex-col items-center text-center space-y-2">
                    <CloudMascotAvatar mood="success" size={96} interactive />
                    <h3 className="text-[21px] font-semibold text-zinc-950">You&apos;re all set!</h3>
                    <p className="text-[13px] text-zinc-500 max-w-sm">
                      Download Nimbus and open the app to run this exact setup automatically on your {isMac ? 'Mac' : 'PC'}.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-zinc-100 bg-zinc-50/70 px-4 py-3 flex items-center justify-between">
                    <span className="text-[12px] text-zinc-600">Summon your floating cloud anytime</span>
                    <Keycaps keys={isMac ? activeShortcut.mac : activeShortcut.win} />
                  </div>

                  <a
                    href={RELEASES_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-zinc-950 hover:bg-zinc-800 py-3 px-5 text-[13.5px] font-semibold text-white shadow-[0_8px_24px_rgba(9,9,11,0.16)] transition active:scale-[0.985]"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isMac ? 'Download Nimbus for Mac' : 'Download Nimbus for Windows'}</span>
                  </a>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* LIVE GROKBOT-INSPIRED INTERACTION & THINKING PREVIEW */}
        <section id="live-preview" className="mx-auto max-w-4xl px-5 sm:px-8 py-16 sm:py-20">
          <div className="text-center max-w-xl mx-auto space-y-2 mb-9">
            <h2 className="text-[26px] sm:text-[32px] font-semibold tracking-tight text-zinc-950">
              Talk naturally. Watch Nimbus handle it.
            </h2>
            <p className="text-[14px] text-zinc-500">
              Pick a task below to preview Nimbus&apos;s live thinking shimmer, checklist progress, and human replies.
            </p>
          </div>

          {/* Scenario Chips */}
          <div className="flex flex-wrap items-center justify-center gap-2 mb-6">
            {DEMO_SCENARIOS.map((sc, i) => {
              const active = i === scenarioIdx;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => playScenario(i)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition active:scale-95 cursor-pointer ${
                    active
                      ? 'border-zinc-950 bg-zinc-950 text-white'
                      : 'border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700'
                  }`}
                >
                  <Play className="w-3 h-3" />
                  <span>{sc.chip}</span>
                </button>
              );
            })}
          </div>

          {/* Simulated Nimbus Studio Window */}
          <div className="rounded-[28px] border border-zinc-200/90 bg-white shadow-[0_24px_70px_rgba(9,9,11,0.08)] overflow-hidden">
            {/* Fake macOS Window Top Bar */}
            <div className="h-12 border-b border-zinc-100 px-4 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-200" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-200" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-200" />
              </div>
              <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white px-3 py-1 shadow-2xs">
                <span className="w-4 h-4 rounded-full bg-[#0284c7] text-white text-[9px] font-bold inline-flex items-center justify-center">
                  N
                </span>
                <span className="text-[12.5px] font-medium text-zinc-800">nimbus</span>
                {demoPhase === 'thinking' && <span className="text-[11px] text-zinc-400">· working</span>}
              </div>
              <span className="text-[11px] font-medium text-zinc-400">Studio</span>
            </div>

            {/* Chat Stream */}
            <div className="p-6 sm:p-8 space-y-4 min-h-[290px]">
              {/* User Bubble */}
              <div className="flex justify-end animate-nimbus-msg-in">
                <div className="max-w-[82%] sm:max-w-[70%] rounded-[22px] rounded-br-[8px] bg-[#0284c7] px-4 py-2.5 text-[14px] leading-relaxed text-white shadow-2xs">
                  {activeScenario.userPrompt}
                </div>
              </div>

              {/* Assistant Thinking / Reply Bubble */}
              <div className="flex flex-col items-start gap-2 animate-nimbus-msg-in">
                <div className="max-w-[88%] sm:max-w-[78%] rounded-[22px] rounded-bl-[8px] bg-[#f3f3f5] px-4 py-3 text-[14px] text-zinc-900 space-y-2.5">
                  {demoPhase === 'thinking' ? (
                    <>
                      <div className="inline-flex items-center gap-2">
                        <CloudMascotAvatar mood="thinking" size={28} className="-my-1 -ml-0.5 shrink-0" />
                        <span className="nimbus-shimmer-text text-[13.5px] font-medium">
                          {activeScenario.thinkingSteps[demoStepIdx]}
                        </span>
                        <ThinkingDots />
                      </div>
                      <div className="rounded-2xl border border-zinc-200/80 bg-white px-3.5 py-2.5 space-y-1.5">
                        {activeScenario.checklist.map((item, idx) => {
                          const done = idx < demoStepIdx;
                          const current = idx === demoStepIdx;
                          return (
                            <div key={item} className="flex items-center gap-2 text-[12.5px]">
                              <span
                                className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                                  done
                                    ? 'border-emerald-500 bg-emerald-500 text-white'
                                    : current
                                      ? 'border-zinc-900 bg-zinc-900/10'
                                      : 'border-zinc-300'
                                }`}
                              >
                                {done ? (
                                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                                ) : current ? (
                                  <span className="h-1.5 w-1.5 rounded-full bg-zinc-900 animate-pulse" />
                                ) : null}
                              </span>
                              <span className={done ? 'text-zinc-400' : current ? 'font-medium text-zinc-900' : 'text-zinc-500'}>
                                {item}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="leading-relaxed">{activeScenario.reply}</p>
                      <div className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 bg-white px-2.5 py-1 text-[11.5px] font-medium text-zinc-500">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        <span>{activeScenario.badge}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SIMPLE 3-STEP INSTALL GUIDE FOR NON-TECHNICAL USERS */}
        <section id="install-guide" className="border-t border-zinc-100 bg-[#fafafa] py-16 sm:py-20">
          <div className="mx-auto max-w-4xl px-5 sm:px-8 space-y-10">
            <div className="text-center max-w-lg mx-auto space-y-2">
              <h2 className="text-[26px] sm:text-[32px] font-semibold tracking-tight text-zinc-950">
                3 steps to get started
              </h2>
              <p className="text-[14px] text-zinc-500">
                Designed for everyone — no terminal, no configuration files, no API keys.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[
                {
                  num: '1',
                  title: 'Download & open Nimbus',
                  desc: isMac
                    ? 'Grab the Mac release and double-click Nimbus. No terminal or Homebrew required.'
                    : 'Grab the Windows release and open Nimbus. Start Menu shortcut is created for you.',
                },
                {
                  num: '2',
                  title: 'Click “Set Up Automatically”',
                  desc: 'Nimbus automatically finds your signed-in Antigravity account and syncs your Google apps.',
                },
                {
                  num: '3',
                  title: `Press ${isMac ? '⌘I' : 'Ctrl+I'} anywhere`,
                  desc: 'Summon your floating cloud companion over any app whenever you need a hand.',
                },
              ].map((s) => (
                <div
                  key={s.num}
                  className="rounded-3xl border border-zinc-200/80 bg-white p-5 space-y-2.5 shadow-[0_2px_12px_rgba(9,9,11,0.03)]"
                >
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-zinc-950 text-xs font-semibold text-white">
                    {s.num}
                  </span>
                  <div className="text-[15px] font-semibold text-zinc-950">{s.title}</div>
                  <p className="text-[13px] text-zinc-500 leading-relaxed">{s.desc}</p>
                </div>
              ))}
            </div>

            {/* Quiet Collapsible Source Install for Developers / Early Testers */}
            <div className="mx-auto max-w-2xl rounded-2xl border border-zinc-200/80 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => setDevOpen((v) => !v)}
                className="w-full flex items-center justify-between px-4 py-3 text-xs font-medium text-zinc-500 hover:text-zinc-900 transition cursor-pointer"
              >
                <span>Building from GitHub source? (Optional for developers)</span>
                {devOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              {devOpen && (
                <div className="border-t border-zinc-100 px-4 py-3 flex items-center justify-between gap-3 bg-zinc-50/70">
                  <code className="font-mono text-[11.5px] text-zinc-700 overflow-x-auto whitespace-nowrap">
                    {sourceInstallCmd}
                  </code>
                  <button
                    type="button"
                    onClick={copyCommand}
                    className="shrink-0 inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-1 text-[11px] font-semibold text-zinc-700 transition cursor-pointer"
                  >
                    {copiedCmd ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* CLEAN FOOTER */}
      <footer className="border-t border-zinc-100 bg-white py-8">
        <div className="mx-auto max-w-5xl px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-400">
          <div className="flex items-center gap-2">
            <CloudMascotAvatar mood="idle" size={24} />
            <span className="font-medium text-zinc-600">Nimbus</span>
            <span>· Open-source MIT license</span>
          </div>
          <div className="flex items-center gap-4">
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="hover:text-zinc-900 transition">
              GitHub Repository
            </a>
            <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="hover:text-zinc-900 transition">
              Latest Release
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};

const PanelFooter: React.FC<{ onBack: () => void; onNext: () => void; nextLabel: string }> = ({
  onBack,
  onNext,
  nextLabel,
}) => (
  <div className="flex items-center justify-between pt-2">
    <button
      type="button"
      onClick={onBack}
      className="inline-flex items-center gap-1 rounded-full px-3.5 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 transition cursor-pointer"
    >
      <ArrowLeft className="w-3.5 h-3.5" />
      <span>Back</span>
    </button>
    <button
      type="button"
      onClick={onNext}
      className="inline-flex items-center gap-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 px-5 py-2 text-xs font-semibold text-white transition active:scale-95 cursor-pointer"
    >
      <span>{nextLabel}</span>
      <ArrowRight className="w-3.5 h-3.5" />
    </button>
  </div>
);
