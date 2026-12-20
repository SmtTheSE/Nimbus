import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, Search, X } from 'lucide-react';
import { BOT_TEMPLATES, type BotTemplate } from '../../shared/bot-templates.ts';
import { BOT_CATEGORIES, toReader, type BotCategory } from '../../shared/bot-profiles.ts';
import { BOT_TEAMS, teamTemplates, type BotTeam } from '../../shared/bot-teams.ts';
import { describeSchedule } from '../../shared/schedule.ts';
import { characterOf, getMascotLook } from '../mascot/looks';
import { SHAPES_BY_ID } from '../mascot/shapes';
import { tint } from './BotAvatar';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { ConnectorLogo } from './ConnectorLogo';

/** A library bot the person already has: the bot's own id and the name they gave it. */
export type OwnedBots = Record<string, { id: string; name: string }>;

export type GalleryPage = { kind: 'home' } | { kind: 'bot' | 'team'; id: string };

type Section = 'discover' | 'teams' | BotCategory;

const SECTIONS: { id: Section; label: string }[] = [{ id: 'discover', label: 'Discover' }, { id: 'teams', label: 'Teams' }, ...BOT_CATEGORIES];
const FEATURED = ['chief-of-staff', 'tech-lead', 'inbox-manager', 'research-analyst'];

const SCOPE_WORDS: Record<string, string> = {
  'mail.read': 'Read your mail',
  'mail.send': 'Send mail, after you say yes',
  'messages.read': 'Read your messages',
  'messages.send': 'Send messages, after you say yes',
  'files.read': 'Read files on this computer',
  'files.change': 'Create, rename and move files',
  'computer.see': 'See your screen',
  'computer.control': 'Use the mouse and keyboard',
};

const colorOf = (id: string) => SHAPES_BY_ID[characterOf(id)].color;
/** The colour a bot of the person's wears: the one they picked, or its character's own. */
export const ownColorOf = (botId: string) => {
  const look = getMascotLook(botId);
  return look?.color ?? SHAPES_BY_ID[look?.shape ?? characterOf(botId)].color;
};
const categoryLabel = (id: BotCategory) => BOT_CATEGORIES.find((c) => c.id === id)!.label;
const inCategory = (c: BotCategory) => BOT_TEMPLATES.filter((t) => t.profile.categories.includes(c));
const isLead = (id: string) => BOT_TEAMS.some((t) => t.lead === id);

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
export const PILL = `inline-flex shrink-0 items-center justify-center rounded-full border border-hairline bg-surface font-medium text-fg transition hover:bg-hover disabled:opacity-50 cursor-pointer ${FOCUS}`;
const QUIET = `inline-flex shrink-0 items-center justify-center rounded-full bg-subtle font-medium text-fg transition hover:bg-hover disabled:opacity-50 cursor-pointer ${FOCUS}`;
export const SOLID = `inline-flex shrink-0 items-center justify-center rounded-full bg-fg font-medium text-canvas transition hover:opacity-90 disabled:opacity-50 cursor-pointer ${FOCUS}`;

/** The soft wash of a bot's own colour that its mascot stands on. */
export function Stage({ color, className, children }: { color: string; className: string; children: React.ReactNode }) {
  return (
    <div
      aria-hidden
      className={`relative flex items-center justify-center overflow-hidden ${className}`}
      style={{ backgroundImage: `radial-gradient(120% 120% at 12% 0%, ${tint(color, 0.28)}, transparent 62%), linear-gradient(140deg, ${tint(color, 0.1)}, ${tint(color, 0.22)})` }}
    >
      {children}
    </div>
  );
}

/** A team standing together: the lead in the middle and in front. */
function TeamGroup({ team, size }: { team: BotTeam; size: number }) {
  const half = Math.ceil(team.members.length / 2);
  const member = (id: string) => (
    <span key={id} className="-mx-1">
      <CloudMascotAvatar bare noBlink size={size} seed={id} />
    </span>
  );
  return (
    <div className="flex items-end justify-center">
      {team.members.slice(0, half).map(member)}
      <span className="relative z-10 -mx-1">
        <CloudMascotAvatar bare size={Math.round(size * 1.5)} seed={team.lead} />
      </span>
      {team.members.slice(half).map(member)}
    </div>
  );
}

interface Actions {
  adding: string | null;
  owned: OwnedBots;
  onAdd: (id: string) => void;
  onAddTeam?: (id: string) => void;
  onOpenBot?: (botId: string) => void;
  go: (page: GalleryPage) => void;
}

function AddBot({ t, a, className = 'h-8 px-4 text-[13px]' }: { t: BotTemplate; a: Actions; className?: string }) {
  const mine = a.owned[t.id];
  if (mine && a.onOpenBot)
    return (
      <button type="button" disabled={a.adding !== null} aria-label={`Open ${mine.name}`} onClick={() => a.onOpenBot!(mine.id)} className={`${QUIET} ${className}`}>
        Open
      </button>
    );
  return (
    <button type="button" disabled={a.adding !== null} aria-label={`Add ${t.name}`} onClick={() => a.onAdd(t.id)} className={`${PILL} ${className}`}>
      {a.adding === t.id ? 'Adding…' : 'Add'}
    </button>
  );
}

const missingFrom = (team: BotTeam, owned: OwnedBots) => teamTemplates(team).filter((t) => !owned[t.id]);

function AddTeam({ team, a, className = 'h-8 px-4 text-[13px]', solid = false }: { team: BotTeam; a: Actions; className?: string; solid?: boolean }) {
  if (!a.onAddTeam) return null;
  const lead = a.owned[team.lead];
  if (!missingFrom(team, a.owned).length && lead && a.onOpenBot)
    return (
      <button type="button" disabled={a.adding !== null} aria-label={`Open ${team.name}`} onClick={() => a.onOpenBot!(lead.id)} className={`${solid ? SOLID : QUIET} ${className}`}>
        Open
      </button>
    );
  return (
    <button type="button" disabled={a.adding !== null} aria-label={`Add ${team.name}`} onClick={() => a.onAddTeam!(team.id)} className={`${solid ? SOLID : PILL} ${className}`}>
      {a.adding === `team:${team.id}` ? 'Adding…' : 'Add team'}
    </button>
  );
}

/** Name that opens the page; its hit area covers the whole row, under the Add button. */
function OpenName({ page, a, children, className }: { page: GalleryPage & { id: string }; a: Actions; children: React.ReactNode; className: string }) {
  return (
    <button
      type="button"
      data-open={`${page.kind}:${page.id}`}
      onClick={() => a.go(page)}
      className={`block max-w-full truncate text-left text-fg cursor-pointer after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-accent ${className}`}
    >
      {children}
    </button>
  );
}

function BotRow({ t, a, role }: { t: BotTemplate; a: Actions; role?: string }) {
  return (
    <li className="group relative -mx-3 flex items-start gap-3.5 rounded-2xl px-3 py-3 transition hover:bg-hover/60">
      <CloudMascotAvatar bare noBlink size={44} seed={t.id} />
      <div className="min-w-0 flex-1">
        <OpenName page={{ kind: 'bot', id: t.id }} a={a} className="text-[14.5px] font-medium leading-5">
          {t.name}
          {role && <span className="ml-2 text-[12.5px] font-normal text-fg-muted">{role}</span>}
        </OpenName>
        <p className="mt-1 line-clamp-2 text-[13.5px] leading-[1.5] text-fg-muted">{t.profile.summary}</p>
      </div>
      <span className="relative z-10">
        <AddBot t={t} a={a} />
      </span>
    </li>
  );
}

function FeaturedCard({ t, a }: { t: BotTemplate; a: Actions }) {
  return (
    <li className="nimbus-gallery-card group relative rounded-[22px] border border-hairline bg-surface p-2.5">
      <Stage color={colorOf(t.id)} className="h-[150px] rounded-[14px] md:aspect-[5/4] md:h-auto">
        <span className="nimbus-gallery-mascot">
          <CloudMascotAvatar bare size={92} seed={t.id} />
        </span>
      </Stage>
      <div className="flex items-center gap-2 px-1.5 pb-1 pt-3">
        <div className="min-w-0 flex-1">
          <OpenName page={{ kind: 'bot', id: t.id }} a={a} className="text-[14.5px] font-medium leading-5">{t.name}</OpenName>
          <p className="truncate text-[12.5px] text-fg-muted">{isLead(t.id) ? 'Leads the team' : categoryLabel(t.profile.categories[0])}</p>
        </div>
        <span className="relative z-10"><AddBot t={t} a={a} className="h-8 px-3.5 text-[13px]" /></span>
      </div>
    </li>
  );
}

function TeamCard({ team, a }: { team: BotTeam; a: Actions }) {
  const have = teamTemplates(team).length - missingFrom(team, a.owned).length;
  return (
    <li className="nimbus-gallery-card group relative flex flex-col rounded-[22px] border border-hairline bg-surface p-2.5">
      <Stage color={colorOf(team.members[0])} className="h-[132px] rounded-[14px]">
        <span className="nimbus-gallery-mascot"><TeamGroup team={team} size={50} /></span>
      </Stage>
      <div className="flex flex-1 flex-col px-1.5 pb-1.5 pt-3">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <OpenName page={{ kind: 'team', id: team.id }} a={a} className="text-[14.5px] font-medium leading-5">{team.name}</OpenName>
            <p className="truncate text-[12.5px] text-fg-muted">
              {team.members.length + 1} bots{have > 0 && ` · you have ${have}`}
            </p>
          </div>
          <span className="relative z-10"><AddTeam team={team} a={a} /></span>
        </div>
        <p className="mt-2 line-clamp-2 text-[13.5px] leading-[1.5] text-fg-muted">{team.about}</p>
      </div>
    </li>
  );
}

function Shelf({ title, count, onAll, children }: { title: string; count?: number; onAll?: () => void; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="mt-10 first:mt-0">
      <div className="mb-3 flex items-baseline gap-2">
        <h3 className="text-[16px] font-medium text-fg">{title}</h3>
        {count !== undefined && <span className="text-[14px] text-fg-muted">{count}</span>}
        {onAll && (
          <button type="button" aria-label={`View all in ${title}`} onClick={onAll} className={`ml-auto rounded-full text-[13.5px] text-fg-muted transition hover:text-fg cursor-pointer ${FOCUS}`}>
            View all
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

const ROWS = 'grid grid-cols-1 gap-x-12 gap-y-1 md:grid-cols-2';
const TEAM_CARDS = 'grid grid-cols-1 gap-4 sm:grid-cols-2';

/** One part of a bot's page: its name on the left, the facts on the right. */
function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="mt-10 grid grid-cols-1 gap-x-10 gap-y-4 border-t border-hairline pt-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <h3 className="text-[18px] font-medium tracking-tight text-fg">{title}</h3>
      <div className="min-w-0 divide-y divide-hairline">{children}</div>
    </section>
  );
}

function Fact({ name, note, icon, children }: { name: string; note?: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-3.5 first:pt-0 last:pb-0">
      {icon}
      <div className="min-w-0">
        <div className="text-[14.5px] font-medium text-fg">
          {name}
          {note && <span className="ml-2 text-[12.5px] font-normal text-fg-muted">{note}</span>}
        </div>
        <p className="mt-1 text-[13.5px] leading-[1.55] text-fg-muted">{children}</p>
      </div>
    </div>
  );
}

function Figure({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12.5px] text-fg-muted">{name}</dt>
      <dd className="mt-1 flex min-h-6 items-center gap-1 text-[14.5px] text-fg">{children}</dd>
    </div>
  );
}

function Hero({ crumb, title, summary, color, stage, children, headingRef }: { crumb: string; title: string; summary: string; color: string; stage: React.ReactNode; children: React.ReactNode; headingRef: React.Ref<HTMLHeadingElement> }) {
  return (
    <div className="grid grid-cols-1 items-center gap-8 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <Stage color={color} className="nimbus-enter-pop order-first h-[200px] rounded-[26px] md:order-last md:h-[264px]">{stage}</Stage>
      <div className="min-w-0">
        <p className="text-[12.5px] text-fg-muted">{crumb}</p>
        <h2 ref={headingRef} tabIndex={-1} className="mt-2 text-[40px] font-medium leading-[1.08] tracking-[-0.035em] text-fg outline-none">{title}</h2>
        <p className="mt-4 max-w-[52ch] text-[16px] leading-[1.55] text-fg-muted">{summary}</p>
        <div className="mt-6 flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </div>
  );
}

/** First sentences of a routine's prompt, for the page. */
const gist = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  const cut = flat.match(/^.{40,220}?[.!?](?=\s|$)/)?.[0];
  return cut ?? flat;
};

const BIG = 'h-10 px-5 text-[14px]';

function BotPage({ t, a, headingRef }: { t: BotTemplate; a: Actions; headingRef: React.Ref<HTMLHeadingElement> }) {
  const p = t.profile;
  const mine = a.owned[t.id];
  const home = p.categories[0];
  const teams = BOT_TEAMS.filter((team) => team.lead === t.id || team.members.includes(t.id));
  const more = inCategory(home).filter((x) => x.id !== t.id).slice(0, 4);
  const canDo = [...t.scope.map((s) => SCOPE_WORDS[s]), t.scope.includes('command(git commit)') ? 'Commit on a branch of its own' : '', t.scope.includes('command(npm test)') ? 'Run builds and tests' : ''].filter(Boolean);
  return (
    <>
      <Hero crumb={categoryLabel(home)} title={t.name} summary={p.summary} color={colorOf(t.id)} stage={<CloudMascotAvatar size={156} seed={t.id} bare />} headingRef={headingRef}>
        {mine && a.onOpenBot && (
          <button type="button" disabled={a.adding !== null} onClick={() => a.onOpenBot!(mine.id)} className={`${SOLID} ${BIG}`}>Open {mine.name}</button>
        )}
        <button type="button" disabled={a.adding !== null} onClick={() => a.onAdd(t.id)} className={`${mine && a.onOpenBot ? PILL : SOLID} ${BIG}`}>
          {a.adding === t.id ? 'Adding…' : mine ? 'Add another' : 'Add bot'}
        </button>
      </Hero>

      <dl className="mt-10 grid grid-cols-2 gap-6 border-t border-hairline pt-4 md:grid-cols-4">
        <Figure name="Good for">{p.categories.map(categoryLabel).join(', ')}</Figure>
        <Figure name="Playbooks">{p.playbooks.length}</Figure>
        <Figure name="Runs on its own">{t.routines.length || 'Only when asked'}</Figure>
        <Figure name="Apps">
          {p.apps.map((x) => (
            <span key={x.name} title={x.name}><ConnectorLogo name={x.name} size={26} /></span>
          ))}
        </Figure>
      </dl>

      <Part title="What it already knows">
        <Fact name="Its job">{toReader(p.job)}</Fact>
        <Fact name="Not its job">{toReader(p.notJob)}</Fact>
        <Fact name="First day">{toReader(p.firstDay)}</Fact>
        <Fact name="After that">{toReader(p.everyDay)}</Fact>
      </Part>
      <Part title="Playbooks it can run">
        {p.playbooks.map((b) => <Fact key={b.name} name={b.name}>{toReader(b.use)}</Fact>)}
      </Part>
      {t.routines.length > 0 && (
        <Part title="Jobs that run on their own">
          {t.routines.map((r) => <Fact key={r.name} name={r.name} note={describeSchedule(r.schedule)}>“{gist(r.prompt)}” Off until you turn it on.</Fact>)}
        </Part>
      )}
      <Part title="Apps it works with">
        {p.apps.map((x) => <Fact key={x.name} name={x.name} icon={<ConnectorLogo name={x.name} size={34} />}>{x.why}</Fact>)}
      </Part>
      <Part title="What it may do">
        {canDo.length > 0 && <Fact name="Part of its job">{canDo.join('. ')}.</Fact>}
        <Fact name="Asks you first">Anything outside its job, and before it sends, shares, deletes or pays.</Fact>
      </Part>
      <Part title="A good first request">
        <p className="text-[15px] leading-[1.6] text-fg">“{t.firstRun}”</p>
        <p className="mt-2 pt-2 text-[12.5px] text-fg-muted">Waiting in the text box after you add it.</p>
      </Part>

      {teams.length > 0 && (
        <div className="mt-12">
          <Shelf title={isLead(t.id) ? 'Teams it leads' : 'Teams it is in'}>
            <ul className={TEAM_CARDS}>{teams.slice(0, 2).map((team) => <TeamCard key={team.id} team={team} a={a} />)}</ul>
          </Shelf>
        </div>
      )}
      {more.length > 0 && (
        <div className="mt-12">
          <Shelf title={`More in ${categoryLabel(home)}`}>
            <ul className={ROWS}>{more.map((x) => <BotRow key={x.id} t={x} a={a} />)}</ul>
          </Shelf>
        </div>
      )}
    </>
  );
}

function TeamPage({ team, a, headingRef }: { team: BotTeam; a: Actions; headingRef: React.Ref<HTMLHeadingElement> }) {
  const bots = teamTemplates(team);
  const missing = missingFrom(team, a.owned);
  const mine = bots.filter((t) => a.owned[t.id]);
  const routines = bots.reduce((n, t) => n + t.routines.length, 0);
  return (
    <>
      <Hero crumb="Teams" title={team.name} summary={team.about} color={colorOf(team.members[0])} stage={<TeamGroup team={team} size={62} />} headingRef={headingRef}>
        <AddTeam team={team} a={a} solid className={BIG} />
        {mine.length > 0 && missing.length > 0 && (
          <span className="text-[13px] text-fg-muted">
            Adds {missing.length} {missing.length === 1 ? 'bot' : 'bots'}. {mine.map((t) => a.owned[t.id].name).join(', ')} {mine.length === 1 ? 'joins' : 'join'} from yours.
          </span>
        )}
      </Hero>

      <dl className="mt-10 grid grid-cols-2 gap-6 border-t border-hairline pt-4 md:grid-cols-4">
        <Figure name="Bots">{bots.length}</Figure>
        <Figure name="You already have">{mine.length || 'None yet'}</Figure>
        <Figure name="You talk to">{a.owned[team.lead]?.name ?? bots[0].name}</Figure>
        <Figure name="Jobs on a schedule">{routines ? `${routines}, off at first` : 'None'}</Figure>
      </dl>

      <Part title="Who does what">
        <ul className="-mt-3">{bots.map((t, i) => <BotRow key={t.id} t={t} a={a} role={i === 0 ? 'Lead' : undefined} />)}</ul>
      </Part>
      <Part title="How they work">
        {team.steps.map((s) => <Fact key={s.name} name={s.name}>{s.what}</Fact>)}
      </Part>
      <Part title="Best for">
        <p className="text-[14.5px] leading-[1.6] text-fg-muted">{team.forWho}</p>
      </Part>
      <Part title="A good first request">
        <p className="text-[15px] leading-[1.6] text-fg">“{team.firstRun}”</p>
        <p className="mt-2 pt-2 text-[12.5px] text-fg-muted">Waiting in the text box after you add the team.</p>
      </Part>

      <div className="mt-12">
        <Shelf title="Other teams">
          <ul className={TEAM_CARDS}>{BOT_TEAMS.filter((x) => x.id !== team.id).slice(0, 2).map((x) => <TeamCard key={x.id} team={x} a={a} />)}</ul>
        </Shelf>
      </div>
    </>
  );
}

const haystack = (t: BotTemplate) =>
  [t.name, t.tagline, t.profile.summary, t.profile.job, ...t.profile.categories.map(categoryLabel), ...t.profile.playbooks.map((b) => `${b.name} ${b.use}`), ...t.profile.apps.map((x) => x.name)].join(' ').toLowerCase();

interface Props extends Omit<Actions, 'go'> {
  page: GalleryPage;
  onPage: (page: GalleryPage) => void;
  /** The element that scrolls, so a page opens at its top and going back returns to the same row. */
  scroller: React.RefObject<HTMLDivElement | null>;
  onScratch: () => void;
  onFromLink?: () => void;
}

/** The bots and teams Nimbus comes with: shelves to browse, and a page for each one. */
export function BotGallery({ page, onPage, scroller, onScratch, onFromLink, ...rest }: Props) {
  const [section, setSection] = useState<Section>('discover');
  const [query, setQuery] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const back = useRef<{ top: number; from: string } | null>(null);
  const a: Actions = {
    ...rest,
    go: (next) => {
      if (page.kind === 'home' && next.kind !== 'home') back.current = { top: scroller.current?.scrollTop ?? 0, from: `${next.kind}:${next.id}` };
      onPage(next);
    },
  };

  const key = page.kind === 'home' ? 'home' : `${page.kind}:${page.id}`;
  const seen = useRef(key);
  useLayoutEffect(() => {
    if (seen.current === key) return;
    seen.current = key;
    const el = scroller.current;
    if (!el) return;
    if (key === 'home') {
      el.scrollTop = back.current?.top ?? 0;
      el.querySelector<HTMLElement>(`[data-open="${back.current?.from}"]`)?.focus({ preventScroll: true });
    } else {
      el.scrollTop = 0;
      heading.current?.focus({ preventScroll: true });
    }
  }, [key, scroller]);

  useEffect(() => {
    if (page.kind === 'home') scroller.current?.scrollTo({ top: back.current?.top ?? 0 });
  }, [section]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = query.trim().toLowerCase();
  const found = useMemo(() => {
    if (!q) return null;
    const words = q.split(/\s+/);
    const hit = (text: string) => words.every((w) => text.includes(w));
    return {
      bots: BOT_TEMPLATES.filter((t) => hit(haystack(t))),
      teams: BOT_TEAMS.filter((t) => hit(`${t.name} ${t.tagline} ${t.about} ${t.forWho}`.toLowerCase())),
    };
  }, [q]);

  const bot = page.kind === 'bot' ? BOT_TEMPLATES.find((t) => t.id === page.id) : undefined;
  const team = page.kind === 'team' ? BOT_TEAMS.find((t) => t.id === page.id) : undefined;
  if (bot || team)
    return (
      <div key={key} className="nimbus-enter-fade">
        <button type="button" onClick={() => onPage({ kind: 'home' })} className={`-ml-2 mb-6 inline-flex h-8 items-center gap-1 rounded-full pl-1.5 pr-3 text-[13.5px] text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer ${FOCUS}`}>
          <ChevronLeft aria-hidden className="h-4 w-4 stroke-[1.75]" />
          All bots
        </button>
        {bot ? <BotPage t={bot} a={a} headingRef={heading} /> : <TeamPage team={team!} a={a} headingRef={heading} />}
      </div>
    );

  const pick = (next: Section) => {
    back.current = null;
    setQuery('');
    setSection(next);
  };
  const shownCategory = BOT_CATEGORIES.find((c) => c.id === section);

  return (
    <div className="nimbus-enter-fade">
      <header className="flex flex-wrap items-center gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-hairline bg-surface">
          <CloudMascotAvatar bare size={40} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[28px] font-medium leading-tight tracking-[-0.025em] text-fg">Bots</h2>
          <p className="text-[14px] text-fg-muted">{BOT_TEMPLATES.length} bots and {BOT_TEAMS.length} teams, ready to work</p>
        </div>
        <div className="flex items-center gap-2">
          {onFromLink && <button type="button" onClick={onFromLink} className={`${PILL} h-9 px-4 text-[13.5px]`}>Add from link</button>}
          <button type="button" onClick={onScratch} className={`${SOLID} h-9 px-4 text-[13.5px]`}>Make your own</button>
        </div>
      </header>

      <div className="mb-8 mt-7 flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Kinds of bots" className="-ml-1 flex min-w-0 flex-1 flex-wrap items-center gap-0.5">
          {SECTIONS.map((s) => {
            const on = !q && section === s.id;
            return (
              <button key={s.id} type="button" aria-pressed={on} onClick={() => pick(s.id)} className={`h-8 shrink-0 rounded-full px-3 text-[13.5px] transition cursor-pointer ${FOCUS} ${on ? 'bg-subtle font-medium text-fg' : 'text-fg-muted hover:text-fg'}`}>
                {s.label}
              </button>
            );
          })}
        </div>
        <div className="relative w-full sm:w-[228px]">
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 stroke-[1.75] text-fg-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bots"
            aria-label="Search bots"
            className="h-9 w-full rounded-full border border-hairline bg-surface pl-10 pr-9 text-[13.5px] text-fg placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className={`absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg cursor-pointer ${FOCUS}`}>
              <X aria-hidden className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {found ? (
        found.bots.length || found.teams.length ? (
          <div>
            {found.bots.length > 0 && <Shelf title="Bots" count={found.bots.length}><ul className={ROWS}>{found.bots.map((t) => <BotRow key={t.id} t={t} a={a} />)}</ul></Shelf>}
            {found.teams.length > 0 && <Shelf title="Teams" count={found.teams.length}><ul className={TEAM_CARDS}>{found.teams.map((t) => <TeamCard key={t.id} team={t} a={a} />)}</ul></Shelf>}
          </div>
        ) : (
          <div role="status" className="flex flex-col items-center py-16 text-center">
            <CloudMascotAvatar size={72} bare mood="searching" />
            <p className="mt-4 text-[15px] font-medium text-fg">No bot for “{query.trim()}” yet</p>
            <p className="mt-1 text-[13.5px] text-fg-muted">Describe the job and make one.</p>
            <button type="button" onClick={onScratch} className={`${PILL} mt-4 h-9 gap-1.5 px-4 text-[13.5px]`}>
              Make your own <ArrowUpRight aria-hidden className="h-4 w-4 stroke-[1.75]" />
            </button>
          </div>
        )
      ) : section === 'discover' ? (
        <div>
          <Shelf title="Featured">
            <ul className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {FEATURED.map((id) => <FeaturedCard key={id} t={BOT_TEMPLATES.find((t) => t.id === id)!} a={a} />)}
            </ul>
          </Shelf>
          <Shelf title="Teams" count={BOT_TEAMS.length}>
            <ul className={TEAM_CARDS}>{BOT_TEAMS.map((t) => <TeamCard key={t.id} team={t} a={a} />)}</ul>
          </Shelf>
          {BOT_CATEGORIES.map((c) => {
            const all = inCategory(c.id);
            const home = all.filter((t) => t.profile.categories[0] === c.id);
            return (
              <Shelf key={c.id} title={c.label} count={all.length} onAll={all.length > home.length ? () => pick(c.id) : undefined}>
                <ul className={ROWS}>{home.map((t) => <BotRow key={t.id} t={t} a={a} />)}</ul>
              </Shelf>
            );
          })}
        </div>
      ) : section === 'teams' ? (
        <Shelf title="Teams" count={BOT_TEAMS.length}>
          <ul className={TEAM_CARDS}>{BOT_TEAMS.map((t) => <TeamCard key={t.id} team={t} a={a} />)}</ul>
        </Shelf>
      ) : (
        shownCategory && (
          <Shelf title={shownCategory.label} count={inCategory(shownCategory.id).length}>
            <ul className={ROWS}>{inCategory(shownCategory.id).map((t) => <BotRow key={t.id} t={t} a={a} />)}</ul>
          </Shelf>
        )
      )}
    </div>
  );
}
