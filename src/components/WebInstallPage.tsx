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
// Stable file names (electron-builder artifactName) so these always point at the newest release.
const DOWNLOAD_BASE = 'https://github.com/SmtTheSE/Nimbus/releases/latest/download';
const DOWNLOADS = {
  macArm: `${DOWNLOAD_BASE}/Nimbus-mac-arm64.dmg`,
  macIntel: `${DOWNLOAD_BASE}/Nimbus-mac-x64.dmg`,
  win: `${DOWNLOAD_BASE}/Nimbus-win-x64.exe`,
};

const HERO_POINTS = ['Uses your Google AI plan, no API keys', 'Asks before anything leaves your computer', 'Free and open source'];

const HERO_MOODS: MascotMood[] = ['idle', 'listening', 'thinking', 'orchestrating', 'success'];

const HERO_CARDS = [
  { label: 'Done', tone: 'text-emerald-700', dot: 'bg-emerald-500', title: 'Inbox cleared: 41 archived, 3 replies drafted', pos: 'left-0 top-0', action: '' },
  { label: 'Needs your OK', tone: 'text-amber-700', dot: 'bg-amber-500', title: 'Send q4-pricing.pdf to Alex?', pos: 'right-0 top-[16%]', action: 'Send' },
  { label: 'Every morning', tone: 'text-sky-700', dot: 'bg-sky-500', title: 'Your 8:30 brief is ready', pos: 'right-[8%] bottom-0', action: '' },
];

const MOOD_TILES: { mood: MascotMood; title: string; body: string }[] = [
  { mood: 'listening', title: 'Listens', body: 'One shortcut from any app' },
  { mood: 'thinking', title: 'Plans', body: 'Breaks the job into steps' },
  { mood: 'orchestrating', title: 'Works', body: 'Mail, files, docs and apps' },
  { mood: 'approval', title: 'Asks first', body: 'Before it sends or deletes' },
  { mood: 'success', title: 'Delivers', body: 'Finished work, not advice' },
];

const HOW_STEPS = [
  {
    n: '1',
    title: 'Open Antigravity',
    body: 'Install Google Antigravity and sign in with the Google account that has your AI plan. That is the only account Nimbus needs.',
  },
  {
    n: '2',
    title: 'Install Nimbus',
    body: 'Download the app for your Mac or PC. On first launch it connects to Antigravity for you, with no terminal and no config files.',
  },
  {
    n: '3',
    title: 'Ask your bot',
    body: 'Press the shortcut from any app and say what you need. The bot does the work and shows each step as it goes.',
  },
];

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
  const [heroMood, setHeroMood] = useState<MascotMood>('idle');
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
            <a
              href="#capabilities"
              className="hidden sm:inline text-[13px] font-medium text-zinc-500 hover:text-[#0e0e10] transition"
            >
              Features
            </a>
            <a
              href="#ai-usage"
              className="hidden sm:inline text-[13px] font-medium text-zinc-500 hover:text-[#0e0e10] transition"
            >
              Models
            </a>
            <a
              href="#how"
              className="hidden sm:inline text-[13px] font-medium text-zinc-500 hover:text-[#0e0e10] transition"
            >
              How it works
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
        {/* HERO: the bot itself, centre stage */}
        <section className="relative overflow-hidden">
          <div className="mx-auto grid max-w-[1180px] grid-cols-1 items-center gap-12 px-5 pb-16 pt-14 sm:px-8 sm:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-6">
            <div className="text-center lg:text-left">
              <div className="inline-flex items-center gap-2.5 text-[12px] font-semibold uppercase tracking-[0.1em] text-zinc-500">
                <span className="text-[#0e0e10]">Nimbus Bot</span>
                <span className="h-3 w-px bg-zinc-300" />
                <span className="font-medium normal-case tracking-normal text-zinc-500">For Antigravity and Google AI plans</span>
              </div>

              <h1 className="mt-5 text-[44px] font-semibold leading-[1.02] tracking-[-0.045em] text-[#0e0e10] sm:text-[68px]">
                Your own{' '}
                <span className="bg-gradient-to-r from-sky-500 via-indigo-500 to-fuchsia-500 bg-clip-text text-transparent">
                  AI bot
                </span>
                , working on your computer.
              </h1>

              <p className="mx-auto mt-6 max-w-[540px] text-[17px] leading-[1.6] text-zinc-500 lg:mx-0 sm:text-[18px]">
                <span className="font-medium text-[#0e0e10]">You already pay for Google AI. Put it to work.</span> Nimbus
                turns your Antigravity plan into a bot that clears your inbox, builds documents, organizes files and
                drives your apps, then reports back with finished work.
              </p>

              <div className="mt-8 flex flex-col items-center gap-3 lg:items-start">
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <a
                    href={isMac ? DOWNLOADS.macArm : DOWNLOADS.win}
                    className="inline-flex items-center gap-2 rounded-full bg-[#0e0e10] px-6 py-3 text-[14px] font-medium text-white shadow-[0_10px_30px_rgba(14,14,16,0.18)] transition hover:bg-zinc-800 active:scale-[0.98]"
                  >
                    <Download className="h-4 w-4" />
                    <span>{isMac ? 'Download for macOS' : 'Download for Windows'}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setStageTab('studio');
                      stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-black/[0.1] bg-white px-5 py-3 text-[14px] font-medium text-[#0e0e10] transition hover:bg-zinc-50 active:scale-[0.98]"
                  >
                    <span>Watch it work</span>
                    <ArrowRight className="h-3.5 w-3.5 text-zinc-400" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[12px] text-zinc-400">
                  {isMac ? (
                    <span>
                      Apple Silicon ·{' '}
                      <a href={DOWNLOADS.macIntel} className="text-zinc-500 underline decoration-zinc-300 underline-offset-4 hover:text-[#0e0e10]">
                        Intel build
                      </a>{' '}
                      · macOS 11+
                    </span>
                  ) : (
                    <span>Windows 10 and 11, 64-bit</span>
                  )}
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => setOs(isMac ? 'win' : 'mac')}
                    className="cursor-pointer text-zinc-500 underline decoration-zinc-300 underline-offset-4 transition hover:text-[#0e0e10]"
                  >
                    {isMac ? 'Switch to Windows' : 'Switch to macOS'}
                  </button>
                </div>
                <ul className="mt-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[13px] text-zinc-600 lg:justify-start">
                  {HERO_POINTS.map((point) => (
                    <li key={point} className="inline-flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      {point}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* The mascot, large and alive, with the work it just finished floating around it */}
            <div className="relative mx-auto h-[420px] w-full max-w-[540px] sm:h-[500px]">
              <div className="landing-glow absolute inset-[8%] rounded-full bg-[radial-gradient(circle_at_35%_35%,#bae6fd_0%,#c7d2fe_38%,#fbcfe8_62%,transparent_72%)] blur-2xl" />
              <div className="absolute inset-0 flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => setHeroMood((m) => HERO_MOODS[(HERO_MOODS.indexOf(m) + 1) % HERO_MOODS.length])}
                  title="Say hi"
                  className="cursor-pointer transition-transform hover:scale-[1.03] active:scale-95"
                >
                  <CloudMascotAvatar mood={heroMood} size={330} interactive />
                </button>
              </div>
              {HERO_CARDS.map((card, i) => (
                <div
                  key={card.title}
                  className={`landing-drift absolute ${card.pos} w-[200px] rounded-2xl border border-black/[0.06] bg-white/90 px-3.5 py-2.5 text-left shadow-[0_12px_32px_rgba(15,23,42,0.10)] backdrop-blur sm:w-[220px]`}
                  style={{ animationDelay: `${i * -1.6}s` }}
                >
                  <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em]">
                    <span className={`h-1.5 w-1.5 rounded-full ${card.dot}`} />
                    <span className={card.tone}>{card.label}</span>
                  </div>
                  <div className="mt-1 text-[13px] font-medium leading-snug text-[#0e0e10]">{card.title}</div>
                  {card.action && (
                    <div className="mt-2 flex gap-1.5">
                      <span className="rounded-full bg-[#0e0e10] px-2.5 py-0.5 text-[11px] font-medium text-white">{card.action}</span>
                      <span className="rounded-full border border-zinc-200 px-2.5 py-0.5 text-[11px] font-medium text-zinc-600">Review</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* MEET THE BOT: the mascot in each of its working moods */}
        <section className="mx-auto max-w-[1080px] px-5 pb-20 sm:px-8">
          <div className="grid grid-cols-1 gap-6 border-t border-black/[0.07] pt-12 lg:grid-cols-2">
            <h2 className="text-[30px] font-semibold leading-[1.08] tracking-[-0.04em] text-[#0e0e10] sm:text-[42px]">
              Work with your bot like a teammate.
            </h2>
            <div className="space-y-3 text-[15.5px] leading-relaxed text-zinc-500 lg:pt-2">
              <p>
                <span className="font-medium text-[#0e0e10]">Hand it a job, not a prompt.</span> Nimbus takes it from
                start to finish across your mail, files and apps, remembers every thread, and keeps going when you look
                away.
              </p>
              <p>It checks in only when it needs your OK or has finished work to show you. You always see what it is doing.</p>
            </div>
          </div>
          <div className="mt-12 grid grid-cols-2 gap-4 sm:grid-cols-5">
            {MOOD_TILES.map((tile) => (
              <div
                key={tile.mood}
                className="group flex flex-col items-center rounded-[22px] border border-black/[0.06] bg-white px-3 pb-4 pt-5 text-center shadow-[0_2px_16px_rgba(0,0,0,0.03)] transition hover:-translate-y-1 hover:shadow-[0_14px_36px_rgba(15,23,42,0.08)]"
              >
                <CloudMascotAvatar mood={tile.mood} size={92} interactive />
                <div className="mt-2 text-[13.5px] font-semibold text-[#0e0e10]">{tile.title}</div>
                <div className="mt-0.5 text-[12px] leading-snug text-zinc-500">{tile.body}</div>
              </div>
            ))}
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
                The bot at work
              </button>
              <button
                type="button"
                onClick={() => setStageTab('setup')}
                className={`rounded-full px-4 py-1.5 text-[12.5px] font-medium transition cursor-pointer ${
                  stageTab === 'setup' ? 'bg-[#0e0e10] text-white' : 'text-zinc-500 hover:text-[#0e0e10]'
                }`}
              >
                Setup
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
              <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-zinc-400">Smart model routing</div>
              <h2 className="text-[30px] sm:text-[40px] font-bold tracking-[-0.04em] leading-[1.08] text-[#0e0e10]">
                Fast when it can be. Thorough when it has to be.
              </h2>
            </div>
            <div className="text-[14px] text-zinc-500 max-w-sm leading-relaxed">
              The bot picks the Gemini model for each conversation: quick actions stay fast, documents and multi-step
              jobs get deeper reasoning, and a correction moves it up automatically. All of it on your existing plan.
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
                    No separate API bill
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
                  <span className="text-[11px] text-zinc-400">Correct it once and it moves up a tier</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ASYMMETRIC EDITORIAL CAPABILITIES — REAL INTERACTIVE MICRO-ARTIFACTS */}
        <section id="capabilities" className="mx-auto max-w-[1080px] px-5 sm:px-8 pb-24 space-y-6">
          <div className="max-w-xl mb-10">
            <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-zinc-400 mb-2">Why Nimbus</div>
            <h2 className="text-[30px] sm:text-[40px] font-bold tracking-[-0.04em] leading-[1.08] text-[#0e0e10]">
              A bot that does the work, not just the talking.
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-zinc-500">
              Chatbots tell you what to do. Nimbus does it: on your files, in your apps and in your Google account, and
              it keeps going after you close the window.
            </p>
          </div>

          {/* Row 1: 7 + 5 Asymmetric Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Wide Card: Antigravity Plan & Google Workspace */}
            <div className="lg:col-span-7 rounded-[26px] border border-black/[0.08] bg-white p-7 sm:p-8 flex flex-col justify-between gap-8 shadow-[0_2px_16px_rgba(0,0,0,0.02)]">
              <div className="space-y-2 max-w-md">
                <div className="text-[12px] font-medium text-zinc-400">No extra cost</div>
                <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[#0e0e10]">
                  Runs on the plan you already pay for.
                </h3>
                <p className="text-[14px] leading-relaxed text-zinc-500">
                  The bot works through your signed-in Antigravity app, so Gmail, Docs, Sheets, Calendar and Drive work
                  from day one. No API keys to paste, no usage bill, no second subscription.
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-200/80 bg-[#fafaf8] p-4 space-y-3">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[#0e0e10]">Connected via Antigravity</span>
                  <span className="text-[11px] font-medium text-emerald-700">No API keys</span>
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
                <div className="text-[12px] font-medium text-zinc-400">Always one shortcut away</div>
                <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[#0e0e10]">
                  Ask from any app.
                </h3>
                <p className="text-[14px] leading-relaxed text-zinc-500">
                  No tab to find. Press {isMac ? '⌘I' : 'Ctrl+I'} wherever you are and the bot is there. Try it on this
                  page.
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
                <div className="text-[12px] font-medium text-zinc-400">You stay in control</div>
                <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[#0e0e10]">
                  It asks before it sends, shares or deletes.
                </h3>
                <p className="text-[14px] leading-relaxed text-zinc-500">
                  Set files, shell, mail, messages and screen control to Always, Ask or Never. Passwords and keys are
                  always off limits, and every decision is logged.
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
                <div className="text-[12px] font-medium text-zinc-400">Works on a schedule</div>
                <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[#0e0e10]">
                  Keeps working while you are away.
                </h3>
                <p className="text-[14px] leading-relaxed text-zinc-500">
                  Turn any request into a routine: a morning inbox brief, a nightly report, a weekly cleanup. The bot
                  only messages you when there is something worth your attention.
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

        {/* HOW IT WORKS */}
        <section id="how" className="mx-auto max-w-[1080px] px-5 sm:px-8 pb-24">
          <div className="max-w-xl mb-10">
            <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-zinc-400 mb-2">How it works</div>
            <h2 className="text-[30px] sm:text-[40px] font-bold tracking-[-0.04em] leading-[1.08] text-[#0e0e10]">
              Up and running in about two minutes.
            </h2>
          </div>
          <ol className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {HOW_STEPS.map((step) => (
              <li
                key={step.n}
                className="rounded-[22px] border border-black/[0.08] bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.02)]"
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#0e0e10] text-[12px] font-semibold text-white">
                  {step.n}
                </span>
                <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.02em] text-[#0e0e10]">{step.title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-zinc-500">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* CLOSING DOWNLOAD DOCK (CURSOR / CLAUDE DESKTOP STYLE) */}
        <section id="download" className="border-t border-black/[0.06] bg-white py-20 sm:py-24">
          <div className="mx-auto max-w-[820px] px-5 sm:px-8 text-center">
            <div className="flex justify-center mb-5">
              <CloudMascotAvatar mood="idle" size={88} interactive />
            </div>

            <h2 className="text-[32px] sm:text-[44px] font-bold tracking-[-0.04em] text-[#0e0e10]">
              Put your bot to work today.
            </h2>
            <p className="mt-3 text-[15px] text-zinc-500">
              Free and open source under MIT. Requires the Antigravity app, signed in with your Google account.
            </p>

            {/* Clean Side-by-Side OS Download Cards */}
            <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-4 text-left">
              {[
                {
                  id: 'mac',
                  name: 'Nimbus for macOS',
                  meta: 'macOS 11 or later · Apple Silicon',
                  detail: 'Drag to Applications, then press ⌘I from any app.',
                  href: DOWNLOADS.macArm,
                  primary: isMac,
                },
                {
                  id: 'win',
                  name: 'Nimbus for Windows',
                  meta: 'Windows 10 and 11 · 64-bit',
                  detail: 'Installs to the Start Menu, then press Ctrl+I from any app.',
                  href: DOWNLOADS.win,
                  primary: !isMac,
                },
              ].map((dl) => (
                <a
                  key={dl.id}
                  href={dl.href}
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

            <p className="mt-5 text-[12.5px] leading-relaxed text-zinc-400">
              On an Intel Mac?{' '}
              <a href={DOWNLOADS.macIntel} className="text-zinc-600 underline underline-offset-4 decoration-zinc-300 hover:text-[#0e0e10]">
                Download the Intel build
              </a>
              . The first version is not yet notarized: on macOS, right-click Nimbus and choose Open the first time;
              on Windows, choose More info, then Run anyway.{' '}
              <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="text-zinc-600 underline underline-offset-4 decoration-zinc-300 hover:text-[#0e0e10]">
                All downloads and checksums
              </a>
            </p>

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
