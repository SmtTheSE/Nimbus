/**
 * Team chats: a job too big for one bot becomes a group chat the lead opens. This file is the pure part:
 * what counts as big, how a bot's reply is read, and the board, which is the one place that says who owns
 * what. Every change to the board goes through the functions here, so a piece never has two owners and
 * nobody checks their own work, whatever the bots write. Running it is backend/team-chats.ts.
 */

export interface TeamLimits {
  /** Helpers besides the lead. */
  minMembers: number;
  maxMembers: number;
  maxPieces: number;
  /** Bots working at the same moment. */
  maxParallel: number;
  /** Model turns for the whole job, the lead's included. */
  maxTurns: number;
  /** Turns one piece may take, hand-overs and fixes included. */
  maxPieceTurns: number;
  /** Times a piece goes back for fixes before the lead settles it. */
  maxFixes: number;
  /** Questions to teammates per piece. */
  maxAsks: number;
  /** Questions to the user for the whole job. */
  maxQuestions: number;
  maxMinutes: number;
  maxTurnMinutes: number;
  /** Failed turns in a row, across the team, before the job ends. */
  maxFailures: number;
  /** Times the lead looks at all the pieces together before the answer. */
  maxLooks: number;
  /** Restarts of Nimbus one job is carried across. */
  maxResumes: number;
}

export const TEAM_LIMITS: TeamLimits = Object.freeze({
  minMembers: 2,
  maxMembers: 5,
  maxPieces: 8,
  maxParallel: 3,
  maxTurns: 40,
  maxPieceTurns: 6,
  maxFixes: 2,
  maxAsks: 2,
  maxQuestions: 3,
  maxMinutes: 60,
  maxTurnMinutes: 20,
  maxFailures: 4,
  maxLooks: 2,
  maxResumes: 3,
});

/** todo: ready or waiting for an earlier piece. asking: waits for a teammate. blocked: the lead decides. */
export type PieceStatus = 'todo' | 'working' | 'asking' | 'review' | 'blocked' | 'done' | 'dropped';

export interface TeamPiece {
  id: string;
  title: string;
  brief: string;
  /** Exactly one bot, always. */
  ownerId: string;
  reviewerId: string;
  /** Pieces that must be finished first. */
  after: string[];
  status: PieceStatus;
  result: string;
  files: unknown[];
  /** What the owner still has to read: fixes asked for, an answer, the lead's decision. */
  notes: string[];
  /** Why it was dropped or is blocked, in plain words. */
  reason?: string;
  /** A teammate or the lead looked at it and was happy. False when it was accepted without that. */
  checked: boolean;
  turns: number;
  fixes: number;
  asks: number;
  failures: number;
  /** Bots that already had it. */
  tried: string[];
  /** How the owner says it was checked. */
  proof?: string;
  /** Files the result names that Nimbus did not find on this computer. */
  missing?: string[];
  /** The model that made it, so another one can check it. */
  model?: string;
  /** What the checker asked to have changed, each time. */
  sentBack?: string[];
  /** Small things the checker saw that did not hold it up; the lead puts them right in the answer. */
  small?: string;
}

export interface TeamAsk {
  id: string;
  /** Null when the user asked. */
  from: string | null;
  to: string;
  pieceId: string | null;
  text: string;
}

export type IssueKind = 'concern' | 'blocked' | 'failed' | 'disagree' | 'user';
/** Something the lead has to settle. */
export interface TeamIssue {
  id: string;
  kind: IssueKind;
  from: string | null;
  pieceId: string | null;
  text: string;
  /** Waits for the user's answer. */
  parked?: boolean;
}

/** whole: the lead looks at all the finished pieces together. */
export type TeamJobKind = 'name' | 'talk' | 'work' | 'review' | 'answer' | 'decide' | 'whole';
/** One bot's turn. Kept with the team, so a restart knows what was cut off. */
export interface TeamJob {
  id: string;
  kind: TeamJobKind;
  botId: string;
  pieceId?: string;
  askId?: string;
  issueIds?: string[];
  startedAt: string;
  waitingOn?: 'background' | 'approval' | 'question';
}

/** Something everyone has to build on: a number, a date, a decision. */
export interface TeamFact {
  by: string;
  text: string;
}

export type TeamStatus = 'active' | 'wrapping' | 'done' | 'stopped' | 'failed';

export interface TeamChat {
  id: string;
  name: string;
  goal: string;
  /** The user's own words. */
  request: string;
  leadId: string;
  memberIds: string[];
  threadId: string;
  originThreadId: string;
  /** Each bot's own chat for this job, so it remembers what it did. */
  workThreads: Record<string, string>;
  status: TeamStatus;
  /** Plain words: why it ended, when it did not end well. */
  reason?: string;
  /** The lead still has to name the group: why the name it has will not do, and how often it was asked. */
  naming?: { why: string; tries: number };
  /** The user chose the name: it stays, unless they ask for another. */
  namedByUser?: boolean;
  /** Members who have not spoken in the opening round yet. */
  talk: string[];
  pieces: TeamPiece[];
  asks: TeamAsk[];
  issues: TeamIssue[];
  jobs: TeamJob[];
  /** Open question to the user. */
  question?: { text: string; messageId: string };
  /** What the team found or agreed, told to every bot in every turn. */
  facts?: TeamFact[];
  /** What the team learned for next time, after something had to be done again. */
  lessons?: string[];
  /** Times the lead looked at the whole. */
  looks?: number;
  /** Told to a bot in its next turn: what Nimbus did not let it do, and why. */
  hints: Record<string, string[]>;
  /** Last group message each bot has read. */
  seen: Record<string, string>;
  turns: number;
  questions: number;
  failures: number;
  resumes: number;
  /** Something changed since the last answer to the user. */
  dirty: boolean;
  nextId: number;
  createdAt: string;
  deadlineAt: string;
  finishedAt: string | null;
}

/** What a message in a team job is, for Studio to draw it. Stored on the message. */
export interface TeamNote {
  id: string;
  event: 'opened' | 'say' | 'event' | 'result' | 'question' | 'brief' | 'final' | 'ended';
  pieceId?: string;
  /** The chat this line leads to. */
  threadId?: string;
  label?: string;
}

// ---------- Is it big? ----------

const DELIVERABLE =
  /\b(website|site|landing page|web ?app|app|plan|strategy|budget|forecast|campaign|copy|blog|article|posts?|emails?|newsletter|deck|slides|presentation|report|research|analysis|spreadsheet|logo|design|brand|video|script|contract|proposal|pricing|schedule|itinerary|checklist|faq|press release|job description)s?\b|\b(kế hoạch|ngân sách|chiến dịch|báo cáo|nghiên cứu|bài viết|trang web|thiết kế|hợp đồng|lịch trình)/giu;
/** Parts of a piece of software: three of them in one request is work for more than one. */
const SOFTWARE = /\b(front ?-?end|back ?-?end|api|endpoint|database|schema|ui|screen|page|login|sign-?in|auth|test|e2e|docs|pipeline|ci|refactor|feature|review)s?\b/giu;
const WHOLE = /\b(end[- ]to[- ]end|from scratch|everything (?:we|i|you) need|the whole|full(?:y)?|complete|comprehensive|in depth|all of (?:it|this))\b|\b(toàn bộ|từ đầu đến cuối|trọn gói)/iu;
const PROJECT = /\b(launch|go[- ]to[- ]market|rebrand|business|company|start ?up|product|event|conference|wedding|move|migration|hiring|fundrais\w+|campaign|project)\b|\b(ra mắt|dự án|sự kiện|khởi nghiệp)/iu;
const TEAM = /\b(as a team|with (?:the|your) team|the (?:whole )?team|all (?:the|your|my) bots|everyone|work together|group chat)\b|\b(cả đội|cả nhóm|cùng nhau|mọi người)/iu;
const ALONE = /\b(just you|yourself|on your own|by yourself|alone|no (?:group|team)|without (?:the|a|any) (?:team|group|others?|other bots)|don'?t (?:open|start|make|create|use) (?:a |the )?(?:group|team))\b|\b(một mình|tự (?:bạn )?làm)\b/iu;

/** The user wants one bot on it. */
export const wantsOneBot = (prompt: string): boolean => ALONE.test(prompt);

/**
 * Looks like work for several people: more than one thing to deliver, a project with parts, a long brief
 * or a list of steps. Only a nudge: the lead reads the message and decides.
 */
export function looksBigJob(prompt: string): boolean {
  const p = String(prompt || '').trim();
  if (p.length < 25 || wantsOneBot(p)) return false;
  if (TEAM.test(p)) return true;
  const kinds = new Set([...p.matchAll(DELIVERABLE)].map((m) => m[0].toLowerCase().replace(/s$/, '')));
  const steps = (p.match(/(^|\n)\s*(\d+[.)]|[-*•])\s+\S/g) || []).length;
  let score = 0;
  if (kinds.size >= 2) score += kinds.size >= 3 ? 2 : 1;
  const parts = new Set([...p.matchAll(SOFTWARE)].map((m) => m[0].toLowerCase().replace(/s$/, ''))).size;
  if (parts >= 3) score += parts >= 4 ? 2 : 1;
  if (steps >= 3) score += steps >= 5 ? 2 : 1;
  if (WHOLE.test(p)) score += 1;
  if (PROJECT.test(p)) score += 1;
  if (p.length > 600) score += 1;
  return score >= 2;
}

// ---------- The name ----------

export const TEAM_NAME_CHARS = 40;
/** Says nothing about the job, alone or put together ("New team project"). */
const EMPTY_NAME = new Set('a an and the of for my our your new big short name team teams group groups chat chats project projects task tasks job jobs work plan plans launch untitled test general main bots bot collab collaboration squad crew nhóm đội dự án mới công việc'.split(' '));
const nameWords = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** A name as a bot wrote it, without quotes, markup or a full stop. */
export const cleanTeamName = (s: string): string => oneLine(s.split('\n').find((l) => l.trim()) ?? '', 200).replace(/^(?:group|team|chat)?\s*name\s*:\s*/i, '').replace(/^["'“”‘’«»\s]+|["'“”‘’«»\s.,:;!]+$/g, '');

/** Why a name will not do for a group, in words for the lead; '' when it is fine. */
export function teamNameProblem(name: string, { request = '', bots = [], taken = [] }: { request?: string; bots?: string[]; taken?: string[] } = {}): string {
  const words = nameWords(name);
  if (!words.length) return 'it has no name yet';
  if (name.length > TEAM_NAME_CHARS || words.length > 6) return `"${oneLine(name, 60)}" is too long`;
  if (words.every((w) => EMPTY_NAME.has(w))) return `"${name}" could be any group`;
  const who = new Set(bots.flatMap(nameWords));
  if (words.every((w) => who.has(w) || EMPTY_NAME.has(w))) return `"${name}" only says who is in it`;
  if (words.length >= 4 && ` ${nameWords(request).join(' ')} `.includes(` ${words.join(' ')} `)) return `"${name}" is copied from the request`;
  if (taken.some((t) => nameWords(t).join(' ') === words.join(' '))) return `there is already a group called "${name}"`;
  return '';
}

/** What the group is called until the lead has named it: what is being made. */
export function nameFromPieces(titles: string[]): string {
  const [a = '', b = ''] = titles.map((t) => oneLine(t, 24));
  if (!a) return 'Group chat';
  if (!b) return a;
  const both = `${a}${titles.length > 2 ? ', ' : ' and '}${b}`;
  return titles.length > 2 ? `${both} +${titles.length - 2}` : both;
}

// ---------- What a bot wrote ----------

export interface TeamPlanPiece {
  to: string;
  title: string;
  brief: string;
  /** 1-based numbers or titles of earlier pieces. */
  after: string[];
  check: string;
}
export interface TeamPlan {
  name: string;
  goal: string;
  say: string;
  pieces: TeamPlanPiece[];
}

const attrs = (raw: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of raw.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|“([^”]*)”)/g)) out[m[1].toLowerCase()] = (m[2] ?? m[3] ?? m[4] ?? '').trim();
  return out;
};
const list = (s = ''): string[] => s.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
const tidy = (s: string): string => s.replace(/\n{3,}/g, '\n\n').trim();
export const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max).trimEnd()}\n[cut here: ${s.length - max} more characters]` : s);
export const oneLine = (s: string, max: number): string => {
  const t = s.replace(/[#*_`>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** The team a lead asks for in its reply, and the reply without it. */
export function extractTeam(reply: string): { text: string; plan: TeamPlan | null } {
  const m = /<team\b([^>]*)>([\s\S]*?)(?:<\/team>|$)/i.exec(reply);
  if (!m) return { text: reply, plan: null };
  const a = attrs(m[1]);
  const pieces = [...m[2].matchAll(/<piece\b([^>]*)>([\s\S]*?)(?:<\/piece>|(?=<piece\b)|$)/gi)].map((p): TeamPlanPiece => {
    const x = attrs(p[1]);
    const brief = p[2].trim().slice(0, 6000);
    return { to: x.to || x.owner || '', title: x.title || oneLine(brief, 60), brief, after: list(x.after), check: x.check || x.reviewer || '' };
  }).filter((p) => p.to && p.brief);
  const say = /<say>([\s\S]*?)(?:<\/say>|(?=<piece\b)|$)/i.exec(m[2])?.[1].trim() ?? '';
  return {
    text: tidy(reply.slice(0, m.index) + reply.slice(m.index + m[0].length)),
    plan: { name: cleanTeamName(a.name || ''), goal: (a.goal || '').slice(0, 600), say, pieces },
  };
}

export type TeamMove =
  | { kind: 'result' | 'blocked' | 'concern' | 'askuser' | 'rename' | 'fact' | 'proof' | 'lesson'; text: string }
  | { kind: 'ready'; text: string }
  | { kind: 'ask'; to: string; text: string }
  | { kind: 'approve' | 'fix' | 'disagree' | 'retry' | 'accept' | 'drop'; piece: string; text: string }
  | { kind: 'give'; piece: string; to: string; text: string }
  | { kind: 'add'; to: string; title: string; text: string; after: string[]; check: string };

const MOVES = 'result|blocked|ask|approve|fix|disagree|concern|give|retry|accept|drop|add|askuser|rename|fact|proof|lesson|ready|pass|say';
const CLOSED = new RegExp(`<(${MOVES}|handoff)\\b([^<>]*?)(?:/>|>([\\s\\S]*?)</\\1\\s*>)`, 'gi');
const OPEN = new RegExp(`<(${MOVES}|handoff)\\b([^<>]*)>([\\s\\S]*?)(?=<(?:${MOVES}|handoff)\\b|$)`, 'gi');
/** These say it all by themselves: without a closing tag, what follows is ordinary talk. */
const BARE = new Set(['approve', 'accept', 'drop', 'retry', 'ready', 'pass']);

/** What a bot does in a team turn (the tags) and what it says to the group (the rest). */
export function parseMoves(reply: string): { say: string; moves: TeamMove[] } {
  const moves: TeamMove[] = [];
  let rest = String(reply || '');
  // The result first: it can be any text, tags included
  const r = /<result\b[^>]*>([\s\S]*)<\/result\s*>/i.exec(rest) ?? /<result\b[^>]*>([\s\S]*)$/i.exec(rest);
  if (r) {
    if (r[1].trim()) moves.push({ kind: 'result', text: r[1].trim() });
    rest = rest.slice(0, r.index) + rest.slice(r.index + r[0].length);
  }
  const take = (tag: string, raw: string, body = ''): string => {
    const a = attrs(raw);
    const text = body.trim();
    const piece = a.piece || a.id || '';
    const to = a.to || a.owner || '';
    switch (tag.toLowerCase()) {
      case 'blocked': moves.push({ kind: 'blocked', text: text || 'It did not say why.' }); break;
      case 'concern': if (text) moves.push({ kind: 'concern', text }); break;
      case 'askuser': if (text) moves.push({ kind: 'askuser', text }); break;
      case 'fact': if (text) moves.push({ kind: 'fact', text }); break;
      case 'proof': case 'lesson': if (text) moves.push({ kind: tag.toLowerCase() as 'proof', text }); break;
      case 'ready': moves.push({ kind: 'ready', text: '' }); break;
      case 'rename': if (text || a.name) moves.push({ kind: 'rename', text: text || a.name }); break;
      // In a team, handing work to another bot is asking it: owners only change on the board
      case 'handoff':
      case 'ask': if (text && to) moves.push({ kind: 'ask', to, text }); break;
      case 'approve': case 'fix': case 'disagree': case 'retry': case 'accept': case 'drop':
        moves.push({ kind: tag.toLowerCase() as 'approve', piece, text }); break;
      case 'give': moves.push({ kind: 'give', piece, to, text }); break;
      case 'add': if (text && to) moves.push({ kind: 'add', to, title: a.title || oneLine(text, 60), text, after: list(a.after), check: a.check || '' }); break;
      case 'say': return `\n${text}\n`;
    }
    return '';
  };
  rest = rest.replace(CLOSED, (_m, tag: string, raw: string, body?: string) => take(tag, raw, body));
  rest = rest.replace(OPEN, (_m, tag: string, raw: string, body: string) => (BARE.has(tag.toLowerCase()) ? `${take(tag, raw)}${body}` : take(tag, raw, body)));
  return { say: tidy(rest.replace(new RegExp(`</?(?:${MOVES}|handoff)\\b[^>]*>`, 'gi'), '')), moves };
}

/** A team reply as the user sees it in the bot's own chat: the words and the result, no tags. */
export function teamVisible(reply: string): string {
  const { say, moves } = parseMoves(reply);
  const said = moves.flatMap((m) => (m.kind === 'approve' || m.kind === 'accept' || m.kind === 'rename' || m.kind === 'fact' || m.kind === 'lesson' || m.kind === 'ready' ? [] : [m.text])).filter(Boolean);
  return tidy([say, ...said].filter(Boolean).join('\n\n'));
}

/** A reply still being written, without a team block that is not finished. */
export const withoutTeam = (text: string): string => extractTeam(text).text.replace(/<(?:t|te|tea|team\b[^>]*)$/i, '').trimEnd();

// ---------- The board ----------

export type Refused = { ok: false; reason: string };
export type Done = { ok: true };
const no = (reason: string): Refused => ({ ok: false, reason });
const yes: Done = { ok: true };

export const finished = (p: TeamPiece): boolean => p.status === 'done' || p.status === 'dropped';
export const pieceOf = (team: TeamChat, ref: string): TeamPiece | undefined => {
  const r = ref.trim().toLowerCase();
  return team.pieces.find((p) => p.id === r) ?? team.pieces.find((p) => p.title.toLowerCase() === r) ?? (/^\d+$/.test(r) ? team.pieces.find((p) => p.id === `p${r}`) : undefined);
};

const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'our', 'your', 'a', 'an', 'of', 'to', 'in', 'on', 'write', 'make', 'create', 'draft', 'prepare', 'do']);
const words = (s: string): Set<string> => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 1 && !STOP.has(w)));
const overlap = (a: Set<string>, b: Set<string>): number => {
  if (!a.size || !b.size) return 0;
  const both = [...a].filter((w) => b.has(w)).length;
  return both / (a.size + b.size - both);
};
/** The same work under two names. */
export function samePiece(a: { title: string; brief: string }, b: { title: string; brief: string }): boolean {
  const [ta, tb] = [words(a.title), words(b.title)];
  // "Budget" against "Launch budget": one word each is too little to go by, so the briefs decide
  if (Math.min(ta.size, tb.size) >= 2 && overlap(ta, tb) >= 0.75) return true;
  if (a.title.trim().toLowerCase() === b.title.trim().toLowerCase()) return true;
  const [ba, bb] = [words(a.brief), words(b.brief)];
  return Math.min(ba.size, bb.size) >= 3 && overlap(ba, bb) >= 0.7;
}

const load = (team: TeamChat, botId: string): number => team.pieces.filter((p) => !finished(p) && p.ownerId === botId).length;
const checks = (team: TeamChat, botId: string): number => team.pieces.filter((p) => !finished(p) && p.reviewerId === botId).length;

/** Who looks at a piece: the one asked for, else the teammate with least to check. Never the owner. */
export function pickReviewer(team: TeamChat, ownerId: string, wanted?: string, not: string[] = []): string {
  if (wanted && wanted !== ownerId && !not.includes(wanted) && (wanted === team.leadId || team.memberIds.includes(wanted))) return wanted;
  const free = team.memberIds.filter((id) => id !== ownerId && !not.includes(id));
  return free.sort((a, b) => checks(team, a) - checks(team, b))[0] ?? team.leadId;
}

const MAX_FACTS = 24;
/** Something everyone builds on from now on. False when it is known already. */
export function addFact(team: TeamChat, by: string, text: string): boolean {
  const fact = oneLine(text, 300);
  const known = team.facts ?? [];
  // Numbers decide: "$20,000" and "$25,000" in the same sentence are two different facts
  const same = (x: string): boolean => overlap(words(x), words(fact)) >= 0.8 && (x.match(/\d+/g) ?? []).join() === (fact.match(/\d+/g) ?? []).join();
  if (!fact || known.some((f) => same(f.text))) return false;
  team.facts = [...known, { by, text: fact }].slice(-MAX_FACTS);
  return true;
}

/** Adds work for one bot. Refused when it is on the board already, so nothing is done twice. */
export function addPiece(team: TeamChat, limits: TeamLimits, input: { ownerId: string; title: string; brief: string; after?: string[]; reviewerId?: string }): { ok: true; piece: TeamPiece } | (Refused & { same?: TeamPiece }) {
  if (!team.memberIds.includes(input.ownerId)) return no('that bot is not in this group');
  const same = team.pieces.find((p) => p.status !== 'dropped' && samePiece(p, input));
  if (same) return { ...no(`"${input.title}" is already on the board as ${same.id} "${same.title}"`), same };
  if (team.pieces.filter((p) => p.status !== 'dropped').length >= limits.maxPieces) return no(`the board is full (${limits.maxPieces} pieces)`);
  // Only pieces that are there already, so the order never goes round in a circle
  const after = [...new Set((input.after ?? []).map((r) => pieceOf(team, r)?.id).filter((x): x is string => Boolean(x)))];
  const piece: TeamPiece = {
    id: `p${team.pieces.length + 1}`, title: input.title.trim().slice(0, 80), brief: input.brief.trim(), ownerId: input.ownerId,
    reviewerId: pickReviewer(team, input.ownerId, input.reviewerId), after, status: 'todo', result: '', files: [], notes: [], checked: false,
    turns: 0, fixes: 0, asks: 0, failures: 0, tried: [input.ownerId],
  };
  team.pieces.push(piece);
  team.dirty = true;
  return { ok: true, piece };
}

/** Moves a piece to another bot. It leaves the first one at once: there is never a moment with two owners. */
export function givePiece(team: TeamChat, piece: TeamPiece, by: string, to: string, why = ''): Done | Refused {
  if (by !== team.leadId && by !== piece.ownerId) return no(`${piece.id} is not yours to give away`);
  if (finished(piece)) return no(`${piece.id} is finished`);
  if (!team.memberIds.includes(to)) return no('that bot is not in this group');
  if (to === piece.ownerId) return no('that bot already owns it');
  piece.ownerId = to;
  if (!piece.tried.includes(to)) piece.tried.push(to);
  if (piece.reviewerId === to) piece.reviewerId = pickReviewer(team, to);
  piece.status = 'todo';
  piece.failures = 0;
  if (why) piece.notes.push(why);
  team.asks = team.asks.filter((a) => a.pieceId !== piece.id);
  team.dirty = true;
  return yes;
}

export function submitPiece(team: TeamChat, piece: TeamPiece, by: string, text: string, files: unknown[] = []): Done | Refused {
  if (by !== piece.ownerId) return no(`${piece.id} belongs to someone else, so this was not used`);
  if (piece.status !== 'working') return no(`${piece.id} is not being worked on`);
  piece.result = text;
  if (files.length) piece.files = files;
  piece.notes = [];
  piece.status = 'review';
  team.dirty = true;
  return yes;
}

/** A check by the reviewer (or the lead). Nobody passes their own work. */
export function judgePiece(team: TeamChat, limits: TeamLimits, piece: TeamPiece, by: string, verdict: 'approve' | 'fix', text: string): Done | (Refused & { tooMany?: boolean }) {
  if (by === piece.ownerId) return no('nobody checks their own work');
  if (by !== piece.reviewerId && by !== team.leadId) return no(`${piece.id} is for someone else to check`);
  if (piece.status !== 'review') return no(`${piece.id} is not ready to check`);
  if (verdict === 'approve') {
    piece.status = 'done';
    piece.checked = true;
    piece.small = text || undefined;
    return yes;
  }
  if (piece.fixes >= limits.maxFixes) return { ...no(`${piece.id} already went back ${limits.maxFixes} times`), tooMany: true };
  piece.fixes += 1;
  piece.sentBack = [...(piece.sentBack ?? []), oneLine(text, 300)];
  piece.notes.push(text || 'It is not right yet. Check it against the brief.');
  piece.status = 'todo';
  return yes;
}

/** The lead's own decisions about a piece. */
export function leadRules(team: TeamChat, piece: TeamPiece, by: string, what: 'accept' | 'drop' | 'retry', text: string): Done | Refused {
  if (by !== team.leadId) return no('only the lead decides that');
  if (what === 'accept') {
    if (!piece.result) return no(`there is no result for ${piece.id} to accept`);
    piece.status = 'done';
    piece.checked = true;
  } else if (what === 'drop') {
    if (piece.status === 'done') return no(`${piece.id} is done`);
    piece.status = 'dropped';
    piece.reason = text || 'The lead left it out.';
  } else {
    piece.status = 'todo';
    piece.failures = 0;
    piece.checked = false;
    if (text) piece.notes.push(text);
  }
  team.asks = team.asks.filter((a) => a.pieceId !== piece.id);
  team.dirty = true;
  return yes;
}

/** When nobody settles a stuck piece: another bot, else what there is, else left out and said so. */
export function settleAlone(team: TeamChat, limits: TeamLimits, piece: TeamPiece, why: string, suits: (botId: string) => number = () => 0): 'given' | 'accepted' | 'dropped' {
  const next = team.memberIds.filter((id) => !piece.tried.includes(id)).sort((a, b) => suits(b) - suits(a) || load(team, a) - load(team, b))[0];
  if (!piece.result && next && piece.turns < limits.maxPieceTurns && givePiece(team, piece, team.leadId, next, `It did not work out with the bot before you: ${why}`).ok) return 'given';
  if (piece.result) {
    piece.status = 'done';
    piece.checked = false;
    return 'accepted';
  }
  piece.status = 'dropped';
  piece.reason = why;
  team.dirty = true;
  return 'dropped';
}

const ready = (team: TeamChat, p: TeamPiece): boolean => p.status === 'todo' && p.after.every((id) => { const x = pieceOf(team, id); return !x || finished(x); });

/** How many unfinished pieces wait for this one, directly or further down. */
function waitingFor(team: TeamChat, id: string, seen = new Set<string>()): number {
  for (const p of team.pieces) if (!finished(p) && p.after.includes(id) && !seen.has(p.id)) { seen.add(p.id); waitingFor(team, p.id, seen); }
  return seen.size;
}

/** How many words of a piece's title are in what is known about a bot. */
export const fits = (piece: Pick<TeamPiece, 'title'>, about: string): number => { const known = words(about); return [...words(piece.title)].filter((w) => known.has(w)).length; };

/** What each bot did in earlier teams, for a lead that has to choose: done well, or passed on to someone else. */
export function trackRecord(teams: TeamChat[], botId: string): { well: string[]; passedOn: string[] } {
  const well: string[] = [];
  const passedOn: string[] = [];
  for (const p of teams.slice(-20).reverse().flatMap((t) => t.pieces)) {
    if (p.ownerId === botId && p.status === 'done' && p.checked && !p.fixes) well.push(oneLine(p.title, 40));
    else if (p.ownerId !== botId && p.tried.includes(botId)) passedOn.push(oneLine(p.title, 40));
  }
  return { well: [...new Set(well)].slice(0, 3), passedOn: [...new Set(passedOn)].slice(0, 2) };
}

export type NextJob = Pick<TeamJob, 'kind' | 'botId' | 'pieceId' | 'askId' | 'issueIds'>;

/** Whose turn it is now. One turn per bot at a time, so a bot never works against itself. */
export function nextJobs(team: TeamChat, limits: TeamLimits): NextJob[] {
  if (team.status !== 'active') return [];
  const busy = new Set(team.jobs.map((j) => j.botId));
  const out: NextJob[] = [];
  // A bot that waits for the user's OK does not work, so it does not keep a colleague from working
  const working = team.jobs.filter((j) => j.waitingOn !== 'approval' && j.waitingOn !== 'question').length;
  const room = (): boolean => working + out.length < limits.maxParallel && team.turns + out.length < limits.maxTurns - 1;
  const give = (job: NextJob): void => {
    if (!room() || busy.has(job.botId)) return;
    busy.add(job.botId);
    out.push(job);
  };
  if (team.naming && !team.jobs.some((j) => j.kind === 'name')) give({ kind: 'name', botId: team.leadId });
  // What the lead has to settle comes first: it may change who does what
  const open = team.issues.filter((i) => !i.parked);
  const userSpoke = open.some((i) => i.kind === 'user');
  // The opening round: one starts, then the others react at the same time
  if (team.talk.length && !userSpoke) {
    if (!team.jobs.some((j) => j.kind !== 'name' && j.kind !== 'talk')) for (const botId of team.talk.length >= team.memberIds.length ? team.talk.slice(0, 1) : team.talk) give({ kind: 'talk', botId });
    return out;
  }
  if (open.length) give({ kind: 'decide', botId: team.leadId, issueIds: open.map((i) => i.id) });
  for (const a of team.asks) if (!team.jobs.some((j) => j.askId === a.id)) give({ kind: 'answer', botId: a.to, askId: a.id });
  // Concerns from the opening round are settled before anyone starts
  if (open.some((i) => i.kind === 'concern') && team.pieces.every((p) => p.turns === 0)) return out;
  for (const p of team.pieces) if (p.status === 'review' && !team.jobs.some((j) => j.pieceId === p.id)) give({ kind: 'review', botId: p.reviewerId, pieceId: p.id });
  // What most others wait for goes first
  const next = team.pieces.filter((p) => ready(team, p) && p.turns < limits.maxPieceTurns).map((p) => ({ p, blocks: waitingFor(team, p.id) })).sort((a, b) => b.blocks - a.blocks);
  for (const { p } of next) give({ kind: 'work', botId: p.ownerId, pieceId: p.id });
  // Every piece is in: do they make one whole? Asked again after a change, then the answer goes out
  if (team.dirty && allSettled(team) && team.pieces.filter((p) => p.status === 'done').length >= 2 && (team.looks ?? 0) < limits.maxLooks) give({ kind: 'whole', botId: team.leadId });
  return out;
}

export const allSettled = (team: TeamChat): boolean => team.pieces.every(finished) && !team.jobs.length && !team.asks.length && !team.issues.some((i) => !i.parked) && !team.question;
export const waitsForUser = (team: TeamChat): boolean => team.status === 'active' && (Boolean(team.question) || team.jobs.some((j) => j.waitingOn === 'approval' || j.waitingOn === 'question')) && !team.jobs.some((j) => !j.waitingOn);

const STATUS: Record<PieceStatus, string> = { todo: 'to do', working: 'working', asking: 'waiting for a teammate', review: 'being checked', blocked: 'stuck', done: 'done', dropped: 'left out' };
/** In plain words, for the board in the chat and for the bots. */
export function pieceStatus(team: TeamChat, piece: TeamPiece): string {
  const job = team.jobs.find((j) => j.pieceId === piece.id);
  if (job?.waitingOn === 'approval') return 'needs your OK';
  if (job?.waitingOn === 'question') return 'needs your answer';
  if (piece.status === 'todo' && team.status === 'active' && !ready(team, piece)) return `after ${piece.after.map((id) => pieceOf(team, id)).filter((p) => p && !finished(p)).map((p) => p!.title).join(', ')}`;
  if (piece.status === 'done' && !piece.checked) return 'done, not fully checked';
  if (piece.status === 'blocked' && team.question) return 'waiting for your answer';
  return STATUS[piece.status];
}

/** The board as the bots read it. */
export function boardText(team: TeamChat, name: (id: string) => string): string {
  return team.pieces
    .map((p) => `- ${p.id} "${p.title}": ${name(p.ownerId)} owns it, ${name(p.reviewerId)} checks it. ${pieceStatus(team, p)}${p.reason && p.status === 'dropped' ? ` (${p.reason})` : ''}`)
    .join('\n');
}

/** "How is it going?", from the board itself, no model turn. */
export function teamProgress(team: TeamChat, name: (id: string) => string): string {
  const done = team.pieces.filter((p) => p.status === 'done').length;
  const total = team.pieces.filter((p) => p.status !== 'dropped').length;
  const open = team.pieces.filter((p) => !finished(p)).map((p) => `- ${p.title}: ${name(p.ownerId)}, ${pieceStatus(team, p)}`);
  const head = team.status === 'wrapping' ? `${team.name}: all pieces are in, I'm putting the answer together.` : `${team.name}: ${done} of ${total} pieces done.`;
  return [head, open.join('\n'), team.question ? `I need one thing from you: ${team.question.text}` : ''].filter(Boolean).join('\n\n');
}
