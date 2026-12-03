import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  Shield,
  X,
} from 'lucide-react';
import type { MascotMood } from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { ThinkingDots } from './OrchestrationCard';

const REPO_URL = 'https://github.com/SmtTheSE/Nimbus';
const RELEASES_URL = 'https://github.com/SmtTheSE/Nimbus/releases/latest';

type OsTarget = 'mac' | 'win';
type StageTab = 'studio' | 'setup';

interface DemoThread {
  id: string;
  label: string;
  prompt: string;
  inputFile?: { name: string; size: string; kind: 'sheet' };
  outputFile?: { name: string; size: string; kind: 'pdf' };
  thinking: string[];
  checklist: string[];
  reply: string;
  meta: string;
  usageLine: string;
}

const DEMO_THREADS: DemoThread[] = [
  {
    id: 'pdf',
    label: 'Spreadsheet → PDF',
    prompt: 'Turn this pricing sheet into a crisp one-page PDF — no cut-off columns.',
    inputFile: { name: 'q4-client-pricing.xlsx', size: '14.2 kB', kind: 'sheet' },
    outputFile: { name: 'q4-client-pricing.pdf', size: '56 kB', kind: 'pdf' },
    thinking: ['Reading q4-client-pricing.xlsx', 'Fitting all 5 columns cleanly on landscape', 'Rendering sharp vector PDF'],
    checklist: ['Read spreadsheet rows & accents', 'Set landscape layout so nothing wraps', 'Export searchable PDF'],
    reply:
      'Here’s the PDF. Every row and column fits on one sharp landscape page with real selectable text — nothing cut off or scaled down.',
    meta: 'Handled 3 actions · 2.1s',
    usageLine: 'Antigravity · Reasoning (auto) · 1,420 plan tokens · $0 extra',
  },
  {
    id: 'workspace',
    label: 'Gmail & Docs recap',
    prompt: 'Check my unread Gmail and today’s Google Docs notes. Give me the short version.',
    thinking: ['Checking Antigravity Gmail', 'Reading Q4 Launch Notes in Google Docs', 'Putting your brief together'],
    checklist: ['Scan priority messages from today', 'Pull open comments from Google Docs', 'Write 2-line recap'],
    reply:
      'Two things need you: Design review moved to 3:00 PM today, and Maya left 3 comments on your Q4 launch doc. Want me to draft a quick reply?',
    meta: 'Antigravity Workspace · 2.8s',
    usageLine: 'Antigravity · Orchestrator (multi-app) · 3,180 plan tokens · $0 extra',
  },
  {
    id: 'windows',
    label: 'Arrange desktop',
    prompt: 'Snap Chrome to the left half of my screen and Notes to the right.',
    thinking: ['Checking open windows', 'Arranging Chrome and Notes side by side'],
    checklist: ['Place Chrome on left half', 'Place Notes on right half'],
    reply: 'Done — Chrome is snapped to the left and Notes sits cleanly on the right.',
    meta: 'Handled 2 actions · 0.5s',
    usageLine: 'Antigravity · Fast (instant) · 280 plan tokens · $0 extra',
  },
];

interface UsageProfile {
  id: string;
  task: string;
  example: string;
  tier: 'Fast' | 'Reasoning' | 'Orchestrator';
  tierNote: string;
  latency: string;
  tokens: string;
  cacheSaved: string;
  barPct: number;
  apps: string[];
}

const AI_USAGE_PROFILES: UsageProfile[] = [
  {
    id: 'quick',
    task: 'Everyday desktop control',
    example: '“Snap Chrome left, Notes right, and mute notifications for 1 hour.”',
    tier: 'Fast',
    tierNote: 'Instant lightweight routing — preserves your daily reasoning quota.',
    latency: '0.5s',
    tokens: '280',
    cacheSaved: '82% cached',
    barPct: 14,
    apps: ['macOS & Windows', 'Window Manager'],
  },
  {
    id: 'docs',
    task: 'Documents, spreadsheets & writing',
    example: '“Convert q4-pricing.xlsx into a clean one-page PDF and draft a client note.”',
    tier: 'Reasoning',
    tierNote: 'Balanced reasoning tier for formatting accuracy, edits, and clear writing.',
    latency: '2.1s',
    tokens: '1,420',
    cacheSaved: '74% cached',
    barPct: 38,
    apps: ['Local Files', 'Google Sheets', 'Gmail'],
  },
  {
    id: 'deep',
    task: 'Multi-app research & deep jobs',
    example: '“Compare our Google Docs launch plan with this week’s Gmail threads and flag blockers.”',
    tier: 'Orchestrator',
    tierNote: 'Full multi-step reasoning with live checklist progress and auto-escalation.',
    latency: '4.6s',
    tokens: '3,850',
    cacheSaved: '68% cached',
    barPct: 72,
    apps: ['Google Docs', 'Gmail', 'Google Drive', 'Calendar'],
  },
  {
    id: 'quiet',
    task: 'Silent scheduled routines',
    example: '“Check my inbox every morning at 8:30 AM — stay quiet unless something is urgent.”',
    tier: 'Fast',
    tierNote: 'Returns [silent] with minimal token footprint when there is no news.',
    latency: '0.9s',
    tokens: '190',
    cacheSaved: '88% cached',
    barPct: 10,
    apps: ['24/7 Routines', 'Gmail', 'Calendar'],
  },
];

function detectInitialOs(): OsTarget {
  if (typeof navigator === 'undefined') return 'mac';
  const ua = `${navigator.userAgent} ${navigator.platform || ''}`.toLowerCase();
  return ua.includes('win') ? 'win' : 'mac';
}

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
    className={`relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer ${
      checked ? 'bg-[#0e0e10]' : 'bg-[#e3e2dd] hover:bg-[#d5d4ce]'
    }`}
  >
    <span
      className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform duration-200 ${
        checked ? 'translate-x-[20px]' : 'translate-x-[2px]'
      }`}
    />
  </button>
);

export const WebInstallPage: React.FC = () => {
  const [os, setOs] = useState<OsTarget>(detectInitialOs);
  const [stageTab, setStageTab] = useState<StageTab>('studio');

  // Live Studio preview state
  const [threadIdx, setThreadIdx] = useState(0);
  const [customPrompt, setCustomPrompt] = useState('');
  const [userDraft, setUserDraft] = useState('');
  const [demoPhase, setDemoPhase] = useState<'thinking' | 'done'>('done');
  const [thinkStep, setThinkStep] = useState(0);
  const [mascotHudOpen, setMascotHudOpen] = useState(false);

  // Interactive Setup Panel state inside the desktop stage
  const [setupStep, setSetupStep] = useState<0 | 1 | 2 | 3>(0);
  const [expressBusy, setExpressBusy] = useState(false);
  const [expressText, setExpressText] = useState('');
  const [agLinked, setAgLinked] = useState(true);
  const [installedApp, setInstalledApp] = useState(false);
  const [loginStart, setLoginStart] = useState(true);
  const [bgRunner, setBgRunner] = useState(true);
  const [askBeforeSend, setAskBeforeSend] = useState(true);
  const [permControl, setPermControl] = useState(false);
  const [permScreen, setPermScreen] = useState(false);

  // Interactive AI Usage & Routing Explorer state
  const [usageIdx, setUsageIdx] = useState(1);

  // Interactive Bento Cards state
  const [keyPressed, setKeyPressed] = useState(false);
  const [approvalChoice, setApprovalChoice] = useState<null | 'allowed' | 'always' | 'denied'>(null);
  const [routines, setRoutines] = useState([
    { id: 'r1', time: '8:30 AM', title: 'Morning inbox & calendar brief', status: 'Done · 2 updates', enabled: true },
    { id: 'r2', time: '2:00 PM', title: 'Sync client sheet to PDF', status: 'Running now', enabled: true },
    { id: 'r3', time: '6:00 PM', title: 'Daily wrap-up notes', status: 'Scheduled', enabled: false },
  ]);

  // Quiet source-install drawer
  const [sourceOpen, setSourceOpen] = useState(false);
  const [copiedSource, setCopiedSource] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const isMac = os === 'mac';
  const activeThread = DEMO_THREADS[threadIdx];
  const activeUsage = AI_USAGE_PROFILES[usageIdx];

  const sourceCmd =
    'git clone https://github.com/SmtTheSE/Nimbus.git && cd Nimbus && npm install && npm run install:app && npm start';

  // Trigger live thinking animation when switching demo thread or submitting custom message
  const triggerDemo = (idx: number, custom = '') => {
    setThreadIdx(idx);
    setCustomPrompt(custom);
    setDemoPhase('thinking');
    setThinkStep(0);
  };

  useEffect(() => {
    if (demoPhase !== 'thinking') return;
    const total = activeThread.thinking.length;
    if (thinkStep < total - 1) {
      const t = window.setTimeout(() => setThinkStep((s) => s + 1), 900);
      return () => window.clearTimeout(t);
    }
    const done = window.setTimeout(() => setDemoPhase('done'), 950);
    return () => window.clearTimeout(done);
  }, [demoPhase, thinkStep, activeThread]);

  // Real Cmd+I / Ctrl+I keyboard shortcut right on the landing page!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setKeyPressed(true);
        setStageTab('studio');
        setMascotHudOpen((v) => !v);
        window.setTimeout(() => setKeyPressed(false), 260);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const runExpressSetup = () => {
    if (expressBusy) return;
    setExpressBusy(true);
    setExpressText(isMac ? 'Adding Nimbus to Applications…' : 'Adding Nimbus to Start Menu…');
    window.setTimeout(() => {
      setInstalledApp(true);
      setExpressText('Linking your Antigravity account…');
    }, 800);
    window.setTimeout(() => {
      setAgLinked(true);
      setExpressText('Setting up global shortcut…');
    }, 1550);
    window.setTimeout(() => {
      setExpressBusy(false);
      setExpressText('');
      setSetupStep(isMac ? 2 : 3);
    }, 2200);
  };

  const stageMascotMood: MascotMood =
    stageTab === 'setup'
      ? expressBusy
        ? 'orchestrating'
        : setupStep === 3
          ? 'success'
          : setupStep === 2 && isMac && (!permControl || !permScreen)
            ? 'approval'
            : 'idle'
      : demoPhase === 'thinking'
        ? thinkStep === 0
          ? 'thinking'
          : 'orchestrating'
        : userDraft.trim().length > 0
          ? 'listening'
          : 'idle';

  const copySourceCmd = async () => {
    try {
      await navigator.clipboard.writeText(sourceCmd);
      setCopiedSource(true);
      window.setTimeout(() => setCopiedSource(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-screen bg-[#fbfbf9] text-[#0e0e10] selection:bg-[#0e0e10] selection:text-white">
      {/* MINIMAL EDITORIAL TOP BAR */}
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-[#fbfbf9]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1080px] items-center justify-between px-5 sm:px-8">
          <a href="#top" className="inline-flex items-center gap-2">
            <CloudMascotAvatar mood="idle" size={28} />
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-[#0e0e10]">Nimbus</span>
          </a>

          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => {
                setStageTab('setup');
                stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
              className="hidden sm:inline text-[13px] font-medium text-zinc-500 hover:text-[#0e0e10] transition cursor-pointer"
            >
              Setup
            </button>
            <a
              href="#ai-usage"
              className="hidden sm:inline text-[13px] font-medium text-zinc-500 hover:text-[#0e0e10] transition"
            >
              AI Usage
            </a>
            <a
              href="#capabilities"
              className="hidden sm:inline text-[13px] font-medium text-zinc-500 hover:text-[#0e0e10] transition"
            >
              Capabilities
            </a>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="text-[13px] font-medium text-zinc-500 hover:text-[#0e0e10] transition"
            >
              GitHub
            </a>
            <a
              href="#download"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0e0e10] hover:bg-zinc-800 px-4 py-1.5 text-[12.5px] font-medium text-white transition active:scale-[0.97]"
            >
              Download
            </a>
          </div>
        </div>
      </header>

      <main id="top">
        {/* HERO — RESTRAINED EDITORIAL CONFIDENCE (CLAUDE / OPENAI / CURSOR CALIBER) */}
        <section className="mx-auto max-w-[1080px] px-5 sm:px-8 pt-14 sm:pt-20 pb-10 text-center">
          <h1 className="mx-auto max-w-3xl text-[42px] sm:text-[64px] font-semibold tracking-[-0.04em] leading-[1.03] text-[#0e0e10]">
            Your desktop,{' '}
            <span className="font-editorial font-normal italic tracking-[-0.01em] text-zinc-600">
              handled quietly.
            </span>
          </h1>

          <p className="mx-auto mt-5 max-w-[540px] text-[16px] sm:text-[17.5px] leading-[1.55] text-zinc-500">
            Nimbus runs on your Antigravity account and works across your apps, files, and Google Workspace — zero
            terminal commands, zero extra API keys.
          </p>

          {/* Primary Download CTA + Quiet Platform Switch */}
          <div className="mt-8 flex flex-col items-center gap-3">
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <a
                href={RELEASES_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-[#0e0e10] hover:bg-zinc-800 px-6 py-3 text-[14px] font-medium text-white shadow-[0_10px_30px_rgba(14,14,16,0.16)] transition active:scale-[0.98]"
              >
                <Download className="w-4 h-4" />
                <span>{isMac ? 'Download for macOS' : 'Download for Windows'}</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  setStageTab('setup');
                  stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.1] bg-white hover:bg-zinc-50 px-5 py-3 text-[14px] font-medium text-[#0e0e10] transition active:scale-[0.98] cursor-pointer"
              >
                <span>Preview Setup</span>
                <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
              </button>
            </div>

            <div className="flex items-center gap-3 text-[12px] text-zinc-400">
              <span>{isMac ? 'macOS 13+ · Apple Silicon & Intel' : 'Windows 10 & 11 (x64)'}</span>
              <span>·</span>
              <button
                type="button"
                onClick={() => setOs(isMac ? 'win' : 'mac')}
                className="text-zinc-500 hover:text-[#0e0e10] underline underline-offset-4 decoration-zinc-300 transition cursor-pointer"
              >
                {isMac ? 'Switch to Windows' : 'Switch to macOS'}
              </button>
            </div>
          </div>
        </section>

        {/* CENTERPIECE — REAL INTERACTIVE DESKTOP STAGE */}
        <section ref={stageRef} className="mx-auto max-w-[1080px] px-4 sm:px-8 pb-24">
          {/* Minimal Floating Stage Switcher */}
          <div className="flex items-center justify-center mb-5">
            <div className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white p-1 shadow-[0_2px_10px_rgba(0,0,0,0.03)]">
              <button
                type="button"
                onClick={() => setStageTab('studio')}
                className={`rounded-full px-4 py-1.5 text-[12.5px] font-medium transition cursor-pointer ${
                  stageTab === 'studio' ? 'bg-[#0e0e10] text-white' : 'text-zinc-500 hover:text-[#0e0e10]'
                }`}
              >
                Live Assistant
              </button>
              <button
                type="button"
                onClick={() => setStageTab('setup')}
                className={`rounded-full px-4 py-1.5 text-[12.5px] font-medium transition cursor-pointer ${
                  stageTab === 'setup' ? 'bg-[#0e0e10] text-white' : 'text-zinc-500 hover:text-[#0e0e10]'
                }`}
              >
                Zero-CLI Setup Panel
              </button>
            </div>
          </div>

          {/* Realistic Desktop Environment Surface */}
          <div
            className="relative rounded-[28px] border border-black/[0.09] overflow-hidden shadow-[0_32px_90px_rgba(14,14,16,0.10),0_4px_18px_rgba(14,14,16,0.04)]"
            style={{
              background:
                'radial-gradient(120% 90% at 15% 0%, #eef2f6 0%, #f5f4f0 48%, #ebeae4 100%)',
            }}
          >
            {/* Subtle Desktop Menu Bar */}
            <div className="h-8 px-4 flex items-center justify-between text-[11px] font-medium text-zinc-600 border-b border-black/[0.05] bg-white/60 backdrop-blur-md">
              <div className="flex items-center gap-4">
                <span className="font-semibold text-[#0e0e10]">Nimbus</span>
                <span className="hidden sm:inline text-zinc-400">File</span>
                <span className="hidden sm:inline text-zinc-400">Threads</span>
                <span className="hidden sm:inline text-zinc-400">Window</span>
              </div>
              <div className="flex items-center gap-3 text-zinc-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  <span>Antigravity Connected</span>
                </span>
                <span className="hidden sm:inline tabular-nums text-zinc-400">
                  {isMac ? '⌘I to summon' : 'Ctrl+I to summon'}
                </span>
              </div>
            </div>

            {/* STAGE CONTENT */}
            <div className="relative p-4 sm:p-8 min-h-[540px] flex items-center justify-center">
              {stageTab === 'studio' ? (
                /* REAL NIMBUS STUDIO WINDOW */
                <div className="w-full max-w-[820px] rounded-[22px] border border-black/[0.08] bg-white shadow-[0_24px_70px_rgba(14,14,16,0.12)] overflow-hidden flex min-h-[468px]">
                  {/* Slim 56px Left Bot Rail */}
                  <div className="hidden sm:flex w-[56px] shrink-0 border-r border-zinc-100 bg-[#fafafa] flex-col items-center justify-between py-4">
                    <div className="flex flex-col items-center gap-2.5">
                      <div className="flex items-center gap-1 mb-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
                        <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
                        <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
                      </div>
                      {[
                        { letter: 'N', color: '#0284c7', active: true },
                        { letter: 'C', color: '#0d9488', active: false },
                        { letter: 'O', color: '#c02678', active: false },
                      ].map((bot) => (
                        <div
                          key={bot.letter}
                          className={`w-9 h-9 rounded-2xl flex items-center justify-center text-xs font-bold text-white ${
                            bot.active ? 'ring-2 ring-offset-2 ring-zinc-200 shadow-sm' : 'opacity-65'
                          }`}
                          style={{ backgroundColor: bot.color }}
                        >
                          {bot.letter}
                        </div>
                      ))}
                    </div>
                    <div className="w-7 h-7 rounded-full border border-zinc-200 bg-white flex items-center justify-center text-[11px] font-medium text-zinc-400">
                      +
                    </div>
                  </div>

                  {/* Pure White Chat Surface */}
                  <div className="flex-1 flex flex-col min-w-0 bg-white">
                    {/* Floating Bot Header Pill + Demo Switcher */}
                    <div className="h-12 px-4 border-b border-zinc-100/80 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 overflow-x-auto">
                        {DEMO_THREADS.map((t, idx) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => triggerDemo(idx)}
                            className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-medium transition cursor-pointer ${
                              idx === threadIdx && !customPrompt
                                ? 'bg-[#0e0e10] text-white'
                                : 'text-zinc-500 hover:bg-zinc-100 hover:text-[#0e0e10]'
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setStageTab('setup')}
                        className="shrink-0 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-1 text-[11.5px] font-medium text-zinc-600 transition cursor-pointer"
                      >
                        Setup
                      </button>
                    </div>

                    {/* Message Stream */}
                    <div className="flex-1 px-5 sm:px-7 py-5 space-y-4 overflow-y-auto">
                      {/* User Bubble (+ optional input file card) */}
                      <div className="flex flex-col items-end gap-1.5 animate-nimbus-msg-in">
                        {!customPrompt && activeThread.inputFile && (
                          <div className="flex items-center gap-2.5 rounded-2xl border border-zinc-200/90 bg-white px-3 py-2 shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
                            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                              <FileSpreadsheet className="w-4 h-4" />
                            </div>
                            <div className="text-left">
                              <div className="text-[12.5px] font-medium text-zinc-900">{activeThread.inputFile.name}</div>
                              <div className="text-[10.5px] text-zinc-400">{activeThread.inputFile.size}</div>
                            </div>
                          </div>
                        )}
                        <div className="max-w-[82%] rounded-[20px] rounded-br-[6px] bg-[#0284c7] px-4 py-2.5 text-[13.5px] leading-relaxed text-white">
                          {customPrompt || activeThread.prompt}
                        </div>
                      </div>

                      {/* Assistant Live Thinking or Crisp Reply */}
                      <div className="flex flex-col items-start gap-2 animate-nimbus-msg-in">
                        {demoPhase === 'done' && !customPrompt && activeThread.outputFile && (
                          <div className="flex items-center gap-2.5 rounded-2xl border border-zinc-200/90 bg-white px-3 py-2 shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
                            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-500 flex items-center justify-center">
                              <FileText className="w-4 h-4" />
                            </div>
                            <div className="text-left">
                              <div className="text-[12.5px] font-medium text-zinc-900">{activeThread.outputFile.name}</div>
                              <div className="text-[10.5px] text-zinc-400">{activeThread.outputFile.size}</div>
                            </div>
                          </div>
                        )}

                        <div className="max-w-[88%] rounded-[20px] rounded-bl-[6px] bg-[#f3f3f5] px-4 py-3 text-[13.5px] text-[#0e0e10] space-y-2.5">
                          {demoPhase === 'thinking' ? (
                            <>
                              <div className="inline-flex items-center gap-2">
                                <CloudMascotAvatar mood={stageMascotMood} size={26} className="-my-1 -ml-0.5 shrink-0" />
                                <span className="nimbus-shimmer-text text-[13px] font-medium">
                                  {customPrompt
                                    ? thinkStep === 0
                                      ? 'Understanding your request'
                                      : 'Checking your connected apps'
                                    : activeThread.thinking[thinkStep]}
                                </span>
                                <ThinkingDots />
                              </div>

                              <div className="rounded-xl border border-zinc-200/80 bg-white px-3 py-2 space-y-1.5">
                                {activeThread.checklist.map((item, i) => {
                                  const done = i < thinkStep;
                                  const cur = i === thinkStep;
                                  return (
                                    <div key={item} className="flex items-center gap-2 text-[12px]">
                                      <span
                                        className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                                          done
                                            ? 'border-emerald-500 bg-emerald-500 text-white'
                                            : cur
                                              ? 'border-zinc-900 bg-zinc-900/10'
                                              : 'border-zinc-300'
                                        }`}
                                      >
                                        {done ? (
                                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                                        ) : cur ? (
                                          <span className="h-1.5 w-1.5 rounded-full bg-zinc-900 animate-pulse" />
                                        ) : null}
                                      </span>
                                      <span className={done ? 'text-zinc-400' : cur ? 'font-medium text-zinc-900' : 'text-zinc-500'}>
                                        {item}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          ) : (
                            <>
                              <p className="leading-relaxed">
                                {customPrompt
                                  ? `Got it — once Nimbus is installed on your ${isMac ? 'Mac' : 'PC'}, I’ll handle “${customPrompt}” directly across your apps and Antigravity workspace.`
                                  : activeThread.reply}
                              </p>
                              <div className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 bg-white px-2.5 py-0.5 text-[11px] font-medium text-zinc-500">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                <span>{customPrompt ? 'Interactive preview' : activeThread.meta}</span>
                              </div>
                            </>
                          )}
                        </div>
                        {demoPhase === 'done' && (
                          <div className="pl-2 text-[11px] text-zinc-400 tabular-nums">
                            {customPrompt
                              ? 'Antigravity · Auto-routed · $0 extra API cost'
                              : activeThread.usageLine}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Working Interactive Composer Pill */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const text = userDraft.trim();
                        if (!text) return;
                        setUserDraft('');
                        triggerDemo(threadIdx, text);
                      }}
                      className="px-5 pb-4 pt-2"
                    >
                      <div className="flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1.5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] focus-within:border-zinc-400 transition">
                        <input
                          value={userDraft}
                          onChange={(e) => setUserDraft(e.target.value)}
                          placeholder="Try asking Nimbus anything…"
                          className="flex-1 bg-transparent px-1.5 text-[13.5px] text-[#0e0e10] placeholder-zinc-400 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!userDraft.trim()}
                          aria-label="Send demo message"
                          className="h-7 w-7 rounded-full bg-[#0284c7] hover:bg-sky-700 disabled:opacity-30 text-white flex items-center justify-center transition active:scale-95 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5 stroke-[2.25]" />
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              ) : (
                /* REAL ZERO-CLI SETUP PANEL FLOATING ON DESKTOP CANVAS */
                <div className="w-full max-w-[490px] rounded-[24px] border border-black/[0.08] bg-white shadow-[0_26px_80px_rgba(14,14,16,0.13)] overflow-hidden animate-nimbus-hud-in">
                  <div className="flex items-center justify-between px-6 pt-5 pb-1">
                    <div className="w-7" />
                    <div className="flex items-center gap-1.5">
                      {([0, 1, 2, 3] as const).map((i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setSetupStep(i)}
                          aria-label={`Setup step ${i + 1}`}
                          className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                            setupStep === i ? 'w-6 bg-[#0e0e10]' : setupStep > i ? 'w-2 bg-zinc-400' : 'w-2 bg-zinc-200'
                          }`}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSetupStep(0);
                        setInstalledApp(false);
                        setPermControl(false);
                        setPermScreen(false);
                      }}
                      title="Reset preview"
                      className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-[#0e0e10] hover:bg-zinc-100 transition cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {setupStep === 0 && (
                    <div className="px-7 pt-3 pb-7 space-y-5 animate-nimbus-msg-in">
                      <div className="flex flex-col items-center text-center space-y-2">
                        <CloudMascotAvatar mood={stageMascotMood} size={94} interactive />
                        <h3 className="text-[21px] font-semibold tracking-[-0.02em] text-[#0e0e10]">Meet Nimbus</h3>
                        <p className="text-[13px] text-zinc-500 max-w-xs leading-relaxed">
                          One click connects your Antigravity account and adds Nimbus to your {isMac ? 'Mac' : 'PC'}.
                        </p>
                      </div>

                      <div className="rounded-2xl border border-zinc-200/80 bg-[#fafaf8] divide-y divide-zinc-200/60 text-left">
                        <div className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <div className="text-[12.5px] font-medium text-[#0e0e10]">Antigravity session</div>
                            <div className="text-[11.5px] text-zinc-400">Google Docs, Sheets, Gmail &amp; Drive</div>
                          </div>
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Detected
                          </span>
                        </div>
                        <div className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <div className="text-[12.5px] font-medium text-[#0e0e10]">
                              {isMac ? 'Add to Applications' : 'Add to Start Menu'}
                            </div>
                            <div className="text-[11.5px] text-zinc-400">No terminal or Homebrew needed</div>
                          </div>
                          <span className="text-[11px] font-medium text-zinc-400">
                            {installedApp ? 'Installed' : 'Automatic'}
                          </span>
                        </div>
                        <div className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <div className="text-[12.5px] font-medium text-[#0e0e10]">Floating Cloud shortcut</div>
                            <div className="text-[11.5px] text-zinc-400">Summon over any window</div>
                          </div>
                          <kbd className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-zinc-700">
                            {isMac ? '⌘ I' : 'Ctrl I'}
                          </kbd>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <button
                          type="button"
                          disabled={expressBusy}
                          onClick={runExpressSetup}
                          className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#0e0e10] hover:bg-zinc-800 py-3 text-[13.5px] font-medium text-white transition active:scale-[0.985] cursor-pointer"
                        >
                          {expressBusy ? (
                            <>
                              <span>{expressText}</span>
                              <ThinkingDots className="[&>span]:bg-white/80" />
                            </>
                          ) : (
                            <span>Set Up Automatically</span>
                          )}
                        </button>
                        <div className="text-center">
                          <button
                            type="button"
                            onClick={() => setSetupStep(1)}
                            className="text-[12px] font-medium text-zinc-500 hover:text-[#0e0e10] py-1 cursor-pointer"
                          >
                            Customize preferences
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {setupStep === 1 && (
                    <div className="px-7 pt-3 pb-6 space-y-4 animate-nimbus-msg-in">
                      <div className="text-center space-y-1">
                        <h3 className="text-[18px] font-semibold text-[#0e0e10]">Preferences</h3>
                        <p className="text-[12.5px] text-zinc-500">Clean defaults — change anytime in Studio.</p>
                      </div>

                      <div className="rounded-2xl border border-zinc-200/80 bg-white divide-y divide-zinc-100">
                        <div className="flex items-center justify-between gap-3 px-4 py-3">
                          <div>
                            <div className="text-[13px] font-medium text-[#0e0e10]">Link Antigravity account</div>
                            <div className="text-[11.5px] text-zinc-400">Use your existing Google AI Pro quota</div>
                          </div>
                          <PillSwitch checked={agLinked} onChange={setAgLinked} label="Link Antigravity" />
                        </div>
                        <div className="flex items-center justify-between gap-3 px-4 py-3">
                          <div>
                            <div className="text-[13px] font-medium text-[#0e0e10]">Open at login</div>
                            <div className="text-[11.5px] text-zinc-400">Keep your floating cloud ready</div>
                          </div>
                          <PillSwitch checked={loginStart} onChange={setLoginStart} label="Open at login" />
                        </div>
                        <div className="flex items-center justify-between gap-3 px-4 py-3">
                          <div>
                            <div className="text-[13px] font-medium text-[#0e0e10]">Keep working when closed</div>
                            <div className="text-[11.5px] text-zinc-400">Run scheduled routines quietly</div>
                          </div>
                          <PillSwitch checked={bgRunner} onChange={setBgRunner} label="Keep working when closed" />
                        </div>
                        <div className="flex items-center justify-between gap-3 px-4 py-3">
                          <div>
                            <div className="text-[13px] font-medium text-[#0e0e10]">Ask before big actions</div>
                            <div className="text-[11.5px] text-zinc-400">Confirm before sending email or deleting</div>
                          </div>
                          <PillSwitch checked={askBeforeSend} onChange={setAskBeforeSend} label="Ask before big actions" />
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => setSetupStep(0)}
                          className="text-xs font-medium text-zinc-500 hover:text-[#0e0e10] px-2 py-1.5 cursor-pointer"
                        >
                          Back
                        </button>
                        <button
                          type="button"
                          onClick={() => setSetupStep(2)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#0e0e10] hover:bg-zinc-800 px-5 py-2 text-xs font-medium text-white cursor-pointer"
                        >
                          Continue <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {setupStep === 2 && (
                    <div className="px-7 pt-3 pb-6 space-y-4 animate-nimbus-msg-in">
                      <div className="flex flex-col items-center text-center space-y-1.5">
                        <CloudMascotAvatar mood={stageMascotMood} size={70} interactive />
                        <h3 className="text-[18px] font-semibold text-[#0e0e10]">
                          {isMac ? 'macOS Permissions' : 'Windows Ready'}
                        </h3>
                        <p className="text-[12.5px] text-zinc-500 max-w-xs">
                          {isMac
                            ? 'Flip these on in System Settings — Nimbus detects them automatically.'
                            : 'Windows requires no extra privacy toggles.'}
                        </p>
                      </div>

                      {isMac ? (
                        <div className="space-y-2">
                          {[
                            {
                              title: 'Control Apps & Windows',
                              desc: 'Switch apps and arrange windows',
                              ok: permControl,
                              onClick: () => setPermControl(true),
                            },
                            {
                              title: 'See Your Screen',
                              desc: 'Look at what’s open when you ask',
                              ok: permScreen,
                              onClick: () => setPermScreen(true),
                            },
                          ].map((p) => (
                            <div
                              key={p.title}
                              className="rounded-2xl border border-zinc-200/80 bg-[#fafaf8] px-4 py-3 flex items-center justify-between gap-3"
                            >
                              <div>
                                <div className="text-[13px] font-medium text-[#0e0e10]">{p.title}</div>
                                <div className="text-[11.5px] text-zinc-400">{p.desc}</div>
                              </div>
                              {p.ok ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-medium">
                                  <Check className="w-3 h-3 stroke-[2.75]" /> Allowed
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={p.onClick}
                                  className="rounded-full bg-[#0e0e10] hover:bg-zinc-800 px-3.5 py-1.5 text-[11.5px] font-medium text-white cursor-pointer"
                                >
                                  Allow
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/50 px-4 py-3.5 text-xs text-emerald-900">
                          Everything is ready on Windows out of the box.
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => setSetupStep(1)}
                          className="text-xs font-medium text-zinc-500 hover:text-[#0e0e10] px-2 py-1.5 cursor-pointer"
                        >
                          Back
                        </button>
                        <button
                          type="button"
                          onClick={() => setSetupStep(3)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#0e0e10] hover:bg-zinc-800 px-5 py-2 text-xs font-medium text-white cursor-pointer"
                        >
                          Finish <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {setupStep === 3 && (
                    <div className="px-7 pt-3 pb-7 space-y-5 text-center animate-nimbus-msg-in">
                      <div className="flex flex-col items-center space-y-2">
                        <CloudMascotAvatar mood="success" size={94} interactive />
                        <h3 className="text-[21px] font-semibold text-[#0e0e10]">Ready on your {isMac ? 'Mac' : 'PC'}.</h3>
                        <p className="text-[13px] text-zinc-500 max-w-xs">
                          Download Nimbus to run this exact setup automatically on your computer.
                        </p>
                      </div>
                      <a
                        href={RELEASES_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#0e0e10] hover:bg-zinc-800 py-3 text-[13.5px] font-medium text-white transition"
                      >
                        <Download className="w-4 h-4" />
                        <span>{isMac ? 'Download for macOS' : 'Download for Windows'}</span>
                      </a>
                    </div>
                  )}
                </div>
              )}

              {/* FLOATING CLOUD MASCOT COMPANION RIGHT ON THE DESKTOP STAGE */}
              <div className="hidden md:flex flex-col items-end absolute bottom-4 right-5 z-10">
                {mascotHudOpen && (
                  <div className="animate-nimbus-hud-in mb-2 w-[270px] rounded-[22px] border border-black/[0.08] bg-white/95 backdrop-blur-2xl shadow-[0_20px_50px_rgba(14,14,16,0.16)] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-semibold text-[#0e0e10]">Quick Summon</span>
                      <button
                        type="button"
                        onClick={() => setMascotHudOpen(false)}
                        className="p-0.5 rounded-full text-zinc-400 hover:text-[#0e0e10] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="rounded-xl bg-[#f4f4f2] px-3 py-2 text-[12px] text-zinc-700 leading-snug">
                      {demoPhase === 'thinking' ? (
                        <span className="nimbus-shimmer-text font-medium">Working on your request…</span>
                      ) : (
                        'Ready over any app. Press ⌘I anytime to toggle me.'
                      )}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setMascotHudOpen((v) => !v)}
                  title="Click to toggle the floating mascot HUD"
                  className="transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                >
                  <CloudMascotAvatar mood={stageMascotMood} size={82} interactive />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* INTERACTIVE AI USAGE & SMART MODEL ROUTING (OPENAI / CLAUDE / CURSOR CALIBER) */}
        <section id="ai-usage" className="mx-auto max-w-[1080px] px-5 sm:px-8 pb-24">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div className="max-w-xl space-y-2">
              <div className="text-[12px] font-medium text-zinc-400">Intelligent AI Usage</div>
              <h2 className="text-[30px] sm:text-[40px] font-semibold tracking-[-0.035em] leading-[1.08] text-[#0e0e10]">
                The right model for every task,{' '}
                <span className="font-editorial font-normal italic text-zinc-500">zero wasted quota.</span>
              </h2>
            </div>
            <div className="text-[13px] text-zinc-500 max-w-xs leading-relaxed">
              Every turn runs on your Antigravity Google AI Pro plan — automatically picking fast, reasoning, or full
              orchestration models.
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: Clickable Everyday AI Workloads */}
            <div className="lg:col-span-5 rounded-[26px] border border-black/[0.08] bg-white p-2.5 flex flex-col justify-between gap-1.5 shadow-[0_2px_16px_rgba(0,0,0,0.02)]">
              {AI_USAGE_PROFILES.map((item, idx) => {
                const selected = idx === usageIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setUsageIdx(idx)}
                    className={`w-full text-left rounded-[18px] px-4 py-3.5 transition cursor-pointer ${
                      selected
                        ? 'bg-[#0e0e10] text-white shadow-[0_10px_28px_rgba(14,14,16,0.14)]'
                        : 'bg-transparent hover:bg-[#f5f5f3] text-[#0e0e10]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold tracking-[-0.01em]">{item.task}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                          selected
                            ? 'bg-white/15 text-white'
                            : 'bg-zinc-100 text-zinc-500'
                        }`}
                      >
                        {item.tier}
                      </span>
                    </div>
                    <p
                      className={`mt-1 text-[12px] leading-snug line-clamp-2 ${
                        selected ? 'text-zinc-300' : 'text-zinc-500'
                      }`}
                    >
                      {item.example}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Right: Live Antigravity Plan Telemetry & Routing Inspector */}
            <div className="lg:col-span-7 rounded-[26px] border border-black/[0.08] bg-white p-7 sm:p-8 flex flex-col justify-between gap-6 shadow-[0_2px_16px_rgba(0,0,0,0.02)]">
              {/* Top Tier Bar */}
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[12px] font-medium text-zinc-400">Auto-routed Antigravity tier</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/70 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    $0.00 extra API bill
                  </span>
                </div>

                {/* 3-Tier Visual Router Rail */}
                <div className="grid grid-cols-3 gap-2">
                  {(['Fast', 'Reasoning', 'Orchestrator'] as const).map((tier) => {
                    const active = activeUsage.tier === tier;
                    return (
                      <div
                        key={tier}
                        className={`rounded-2xl border px-3.5 py-3 transition-all duration-200 ${
                          active
                            ? 'border-[#0e0e10] bg-[#0e0e10] text-white shadow-sm'
                            : 'border-zinc-200/80 bg-[#fafaf8] text-zinc-400'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-semibold">{tier}</span>
                          {active && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
                        </div>
                        <div className={`text-[11px] mt-0.5 ${active ? 'text-zinc-300' : 'text-zinc-400'}`}>
                          {tier === 'Fast'
                            ? 'Instant actions'
                            : tier === 'Reasoning'
                              ? 'Docs, sheets & code'
                              : 'Multi-step jobs'}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <p className="text-[13.5px] text-zinc-600 leading-relaxed">{activeUsage.tierNote}</p>
              </div>

              {/* Clean Token & Quota Telemetry Strip */}
              <div className="rounded-2xl border border-zinc-200/80 bg-[#fafaf8] p-4 space-y-3.5">
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <div className="text-[11px] text-zinc-400">Plan tokens</div>
                    <div className="text-[18px] font-semibold tabular-nums text-[#0e0e10] mt-0.5">
                      {activeUsage.tokens}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-zinc-400">Typical speed</div>
                    <div className="text-[18px] font-semibold tabular-nums text-[#0e0e10] mt-0.5">
                      {activeUsage.latency}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-zinc-400">Context reuse</div>
                    <div className="text-[18px] font-semibold tabular-nums text-emerald-700 mt-0.5">
                      {activeUsage.cacheSaved}
                    </div>
                  </div>
                </div>

                {/* Quota footprint bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Relative turn footprint on your Antigravity plan</span>
                    <span className="tabular-nums font-medium text-zinc-600">
                      {activeUsage.barPct < 20 ? 'Ultra-light' : activeUsage.barPct < 50 ? 'Balanced' : 'Deep work'}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-zinc-200/80 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0e0e10] transition-all duration-500 ease-out"
                      style={{ width: `${activeUsage.barPct}%` }}
                    />
                  </div>
                </div>

                {/* Apps touched */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-200/70">
                  <div className="flex flex-wrap gap-1.5">
                    {activeUsage.apps.map((app) => (
                      <span
                        key={app}
                        className="rounded-full border border-black/[0.08] bg-white px-2.5 py-0.5 text-[11px] font-medium text-zinc-600"
                      >
                        {app}
                      </span>
                    ))}
                  </div>
                  <span className="text-[11px] text-zinc-400">Correct once → auto-escalates</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ASYMMETRIC EDITORIAL CAPABILITIES — REAL INTERACTIVE MICRO-ARTIFACTS */}
        <section id="capabilities" className="mx-auto max-w-[1080px] px-5 sm:px-8 pb-24 space-y-6">
          <div className="max-w-xl mb-10">
            <h2 className="text-[30px] sm:text-[40px] font-semibold tracking-[-0.035em] leading-[1.08] text-[#0e0e10]">
              Built to feel like a colleague,{' '}
              <span className="font-editorial font-normal italic text-zinc-500">not a command line.</span>
            </h2>
          </div>

          {/* Row 1: 7 + 5 Asymmetric Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Wide Card: Antigravity Plan & Google Workspace */}
            <div className="lg:col-span-7 rounded-[26px] border border-black/[0.08] bg-white p-7 sm:p-8 flex flex-col justify-between gap-8 shadow-[0_2px_16px_rgba(0,0,0,0.02)]">
              <div className="space-y-2 max-w-md">
                <div className="text-[12px] font-medium text-zinc-400">Antigravity Native</div>
                <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[#0e0e10]">
                  Runs on the plan you already pay for.
                </h3>
                <p className="text-[14px] leading-relaxed text-zinc-500">
                  Nimbus connects straight to your signed-in Antigravity app. Your Google Docs, Sheets, Gmail,
                  Calendar, and Drive work out of the box with zero API keys.
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-200/80 bg-[#fafaf8] p-4 space-y-3">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[#0e0e10]">Connected via Antigravity</span>
                  <span className="font-mono text-[11px] text-emerald-700">$0 extra API cost</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {['Google Docs', 'Google Sheets', 'Gmail', 'Calendar', 'Drive', 'Local Files', 'macOS & Windows'].map(
                    (name) => (
                      <span
                        key={name}
                        className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1 text-[12px] font-medium text-zinc-700"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        {name}
                      </span>
                    )
                  )}
                </div>
              </div>
            </div>

            {/* Narrow Card: Interactive Sculpted Keycaps */}
            <div className="lg:col-span-5 rounded-[26px] border border-black/[0.08] bg-white p-7 sm:p-8 flex flex-col justify-between gap-8 shadow-[0_2px_16px_rgba(0,0,0,0.02)]">
              <div className="space-y-2">
                <div className="text-[12px] font-medium text-zinc-400">Always Ready</div>
                <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[#0e0e10]">
                  One keystroke from any app.
                </h3>
                <p className="text-[14px] leading-relaxed text-zinc-500">
                  Press {isMac ? '⌘I' : 'Ctrl+I'} right now — or tap the keys below — to summon your floating cloud.
                </p>
              </div>

              <div className="flex items-center justify-center py-4">
                <button
                  type="button"
                  onClick={() => {
                    setKeyPressed(true);
                    setStageTab('studio');
                    setMascotHudOpen(true);
                    window.setTimeout(() => setKeyPressed(false), 240);
                    stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                  className="inline-flex items-center gap-3 cursor-pointer group"
                >
                  {(isMac ? ['⌘', 'I'] : ['Ctrl', 'I']).map((k) => (
                    <kbd
                      key={k}
                      className={`inline-flex h-16 min-w-[64px] px-4 items-center justify-center rounded-2xl border border-black/[0.12] bg-[#fbfbf9] font-sans text-[22px] font-semibold text-[#0e0e10] transition-all duration-150 ${
                        keyPressed
                          ? 'translate-y-1 shadow-[0_1px_0_rgba(14,14,16,0.18)]'
                          : 'shadow-[0_5px_0_rgba(14,14,16,0.12),0_12px_24px_rgba(14,14,16,0.06)] group-hover:-translate-y-0.5'
                      }`}
                    >
                      {k}
                    </kbd>
                  ))}
                </button>
              </div>
            </div>
          </div>

          {/* Row 2: 5 + 7 Asymmetric Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Interactive Approval Guard Card */}
            <div className="lg:col-span-5 rounded-[26px] border border-black/[0.08] bg-white p-7 sm:p-8 flex flex-col justify-between gap-7 shadow-[0_2px_16px_rgba(0,0,0,0.02)]">
              <div className="space-y-2">
                <div className="text-[12px] font-medium text-zinc-400">Safe by Default</div>
                <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[#0e0e10]">
                  Asks before anything irreversible.
                </h3>
                <p className="text-[14px] leading-relaxed text-zinc-500">
                  Ordinary work happens automatically. Outward emails, deletes, and shares wait for your single-click OK.
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-200/90 bg-[#fafaf8] p-4 space-y-3">
                <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#0e0e10]">
                  <Shield className="w-3.5 h-3.5 text-zinc-500" />
                  <span>Send email to alex@acme.com?</span>
                </div>
                <div className="text-[12px] text-zinc-500">
                  Subject: Updated Q4 pricing PDF attached
                </div>

                {approvalChoice ? (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[12px] font-medium text-zinc-700">
                      {approvalChoice === 'denied'
                        ? 'Kept as draft — not sent.'
                        : approvalChoice === 'always'
                          ? 'Sent · remembered for future emails.'
                          : 'Sent once.'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setApprovalChoice(null)}
                      className="text-[11.5px] text-zinc-400 hover:text-[#0e0e10] underline cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setApprovalChoice('allowed')}
                      className="flex-1 rounded-full bg-[#0e0e10] hover:bg-zinc-800 py-1.5 text-[11.5px] font-medium text-white transition active:scale-95 cursor-pointer"
                    >
                      Allow once
                    </button>
                    <button
                      type="button"
                      onClick={() => setApprovalChoice('always')}
                      className="rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-1.5 text-[11.5px] font-medium text-zinc-700 transition cursor-pointer"
                    >
                      Always
                    </button>
                    <button
                      type="button"
                      onClick={() => setApprovalChoice('denied')}
                      className="rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-1.5 text-[11.5px] font-medium text-zinc-500 transition cursor-pointer"
                    >
                      Deny
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Interactive Routine Timeline Card */}
            <div className="lg:col-span-7 rounded-[26px] border border-black/[0.08] bg-white p-7 sm:p-8 flex flex-col justify-between gap-7 shadow-[0_2px_16px_rgba(0,0,0,0.02)]">
              <div className="space-y-2 max-w-md">
                <div className="text-[12px] font-medium text-zinc-400">24/7 Routines</div>
                <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[#0e0e10]">
                  Keeps working quietly while you&apos;re away.
                </h3>
                <p className="text-[14px] leading-relaxed text-zinc-500">
                  Turn any thread into a scheduled routine. Nimbus checks in only when there is real news to share.
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-200/80 bg-[#fafaf8] divide-y divide-zinc-200/60">
                {routines.map((r) => (
                  <div key={r.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-[11px] text-zinc-400 w-16 shrink-0">{r.time}</span>
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[#0e0e10] truncate">{r.title}</div>
                        <div className="text-[11px] text-zinc-400">{r.enabled ? r.status : 'Paused'}</div>
                      </div>
                    </div>
                    <PillSwitch
                      checked={r.enabled}
                      onChange={(next) =>
                        setRoutines((prev) => prev.map((item) => (item.id === r.id ? { ...item, enabled: next } : item)))
                      }
                      label={r.title}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* CLOSING DOWNLOAD DOCK (CURSOR / CLAUDE DESKTOP STYLE) */}
        <section id="download" className="border-t border-black/[0.06] bg-white py-20 sm:py-24">
          <div className="mx-auto max-w-[820px] px-5 sm:px-8 text-center">
            <div className="flex justify-center mb-5">
              <CloudMascotAvatar mood="idle" size={88} interactive />
            </div>

            <h2 className="text-[32px] sm:text-[44px] font-semibold tracking-[-0.035em] text-[#0e0e10]">
              Ready for your{' '}
              <span className="font-editorial font-normal italic text-zinc-600">desktop.</span>
            </h2>
            <p className="mt-3 text-[15px] text-zinc-500">
              Free, open-source (MIT), and built for everyday Antigravity users.
            </p>

            {/* Clean Side-by-Side OS Download Cards */}
            <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-4 text-left">
              {[
                {
                  id: 'mac',
                  name: 'Nimbus for macOS',
                  meta: 'macOS 13+ · Apple Silicon & Intel',
                  detail: 'Installs cleanly into Applications with instant ⌘I summon.',
                  primary: isMac,
                },
                {
                  id: 'win',
                  name: 'Nimbus for Windows',
                  meta: 'Windows 10 & 11 (64-bit)',
                  detail: 'Adds Start Menu & Desktop shortcuts with instant Ctrl+I summon.',
                  primary: !isMac,
                },
              ].map((dl) => (
                <a
                  key={dl.id}
                  href={RELEASES_URL}
                  target="_blank"
                  rel="noreferrer"
                  className={`group rounded-[22px] border p-6 flex flex-col justify-between gap-6 transition active:scale-[0.99] ${
                    dl.primary
                      ? 'border-[#0e0e10] bg-[#0e0e10] text-white shadow-[0_18px_48px_rgba(14,14,16,0.16)]'
                      : 'border-black/[0.1] bg-[#fbfbf9] hover:bg-zinc-50 text-[#0e0e10]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[16px] font-semibold tracking-[-0.02em]">{dl.name}</span>
                      <Download
                        className={`w-4 h-4 transition-transform group-hover:translate-y-0.5 ${
                          dl.primary ? 'text-white/80' : 'text-zinc-400'
                        }`}
                      />
                    </div>
                    <div className={`text-[12px] ${dl.primary ? 'text-zinc-400' : 'text-zinc-400'}`}>{dl.meta}</div>
                  </div>
                  <p className={`text-[13px] leading-relaxed ${dl.primary ? 'text-zinc-300' : 'text-zinc-500'}`}>
                    {dl.detail}
                  </p>
                </a>
              ))}
            </div>

            {/* Quiet Developer Source Install Disclosure */}
            <div className="mt-8 mx-auto max-w-xl">
              <button
                type="button"
                onClick={() => setSourceOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-zinc-400 hover:text-[#0e0e10] transition cursor-pointer"
              >
                <span>Prefer building from source?</span>
                {sourceOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {sourceOpen && (
                <div className="mt-3 rounded-2xl border border-black/[0.08] bg-[#fafaf8] px-4 py-3 flex items-center justify-between gap-3 text-left animate-nimbus-msg-in">
                  <code className="font-mono text-[11.5px] text-zinc-700 overflow-x-auto whitespace-nowrap">
                    {sourceCmd}
                  </code>
                  <button
                    type="button"
                    onClick={copySourceCmd}
                    className="shrink-0 inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-1 text-[11px] font-medium text-zinc-700 cursor-pointer"
                  >
                    {copiedSource ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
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

      {/* QUIET FOOTER */}
      <footer className="border-t border-black/[0.06] bg-[#fbfbf9] py-8">
        <div className="mx-auto max-w-[1080px] px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-[12px] text-zinc-400">
          <div className="flex items-center gap-2">
            <CloudMascotAvatar mood="idle" size={22} />
            <span className="font-medium text-zinc-600">Nimbus</span>
            <span>· MIT Open Source</span>
          </div>
          <div className="flex items-center gap-5">
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="hover:text-[#0e0e10] transition">
              GitHub
            </a>
            <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="hover:text-[#0e0e10] transition">
              Releases
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
