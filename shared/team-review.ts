/**
 * How work in a team is checked, repaired and learned from. Pure; backend/team-chats.ts uses it.
 *
 * Several ideas here come from noodle by Lauren Tan (github.com/poteto/noodle, MIT): a check by another
 * model than the author's, lenses sized to the work, evidence before opinion, small things that never
 * block, finding the cause before a repair, and keeping only the lessons that earn their place.
 */
import { oneLine, type TeamChat, type TeamPiece } from './team-chat.ts';

export type Lens = 'skeptic' | 'architect' | 'minimalist';
const LENS: Record<Lens, string> = {
  skeptic: 'What breaks: what is wrong, unproven or not handled? Try to prove it wrong before you believe it.',
  architect: 'Does it serve the goal: does it do what I asked for, and what does it take for granted that may not hold for the other pieces?',
  minimalist: 'What can go: what is repeated, padded or not needed?',
};

/** Small work gets one hard look, bigger work is looked at from more sides. */
export function lensesFor(piece: Pick<TeamPiece, 'brief' | 'result' | 'files'>): Lens[] {
  const size = piece.result.length + piece.files.length * 2000 + (piece.brief.length > 1200 ? 1500 : 0);
  return size > 9000 ? ['skeptic', 'architect', 'minimalist'] : size > 2000 ? ['skeptic', 'architect'] : ['skeptic'];
}

/** Worth another model than the author's. Small pieces are not: a new model starts a new conversation. */
export const wantsOtherModel = (piece: Pick<TeamPiece, 'brief' | 'result' | 'files'>): boolean => lensesFor(piece).length > 1;

/** The order of a check: whatever fails first ends it. */
export function reviewSteps(piece: TeamPiece): string {
  return [
    'Check in this order and stop at the first thing that fails:',
    '1. Scope: does it do all of the brief, and nothing that belongs to someone else?',
    `2. Quality:\n${lensesFor(piece).map((l) => `   - ${LENS[l]}`).join('\n')}`,
    '3. Proof: go by what is there, not by what was said. Open the files, run or look up what you can. "I tested it" proves nothing by itself.',
    piece.fixes ? 'You sent this back before: first see whether what you asked for was really done.' : '',
  ].filter(Boolean).join('\n');
}

/** Full paths a result names. Only ones with an extension: a folder or a route like /api/users is not a claim about a file. */
export function namedFiles(text: string): string[] {
  const found = [...text.matchAll(/(?:^|[\s("'`[])((?:~\/|\/(?:Users|home|tmp|var|private|Volumes|opt)\/|[A-Za-z]:\\)[^\n"'`<>|*?)\]]*?\.[A-Za-z0-9]{1,8})(?=$|[\s"'`)\],;:!?]|\.(?:\s|$))/gm)].map((m) => m[1]);
  return [...new Set(found)].slice(0, 20);
}

/** What Nimbus itself saw on the disk, for the one who checks. */
export function proofNote(piece: Pick<TeamPiece, 'proof' | 'missing'>, owner: string): string {
  return [
    piece.proof ? `How ${owner} says it was checked (a claim, not proof):\n${piece.proof}` : `${owner} did not say how it was checked.`,
    piece.missing?.length ? `Nimbus looked: these files it names are not there: ${piece.missing.join(', ')}` : '',
  ].filter(Boolean).join('\n');
}

/** Told to the owner of a piece that came back. The second time the same road is not taken again. */
export function repairSteps(piece: Pick<TeamPiece, 'fixes' | 'failures'>): string {
  if (!piece.fixes && !piece.failures) return '';
  if (piece.fixes + piece.failures >= 2) return 'This did not work out twice. Do not patch it again: say in one line what the tries had in common, then go about it another way.';
  return 'Before you change anything, find out why it went wrong: see it for yourself, look at the state it ran in before you blame the work, and put right the cause, not the symptom. Then check that it is really gone.';
}

// ---------- Lessons ----------

const MAX_LESSONS = 2;
const words = (s: string): Set<string> => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 3));
const alike = (a: string, b: string): boolean => {
  const [x, y] = [words(a), words(b)];
  const both = [...x].filter((w) => y.has(w)).length;
  return both > 0 && both / Math.min(x.size, y.size) >= 0.6;
};

/** What went wrong and was put right: only then is there something to learn. */
export const hadTrouble = (team: TeamChat): boolean => team.pieces.some((p) => p.fixes > 0 || p.tried.length > 1 || (p.status === 'dropped' && Boolean(p.reason)));

export function addLesson(team: TeamChat, text: string): boolean {
  const lesson = oneLine(text, 200);
  const known = team.lessons ?? [];
  if (words(lesson).size < 3 || known.length >= MAX_LESSONS || known.some((l) => alike(l, lesson))) return false;
  team.lessons = [...known, lesson];
  return true;
}

/** The lessons worth telling again: what came up more than once first, then the newest. The rest fades. */
export function lessonsWorthKeeping(teams: TeamChat[], max = 5): string[] {
  const kept: { text: string; times: number; last: number }[] = [];
  teams.forEach((t, i) => {
    for (const text of t.lessons ?? []) {
      const same = kept.find((k) => alike(k.text, text));
      if (same) Object.assign(same, { text, times: same.times + 1, last: i });
      else kept.push({ text, times: 1, last: i });
    }
  });
  return kept.sort((a, b) => b.times - a.times || b.last - a.last).slice(0, max).map((k) => k.text);
}
