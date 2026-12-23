import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileText,
  Gauge,
  LayoutGrid,
  Lock,
  Menu,
  Mic,
  PanelLeft,
  Plug,
  Plus,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import pkg from '../../package.json';
import latestReleaseNotes from '../../.github/release-notes.md?raw';
import chatScreenshot from '../../docs/screenshots/chat.png?url';
import botLibraryScreenshot from '../../docs/screenshots/bot-library.png?url';
import floatingMascotScreenshot from '../../docs/screenshots/floating-mascot.png?url';
import type { MascotMood } from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { DraggableMascot } from './DraggableMascot';

const APP_VERSION = `v${pkg.version}`;

/**
 * Public landing page (GitHub Pages, or the app opened without the Electron bridge).
 * Structure: hero, live app mockup + real 1.25.0 screenshots, bot cast row, hello banner,
 * capability bento, differentiators, use cases, ready-made bots & teams, milestones,
 * security & open-source verification, plan strip, closing CTA, footer.
 */

const REPO_URL = 'https://github.com/SmtTheSE/Nimbus';
const RELEASES_URL = 'https://github.com/SmtTheSE/Nimbus/releases/latest';
// Stable file names on /releases/latest/download, so a cached page still installs the newest build.
const DOWNLOAD_BASE = 'https://github.com/SmtTheSE/Nimbus/releases/latest/download';
const DOWNLOADS = {
  macArm: `${DOWNLOAD_BASE}/Nimbus-mac-arm64.dmg`,
  macIntel: `${DOWNLOAD_BASE}/Nimbus-mac-x64.dmg`,
  win: `${DOWNLOAD_BASE}/Nimbus-win-x64.exe`,
  checksums: `${DOWNLOAD_BASE}/SHA256SUMS.txt`,
};
const SOURCE_CMD = 'git clone https://github.com/SmtTheSE/Nimbus.git && cd Nimbus && npm install && npm start';

type OsTarget = 'mac' | 'win';

function detectInitialOs(): OsTarget {
  if (typeof navigator === 'undefined') return 'mac';
  const ua = `${navigator.userAgent} ${navigator.platform || ''}`.toLowerCase();
  return ua.includes('win') ? 'win' : 'mac';
}

/* ------------------------------------------------------------------ bots ---------------------------------------------------------------- */

interface BotMessage {
  from: 'bot' | 'you';
  text: string;
}

interface Bot {
  id: string;
  templateId: string;
  name: string;
  tile: string; // tile background behind the mascot
  accent: string;
  mood: MascotMood;
  preview: string;
  needsAttention?: boolean;
  time: string;
  thread: BotMessage[];
  approval?: { title: string; destination: string; detail: string; action: string };
  working: string;
}

const BOTS: Bot[] = [
  {
    id: 'inbox',
    templateId: 'inbox-manager',
    name: 'Inbox Bot',
    tile: 'bg-pink-100/80',
    accent: '#FF4FA0',
    mood: 'approval',
    preview: 'Needs your approval',
    needsAttention: true,
    time: 'Today 8:30 AM',
    thread: [
      { from: 'bot', text: 'Morning. Went through your inbox: 41 newsletters archived, 3 replies drafted. Maya moved the design review to 3:00 and left comments on the Q4 launch doc.' },
      { from: 'you', text: 'nice. can you send Alex the updated pricing PDF?' },
      { from: 'bot', text: 'Exported q4-pricing.xlsx to a one-page PDF and wrote the email. Waiting for your OK before sending.' },
    ],
    approval: {
      title: 'Email to alex@acme.com',
      destination: 'alex@acme.com · Subject: Updated Q4 pricing (q4-pricing.pdf)',
      detail: 'Cannot be undone once sent',
      action: 'Approve',
    },
    working: 'Waiting on your approval for Alex',
  },
  {
    id: 'docs',
    templateId: 'docs-writer',
    name: 'Docs Bot',
    tile: 'bg-indigo-100/80',
    accent: '#4457E8',
    mood: 'orchestrating',
    preview: 'Launch brief ready in Google Docs',
    time: 'Today 10:12 AM',
    thread: [
      { from: 'you', text: 'turn my notes from this week into a launch brief for the team' },
      { from: 'bot', text: 'Read your notes plus the launch thread and wrote a two-page brief: goals, timeline, owners, open risks. Two dates disagreed, so I used the later one and flagged it.' },
    ],
    working: 'Writing the launch brief',
  },
  {
    id: 'files',
    templateId: 'files-keeper',
    name: 'Files Bot',
    tile: 'bg-slate-100',
    accent: '#7C8CA5',
    mood: 'success',
    preview: 'Watching ~/Downloads for new …',
    time: 'Yesterday',
    thread: [
      { from: 'you', text: 'my downloads folder is a mess' },
      { from: 'bot', text: 'Sorted 214 files into Invoices, Screenshots, Installers and Docs. 12 installers were older than 90 days, so they went to the Trash. You can still get them back.' },
    ],
    working: 'Sorting your Downloads',
  },
  {
    id: 'desk',
    templateId: 'desktop-pilot',
    name: 'Desktop Bot',
    tile: 'bg-violet-100/80',
    accent: '#7A4DFF',
    mood: 'listening',
    preview: 'Smooth glide ready · 5 move modes',
    time: 'Mon',
    thread: [
      { from: 'you', text: 'set me up for writing' },
      { from: 'bot', text: 'Chrome on the left, Notes on the right, sound muted.' },
    ],
    working: 'Arranging your windows',
  },
  {
    id: 'research',
    templateId: 'research-analyst',
    name: 'Research Bot',
    tile: 'bg-cyan-100/80',
    accent: '#12A8C4',
    mood: 'thinking',
    preview: 'Tracking 2 pages locally (0 tokens)',
    time: 'Mon',
    thread: [
      { from: 'you', text: 'find three venues for a 20 person offsite in May, under $8k' },
      { from: 'bot', text: 'Three venues under $8k, in a Sheet with prices and what is included. The cheapest one has no projector. Noted.' },
    ],
    working: 'Comparing venues under $8k',
  },
];

const TEAM_MOODS: MascotMood[] = ['idle', 'listening', 'thinking', 'orchestrating', 'approval', 'success'];

/* ------------------------------------------------------------- small parts ------------------------------------------------------------- */

const BotFace: React.FC<{ bot: Bot; size?: number; className?: string }> = ({ bot, size = 40, className = '' }) => (
  <span className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[30%] ${bot.tile} ${className}`} style={{ width: size, height: size }}>
    <CloudMascotAvatar mood={bot.mood} size={Math.round(size * 1.12)} seed={bot.templateId} bare />
  </span>
);

const SectionHead: React.FC<{ eyebrow: string; title: string; body?: string; right?: React.ReactNode }> = ({ eyebrow, title, body, right }) => (
  <div className="relative border-t border-black/[0.07] pt-6">
    <span className="absolute -top-px left-0 h-px w-3 bg-[#0a0a0a]" />
    <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
      <div className="max-w-[620px]">
        <div className="text-[13px] text-zinc-500">{eyebrow}</div>
        <h2 className="mt-3 text-[32px] font-medium leading-[1.08] tracking-[-0.025em] text-[#0a0a0a] sm:text-[40px]">{title}</h2>
        {body && <p className="mt-4 max-w-[520px] text-[15.5px] leading-[1.65] text-zinc-500">{body}</p>}
      </div>
      {right}
    </div>
  </div>
);

/** White card: mascot badge, title and one line of copy, then a small live example in a tinted well. */
const Card: React.FC<{ title: string; body: string; children?: React.ReactNode; className?: string; bot?: Bot }> = ({ title, body, children, className = '', bot }) => (
  <div className={`flex flex-col rounded-[22px] border border-black/[0.07] bg-white p-2 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition hover:shadow-[0_14px_36px_rgba(30,41,99,0.08)] ${className}`}>
    <div className="flex items-start gap-3 px-4 pb-4 pt-4">
      {bot && <BotFace bot={bot} size={38} />}
      <div>
        <h3 className="text-[18px] font-semibold tracking-[-0.015em] text-[#0a0a0a]">{title}</h3>
        <p className="mt-1 text-[14px] leading-[1.55] text-zinc-500">{body}</p>
      </div>
    </div>
    <div className="relative flex-1 rounded-[16px] bg-[#f1f5f9] p-4">{children}</div>
  </div>
);

const Panel: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={`rounded-xl border border-black/[0.06] bg-white shadow-[0_2px_8px_rgba(15,23,42,0.04)] ${className}`}>{children}</div>
);

const Tag: React.FC<{ children: React.ReactNode; tone?: 'plain' | 'amber' | 'green' }> = ({ children, tone = 'plain' }) => (
  <span
    className={`whitespace-nowrap text-[12.5px] ${
      tone === 'amber'
        ? 'font-medium text-amber-700'
        : tone === 'green'
          ? 'font-medium text-emerald-700'
          : 'text-zinc-500'
    }`}
  >
    {children}
  </span>
);

const RowList: React.FC<{ label?: string; rows: string[][]; mono?: boolean }> = ({ label, rows, mono }) => (
  <>
    {label && <div className="px-3.5 pt-3 text-[11.5px] text-zinc-400">{label}</div>}
    {rows.map(([a, b]) => (
      <div key={a} className={`flex items-center justify-between gap-3 border-b border-black/[0.05] px-3.5 py-2.5 text-[13px] last:border-0 ${mono ? 'font-mono' : ''}`}>
        <span className="font-medium">{a}</span>
        <Tag>{b}</Tag>
      </div>
    ))}
  </>
);

/* ------------------------------------------------------------------ data ---------------------------------------------------------------- */

const USE_CASES = [
  {
    bot: BOTS[0],
    tag: 'Email',
    title: 'A calm inbox by 8:30.',
    body: 'Inbox Bot reads overnight mail, archives the noise, drafts replies in your voice and sends you a two-line brief at 8:30.',
    before: 'Forty minutes of sorting mail.',
    after: 'Two lines to read, replies ready.',
    rows: [['Newsletter digest', 'Archived'], ['Invoice from Helios', 'Filed'], ['Maya: design review', 'Reply drafted']],
    note: 'Three replies are drafted. Two can go out as is; one needs your numbers.',
  },
  {
    bot: BOTS[1],
    tag: 'Documents',
    title: 'Notes in, brief out.',
    body: 'Docs Bot turns notes, sheets and email threads into briefs, reports and client-ready PDFs, formatted the way you like.',
    before: 'Copy, paste, reformat, repeat.',
    after: 'A clean draft to review.',
    rows: [['Launch notes.gdoc', 'Read'], ['q4-pricing.xlsx', 'Read'], ['Launch brief.gdoc', 'Written']],
    note: 'Brief is ready. Two dates in your notes disagreed; I flagged them.',
  },
  {
    bot: BOTS[2],
    tag: 'Files',
    title: 'Files that file themselves.',
    body: 'Files Bot sorts downloads, renames scans, and moves old files to the Trash, never deleting anything for good without asking.',
    before: 'A Downloads folder nobody opens.',
    after: 'Everything filed, nothing lost.',
    rows: [['214 files', 'Sorted'], ['Scans', 'Renamed by date'], ['Old installers', 'Moved to Trash']],
    note: 'Done. Nothing was deleted; the Trash can still restore all 12 installers.',
  },
];

const JOBS = [
  { b: BOTS[0], t: 'Inbox & Mail', d: 'Triages mail, drafts replies in your voice, and checks drafts for missing files or placeholders before sending.', rows: [['Northwind', 'Reply drafted'], ['Helios Freight', 'Invoice filed'], ['Newsletters', '38 archived']] },
  { b: BOTS[1], t: 'Docs & Meetings', d: 'Reads your calendar, pulls related docs and threads, and turns notes into clean briefs and reports.', rows: [['09:00', 'Brief ready'], ['Launch notes', '2-page doc'], ['14:00', '3 comments']] },
  { b: BOTS[2], t: 'Files & Desktop', d: 'Sorts downloads, renames scans, glides smoothly over desktop apps, and moves stale files safely to Trash.', rows: [['Downloads', '214 sorted'], ['Pricing sheet', 'Exported PDF'], ['Old installers', 'In Trash']] },
  { b: { ...BOTS[1], templateId: 'tech-lead', tile: 'bg-sky-100/80' }, t: 'Software Teams', d: 'Tech Lead + Frontend, Backend, Reviewer, QA, Security, and DevOps — each on its own git branch.', rows: [['Tech Lead', 'Split & merged'], ['Frontend + QA', 'Verified'], ['git push', 'Waits for yes']] },
];

const DIFFERENTIATORS = [
  {
    badge: 'Computer control · v1.25',
    title: 'Smooth glides with live take-over',
    nimbus: 'Pointers glide across 5 move modes (glide, jump, human, arc, slow). Move your mouse or press ⌘⇧. mid-glide to take over without stopping the job.',
    others: 'Blind teleporting clicks or locked screens you have to kill.',
  },
  {
    badge: 'History & Teams · v1.22–v1.25',
    title: '23 bots, 6 teams & full job history',
    nimbus: 'Browse 23 specialized bots and 6 teams (including Software teams on separate git branches), plus per-bot Activity logs and output Library search.',
    others: 'One generic chat window with buried scrollback.',
  },
  {
    badge: 'Guided connect · v1.23',
    title: 'Figma, GitHub & guided app sign-in',
    nimbus: 'Connect Figma via personal token or desktop server, one-click GitHub & Google Workspace, and step-by-step guided sign-in for every app.',
    others: 'Raw JSON config files and manual API keys.',
  },
  {
    badge: 'Floating cloud · v1.24',
    title: 'Acts out work & visible hand-offs',
    nimbus: 'Call ⌘I / Ctrl+I from any app, watch bots act out steps and hand work between mascots, or text them from iPhone (iMessage, Telegram, Wi-Fi).',
    others: 'Static spinner text walls you have to alt-tab between.',
  },
  {
    badge: 'Safer approvals · v1.22',
    title: 'Exact command checks before acting',
    nimbus: 'Unified permission checks across every tool show the exact command, reversibility warning, and Edit draft before sending or pushing.',
    others: 'Opaque tool names or unguarded shell execution.',
  },
  {
    badge: 'Zero extra bill · MIT',
    title: 'Account menu for Antigravity & ChatGPT',
    nimbus: 'Switch between your Antigravity (Google AI) and ChatGPT plans, check usage, or swap Google accounts right from the sidebar foot.',
    others: 'Another $20+/mo subscription or metered API key.',
  },
];

interface Milestone {
  version: string;
  tag?: string;
  title: string;
  items: string[];
}

const RELEASES_API_URL = 'https://api.github.com/repos/SmtTheSE/Nimbus/releases?per_page=10';
const RELEASES_CACHE_KEY = 'nimbus_web_releases_v1';
const RELEASES_CACHE_TTL_MS = 10 * 60 * 1000;

function parseSemver(tag: string): [number, number, number] | null {
  const m = tag.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

function stripMd(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseReleaseToMilestone(rel: {
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
}): Milestone | null {
  if (!rel || rel.draft || rel.prerelease || !rel.tag_name) return null;
  const version = rel.tag_name.startsWith('v') ? rel.tag_name : `v${rel.tag_name}`;
  if (!parseSemver(version)) return null;
  const body = typeof rel.body === 'string' ? rel.body : '';

  let section = body;
  const whatsNewMatch = body.match(/##\s+What['’]s new\s*\r?\n([\s\S]*?)(?=\r?\n##\s+|$)/i);
  if (whatsNewMatch) section = whatsNewMatch[1];

  const rawBullets = section
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[-*]\s+/.test(l))
    .map((l) => l.replace(/^[-*]\s+/, '').trim());

  const rawName = (rel.name || '').trim();
  const isGenericName = !rawName || /^nimbus\s*1$/i.test(rawName) || rawName === version || rawName === rel.tag_name;
  let title = isGenericName ? '' : rawName;

  if (!title && rawBullets[0]) {
    const boldLead = rawBullets[0].match(/^\*\*([^*]+)\*\*/);
    if (boldLead) {
      title = boldLead[1].replace(/[.:\s]+$/, '').trim();
    } else {
      const cleanedFirst = stripMd(rawBullets[0]);
      title = cleanedFirst.length > 72 ? `${cleanedFirst.slice(0, 69).trim()}…` : cleanedFirst;
    }
  }
  if (!title) title = `Nimbus 1 (${version})`;

  const cleaned = rawBullets.map(stripMd).filter(Boolean);
  const nonBoilerplate = cleaned.filter((b) => !/^includes everything from the last update/i.test(b));
  const items = (nonBoilerplate.length > 0 ? nonBoilerplate : cleaned).slice(0, 4);
  if (items.length === 0) return null;

  return { version, title, items };
}

function mergeMilestones(live: Milestone[], fallback: Milestone[]): Milestone[] {
  const newestFallback = fallback[0]?.version || 'v0.0.0';
  const newerLive = live.filter((m) => compareSemver(m.version, newestFallback) > 0);
  if (newerLive.length === 0) return fallback;
  return [
    ...newerLive.map((m, i) => (i === 0 ? { ...m, tag: 'Latest' } : { ...m, tag: undefined })),
    ...fallback.map((m) => ({ ...m, tag: undefined })),
  ];
}

const MILESTONES: Milestone[] = [
  {
    version: 'v1.25.0',
    tag: 'Latest',
    title: 'Account menu, bot history & smooth computer control',
    items: [
      'Account menu at the foot of the sidebar: view plan usage, switch between Antigravity and ChatGPT, change accounts, sign out, or open Settings.',
      'Bot history panel in the inspector: Activity lists daily jobs with outcomes and files; Library groups pages, images, links, and documents with live search.',
      'Smooth computer control: pointer glides through intermediate points across 5 move modes (glide, jump, human, arc, slow), with instant human take-over mid-glide.',
      'Fixed a rare startup lock error when the background runner was already active.',
    ],
  },
  {
    version: 'v1.24.0',
    title: 'iMessage remote, animated mascot scenes & visible hand-offs',
    items: [
      'Text Nimbus from your iPhone via iMessage on Mac (alongside Telegram and local Wi-Fi remote), with short conversational replies.',
      'The cloud mascot acts out the current step live (writing, searching, testing, flying paper planes only on verified email sends, rockets on real pushes).',
      'Watch bots hand work over in chat and above the floating cloud, plus pre-send email checks and daily follow-ups on unfinished work.',
    ],
  },
  {
    version: 'v1.23.0 – v1.23.1',
    title: 'Figma connect, guided app sign-in & real app logos',
    items: [
      'Connect Figma with a personal token or the Figma desktop app server so bots can read frames, images, comments, and versions.',
      'Guided sign-in for every app: one Continue button or numbered steps that open the right token page and verify what you paste.',
    ],
  },
  {
    version: 'v1.22.0 – v1.22.2',
    title: 'Bot gallery, software teams & safer command approvals',
    items: [
      'Redesigned Bot gallery with 23 ready-made bots and 6 teams, including Software teams (Tech Lead, Frontend, Backend, Reviewer, QA, Security, DevOps) on separate git branches.',
      'Unified command approval checks across every tool: see the exact command before running, with scoped "Always allow" rules and fewer needless prompts.',
      'Track live handoff progress across bots and jump straight to the worker conversation that needs you.',
    ],
  },
  {
    version: 'v1.21.0',
    title: 'New welcome, unified cloud & chat, resilient jobs',
    items: [
      'Redesigned guided welcome: sign in, name your bot and pick its look, test the shortcut, and add your apps.',
      'The floating cloud and Studio share one live state and message stream, automatically resuming interrupted jobs after restarts or network drops.',
    ],
  },
  {
    version: 'v1.20.0',
    title: 'Bot group chats & 12 animated cloud characters',
    items: [
      'Multi-bot team chats where the lead plans, delegates in parallel, cross-checks work, and brings back one verified answer.',
      '12 distinct cloud mascot characters with custom colors, expressive eyes, and a cleaner floating ask bar.',
    ],
  },
  {
    version: 'v1.19.0 – v1.19.23',
    title: 'ChatGPT engine support, GitHub sign-in & Google account switching',
    items: [
      'Added ChatGPT plan support with Auto routing alongside Antigravity, plus one-click GitHub MCP sign-in.',
      'Switch between connected Google accounts directly inside Nimbus and choose which bots can access each account.',
      'Auto-learning tiered memory, single-stream bot chats, and verified SHA-256 self-updates on macOS and Windows.',
    ],
  },
  {
    version: 'v1.18.0 – v1.18.1',
    title: 'Built-in Vault for logins & secure forms in chat',
    items: [
      'Local keychain-sealed Vault stores logins securely so bots can sign in via in-chat forms without seeing passwords.',
    ],
  },
  {
    version: 'v1.11.0 – v1.17.0',
    title: 'Show me guides, ⌘I floating cloud, file previews & hand-offs',
    items: [
      'Interactive "Show me" overlays over full-screen apps, screen-aware ⌘I / Ctrl+I quick launch, non-blocking follow-ups, and multi-bot hand-offs.',
    ],
  },
];

const BUNDLED_LATEST = parseReleaseToMilestone({
  tag_name: APP_VERSION,
  name: 'Nimbus 1',
  body: latestReleaseNotes,
});

const INITIAL_MILESTONES: Milestone[] = BUNDLED_LATEST && compareSemver(BUNDLED_LATEST.version, MILESTONES[0].version) > 0
  ? mergeMilestones([BUNDLED_LATEST], MILESTONES)
  : MILESTONES;

/* -------------------------------------------------------- floating companion ----------------------------------------------------------- */

interface FloatingCompanionProps {
  isMac: boolean;
  primaryHref: string;
  triedBotSwitch: boolean;
  approved: boolean;
}

/**
 * Self-contained viewport-wide draggable Nimbus companion for the landing page.
 * Drives position & tilt directly on DOM refs in requestAnimationFrame (zero React re-renders while dragging).
 */
const FloatingWebCompanion: React.FC<FloatingCompanionProps> = React.memo(({ isMac, primaryHref, triedBotSwitch, approved }) => {
  const [dismissed, setDismissed] = useState(false);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [triedDrag, setTriedDrag] = useState(false);
  const [popoverSide, setPopoverSide] = useState<{ left: boolean; above: boolean }>({ left: true, above: true });

  const wrapperRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const hasCustomPosRef = useRef(false);
  const posRef = useRef<{ x: number; y: number }>({
    x: typeof window !== 'undefined' ? Math.max(16, window.innerWidth - 78) : 24,
    y: typeof window !== 'undefined' ? Math.max(16, window.innerHeight - 78) : 24,
  });

  const dragRef = useRef({
    active: false,
    moved: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    latestClientX: 0,
    latestClientY: 0,
    prevFrameX: 0,
    startX: 0,
    startY: 0,
    tilt: 0,
    rafId: null as number | null,
  });

  const applyPos = (x: number, y: number, animate: boolean) => {
    const el = wrapperRef.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 320ms cubic-bezier(0.34, 1.4, 0.64, 1)' : 'none';
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  };

  const applyTilt = (scale: number, tiltDeg: number, animate: boolean) => {
    const el = tiltRef.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 220ms cubic-bezier(0.34, 1.4, 0.64, 1)' : 'none';
    el.style.transform = `scale(${scale}) rotate(${tiltDeg.toFixed(2)}deg)`;
  };

  useEffect(() => {
    const p = posRef.current;
    applyPos(p.x, p.y, false);
    const keepInViewport = () => {
      const next = hasCustomPosRef.current
        ? {
            x: Math.max(12, Math.min(window.innerWidth - 78, posRef.current.x)),
            y: Math.max(12, Math.min(window.innerHeight - 78, posRef.current.y)),
          }
        : {
            x: Math.max(16, window.innerWidth - 78),
            y: Math.max(16, window.innerHeight - 78),
          };
      posRef.current = next;
      applyPos(next.x, next.y, false);
    };
    window.addEventListener('resize', keepInViewport);
    return () => {
      window.removeEventListener('resize', keepInViewport);
      if (dragRef.current.rafId !== null) cancelAnimationFrame(dragRef.current.rafId);
    };
  }, []);

  if (dismissed) return null;

  const stopRaf = () => {
    if (dragRef.current.rafId !== null) {
      cancelAnimationFrame(dragRef.current.rafId);
      dragRef.current.rafId = null;
    }
  };

  const stepFrame = () => {
    const s = dragRef.current;
    if (!s.active) {
      s.rafId = null;
      return;
    }
    if (s.moved) {
      const dx = s.latestClientX - s.startClientX;
      const dy = s.latestClientY - s.startClientY;
      const vx = s.latestClientX - s.prevFrameX;
      s.prevFrameX = s.latestClientX;
      s.tilt = s.tilt * 0.65 + Math.max(-12, Math.min(12, vx * 0.55)) * 0.35;
      const nextX = Math.max(12, Math.min(window.innerWidth - 96, s.startX + dx));
      const nextY = Math.max(12, Math.min(window.innerHeight - 96, s.startY + dy));
      posRef.current = { x: nextX, y: nextY };
      applyPos(nextX, nextY, false);
      applyTilt(1.06, s.tilt, false);
    }
    s.rafId = requestAnimationFrame(stepFrame);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    stopRaf();
    // Freeze any in-flight snap transition at its real visual position
    if (wrapperRef.current) {
      try {
        const raw = window.getComputedStyle(wrapperRef.current).transform;
        if (raw && raw !== 'none') {
          const m = new DOMMatrixReadOnly(raw);
          if (Number.isFinite(m.m41) && Number.isFinite(m.m42)) {
            posRef.current = { x: m.m41, y: m.m42 };
          }
        }
      } catch {
        /* ignore */
      }
      applyPos(posRef.current.x, posRef.current.y, false);
    }
    const s = dragRef.current;
    s.active = true;
    s.moved = false;
    s.pointerId = e.pointerId;
    s.startClientX = e.clientX;
    s.startClientY = e.clientY;
    s.latestClientX = e.clientX;
    s.latestClientY = e.clientY;
    s.prevFrameX = e.clientX;
    s.startX = posRef.current.x;
    s.startY = posRef.current.y;
    s.tilt = 0;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    s.rafId = requestAnimationFrame(stepFrame);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = dragRef.current;
    if (!s.active) return;
    s.latestClientX = e.clientX;
    s.latestClientY = e.clientY;
    if (!s.moved && Math.hypot(e.clientX - s.startClientX, e.clientY - s.startClientY) > 4) {
      s.moved = true;
      s.prevFrameX = e.clientX;
      setDragging(true);
      setOpen(false);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const s = dragRef.current;
    if (!s.active) return;
    s.active = false;
    stopRaf();
    try {
      if (e.currentTarget.hasPointerCapture(s.pointerId)) {
        e.currentTarget.releasePointerCapture(s.pointerId);
      }
    } catch {
      /* ignore */
    }
    setDragging(false);
    applyTilt(1, 0, true);
    if (s.moved) {
      if (!cancelled) {
        hasCustomPosRef.current = true;
        setTriedDrag(true);
        const maxX = Math.max(12, window.innerWidth - 96);
        const maxY = Math.max(12, window.innerHeight - 96);
        const cur = posRef.current;
        const snapped = {
          x: cur.x <= 36 ? 16 : maxX - cur.x <= 24 ? maxX - 8 : Math.round(cur.x),
          y: cur.y <= 36 ? 16 : maxY - cur.y <= 24 ? maxY - 8 : Math.round(cur.y),
        };
        posRef.current = snapped;
        applyPos(snapped.x, snapped.y, true);
      }
    } else if (!cancelled) {
      setPopoverSide({
        left: posRef.current.x > window.innerWidth / 2,
        above: posRef.current.y > window.innerHeight / 2,
      });
      setOpen((o) => !o);
    }
  };

  const doneCount = [triedDrag, triedBotSwitch, approved].filter(Boolean).length;

  return (
    <div
      ref={wrapperRef}
      style={{
        position: 'fixed',
        left: 0,
        top: 0,
        zIndex: 60,
        willChange: dragging ? 'transform' : undefined,
      }}
      className="hidden select-none sm:block"
    >
      {open && !dragging && (
        <div
          style={{
            position: 'absolute',
            [popoverSide.left ? 'right' : 'left']: 0,
            [popoverSide.above ? 'bottom' : 'top']: 88,
          }}
          className="animate-nimbus-hud-in w-[272px] rounded-2xl border border-black/[0.08] bg-white/95 p-4 text-left shadow-[0_20px_50px_rgba(15,23,42,0.16)] backdrop-blur-xl"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CloudMascotAvatar mood={doneCount === 3 ? 'success' : 'speaking'} size={24} bare />
              <span className="text-[13px] font-semibold text-[#0a0a0a]">Try Nimbus right here</span>
            </div>
            <button
              type="button"
              aria-label="Hide floating preview"
              onClick={() => setDismissed(true)}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-zinc-500">
            Drag me to any corner of your screen — just like the floating desktop companion on macOS &amp; Windows.
          </p>
          <div className="mt-3 space-y-1.5 text-[12px]">
            {[
              { label: 'Drag Nimbus anywhere on screen', done: triedDrag },
              { label: 'Switch a bot in the live preview', done: triedBotSwitch },
              { label: 'Approve an action in the preview', done: approved },
            ].map((stepItem) => (
              <div key={stepItem.label} className="flex items-center gap-2">
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                    stepItem.done ? 'bg-emerald-500 text-white' : 'border border-zinc-300 bg-white'
                  }`}
                >
                  {stepItem.done && <Check className="h-2.5 w-2.5 stroke-[2.5]" />}
                </span>
                <span className={stepItem.done ? 'text-zinc-400 line-through' : 'text-zinc-700'}>
                  {stepItem.label}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-black/[0.06] pt-3">
            <span className="text-[11px] font-medium text-zinc-400">{doneCount}/3 tried</span>
            <a
              href={primaryHref}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0a0a0a] px-3 py-1.5 text-[12px] font-medium text-white transition hover:bg-zinc-800"
            >
              <Download className="h-3 w-3" />
              {isMac ? 'Get for Mac' : 'Get for Windows'}
            </a>
          </div>
        </div>
      )}

      <div
        ref={tiltRef}
        role="button"
        tabIndex={0}
        aria-label="Drag Nimbus anywhere on screen or click for interactive tour"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => onPointerUp(e, false)}
        onPointerCancel={(e) => onPointerUp(e, true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
        style={{ touchAction: 'none' }}
        className={`group relative flex h-[64px] w-[64px] items-center justify-center rounded-full ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {!open && !dragging && !triedDrag && (
          <span className="pointer-events-none absolute -top-7 right-0 whitespace-nowrap rounded-md border border-black/[0.08] bg-white/95 px-2 py-0.5 text-[11px] font-medium text-zinc-600 opacity-0 shadow-sm transition group-hover:opacity-100">
            Drag me anywhere
          </span>
        )}
        <CloudMascotAvatar
          mood={dragging ? 'speaking' : triedDrag ? 'success' : 'idle'}
          size={60}
          interactive
          hovered={dragging}
        />
      </div>
    </div>
  );
});

/* ------------------------------------------------------------------ page ---------------------------------------------------------------- */

export const WebInstallPage: React.FC = () => {
  const [os, setOs] = useState<OsTarget>(detectInitialOs);
  const [botIdx, setBotIdx] = useState(0);
  const [approved, setApproved] = useState<null | 'sent' | 'review' | 'denied'>(null);
  const [copied, setCopied] = useState(false);
  const [teamTick, setTeamTick] = useState(0);
  const [castMoved, setCastMoved] = useState(false);
  const [castResetKey, setCastResetKey] = useState(0);
  const [draggingBotId, setDraggingBotId] = useState<string | null>(null);
  const [bannerDragged, setBannerDragged] = useState(false);
  const [bannerDragging, setBannerDragging] = useState(false);
  const [cardDragged, setCardDragged] = useState(false);
  const [cardDragging, setCardDragging] = useState(false);
  const [triedBotSwitch, setTriedBotSwitch] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('product');
  const [showAllMilestones, setShowAllMilestones] = useState(false);
  const [milestones, setMilestones] = useState<Milestone[]>(INITIAL_MILESTONES);
  const [mockupNote, setMockupNote] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'interactive' | 'studio' | 'library' | 'mascot'>('interactive');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [activeEngine, setActiveEngine] = useState<'antigravity' | 'chatgpt'>('antigravity');
  const [inspectorTab, setInspectorTab] = useState<null | 'history' | 'apps'>(null);
  const [historyView, setHistoryView] = useState<'activity' | 'library'>('activity');
  const castStageRef = useRef<HTMLDivElement>(null);
  const bannerStageRef = useRef<HTMLDivElement>(null);
  const floatingCardRef = useRef<HTMLDivElement>(null);

  const isMac = os === 'mac';
  const bot = BOTS[botIdx];
  const primaryHref = isMac ? DOWNLOADS.macArm : DOWNLOADS.win;
  const shortcut = isMac ? '⌘I' : 'Ctrl+I';
  const displayVersion =
    milestones[0]?.version && compareSemver(milestones[0].version, APP_VERSION) > 0
      ? milestones[0].version
      : APP_VERSION;

  useEffect(() => setApproved(null), [botIdx]);
  useEffect(() => {
    const t = window.setInterval(() => setTeamTick((m) => m + 1), 2400);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    let cancelled = false;
    const applyLive = (live: Milestone[]) => {
      if (!cancelled && live.length > 0) {
        setMilestones(mergeMilestones(live, INITIAL_MILESTONES));
      }
    };
    try {
      const cachedRaw = window.sessionStorage?.getItem(RELEASES_CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw) as { ts?: number; items?: Milestone[] };
        if (cached.ts && Date.now() - cached.ts < RELEASES_CACHE_TTL_MS && Array.isArray(cached.items)) {
          applyLive(cached.items);
          return;
        }
      }
    } catch {
      // ignore storage errors
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    fetch(RELEASES_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller?.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!Array.isArray(data)) return;
        const parsed = data.map(parseReleaseToMilestone).filter((m): m is Milestone => m !== null);
        if (parsed.length === 0) return;
        try {
          window.sessionStorage?.setItem(RELEASES_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: parsed }));
        } catch {
          // ignore storage quota errors
        }
        applyLive(parsed);
      })
      .catch(() => {
        // silent fallback to static MILESTONES on network/rate-limit errors
      });
    return () => {
      cancelled = true;
      controller?.abort();
    };
  }, []);
  useEffect(() => {
    const ids = ['product', 'why', 'bots', 'milestones', 'security', 'download'];
    const els = ids.map((id) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    if (!els.length || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) setActiveSection(visible[0].target.id);
      },
      { rootMargin: '-20% 0px -60% 0px', threshold: 0 },
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const selectBot = (idx: number) => {
    setBotIdx(idx);
    setTriedBotSwitch(true);
  };

  const copySource = async () => {
    try {
      await navigator.clipboard.writeText(SOURCE_CMD);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable: nothing to do
    }
  };

  const jobCard = (j: (typeof JOBS)[number]) => (
    <div key={j.t} className="flex flex-col rounded-[22px] border border-black/[0.07] bg-white p-2 transition hover:shadow-[0_14px_36px_rgba(30,41,99,0.08)]">
      <div className="flex items-center gap-3 px-4 pt-4">
        <BotFace bot={j.b} size={40} />
        <h3 className="text-[18px] font-semibold tracking-[-0.015em]">{j.t}</h3>
      </div>
      <p className="px-4 pb-4 pt-2.5 text-[14px] leading-[1.55] text-zinc-500">{j.d}</p>
      <div className="mt-auto rounded-[16px] bg-[#f1f5f9] p-3">
        <Panel className="py-0.5">
          <RowList rows={j.rows} />
        </Panel>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f8f8f6] text-[#0a0a0a] selection:bg-[#0a0a0a] selection:text-white">
      {/* NAV */}
      <header className="sticky top-0 z-40 border-b border-black/[0.04] bg-[#f8f8f6]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between px-5 sm:px-6">
          <a href="#top" className="flex items-center gap-2">
            <CloudMascotAvatar mood="idle" size={30} />
            <span className="text-[16px] font-semibold tracking-[-0.02em]">Nimbus</span>
          </a>
          <nav className="hidden items-center gap-7 text-[14px] text-zinc-500 md:flex">
            {[
              ['product', 'Product', '#product'],
              ['why', 'Why Nimbus', '#why'],
              ['bots', 'Bots', '#bots'],
              ['milestones', 'Milestones', '#milestones'],
              ['security', 'Security', '#security'],
            ].map(([id, label, href]) => (
              <a
                key={id}
                href={href}
                className={`transition hover:text-[#0a0a0a] ${activeSection === id ? 'font-medium text-[#0a0a0a]' : ''}`}
              >
                {label}
              </a>
            ))}
            <a href={`${REPO_URL}#readme`} target="_blank" rel="noreferrer" className="transition hover:text-[#0a0a0a]">Docs</a>
          </nav>
          <div className="flex items-center gap-3 sm:gap-5">
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="hidden text-[14px] text-zinc-500 transition hover:text-[#0a0a0a] sm:inline">
              GitHub
            </a>
            <a href="#download" className="rounded-full bg-[#0a0a0a] px-4 py-2 text-[14px] font-medium text-white transition hover:bg-zinc-800">
              Download
            </a>
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((o) => !o)}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-black/[0.1] bg-white text-[#0a0a0a] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>
        {mobileMenuOpen && (
          <nav className="border-t border-black/[0.06] bg-[#f8f8f6] px-5 py-4 md:hidden">
            <div className="flex flex-col gap-3 text-[15px] text-zinc-600">
              {[
                ['Product', '#product'],
                ['Why Nimbus', '#why'],
                ['Bots', '#bots'],
                ['Milestones', '#milestones'],
                ['Security', '#security'],
              ].map(([label, href]) => (
                <a
                  key={label}
                  href={href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-1 font-medium text-[#0a0a0a]"
                >
                  {label}
                </a>
              ))}
              <div className="mt-1 flex items-center gap-4 border-t border-black/[0.06] pt-3 text-[14px]">
                <a href={`${REPO_URL}#readme`} target="_blank" rel="noreferrer" className="text-zinc-600">Docs</a>
                <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="text-zinc-600">Releases</a>
                <a href={REPO_URL} target="_blank" rel="noreferrer" className="text-zinc-600">GitHub</a>
              </div>
            </div>
          </nav>
        )}
      </header>

      <main id="top">
        {/* HERO */}
        <section className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pt-14 sm:px-6 sm:pt-20" id="product">
          <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
            <span className="font-semibold uppercase tracking-[0.08em]">Nimbus Bot</span>
            <span className="text-zinc-300">/</span>
            <span className="text-zinc-500">For Antigravity, Google AI &amp; ChatGPT plans</span>
          </div>
          <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[1.4fr_1fr] lg:gap-16">
            <div>
              <h1 className="text-[46px] font-medium leading-[1.02] tracking-[-0.035em] sm:text-[68px]">
                Your AI plan,
                <br className="hidden sm:block" /> now with a bot that acts.
              </h1>
              <div className="mt-8 flex flex-wrap items-center gap-2.5">
                <a href={primaryHref} className="inline-flex items-center gap-2 rounded-full bg-[#0a0a0a] px-5 py-2.5 text-[15px] font-medium text-white transition hover:bg-zinc-800">
                  <Download className="h-4 w-4" />
                  {isMac ? 'Download for Mac' : 'Download for Windows'}
                </a>
                <a href={REPO_URL} target="_blank" rel="noreferrer" className="rounded-full border border-black/[0.12] bg-white px-5 py-2.5 text-[15px] font-medium transition hover:bg-zinc-50">
                  View on GitHub
                </a>
              </div>
              <div className="mt-3 text-[12.5px] text-zinc-400">
                {isMac ? (
                  <>
                    Apple Silicon ·{' '}
                    <a href={DOWNLOADS.macIntel} className="underline decoration-zinc-300 underline-offset-4 hover:text-[#0a0a0a]">
                      Intel
                    </a>{' '}
                    · macOS 11+ ·{' '}
                  </>
                ) : (
                  'Windows 10 and 11, 64-bit · '
                )}
                <button type="button" onClick={() => setOs(isMac ? 'win' : 'mac')} className="cursor-pointer underline decoration-zinc-300 underline-offset-4 hover:text-[#0a0a0a]">
                  {isMac ? 'Windows' : 'macOS'}
                </button>
                {' · '}
                <a href="#milestones" className="font-mono text-zinc-500 transition hover:text-[#0a0a0a]">
                  {displayVersion}
                </a>
              </div>
            </div>
            <p className="text-[19px] leading-[1.55] text-zinc-500 lg:pt-3">
              <span className="text-[#0a0a0a]">Nimbus turns your Antigravity or ChatGPT sign-in into desktop bots.</span> They answer
              mail, write documents, tidy files and drive your apps, and can ask you before anything important goes out. No API
              keys, no extra bill.
            </p>
          </div>

          {/* APP MOCKUP + REAL 1.25.0 SCREENSHOTS */}
          <div className="mt-14 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-black/[0.08] bg-white p-1 shadow-[0_2px_8px_rgba(15,23,42,0.04)]" role="tablist" aria-label="App preview mode">
              {[
                ['interactive', 'Interactive demo'],
                ['studio', 'Studio & approvals'],
                ['library', 'Bot library (23 bots)'],
                ['mascot', 'Floating mascot'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={previewMode === id}
                  onClick={() => setPreviewMode(id as typeof previewMode)}
                  className={`cursor-pointer rounded-full px-3.5 py-1.5 text-[13px] font-medium transition ${
                    previewMode === id ? 'bg-[#0a0a0a] text-white' : 'text-zinc-600 hover:text-[#0a0a0a]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[12.5px] text-zinc-500">
              {previewMode === 'interactive'
                ? 'Click a bot, open Account at bottom-left, or open the inspector grid at top-right'
                : 'Unmodified desktop screenshot captured from Nimbus 1.25.0'}
            </span>
          </div>

          {previewMode !== 'interactive' ? (
            <div className="mt-4 overflow-hidden rounded-[28px] border border-black/[0.08] bg-white p-2 shadow-[0_30px_80px_rgba(15,23,42,0.08)] sm:p-3">
              <img
                src={
                  previewMode === 'studio'
                    ? chatScreenshot
                    : previewMode === 'library'
                      ? botLibraryScreenshot
                      : floatingMascotScreenshot
                }
                alt={
                  previewMode === 'studio'
                    ? 'Nimbus 1.25.0 Studio chat with Inbox Bot, sidebar Account menu, and Waiting for your yes approval card'
                    : previewMode === 'library'
                      ? 'Nimbus 1.25.0 Bot library showing 23 ready-made bots and 6 teams'
                      : 'Nimbus 1.25.0 Floating cloud mascot with its quick ask bar'
                }
                className="w-full rounded-[20px] border border-black/[0.06] object-cover"
              />
            </div>
          ) : (
          <div className="mt-4 overflow-hidden rounded-[28px] border border-black/[0.08] bg-white shadow-[0_30px_80px_rgba(15,23,42,0.08)]">
            <div className="grid min-h-[580px] grid-cols-1 md:grid-cols-[276px_1fr]">
              <aside className="relative hidden flex-col border-r border-black/[0.06] bg-zinc-50/80 md:flex">
                <div className="space-y-1 px-2.5 pt-4">
                  {BOTS.map((b, i) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => selectBot(i)}
                      className={`flex w-full cursor-pointer items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left transition ${botIdx === i ? 'bg-zinc-200/75' : 'hover:bg-zinc-100'}`}
                    >
                      <span className="relative shrink-0">
                        <BotFace bot={b} size={34} />
                        {b.needsAttention && !approved && (
                          <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-zinc-50 bg-amber-500" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-medium text-[#0a0a0a]">{b.name}</span>
                        <span className="block truncate text-[12px] text-zinc-500">
                          {b.id === 'inbox' && approved ? (approved === 'sent' ? 'Sent reply to Alex' : approved === 'denied' ? 'Cancelled draft' : 'Editing draft') : b.preview}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                <div className="mt-auto space-y-1 border-t border-black/[0.06] px-2.5 py-2.5 text-[13.5px] text-zinc-700">
                  <button
                    type="button"
                    onClick={() => setMockupNote('Browse 23 ready-made bots & 6 teams in the Bot library, add from a link, or create your own.')}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-zinc-100 hover:text-[#0a0a0a]"
                  >
                    <Plus className="h-4 w-4 text-zinc-500" /> New bot
                  </button>
                  <div className="relative flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => setAccountMenuOpen((v) => !v)}
                      aria-expanded={accountMenuOpen}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition hover:bg-zinc-100"
                    >
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#0a0a0a] text-[12px] font-semibold text-white">
                        A
                      </span>
                      <span className="truncate text-[13px] font-medium text-[#0a0a0a]">
                        {activeEngine === 'antigravity' ? 'alex@gmail.com' : 'ChatGPT Plus'}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label="Theme preview note"
                      onClick={() => setMockupNote('Nimbus switches smoothly between light and dark themes across Studio and the floating cloud.')}
                      className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-[#0a0a0a]"
                    >
                      <Sun className="h-4 w-4" />
                    </button>

                    {accountMenuOpen && (
                      <div className="absolute bottom-full left-0 z-20 mb-2 w-64 rounded-2xl border border-black/[0.08] bg-white p-1.5 text-[12.5px] shadow-[0_18px_40px_rgba(15,23,42,0.14)]">
                        <div className="flex items-center justify-between rounded-xl px-2.5 py-2 text-zinc-700">
                          <span className="inline-flex items-center gap-2">
                            <Gauge className="h-3.5 w-3.5 text-zinc-400" />
                            <span>{activeEngine === 'antigravity' ? 'Google AI Pro' : 'ChatGPT Plus'}</span>
                          </span>
                          <span className="tabular-nums text-zinc-400">18% used</span>
                        </div>
                        <div className="mx-2 my-1 border-t border-black/[0.06]" />
                        {[
                          { id: 'antigravity' as const, label: 'alex@gmail.com', engine: 'Antigravity' },
                          { id: 'chatgpt' as const, label: 'alex@acme.com', engine: 'ChatGPT' },
                        ].map((acc) => (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => {
                              setActiveEngine(acc.id);
                              setAccountMenuOpen(false);
                              setMockupNote(`Switched bots to ${acc.engine} (${acc.label}) — no API keys needed.`);
                            }}
                            className="flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left hover:bg-zinc-100"
                          >
                            <span className="min-w-0">
                              <span className="block truncate font-medium text-[#0a0a0a]">{acc.label}</span>
                              <span className="block text-[11px] text-zinc-400">{acc.engine}</span>
                            </span>
                            {activeEngine === acc.id && <Check className="h-3.5 w-3.5 text-[#0a0a0a]" />}
                          </button>
                        ))}
                        <div className="mx-2 my-1 border-t border-black/[0.06]" />
                        <button
                          type="button"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            setMockupNote('Settings lets you configure Permissions (Always / Ask / Never), Connected apps, Phone remote, and Vault.');
                          }}
                          className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-zinc-700 hover:bg-zinc-100"
                        >
                          <Settings className="h-3.5 w-3.5 text-zinc-400" />
                          <span>Settings · Connected apps · Vault</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </aside>

              <div className="flex min-w-0 flex-1">
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-center justify-between px-4 pt-4 sm:px-5">
                    <div className="flex gap-1.5 md:hidden">
                      {BOTS.map((b, i) => (
                        <button key={b.id} type="button" onClick={() => selectBot(i)} className={`cursor-pointer rounded-xl p-0.5 ${botIdx === i ? 'ring-2 ring-black/10' : ''}`}>
                          <BotFace bot={b} size={30} />
                        </button>
                      ))}
                    </div>
                    <span className="hidden items-center gap-2.5 md:flex">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full border border-black/[0.08] text-zinc-500">
                        <PanelLeft className="h-4 w-4" />
                      </span>
                      <span className="inline-flex items-center gap-2 rounded-full bg-zinc-100/90 py-1 pl-1.5 pr-3">
                        <BotFace bot={bot} size={22} />
                        <span className="text-[14px] font-medium text-[#0a0a0a]">{bot.name}</span>
                      </span>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setMockupNote('New topic archives the current conversation to memory and opens a clean context window.')}
                        className="hidden cursor-pointer items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[12.5px] font-medium text-zinc-600 transition hover:bg-zinc-50 hover:text-[#0a0a0a] sm:inline-flex"
                      >
                        <Sparkles className="h-3.5 w-3.5" /> New topic
                      </button>
                      <button
                        type="button"
                        aria-label="Toggle bot inspector"
                        aria-pressed={inspectorTab !== null}
                        onClick={() => setInspectorTab((t) => (t ? null : 'history'))}
                        className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border transition ${
                          inspectorTab
                            ? 'border-sky-200 bg-sky-50 text-sky-700'
                            : 'border-black/[0.08] text-zinc-500 hover:bg-zinc-50 hover:text-[#0a0a0a]'
                        }`}
                      >
                        <LayoutGrid className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 text-center text-[12.5px] text-zinc-400">{bot.time}</div>
                  <div key={bot.id} className="flex-1 space-y-4 px-4 py-4 sm:px-5">
                    {bot.thread.map((m, i) => (
                      <div key={i} className={`flex animate-nimbus-msg-in ${m.from === 'you' ? 'justify-end' : 'justify-start'}`} style={{ animationDelay: `${i * 120}ms` }}>
                        <div className={`max-w-[540px] rounded-2xl px-4 py-2.5 text-[14.5px] leading-[1.5] ${m.from === 'you' ? 'bg-[#0b6dff] text-white' : 'bg-zinc-100 text-[#0a0a0a]'}`}>
                          {m.text}
                        </div>
                      </div>
                    ))}
                    {bot.approval && (
                      <div className="max-w-[390px] animate-nimbus-msg-in rounded-3xl border border-black/[0.08] bg-white p-4 shadow-[0_10px_30px_rgba(15,23,42,0.07)]">
                        <div className="flex items-center justify-between gap-2 text-[12px] text-zinc-400">
                          <span className="inline-flex items-center gap-1.5">
                            <ShieldAlert className="h-3.5 w-3.5" /> Waiting for your yes
                          </span>
                          <span className="tabular-nums">expires in 30m</span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-[14.5px] font-medium text-[#0a0a0a]">{bot.approval.title}</span>
                          <span className="rounded-full border border-black/[0.08] px-2 py-0.5 text-[11px] font-medium text-zinc-500">Send</span>
                        </div>
                        <div className="mt-2 rounded-xl border border-black/[0.06] bg-zinc-50 px-3 py-2 font-mono text-[11.5px] text-zinc-700">
                          {bot.approval.destination}
                        </div>
                        <div className="mt-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11.5px] font-medium text-rose-700">
                            <AlertTriangle className="h-3 w-3" /> {bot.approval.detail}
                          </span>
                        </div>
                        {approved ? (
                          <div className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-emerald-700">
                            <Check className="h-4 w-4" />
                            {approved === 'sent' ? 'Sent. Read back in Gmail Sent folder.' : approved === 'denied' ? 'Okay, nothing was sent.' : 'Opened the draft for you to edit.'}
                          </div>
                        ) : (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            <button type="button" onClick={() => setApproved('sent')} className="cursor-pointer rounded-full bg-[#0a0a0a] px-3.5 py-1.5 text-[12.5px] font-medium text-white">
                              {bot.approval.action}
                            </button>
                            <button type="button" onClick={() => setApproved('review')} className="cursor-pointer rounded-full border border-black/[0.1] px-3 py-1.5 text-[12.5px] font-medium text-[#0a0a0a]">
                              Edit draft
                            </button>
                            <button type="button" onClick={() => setApproved('sent')} className="cursor-pointer rounded-full border border-black/[0.1] px-3 py-1.5 text-[12.5px] font-medium text-[#0a0a0a]">
                              Always allow
                            </button>
                            <button type="button" onClick={() => setApproved('denied')} className="cursor-pointer rounded-full border border-black/[0.1] px-3 py-1.5 text-[12.5px] font-medium text-rose-600 hover:bg-rose-50">
                              Deny
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex items-center gap-2 text-[13px] text-zinc-400">
                      <CloudMascotAvatar mood={bot.mood === 'success' ? 'success' : 'orchestrating'} size={26} seed={bot.templateId} bare />
                      {bot.working}
                    </div>
                    {mockupNote && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-black/[0.07] bg-zinc-50 px-3.5 py-2 text-[12.5px] text-zinc-600">
                        <span>{mockupNote}</span>
                        <button
                          type="button"
                          onClick={() => setMockupNote(null)}
                          aria-label="Dismiss tip"
                          className="shrink-0 cursor-pointer text-zinc-400 hover:text-[#0a0a0a]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="px-4 pb-4 sm:px-5">
                    <div className="mx-auto flex max-w-[640px] items-center gap-3 rounded-full border border-black/[0.08] bg-white px-4 py-2 shadow-[0_6px_20px_rgba(15,23,42,0.06)]">
                      <Plus className="h-4 w-4 text-zinc-500" />
                      <span className="flex-1 text-[14px] text-zinc-400">Send a message</span>
                      <Mic className="h-4 w-4 text-zinc-500" />
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#7fb2f5] text-white">
                        <ArrowUp className="h-4 w-4" />
                      </span>
                    </div>
                  </div>
                </div>

                {inspectorTab && (
                  <div className="hidden w-[290px] shrink-0 flex-col border-l border-black/[0.06] bg-zinc-50/50 p-4 lg:flex">
                    <div className="flex items-center justify-between">
                      <div className="flex gap-3 text-[12.5px] font-medium">
                        {[
                          ['apps', 'Apps'],
                          ['history', 'History'],
                        ].map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setInspectorTab(id as 'apps' | 'history')}
                            className={`cursor-pointer border-b-2 pb-1 transition ${
                              inspectorTab === id ? 'border-[#0a0a0a] text-[#0a0a0a]' : 'border-transparent text-zinc-400 hover:text-zinc-700'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setInspectorTab(null)}
                        aria-label="Close inspector"
                        className="cursor-pointer rounded-full p-1 text-zinc-400 hover:bg-zinc-200/60 hover:text-[#0a0a0a]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {inspectorTab === 'history' ? (
                      <div className="mt-3 space-y-3">
                        <div className="flex gap-3 border-b border-black/[0.06] text-[12px] font-medium">
                          {(['activity', 'library'] as const).map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() => setHistoryView(v)}
                              className={`cursor-pointer border-b-2 pb-1.5 capitalize ${
                                historyView === v ? 'border-[#0a0a0a] text-[#0a0a0a]' : 'border-transparent text-zinc-400'
                              }`}
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-[12px] text-zinc-400 ring-1 ring-black/[0.06]">
                          <Search className="h-3 w-3" />
                          <span>{historyView === 'activity' ? 'Search past work' : 'Search files'}</span>
                        </div>
                        {historyView === 'activity' ? (
                          <div className="space-y-2.5 text-[12px]">
                            <div className="text-[11px] font-medium text-zinc-400">Today</div>
                            {[
                              { title: 'Summarize today’s inbox', status: 'Done · 8:30 AM', files: '1 file' },
                              { title: 'Export Q4 pricing PDF', status: 'Waiting for you', files: 'q4-pricing.pdf' },
                            ].map((job) => (
                              <div key={job.title} className="rounded-xl border border-black/[0.06] bg-white p-2.5">
                                <div className="font-medium text-[#0a0a0a]">{job.title}</div>
                                <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-500">
                                  <span>{job.status}</span>
                                  <span>{job.files}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                            {[
                              { name: 'q4-pricing.pdf', meta: 'Today' },
                              { name: 'Launch brief', meta: 'Report' },
                              { name: 'venues.xlsx', meta: 'Mon' },
                              { name: 'wireframe.png', meta: 'Mon' },
                            ].map((item) => (
                              <div key={item.name} className="rounded-xl border border-black/[0.06] bg-white p-2">
                                <div className="flex h-12 items-center justify-center rounded-lg bg-zinc-100 text-zinc-400">
                                  <FileText className="h-4 w-4" />
                                </div>
                                <div className="mt-1.5 truncate font-medium text-[#0a0a0a]">{item.name}</div>
                                <div className="text-[10.5px] text-zinc-400">{item.meta}</div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="mt-3 space-y-2 text-[12px]">
                        <div className="text-[11px] text-zinc-400">Connected apps for {bot.name}</div>
                        {[
                          ['Gmail & Calendar', 'Connected'],
                          ['Figma', 'Token / desktop'],
                          ['GitHub', 'Connected'],
                          ['Google Drive', 'Connected'],
                        ].map(([app, stateLabel]) => (
                          <div key={app} className="flex items-center justify-between rounded-xl border border-black/[0.06] bg-white px-3 py-2">
                            <span className="inline-flex items-center gap-2 font-medium text-[#0a0a0a]">
                              <Plug className="h-3.5 w-3.5 text-zinc-400" />
                              {app}
                            </span>
                            <span className="text-[11px] font-medium text-emerald-700">{stateLabel}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
          )}
        </section>

        {/* TEAMMATES */}
        <section className="mx-auto max-w-[1240px] px-5 pt-28 sm:px-6">
          <div className="relative border-t border-black/[0.07] pt-12">
            <span className="absolute -top-px left-0 h-px w-3 bg-[#0a0a0a]" />
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.4fr_1fr] lg:gap-16">
              <h2 className="text-[38px] font-medium leading-[1.06] tracking-[-0.03em] sm:text-[52px]">
                One bot per job.
                <br className="hidden sm:block" /> As many as you need.
              </h2>
              <div className="space-y-4 text-[17px] leading-[1.6] text-zinc-500">
                <p>
                  <span className="text-[#0a0a0a]">Call one up with {shortcut} from any app.</span> Ask something, hand over a chore, or
                  drop a file on it, then get back to what you were doing.
                </p>
                <p>Each bot keeps its own thread and memory, finishes the whole chore, and only pings you for a yes or with the result.</p>
              </div>
            </div>
            <div
              ref={castStageRef}
              className="relative mt-10 rounded-[24px] border border-dashed border-black/[0.08] bg-white/60 px-6 pb-8 pt-6"
            >
              <div className="mb-6 flex items-center justify-between gap-3 text-[12.5px] text-zinc-400">
                <span>Grab &amp; drag any bot around — click to preview its thread above</span>
                {castMoved && (
                  <button
                    type="button"
                    onClick={() => {
                      setCastResetKey((k) => k + 1);
                      setCastMoved(false);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-0.5 text-[11.5px] font-medium text-zinc-600 transition hover:text-[#0a0a0a]"
                  >
                    <RotateCcw className="h-3 w-3" /> Reset
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-end justify-center gap-6 sm:justify-around sm:gap-8">
                {BOTS.map((b, i) => {
                  const isDragged = draggingBotId === b.id;
                  return (
                    <DraggableMascot
                      key={b.id}
                      mode="free"
                      boundsRef={castStageRef}
                      resetKey={castResetKey}
                      ariaLabel={`Drag ${b.name}`}
                      onDragStart={() => {
                        setDraggingBotId(b.id);
                        setCastMoved(true);
                      }}
                      onDragEnd={() => setDraggingBotId(null)}
                      onTap={() => selectBot(i)}
                      className="group relative flex flex-col items-center gap-2"
                    >
                      <div
                        className="landing-drift"
                        style={{ animationDelay: `${i * -1.1}s`, animationPlayState: isDragged ? 'paused' : 'running' }}
                      >
                        <BotFace
                          bot={{ ...b, mood: isDragged ? 'speaking' : TEAM_MOODS[(i + teamTick) % TEAM_MOODS.length] }}
                          size={i % 2 ? 84 : 104}
                          className="shadow-[0_10px_24px_rgba(15,23,42,0.08)] ring-2 ring-white/80"
                        />
                      </div>
                      <span className="rounded-full border border-black/[0.06] bg-white/95 px-2.5 py-0.5 text-[11.5px] font-medium text-zinc-600 shadow-sm">
                        {isDragged ? 'Wheee!' : b.name}
                      </span>
                    </DraggableMascot>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* INTRO BANNER */}
        <section className="mx-auto max-w-[1240px] px-5 pt-20 sm:px-6">
          <div
            ref={bannerStageRef}
            className="relative flex min-h-[440px] flex-col items-center justify-center overflow-hidden rounded-[28px] bg-[#e6f2ff] px-6 py-12 text-center"
          >
            <DraggableMascot
              mode="free"
              boundsRef={bannerStageRef}
              ariaLabel="Drag Nimbus across the banner"
              onDragStart={() => setBannerDragging(true)}
              onDragEnd={() => {
                setBannerDragging(false);
                setBannerDragged(true);
              }}
              className="relative flex flex-col items-center"
            >
              <div className="landing-drift" style={{ animationPlayState: bannerDragging ? 'paused' : 'running' }}>
                <CloudMascotAvatar mood={bannerDragging ? 'success' : 'speaking'} size={210} interactive hovered={bannerDragging} />
              </div>
              <span className="mt-1 rounded-full bg-white/85 px-3 py-1 text-[12px] font-medium text-zinc-600 shadow-sm backdrop-blur">
                {bannerDragging
                  ? 'Wheee — glides smoothly!'
                  : bannerDragged
                    ? 'Nice spot! Double-click to reset'
                    : 'Grab & drag me anywhere here'}
              </span>
            </DraggableMascot>
            <h2 className="mt-3 text-[40px] font-medium tracking-[-0.03em] sm:text-[60px]">Say hi to Nimbus.</h2>
            <p className="mt-3 max-w-[540px] text-[16px] text-zinc-600">
              A small cloud that does your chores. Nimbus is out now for macOS and Windows, free and open source.
            </p>
            <a href="#download" className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[14px] font-medium shadow-sm transition hover:bg-zinc-50">
              <Download className="h-4 w-4" /> Get Nimbus
            </a>
          </div>
        </section>

        {/* WHAT A BOT CAN DO */}
        <section className="mx-auto max-w-[1240px] px-5 pt-28 sm:px-6">
          <SectionHead
            eyebrow="Features"
            title="More than a chat window."
            body="A chatbot tells you the steps. A Nimbus bot takes them: in your apps, on your files and in your Google account, while your computer is on."
          />
          <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Card bot={BOTS[0]} title="Account menu & plan switcher" body="Check plan usage, switch between Antigravity and ChatGPT, or swap Google accounts from the sidebar foot.">
              <Panel className="divide-y divide-black/[0.05] text-[13px]">
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="font-medium">Google AI Pro · Antigravity</span>
                  <Tag tone="green">Active · 18%</Tag>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="font-medium">ChatGPT Plus</span>
                  <Tag>1-click switch</Tag>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="font-medium">Vault &amp; Connected apps</span>
                  <Tag>Per-bot access</Tag>
                </div>
              </Panel>
            </Card>

            <Card bot={BOTS[3]} title="Smooth computer control" body="Pointers glide through 5 move modes (glide, jump, human, arc, slow). Move your mouse or press ⌘⇧. to take over without stopping the job.">
              <Panel className="p-4">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-medium">Glide mode</span>
                  <Tag tone="amber">Move mouse to take over</Tag>
                </div>
                <div className="mt-1 text-[13.5px] text-zinc-600">Exporting the pricing sheet as a one-page PDF.</div>
                <div className="mt-3 overflow-hidden rounded-xl border border-black/[0.06]">
                  <div className="flex items-center gap-1.5 border-b border-black/[0.06] bg-zinc-50 px-3 py-1.5 text-[11.5px] text-zinc-400">
                    <span className="h-2 w-2 rounded-full bg-zinc-300" />
                    <span className="h-2 w-2 rounded-full bg-zinc-300" />
                    <span className="ml-2">q4-pricing.xlsx</span>
                  </div>
                  <div className="grid grid-cols-4 gap-px bg-black/[0.04] text-[11.5px]">
                    {['Plan', 'Seats', 'Price', 'Total', 'Starter', '10', '$12', '$120', 'Team', '25', '$10', '$250', 'Scale', '80', '$8', '$640'].map((c, i) => (
                      <div key={i} className={`bg-white px-2.5 py-1.5 ${i < 4 ? 'font-medium text-zinc-700' : 'text-zinc-500'}`}>
                        {c}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-3 flex justify-end">
                  <span className="rounded-lg bg-[#0a0a0a] px-3 py-1.5 text-[12px] font-medium text-white">Export PDF</span>
                </div>
              </Panel>
            </Card>

            <Card bot={BOTS[1]} title="Bot history: Activity & Library" body="Every bot keeps a searchable daily Activity log and a Library of pages, images, links, and files with one-click jump-to-chat.">
              <Panel className="divide-y divide-black/[0.05] text-[13px]">
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="font-medium">Launch brief.gdoc</span>
                  <Tag tone="green">Today · Report</Tag>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="font-medium">q4-pricing.pdf</span>
                  <Tag>Today · 142 KB</Tag>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="font-medium">PR #42 readiness check</span>
                  <Tag>Yesterday · Done</Tag>
                </div>
              </Panel>
            </Card>

            <Card bot={BOTS[4]} title="Figma, GitHub & guided sign-in" body="Connect Figma with a token or desktop server, GitHub, Google Workspace, and Vault logins with step-by-step guided sign-in.">
              <Panel className="divide-y divide-black/[0.05] text-[13.5px]">
                {[
                  ['Figma', 'Token or desktop app', 'green'],
                  ['GitHub', '1-click sign-in', 'green'],
                  ['Gmail & Calendar', 'Read & draft', 'green'],
                  ['Docs, Sheets & Drive', 'Connected', 'plain'],
                ].map(([app, what, tone]) => (
                  <div key={app} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="font-medium">{app}</span>
                    <Tag tone={tone as 'green' | 'plain'}>{what}</Tag>
                  </div>
                ))}
              </Panel>
            </Card>

            <Card bot={BOTS[2]} title="Visible hand-offs & mascot scenes" body="Bots pass work along with live mascot scenes, act out each step, and let you text from iPhone (iMessage, Telegram, Wi-Fi).">
              <Panel className="space-y-3 p-4 text-[13.5px]">
                <div className="flex items-start gap-2.5">
                  <BotFace bot={BOTS[2]} size={26} />
                  <p className="text-zinc-700">
                    <span className="font-medium text-[#0a0a0a]">Files Bot</span> Found 4 receipts in Downloads.{' '}
                    <span className="rounded bg-sky-50 px-1 text-sky-700">@Inbox Bot</span> attach them to the expense draft?
                  </p>
                </div>
                <div className="flex items-center gap-2 border-y border-black/[0.05] py-1.5 text-[11.5px] text-zinc-400">
                  <Tag>Messaged Inbox Bot</Tag>
                  <span>→</span>
                  <Tag tone="green">Reported back</Tag>
                </div>
                <div className="flex items-start gap-2.5">
                  <BotFace bot={{ ...BOTS[0], mood: 'success' }} size={26} />
                  <p className="text-zinc-700">
                    <span className="font-medium text-[#0a0a0a]">Inbox Bot</span> Done — 4 receipts attached and ready for your review.
                  </p>
                </div>
              </Panel>
            </Card>

            <Card bot={BOTS[1]} title="Routines & zero-token page watches" body="Repeat on a schedule, when a file or email arrives, or watch public web pages for price drops with zero model tokens.">
              <Panel className="p-4">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="flex items-center gap-2 font-medium">
                    <BotFace bot={BOTS[1]} size={22} /> Weekly report
                  </span>
                  <Tag>Every Friday 5 PM</Tag>
                </div>
                <div className="mt-4 flex h-[96px] items-end gap-2">
                  {[46, 30, 62, 44, 70, 52, 78, 60, 74, 88].map((h, i) => (
                    <div key={i} className="flex-1 rounded-t-md bg-indigo-300/80" style={{ height: `${h}%` }} />
                  ))}
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-black/[0.06] pt-2.5 text-[12px] text-zinc-500">
                  <span>Last run: Fri 5:00 PM</span>
                  <Tag tone="green">3 files updated</Tag>
                </div>
              </Panel>
            </Card>
          </div>
        </section>

        {/* WHY NIMBUS — DIFFERENTIATORS */}
        <section id="why" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pt-28 sm:px-6">
          <SectionHead
            eyebrow="Why Nimbus"
            title="Built to finish work, not just talk about it."
            body="How Nimbus differs from browser chatbots and single-window AI assistants."
          />
          <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {DIFFERENTIATORS.map((d) => (
              <div
                key={d.title}
                className="flex flex-col rounded-[22px] border border-black/[0.07] bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition hover:shadow-[0_14px_36px_rgba(30,41,99,0.08)]"
              >
                <div className="font-mono text-[11.5px] font-medium uppercase tracking-[0.06em] text-zinc-400">
                  {d.badge}
                </div>
                <h3 className="mt-3 text-[18px] font-semibold tracking-[-0.015em] text-[#0a0a0a]">{d.title}</h3>
                <p className="mt-2 text-[14px] leading-[1.55] text-zinc-700">{d.nimbus}</p>
                <div className="mt-auto pt-4">
                  <div className="rounded-xl bg-zinc-50 px-3 py-2 text-[12.5px] leading-snug text-zinc-500">
                    <span className="font-medium text-zinc-400">Others: </span>
                    {d.others}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* USE CASES */}
        <section className="mx-auto max-w-[1240px] px-5 pt-28 sm:px-6">
          <SectionHead eyebrow="Real requests" title="Say it once. It gets done." body="The chores people hand their bots in the first week." />
          <div className="mt-12 space-y-4">
            {USE_CASES.map((u) => (
              <div key={u.tag} className="grid grid-cols-1 gap-2 rounded-[22px] border border-black/[0.07] bg-white p-2 lg:grid-cols-[1fr_1.1fr]">
                <div className="flex flex-col justify-between gap-6 p-5 lg:p-6">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <BotFace bot={u.bot} size={34} />
                      <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[12px] font-medium text-zinc-600">{u.tag}</span>
                    </div>
                    <h3 className="mt-4 text-[22px] font-semibold tracking-[-0.02em]">{u.title}</h3>
                    <p className="mt-2 max-w-[440px] text-[14.5px] leading-[1.6] text-zinc-500">{u.body}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="rounded-full bg-zinc-100 px-3 py-1 text-zinc-500 line-through decoration-zinc-300">{u.before}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-zinc-300" />
                    <span className="rounded-full bg-emerald-50 px-3 py-1 font-medium text-emerald-700">{u.after}</span>
                  </div>
                </div>
                <div className="flex flex-col gap-3 rounded-[16px] bg-[#f1f5f9] p-4 sm:p-5">
                  <Panel className="py-1">
                    <RowList label="This morning" rows={u.rows} />
                  </Panel>
                  <div className="flex items-start gap-2.5">
                    <BotFace bot={u.bot} size={26} />
                    <div className="rounded-2xl rounded-tl-md border border-black/[0.06] bg-white px-3.5 py-2.5 text-[13.5px] leading-snug text-zinc-700 shadow-[0_2px_8px_rgba(15,23,42,0.04)]">
                      {u.note}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* READY-MADE BOTS */}
        <section id="bots" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pt-28 sm:px-6">
          <SectionHead
            eyebrow="Bot library · 23 bots & 6 teams"
            title="Pick a bot or add a whole team."
            body="Browse 23 ready-made bots and 6 teams (including Software teams and Founder’s office), customize 12 cloud mascots, or share a bot by link."
            right={
              <a href="#download" className="inline-flex items-center gap-2 text-[14px] font-medium">
                <span className="flex -space-x-1.5">
                  {BOTS.slice(0, 3).map((b) => (
                    <BotFace key={b.id} bot={b} size={24} className="ring-2 ring-[#f8f8f6]" />
                  ))}
                </span>
                Included in the app
              </a>
            }
          />
          <div className="mt-12 grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1fr_0.9fr]">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-2">{JOBS.map(jobCard)}</div>
            <div
              ref={floatingCardRef}
              className="hidden flex-col overflow-hidden rounded-[22px] border border-black/[0.07] bg-[#edf4fc] p-5 lg:flex"
            >
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="font-medium text-zinc-600">Floating bot</span>
                <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-zinc-500 shadow-sm">{shortcut} from any app</span>
              </div>
              <div className="relative mt-4 flex flex-1 flex-col items-center justify-center gap-5">
                <DraggableMascot
                  mode="free"
                  boundsRef={floatingCardRef}
                  ariaLabel="Drag floating bot around this card"
                  onDragStart={() => setCardDragging(true)}
                  onDragEnd={() => {
                    setCardDragging(false);
                    setCardDragged(true);
                  }}
                  className="flex flex-col items-center"
                >
                  <div className="landing-drift" style={{ animationPlayState: cardDragging ? 'paused' : 'running' }}>
                    <CloudMascotAvatar mood={cardDragging ? 'success' : 'speaking'} size={150} interactive hovered={cardDragging} />
                  </div>
                  <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-medium text-zinc-500 shadow-sm">
                    {cardDragging ? 'Smooth flight!' : cardDragged ? 'Double-click to reset' : 'Drag me around'}
                  </span>
                </DraggableMascot>
                <div className="mt-auto flex w-full items-center gap-2 rounded-full border border-black/[0.06] bg-white p-1.5 shadow-[0_14px_36px_rgba(30,41,99,0.12)]">
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zinc-100 py-1 pl-1.5 pr-2 text-[12px] font-medium">
                    <BotFace bot={BOTS[0]} size={18} /> Inbox <ChevronDown className="h-3 w-3 text-zinc-400" />
                  </span>
                  <span className="flex-1 truncate text-[12.5px] text-zinc-400">Ask Nimbus...</span>
                  <Mic className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-500 text-white">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* MILESTONES */}
        <section id="milestones" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pt-28 sm:px-6">
          <SectionHead
            eyebrow="Milestones"
            title="Shipped every week."
            body="Recent Nimbus 1 releases and the concrete improvements in each update."
            right={
              <a
                href={RELEASES_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#0a0a0a] transition hover:text-zinc-600"
              >
                All releases on GitHub <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            }
          />
          <div className="mt-12 space-y-3">
            {(showAllMilestones ? milestones : milestones.slice(0, 4)).map((m) => (
              <div
                key={m.version}
                className="grid grid-cols-1 gap-4 rounded-[22px] border border-black/[0.07] bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] sm:grid-cols-[170px_1fr] sm:p-6"
              >
                <div className="flex flex-row items-center gap-2.5 sm:flex-col sm:items-start sm:gap-1">
                  <span className="font-mono text-[14px] font-semibold text-[#0a0a0a]">{m.version}</span>
                  {m.tag && (
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-emerald-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                      {m.tag}
                    </span>
                  )}
                </div>
                <div>
                  <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[#0a0a0a]">{m.title}</h3>
                  <ul className="mt-2.5 space-y-1.5 text-[14px] leading-[1.55] text-zinc-600">
                    {m.items.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
          {milestones.length > 4 && (
            <div className="mt-5">
              <button
                type="button"
                onClick={() => setShowAllMilestones((s) => !s)}
                className="cursor-pointer rounded-full border border-black/[0.12] bg-white px-4 py-2 text-[13.5px] font-medium text-[#0a0a0a] transition hover:bg-zinc-50"
              >
                {showAllMilestones ? 'Show fewer updates' : `Show all ${milestones.length} milestones`}
              </button>
            </div>
          )}
        </section>

        {/* SECURITY */}
        <section id="security" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pt-28 sm:px-6">
          <SectionHead
            eyebrow="Privacy, security & open source"
            title="Your computer, your rules."
            body="Nimbus is MIT open-source and runs locally on your machine. Every release is built in public via GitHub Actions with SHA-256 verification."
            right={
              <div className="flex flex-wrap gap-3 text-[13.5px] font-medium">
                <a href={`${REPO_URL}/blob/main/PRIVACY.md`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-600 transition hover:text-[#0a0a0a]">
                  Privacy policy <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
                <a href={`${REPO_URL}/blob/main/SECURITY.md`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-600 transition hover:text-[#0a0a0a]">
                  Security policy <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
                <a href={`${REPO_URL}/blob/main/LICENSE`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-600 transition hover:text-[#0a0a0a]">
                  MIT License <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            }
          />
          <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card title="Local & open-source by design" body="Bots work locally on your computer without the Antigravity app. Your files never pass through a Nimbus server unless you turn on report sharing or phone remote.">
              <Panel>
                <RowList label="This computer" rows={[['Inbox Bot', 'working'], ['Files Bot', 'idle'], ['Docs Bot', 'working']]} />
              </Panel>
              <div className="mt-3 flex flex-wrap gap-2">
                <a href={`${REPO_URL}/blob/main/LICENSE`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[12px] text-zinc-600 transition hover:text-[#0a0a0a]">
                  <Lock className="h-3 w-3" /> MIT Open Source
                </a>
                <a href={DOWNLOADS.checksums} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[12px] text-zinc-600 transition hover:text-[#0a0a0a]">
                  SHA-256 verified updates
                </a>
              </div>
            </Card>
            <Card title="Secrets are off limits" body="Passwords, keys, keychains, browser profiles, and .env files are always blocked across every tool and shell — even in Autonomous mode.">
              <Panel>
                <RowList label="Always blocked" mono rows={[['~/.ssh', 'locked'], ['Keychain', 'locked'], ['Browser profiles', 'locked'], ['.env files', 'locked']]} />
              </Panel>
            </Card>
            <Card title="Safer approvals & real commands" body="Set files, shell, mail, messages, and screen control to Always, Ask, or Never. Approval cards show the exact command, reversibility warning, and Edit draft.">
              <Panel className="text-[13px]">
                <div className="px-3.5 pt-3 text-[11.5px] text-zinc-400">Permissions</div>
                {[
                  ['Mail · send', 'Ask'],
                  ['Files · change', 'Always'],
                  ['Screen control', 'Ask'],
                  ['Messages · send', 'Never'],
                ].map(([n, s]) => (
                  <div key={n} className="flex items-center justify-between border-b border-black/[0.05] px-3.5 py-2.5 last:border-0">
                    <span className="font-medium">{n}</span>
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium text-white ${s === 'Never' ? 'bg-rose-600' : s === 'Ask' ? 'bg-amber-500' : 'bg-[#0a0a0a]'}`}>{s}</span>
                  </div>
                ))}
              </Panel>
              <div className="relative -mt-3 ml-auto mr-1 w-[220px] rounded-2xl border border-black/[0.06] bg-white p-3 shadow-[0_14px_40px_rgba(15,23,42,0.12)]">
                <div className="text-[12px] text-zinc-400">Inbox Bot asks</div>
                <div className="mt-0.5 text-[13px] font-medium">Send 3 replies?</div>
                <div className="mt-2 flex gap-1.5 text-[12px]">
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#0a0a0a] px-2 py-0.5 text-white">
                    <Check className="h-3 w-3" /> Approve
                  </span>
                  <span className="rounded-md border border-zinc-200 px-2 py-0.5 text-zinc-500">Edit draft</span>
                </div>
              </div>
            </Card>
          </div>
        </section>

        {/* PLAN STRIP */}
        <section className="mx-auto max-w-[1240px] px-5 pt-20 sm:px-6">
          <div className="relative flex flex-col items-start justify-between gap-4 border-y border-black/[0.07] py-6 sm:flex-row sm:items-center">
            <span className="absolute -top-px left-0 h-px w-3 bg-[#0a0a0a]" />
            <p className="text-[15.5px]">Works with the Google AI plan behind your Antigravity sign-in — or your own ChatGPT plan. No API keys, no separate bill, MIT open source.</p>
            <a href={`${REPO_URL}#readme`} target="_blank" rel="noreferrer" className="shrink-0 rounded-full border border-black/[0.12] bg-white px-4 py-2 text-[14px] font-medium transition hover:bg-zinc-50">
              See requirements
            </a>
          </div>
        </section>

        {/* CTA + DOWNLOADS */}
        <section id="download" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pb-24 pt-24 sm:px-6">
          <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-start">
            <div className="max-w-[620px]">
              <h2 className="text-[38px] font-medium leading-[1.06] tracking-[-0.03em] sm:text-[52px]">
                Your bot is ready
                <br className="hidden sm:block" /> when you are.
              </h2>
              <p className="mt-4 text-[16px] leading-[1.6] text-zinc-500">
                Install Nimbus, open it once to connect your Antigravity or ChatGPT account, and press {shortcut}. That is the whole setup.
              </p>
            </div>
            <div className="flex gap-2.5">
              <a href={primaryHref} className="inline-flex items-center gap-2 rounded-full bg-[#0a0a0a] px-5 py-2.5 text-[15px] font-medium text-white transition hover:bg-zinc-800">
                <Download className="h-4 w-4" /> Download
              </a>
              <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="rounded-full border border-black/[0.12] bg-white px-5 py-2.5 text-[15px] font-medium transition hover:bg-zinc-50">
                All releases
              </a>
            </div>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[
              { name: 'macOS · Apple Silicon', meta: `M1 and later · macOS 11+`, href: DOWNLOADS.macArm, primary: isMac },
              { name: 'macOS · Intel', meta: `Intel Macs · macOS 11+`, href: DOWNLOADS.macIntel, primary: false },
              { name: 'Windows', meta: `Windows 10 and 11 · 64-bit`, href: DOWNLOADS.win, primary: !isMac },
            ].map((d) => (
              <a
                key={d.name}
                href={d.href}
                className={`group flex items-center justify-between rounded-2xl border px-5 py-4 transition ${
                  d.primary ? 'border-[#0a0a0a] bg-[#0a0a0a] text-white' : 'border-black/[0.08] bg-white hover:bg-zinc-50'
                }`}
              >
                <span>
                  <span className="block text-[15px] font-medium">{d.name}</span>
                  <span className={`block text-[12.5px] ${d.primary ? 'text-zinc-400' : 'text-zinc-500'}`}>{d.meta}</span>
                </span>
                <Download className={`h-4 w-4 transition group-hover:translate-y-0.5 ${d.primary ? 'text-white/80' : 'text-zinc-400'}`} />
              </a>
            ))}
          </div>
          <p className="mt-5 text-[13px] leading-relaxed text-zinc-500">
            Official builds are compiled in public on{' '}
            <a href={`${REPO_URL}/blob/main/.github/workflows/release.yml`} target="_blank" rel="noreferrer" className="underline decoration-zinc-300 underline-offset-4 hover:text-[#0a0a0a]">
              GitHub Actions
            </a>{' '}
            under the{' '}
            <a href={`${REPO_URL}/blob/main/LICENSE`} target="_blank" rel="noreferrer" className="underline decoration-zinc-300 underline-offset-4 hover:text-[#0a0a0a]">
              MIT License
            </a>
            . Not yet notarized or code-signed: on macOS, open System Settings → Privacy &amp; Security and click Open Anyway; on Windows, choose More info, then Run anyway. Verify downloads against{' '}
            <a href={DOWNLOADS.checksums} target="_blank" rel="noreferrer" className="underline decoration-zinc-300 underline-offset-4 hover:text-[#0a0a0a]">
              SHA256SUMS.txt
            </a>{' '}
            on the{' '}
            <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="underline decoration-zinc-300 underline-offset-4 hover:text-[#0a0a0a]">
              latest release page
            </a>
            .
          </p>
          <div className="mt-6 max-w-[880px] rounded-2xl border border-black/[0.08] bg-white px-4 py-3">
            <div className="mb-1.5 text-[11.5px] font-medium text-zinc-400">Build from source</div>
            <div className="flex items-center justify-between gap-3">
              <code className="overflow-x-auto whitespace-nowrap font-mono text-[12px] text-zinc-600">{SOURCE_CMD}</code>
              <button type="button" onClick={copySource} className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-zinc-200 px-3 py-1 text-[12px] font-medium transition hover:bg-zinc-50">
                {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="mx-auto max-w-[1240px] px-5 pb-24 sm:px-6">
        <div className="grid grid-cols-2 gap-10 border-t border-black/[0.07] pt-10 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div className="col-span-2 max-w-[300px] md:col-span-1">
            <div className="flex items-center gap-2">
              <CloudMascotAvatar mood="idle" size={26} />
              <span className="text-[15px] font-semibold">Nimbus</span>
            </div>
            <p className="mt-3 text-[13.5px] leading-relaxed text-zinc-500">
              Personal AI bots for macOS and Windows, running on your Antigravity or ChatGPT plan. Free and open source under MIT.
            </p>
            <div className="mt-5 flex gap-2">
              <a href={primaryHref} className="rounded-full bg-[#0a0a0a] px-4 py-1.5 text-[13px] font-medium text-white">
                Download
              </a>
              <a href={REPO_URL} target="_blank" rel="noreferrer" className="rounded-full border border-black/[0.12] bg-white px-4 py-1.5 text-[13px] font-medium">
                Star on GitHub
              </a>
            </div>
          </div>
          {[
            { h: 'Product', l: [['Why Nimbus', '#why'], ['Bots & teams', '#bots'], ['Milestones', '#milestones'], ['Security', '#security'], ['Download', '#download']] },
            { h: 'Resources', l: [['Documentation', `${REPO_URL}#readme`], ['Official releases', RELEASES_URL], ['SHA-256 checksums', DOWNLOADS.checksums], ['Issues', `${REPO_URL}/issues`]] },
            { h: 'Open source', l: [['GitHub repository', REPO_URL], ['License (MIT)', `${REPO_URL}/blob/main/LICENSE`], ['Privacy policy', `${REPO_URL}/blob/main/PRIVACY.md`], ['Security policy', `${REPO_URL}/blob/main/SECURITY.md`], ['Contributing', `${REPO_URL}/blob/main/CONTRIBUTING.md`]] },
          ].map((col) => (
            <div key={col.h}>
              <div className="text-[13.5px] font-medium">{col.h}</div>
              <ul className="mt-3 space-y-2 text-[13.5px] text-zinc-500">
                {col.l.map(([label, href]) => (
                  <li key={label}>
                    <a href={href} {...(href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})} className="inline-flex items-center gap-0.5 transition hover:text-[#0a0a0a]">
                      {label}
                      {href.startsWith('http') && <ArrowUpRight className="h-3 w-3" />}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-10 flex flex-col justify-between gap-2 border-t border-black/[0.07] pt-6 text-[12.5px] text-zinc-400 sm:flex-row">
          <span>Nimbus is an independent open-source project and is not affiliated with Google.</span>
          <a href="#top" className="inline-flex items-center gap-1 hover:text-[#0a0a0a]">
            Back to top <ArrowRight className="h-3 w-3 -rotate-90" />
          </a>
        </div>
      </footer>

      <FloatingWebCompanion
        isMac={isMac}
        primaryHref={primaryHref}
        triedBotSwitch={triedBotSwitch}
        approved={Boolean(approved)}
      />
    </div>
  );
};
