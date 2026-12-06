import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Check, Copy, Download, Lock, Mic, Plus, RotateCcw, Search, X } from 'lucide-react';
import type { MascotMood } from '../types';
import { releaseTagLabel } from '../../shared/voice.ts';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { DraggableMascot } from './DraggableMascot';

/**
 * Public landing page (GitHub Pages, or the app opened without the Electron bridge).
 * Structure: hero, live app mockup, bot cast row, hello banner, capability bento, use cases,
 * ready-made bots, security, plan strip, closing CTA, footer.
 */

const REPO_URL = 'https://github.com/SmtTheSE/Nimbus';
const RELEASES_URL = 'https://github.com/SmtTheSE/Nimbus/releases/latest';
const LATEST_API = 'https://api.github.com/repos/SmtTheSE/Nimbus/releases/latest';
// Stable file names on /releases/latest/download, so a cached page still installs the newest build.
const DOWNLOAD_BASE = 'https://github.com/SmtTheSE/Nimbus/releases/latest/download';
const DOWNLOADS = {
  macArm: `${DOWNLOAD_BASE}/Nimbus-mac-arm64.dmg`,
  macIntel: `${DOWNLOAD_BASE}/Nimbus-mac-x64.dmg`,
  win: `${DOWNLOAD_BASE}/Nimbus-win-x64.exe`,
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
  name: string;
  tile: string; // tile background behind the mascot
  accent: string;
  mood: MascotMood;
  preview: string;
  time: string;
  thread: BotMessage[];
  approval?: { title: string; detail: string; action: string };
  working: string;
}

const BOTS: Bot[] = [
  {
    id: 'inbox',
    name: 'Inbox Bot',
    tile: 'bg-sky-100',
    accent: '#0ea5e9',
    mood: 'speaking',
    preview: 'Cleared 41 emails and drafted 3 replies…',
    time: 'Today 8:30 AM',
    thread: [
      { from: 'bot', text: 'Morning. Went through your inbox: 41 newsletters archived, 3 replies drafted. Maya moved the design review to 3:00 and left comments on the Q4 launch doc.' },
      { from: 'you', text: 'nice. can you send Alex the updated pricing PDF?' },
      { from: 'bot', text: "Exported q4-pricing.xlsx to a one-page PDF and wrote the email. It goes outside your team, so it's waiting on you." },
    ],
    approval: { title: 'Email to alex@acme.com', detail: 'Updated Q4 pricing · q4-pricing.pdf attached', action: 'Send it' },
    working: 'Sending the email to Alex',
  },
  {
    id: 'docs',
    name: 'Docs Bot',
    tile: 'bg-violet-100',
    accent: '#8b5cf6',
    mood: 'orchestrating',
    preview: 'Your launch brief is ready in Google Docs',
    time: 'Today 10:12 AM',
    thread: [
      { from: 'you', text: 'turn my notes from this week into a launch brief for the team' },
      { from: 'bot', text: 'Read your notes plus the launch thread and wrote a two-page brief: goals, timeline, owners, open risks. Two dates disagreed, so I used the later one and flagged it.' },
    ],
    working: 'Writing the launch brief',
  },
  {
    id: 'files',
    name: 'Files Bot',
    tile: 'bg-emerald-100',
    accent: '#10b981',
    mood: 'success',
    preview: 'Sorted 214 files in Downloads',
    time: 'Yesterday',
    thread: [
      { from: 'you', text: 'my downloads folder is a mess' },
      { from: 'bot', text: 'Sorted 214 files into Invoices, Screenshots, Installers and Docs. 12 installers were older than 90 days, so they went to the Trash. You can still get them back.' },
    ],
    working: 'Sorting your Downloads',
  },
  {
    id: 'desk',
    name: 'Desktop Bot',
    tile: 'bg-amber-100',
    accent: '#f59e0b',
    mood: 'listening',
    preview: 'Chrome left, Notes right. Focus on.',
    time: 'Mon',
    thread: [
      { from: 'you', text: 'set me up for writing' },
      { from: 'bot', text: 'Chrome on the left, Notes on the right, notifications muted for an hour.' },
    ],
    working: 'Arranging your windows',
  },
  {
    id: 'research',
    name: 'Research Bot',
    tile: 'bg-rose-100',
    accent: '#f43f5e',
    mood: 'thinking',
    preview: 'Comparing 6 venues for the offsite…',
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
    <CloudMascotAvatar mood={bot.mood} size={Math.round(size * 1.12)} accent={bot.accent} />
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
    <div className="relative flex-1 rounded-[16px] bg-gradient-to-b from-sky-50 to-indigo-50/50 p-4">{children}</div>
  </div>
);

const Panel: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={`rounded-xl border border-black/[0.06] bg-white shadow-[0_2px_8px_rgba(15,23,42,0.04)] ${className}`}>{children}</div>
);

const Tag: React.FC<{ children: React.ReactNode; tone?: 'plain' | 'amber' | 'green' }> = ({ children, tone = 'plain' }) => (
  <span
    className={`whitespace-nowrap rounded-full border px-2 py-px text-[10.5px] font-medium ${
      tone === 'amber'
        ? 'border-amber-200 bg-amber-50 text-amber-700'
        : tone === 'green'
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
          : 'border-black/[0.08] text-zinc-500'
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
  { b: BOTS[0], t: 'Inbox Manager', d: 'Triages mail, drafts replies in your voice and leaves you a short review list.', rows: [['Northwind', 'Reply drafted'], ['Helios Freight', 'Invoice filed'], ['Newsletters', '38 archived']] },
  { b: BOTS[4], t: 'Research Analyst', d: 'Compares options, collects prices and sources, and hands you a sheet you can decide from.', rows: [['Venue A', '$7,400 · May 14'], ['Venue B', 'No projector'], ['Venue C', '$7,950 · Full board']] },
  { b: BOTS[1], t: 'Meeting Prep', d: 'Reads your calendar, pulls the related docs and threads, and briefs you before each call.', rows: [['09:00', 'Brief ready'], ['11:30', '3 comments'], ['14:00', 'Notes ready']] },
  { b: BOTS[3], t: 'Desktop Pilot', d: 'Arranges windows, launches your setup and handles the clicks you repeat every day.', rows: [['Writing setup', 'Chrome + Notes'], ['Focus', 'Muted 1 hour'], ['End of day', 'Apps closed']] },
];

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
  const posRef = useRef<{ x: number; y: number }>({
    x: typeof window !== 'undefined' ? Math.max(16, window.innerWidth - 104) : 24,
    y: typeof window !== 'undefined' ? Math.max(16, window.innerHeight - 110) : 24,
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
      const next = {
        x: Math.max(12, Math.min(window.innerWidth - 96, posRef.current.x)),
        y: Math.max(12, Math.min(window.innerHeight - 96, posRef.current.y)),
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
      className="select-none"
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
        className={`group relative flex h-[80px] w-[80px] items-center justify-center rounded-full ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {!open && !dragging && !triedDrag && (
          <span className="pointer-events-none absolute -top-7 right-0 whitespace-nowrap rounded-full border border-black/[0.08] bg-white/95 px-2.5 py-1 text-[11px] font-medium text-zinc-600 shadow-sm">
            Drag me anywhere
          </span>
        )}
        <CloudMascotAvatar
          mood={dragging ? 'speaking' : triedDrag ? 'success' : 'idle'}
          size={76}
          interactive
          hovered={dragging}
        />
      </div>
    </div>
  );
});

/* ------------------------------------------------------------------ page ---------------------------------------------------------------- */

/** Live label for whatever GitHub currently marks latest. Links themselves stay on /releases/latest. */
function useLatestReleaseTag(): string | null {
  const [tag, setTag] = useState<string | null>(null);
  useEffect(() => {
    let cancel = false;
    fetch(LATEST_API, { headers: { Accept: 'application/vnd.github+json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { tag_name?: unknown } | null) => {
        const label = releaseTagLabel(json?.tag_name);
        if (!cancel && label) setTag(label);
      })
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, []);
  return tag;
}

export const WebInstallPage: React.FC = () => {
  const [os, setOs] = useState<OsTarget>(detectInitialOs);
  const latestTag = useLatestReleaseTag();
  const [botIdx, setBotIdx] = useState(0);
  const [approved, setApproved] = useState<null | 'sent' | 'review'>(null);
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
  const castStageRef = useRef<HTMLDivElement>(null);
  const bannerStageRef = useRef<HTMLDivElement>(null);
  const floatingCardRef = useRef<HTMLDivElement>(null);

  const isMac = os === 'mac';
  const bot = BOTS[botIdx];
  const primaryHref = isMac ? DOWNLOADS.macArm : DOWNLOADS.win;
  const shortcut = isMac ? '⌘I' : 'Ctrl+I';

  useEffect(() => setApproved(null), [botIdx]);
  useEffect(() => {
    const t = window.setInterval(() => setTeamTick((m) => m + 1), 2400);
    return () => window.clearInterval(t);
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
      <div className="mt-auto rounded-[16px] bg-gradient-to-b from-sky-50 to-indigo-50/50 p-3">
        <Panel className="py-0.5">
          <RowList rows={j.rows} />
        </Panel>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f8f8f6] text-[#0a0a0a] selection:bg-[#0a0a0a] selection:text-white">
      {/* NAV */}
      <header className="sticky top-0 z-40 bg-[#f8f8f6]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between px-5 sm:px-6">
          <a href="#top" className="flex items-center gap-2">
            <CloudMascotAvatar mood="idle" size={30} />
            <span className="text-[16px] font-semibold tracking-[-0.02em]">Nimbus</span>
          </a>
          <nav className="hidden items-center gap-7 text-[14px] text-zinc-500 md:flex">
            <a href="#product" className="font-medium text-[#0a0a0a]">Product</a>
            <a href="#bots" className="transition hover:text-[#0a0a0a]">Bots</a>
            <a href="#security" className="transition hover:text-[#0a0a0a]">Security</a>
            <a href={`${REPO_URL}#readme`} target="_blank" rel="noreferrer" className="transition hover:text-[#0a0a0a]">Docs</a>
            <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="transition hover:text-[#0a0a0a]">Releases</a>
          </nav>
          <div className="flex items-center gap-5">
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="hidden text-[14px] text-zinc-500 transition hover:text-[#0a0a0a] sm:inline">
              GitHub
            </a>
            <a href="#download" className="rounded-full bg-[#0a0a0a] px-4 py-2 text-[14px] font-medium text-white transition hover:bg-zinc-800">
              Download
            </a>
          </div>
        </div>
      </header>

      <main id="top">
        {/* HERO */}
        <section className="mx-auto max-w-[1240px] px-5 pt-14 sm:px-6 sm:pt-20" id="product">
          <div className="flex items-center gap-3 text-[13px]">
            <span className="font-semibold uppercase tracking-[0.08em]">Nimbus Bot</span>
            <span className="h-4 w-px bg-zinc-300" />
            <span className="text-zinc-500">For Antigravity and Google AI plans</span>
          </div>
          <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[1.4fr_1fr] lg:gap-16">
            <div>
              <h1 className="text-[46px] font-medium leading-[1.02] tracking-[-0.035em] sm:text-[68px]">
                Your Google AI plan,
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
                {latestTag ? latestTag : 'latest release'}
              </div>
            </div>
            <p className="text-[19px] leading-[1.55] text-zinc-500 lg:pt-3">
              <span className="text-[#0a0a0a]">Nimbus turns your Antigravity sign-in into desktop bots.</span> They answer
              mail, write documents, tidy files and drive your apps, and ask you before anything important goes out. No API
              keys, no extra bill.
            </p>
          </div>

          {/* APP MOCKUP */}
          <div className="mt-16 overflow-hidden rounded-[28px] border border-black/[0.08] bg-white shadow-[0_30px_80px_rgba(15,23,42,0.08)]">
            <div className="grid min-h-[560px] grid-cols-1 md:grid-cols-[290px_1fr]">
              <aside className="hidden border-r border-black/[0.06] p-4 md:block">
                <div className="flex items-center justify-between">
                  <div className="flex gap-2 pl-1">
                    <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
                    <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
                    <span className="h-3 w-3 rounded-full bg-[#28c840]" />
                  </div>
                  <div className="flex gap-1.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full border border-black/[0.08] text-zinc-500">
                      <Search className="h-4 w-4" />
                    </span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-full border border-black/[0.08] text-zinc-500">
                      <Plus className="h-4 w-4" />
                    </span>
                  </div>
                </div>
                <div className="mt-5 grid grid-cols-3 gap-1">
                  {BOTS.slice(0, 3).map((b, i) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => selectBot(i)}
                      className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl px-1 pb-2 pt-3 text-[12px] transition ${botIdx === i ? 'bg-zinc-100' : 'hover:bg-zinc-50'}`}
                    >
                      <BotFace bot={b} size={58} />
                      <span className="text-zinc-700">{b.name}</span>
                    </button>
                  ))}
                </div>
                <div className="mt-3 space-y-0.5">
                  {BOTS.slice(3).map((b, j) => {
                    const i = j + 3;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => selectBot(i)}
                        className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2 text-left transition ${botIdx === i ? 'bg-zinc-100' : 'hover:bg-zinc-50'}`}
                      >
                        <BotFace bot={b} size={40} />
                        <span className="min-w-0">
                          <span className="block text-[14px] font-medium">{b.name}</span>
                          <span className="block truncate text-[12.5px] text-zinc-500">{b.preview}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </aside>

              <div className="flex flex-col">
                <div className="flex items-center justify-between px-4 pt-4 sm:px-5">
                  <div className="flex gap-1.5 md:hidden">
                    {BOTS.map((b, i) => (
                      <button key={b.id} type="button" onClick={() => selectBot(i)} className={`cursor-pointer rounded-xl p-0.5 ${botIdx === i ? 'ring-2 ring-black/10' : ''}`}>
                        <BotFace bot={b} size={30} />
                      </button>
                    ))}
                  </div>
                  <span className="hidden md:block" />
                  <span className="hidden items-center gap-1.5 rounded-full border border-black/[0.08] py-1 pl-1.5 pr-3 text-[13.5px] font-medium shadow-sm sm:inline-flex">
                    <BotFace bot={bot} size={22} />
                    {bot.name}
                  </span>
                  <span className="rounded-full border border-black/[0.08] px-3 py-1 text-[13px] font-medium">Share</span>
                </div>
                <div className="mt-3 text-center text-[12.5px] text-zinc-400">{bot.time}</div>
                <div key={bot.id} className="flex-1 space-y-4 px-4 py-4 sm:px-5">
                  {bot.thread.map((m, i) => (
                    <div key={i} className={`flex animate-nimbus-msg-in ${m.from === 'you' ? 'justify-end' : 'justify-start'}`} style={{ animationDelay: `${i * 120}ms` }}>
                      <div className={`max-w-[560px] rounded-2xl px-4 py-2.5 text-[14.5px] leading-[1.5] ${m.from === 'you' ? 'bg-[#0a0a0a] text-white' : 'bg-zinc-100 text-[#0a0a0a]'}`}>
                        {m.text}
                      </div>
                    </div>
                  ))}
                  {bot.approval && (
                    <div className="max-w-[340px] animate-nimbus-msg-in rounded-2xl border border-black/[0.08] bg-white p-4 shadow-[0_10px_30px_rgba(15,23,42,0.08)]">
                      <div className="text-[12px] text-zinc-400">Waiting for your yes</div>
                      <div className="mt-1 text-[14.5px] font-medium">{bot.approval.title}</div>
                      <div className="text-[13px] text-zinc-500">{bot.approval.detail}</div>
                      {approved ? (
                        <div className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-emerald-700">
                          <Check className="h-4 w-4" />
                          {approved === 'sent' ? 'Sent. I will tell you when Alex replies.' : 'Opened the draft for you to edit.'}
                        </div>
                      ) : (
                        <div className="mt-3 flex gap-2">
                          <button type="button" onClick={() => setApproved('sent')} className="cursor-pointer rounded-full bg-[#0a0a0a] px-3.5 py-1.5 text-[13px] font-medium text-white">
                            {bot.approval.action}
                          </button>
                          <button type="button" onClick={() => setApproved('review')} className="cursor-pointer rounded-full border border-black/[0.1] px-3.5 py-1.5 text-[13px] font-medium">
                            Edit draft
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-[13px] text-zinc-400">
                    <CloudMascotAvatar mood={bot.mood === 'success' ? 'success' : 'orchestrating'} size={26} accent={bot.accent} />
                    {bot.working}
                  </div>
                </div>
                <div className="px-4 pb-4 sm:px-5">
                  <div className="flex items-center gap-3 rounded-full border border-black/[0.08] px-3 py-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full border border-black/[0.08] text-zinc-400">
                      <Plus className="h-4 w-4" />
                    </span>
                    <span className="flex-1 text-[14px] text-zinc-400">Message {bot.name}</span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0a0a0a] text-white">
                      <Mic className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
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
              <div className="flex flex-wrap items-end gap-5 sm:gap-8">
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
            className="relative flex min-h-[440px] flex-col items-center justify-center overflow-hidden rounded-[28px] bg-[radial-gradient(circle_at_30%_20%,#bae6fd_0%,transparent_45%),radial-gradient(circle_at_75%_70%,#e9d5ff_0%,transparent_50%),linear-gradient(180deg,#e0f2fe_0%,#ede9fe_100%)] px-6 py-12 text-center"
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
              A small cloud that does your chores. {latestTag ? `${latestTag} is out now` : 'The latest build is out now'} for macOS and Windows, free and open source.
            </p>
            <a href="#download" className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[14px] font-medium shadow-sm transition hover:bg-zinc-50">
              <Download className="h-4 w-4" /> Get {latestTag ?? 'the latest'}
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
            <Card bot={BOTS[0]} title="Spots work before you ask" body="Due dates, unanswered threads, renewals: it raises them and offers to handle them.">
              <Panel className="p-4">
                <div className="flex items-start gap-2.5">
                  <BotFace bot={BOTS[0]} size={28} />
                  <div className="text-[13.5px] leading-snug">
                    <span className="font-medium">Inbox Bot</span> <span className="text-zinc-400">8:02 AM</span>
                    <p className="mt-0.5 text-zinc-700">Three invoices fall due this week. Want me to match them to receipts and draft reminders?</p>
                  </div>
                </div>
              </Panel>
              <Panel className="mt-2 space-y-2.5 p-4 text-[13.5px]">
                {['Northwind Studio', 'Helios Freight', 'Marlow & Co', 'Atlas Robotics'].map((n, i) => (
                  <div key={n} className="flex items-center gap-2.5">
                    <span className={`flex h-4 w-4 items-center justify-center rounded-full ${i === 0 ? 'bg-emerald-500 text-white' : 'border border-zinc-300'}`}>
                      {i === 0 && <Check className="h-3 w-3" />}
                    </span>
                    {n}
                  </div>
                ))}
              </Panel>
            </Card>

            <Card bot={BOTS[3]} title="Clicks, types and exports for you" body="It works the apps on your screen, including the ones with no API at all.">
              <Panel className="p-4">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-medium">Computer</span>
                  <Tag tone="amber">You can take over</Tag>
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

            <Card bot={BOTS[1]} title="Routines on a schedule" body="Any request can repeat: every morning, every Friday, or when a file shows up.">
              <Panel className="p-4">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="flex items-center gap-2 font-medium">
                    <BotFace bot={BOTS[1]} size={22} /> Weekly report
                  </span>
                  <Tag>Every Friday 5 PM</Tag>
                </div>
                <div className="mt-4 flex h-[130px] items-end gap-2">
                  {[46, 30, 62, 44, 70, 52, 78, 60, 74, 88].map((h, i) => (
                    <div key={i} className="flex-1 rounded-t-md bg-indigo-300/80" style={{ height: `${h}%` }} />
                  ))}
                </div>
              </Panel>
            </Card>

            <Card bot={BOTS[0]} title="Fluent in Google Workspace" body="Gmail, Docs, Sheets, Calendar and Drive, through the account you already signed in with.">
              <Panel className="divide-y divide-black/[0.05] text-[13.5px]">
                {[
                  ['Gmail', '3 replies drafted', 'green'],
                  ['Google Docs', 'Launch brief written', 'green'],
                  ['Google Sheets', 'Pricing updated', 'green'],
                  ['Calendar', 'Review moved to 3:00 PM', 'plain'],
                  ['Drive', 'PDF shared with you only', 'plain'],
                ].map(([app, what, tone]) => (
                  <div key={app} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="font-medium">{app}</span>
                    <Tag tone={tone as 'green' | 'plain'}>{what}</Tag>
                  </div>
                ))}
              </Panel>
            </Card>

            <Card bot={BOTS[2]} title="Bots pass work along" body="One bot can hand a piece to another, and every handoff shows up in your thread.">
              <Panel className="space-y-3 p-4 text-[13.5px]">
                <div className="flex items-start gap-2.5">
                  <BotFace bot={BOTS[2]} size={26} />
                  <p className="text-zinc-700">
                    <span className="font-medium text-[#0a0a0a]">Files Bot</span> Found 4 receipts in Downloads.{' '}
                    <span className="rounded bg-sky-50 px-1 text-sky-700">@Inbox Bot</span> can you attach them to the expense email?
                  </p>
                </div>
                <div className="flex items-center gap-2.5 text-zinc-400">
                  <BotFace bot={{ ...BOTS[0], mood: 'thinking' }} size={26} />
                  Thinking
                </div>
              </Panel>
            </Card>

            <Card bot={BOTS[4]} title="Remembers how you like it" body="Mention a preference once and it sticks, across every thread.">
              <div className="flex h-[170px] flex-col justify-between">
                <div className="self-end rounded-2xl bg-white px-3.5 py-2 text-[13.5px] shadow-sm">FYI, Alex only reads PDFs.</div>
                <div className="flex items-center gap-2 text-[13px] text-zinc-500">
                  <CloudMascotAvatar mood="thinking" size={28} />
                  I'll attach PDFs for Alex from now on.
                </div>
              </div>
            </Card>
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
                <div className="flex flex-col gap-3 rounded-[16px] bg-gradient-to-b from-sky-50 to-indigo-50/50 p-4 sm:p-5">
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
            eyebrow="Bot library"
            title="Pick a bot, give it a job."
            body="Each one already knows its routine. Tell it how you like things done and it takes it from there."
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
              className="hidden flex-col overflow-hidden rounded-[22px] border border-black/[0.07] bg-gradient-to-b from-sky-100 via-indigo-50 to-white p-5 lg:flex"
            >
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="font-medium text-zinc-600">Floating bot</span>
                <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-zinc-500 shadow-sm">{shortcut} from any app</span>
              </div>
              <div className="relative mt-6 flex flex-1 flex-col items-center">
                <div className="w-full rounded-2xl rounded-bl-md border border-black/[0.06] bg-white p-3.5 text-[13px] leading-snug shadow-[0_14px_36px_rgba(30,41,99,0.12)]">
                  <div className="flex items-center gap-2 font-medium">
                    <BotFace bot={BOTS[0]} size={22} /> Inbox Bot
                  </div>
                  <p className="mt-2 text-zinc-700">Drafted a reply to Northwind: &ldquo;Thanks, the renewal works for us at the same seat count.&rdquo;</p>
                  <div className="mt-2.5 flex gap-1.5">
                    <span className="rounded-full bg-[#0a0a0a] px-3 py-1 text-[12px] text-white">Send</span>
                    <span className="rounded-full border border-zinc-200 px-3 py-1 text-[12px]">Edit</span>
                  </div>
                </div>
                <div className="mt-2 self-end rounded-2xl rounded-br-md bg-[#0a0a0a] px-3 py-2 text-[13px] text-white">send it, then do the other two</div>
                <DraggableMascot
                  mode="free"
                  boundsRef={floatingCardRef}
                  ariaLabel="Drag floating bot around this card"
                  onDragStart={() => setCardDragging(true)}
                  onDragEnd={() => {
                    setCardDragging(false);
                    setCardDragged(true);
                  }}
                  className="mt-auto flex flex-col items-center pt-4"
                >
                  <div className="landing-drift" style={{ animationPlayState: cardDragging ? 'paused' : 'running' }}>
                    <CloudMascotAvatar mood={cardDragging ? 'success' : 'speaking'} size={150} interactive hovered={cardDragging} />
                  </div>
                  <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-medium text-zinc-500 shadow-sm">
                    {cardDragging ? 'Smooth flight!' : cardDragged ? 'Double-click to reset' : 'Drag me around'}
                  </span>
                </DraggableMascot>
              </div>
            </div>
          </div>
        </section>

        {/* SECURITY */}
        <section id="security" className="mx-auto max-w-[1240px] scroll-mt-20 px-5 pt-28 sm:px-6">
          <SectionHead eyebrow="Privacy and control" title="Your computer, your rules." body="Nimbus runs on your machine. You decide what each bot may touch; the rest stays out of reach." />
          <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card title="Local by design" body="Bots work locally through your signed-in Antigravity app. There is no Nimbus server for your files to pass through.">
              <Panel>
                <RowList label="This computer" rows={[['Inbox Bot', 'working'], ['Files Bot', 'idle'], ['Docs Bot', 'working']]} />
              </Panel>
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[12px] text-zinc-500">
                <Lock className="h-3 w-3" /> Local only · open source
              </div>
            </Card>
            <Card title="Secrets are off limits" body="Passwords, keys, keychains, browser profiles and .env files are always off limits, whatever a bot is asked.">
              <Panel>
                <RowList label="Always blocked" mono rows={[['~/.ssh', 'locked'], ['Keychain', 'locked'], ['Browser profiles', 'locked'], ['.env files', 'locked']]} />
              </Panel>
            </Card>
            <Card title="You approve what matters" body="Set files, shell, mail, messages and screen control to Always, Ask or Never. Every decision is logged.">
              <Panel className="text-[13px]">
                <div className="px-3.5 pt-3 text-[11.5px] text-zinc-400">Permissions</div>
                {[
                  ['Mail · send', 'Ask'],
                  ['Files · change', 'Always'],
                  ['Shell', 'Ask'],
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
                  <span className="rounded-md border border-zinc-200 px-2 py-0.5 text-zinc-500">Not now</span>
                </div>
              </div>
            </Card>
          </div>
        </section>

        {/* PLAN STRIP */}
        <section className="mx-auto max-w-[1240px] px-5 pt-20 sm:px-6">
          <div className="relative flex flex-col items-start justify-between gap-4 border-y border-black/[0.07] py-6 sm:flex-row sm:items-center">
            <span className="absolute -top-px left-0 h-px w-3 bg-[#0a0a0a]" />
            <p className="text-[15.5px]">Works with the Google AI plan behind your Antigravity sign-in. No API keys, no separate bill, free and open source.</p>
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
                Install Nimbus, open it once to connect to Antigravity, and press {shortcut}. That is the whole setup.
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
              { name: 'macOS · Apple Silicon', meta: `M1 and later · macOS 11+ · ${latestTag ?? 'latest'}`, href: DOWNLOADS.macArm, primary: isMac },
              { name: 'macOS · Intel', meta: `Intel Macs · macOS 11+ · ${latestTag ?? 'latest'}`, href: DOWNLOADS.macIntel, primary: false },
              { name: 'Windows', meta: `Windows 10 and 11 · 64-bit · ${latestTag ?? 'latest'}`, href: DOWNLOADS.win, primary: !isMac },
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
            These buttons always install the latest release{latestTag ? ` (${latestTag})` : ''}. Not yet notarized: on macOS, right-click Nimbus and choose Open the first time; on Windows, choose More info, then Run anyway. Checksums are on
            the{' '}
            <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="underline decoration-zinc-300 underline-offset-4 hover:text-[#0a0a0a]">
              release page
            </a>
            .
          </p>
          <div className="mt-6 flex max-w-[760px] items-center justify-between gap-3 rounded-2xl border border-black/[0.08] bg-white px-4 py-3">
            <code className="overflow-x-auto whitespace-nowrap font-mono text-[12px] text-zinc-600">{SOURCE_CMD}</code>
            <button type="button" onClick={copySource} className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-zinc-200 px-3 py-1 text-[12px] font-medium">
              {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
              {copied ? 'Copied' : 'Build from source'}
            </button>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="mx-auto max-w-[1240px] px-5 pb-12 sm:px-6">
        <div className="grid grid-cols-2 gap-10 border-t border-black/[0.07] pt-10 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div className="col-span-2 max-w-[300px] md:col-span-1">
            <div className="flex items-center gap-2">
              <CloudMascotAvatar mood="idle" size={26} />
              <span className="text-[15px] font-semibold">Nimbus</span>
            </div>
            <p className="mt-3 text-[13.5px] leading-relaxed text-zinc-500">
              Personal AI bots for macOS and Windows, running on your Antigravity Google AI plan. Free and open source under MIT.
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
            { h: 'Product', l: [['Bots', '#bots'], ['Security', '#security'], ['Download', '#download']] },
            { h: 'Resources', l: [['Documentation', `${REPO_URL}#readme`], ['Releases', RELEASES_URL], ['Issues', `${REPO_URL}/issues`]] },
            { h: 'Project', l: [['Source code', REPO_URL], ['Contributing', `${REPO_URL}/blob/main/CONTRIBUTING.md`], ['License (MIT)', `${REPO_URL}/blob/main/LICENSE`]] },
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
