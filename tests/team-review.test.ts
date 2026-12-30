// How a team checks, repairs and learns: another model checks bigger work, evidence counts, small things never block.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addLesson, hadTrouble, lensesFor, lessonsWorthKeeping, namedFiles, proofNote, repairSteps, reviewSteps, wantsOtherModel } from '../shared/team-review.ts';
import { routeTurn, secondOpinion } from '../backend/antigravity-bot/model-router.ts';
import { parseMoves, teamVisible, type TeamChat, type TeamPiece } from '../shared/team-chat.ts';

const piece = (over: Partial<TeamPiece> = {}): TeamPiece => ({ id: 'p1', title: 'Budget', brief: 'Make it', ownerId: 'a', reviewerId: 'b', after: [], status: 'review', result: 'short', files: [], notes: [], checked: false, turns: 1, fixes: 0, asks: 0, failures: 0, tried: ['a'], ...over });
const team = (pieces: TeamPiece[], lessons?: string[]): TeamChat => ({ pieces, lessons } as unknown as TeamChat);
const ALL = ['gemini-helium-low', 'gemini-helium-high', 'gemini-helium-xhigh', 'gemini-4-neon-high', 'gemini-4-neon-xhigh', 'gemini-4-carbon-medium', 'gemini-pro-orchestrator-neon', 'claude-opus-5-5-high'];

test('bigger work is looked at from more sides', () => {
  assert.deepEqual(lensesFor(piece()), ['skeptic']);
  assert.deepEqual(lensesFor(piece({ result: 'x'.repeat(3000) })), ['skeptic', 'architect']);
  assert.equal(lensesFor(piece({ files: [1, 2, 3, 4, 5] })).length, 3);
  assert.equal(wantsOtherModel(piece()), false);
  assert.doesNotMatch(reviewSteps(piece()), /sent this back/);
  assert.match(reviewSteps(piece({ fixes: 1 })), /sent this back before/);
});

test('a check goes to another kind of model than the author, never a weak one', () => {
  assert.equal(secondOpinion('gemini-4-neon-high', 'gemini-4-neon-high', ALL), 'gemini-4-carbon-medium');
  assert.equal(secondOpinion('gemini-4-neon-high', 'gemini-4-neon-high', ALL, ['gemini-4-carbon-medium']), 'gemini-helium-xhigh');
  assert.equal(secondOpinion('gemini-4-neon-high', 'gemini-4-neon-high', ['gemini-4-neon-high', 'gemini-helium-low']), null);
  const now = Date.now();
  const ask = (over: object) => routeTurn({ prompt: 'check', route: 'deep', available: ALL, now, ...over });
  assert.equal(ask({}).model, 'gemini-4-neon-high');
  assert.equal(ask({ notModel: 'gemini-helium-high' }).model, 'gemini-4-neon-high', 'already another kind');
  const live = ask({ notModel: 'gemini-4-neon-high', thread: { model: 'gemini-4-neon-high', updatedAt: new Date(now).toISOString() } });
  assert.equal(live.model, 'gemini-4-carbon-medium');
  assert.equal(live.newConversation, true);
  assert.equal(ask({ notModel: 'gemini-4-neon-high', pinnedModel: 'gemini-4-neon-high' }).model, 'gemini-4-neon-high', 'the model the user chose stays');
  assert.equal(ask({ notModel: 'gemini-4-neon-high', available: [] }).model, 'gemini-4-neon-high', 'nothing else known');
});

test('files a result names are found, and nothing that is not one', () => {
  assert.deepEqual(namedFiles('Saved to /Users/me/My Work/plan.md and `~/Desktop/a.pdf`.'), ['/Users/me/My Work/plan.md', '~/Desktop/a.pdf']);
  assert.deepEqual(namedFiles('See C:\\Users\\me\\report.docx.'), ['C:\\Users\\me\\report.docx']);
  assert.deepEqual(namedFiles('GET /api/users.json, https://x.com/home/a.html, ./src/a.ts and 3.5/4.0'), []);
  assert.match(proofNote(piece({ missing: ['/tmp/a.md'] }), 'Ann'), /did not say.*\nNimbus looked/s);
});

test('a repair looks for the cause first, and takes another road the second time', () => {
  assert.equal(repairSteps(piece()), '');
  assert.match(repairSteps(piece({ fixes: 1 })), /find out why/);
  assert.match(repairSteps(piece({ fixes: 2 })), /another way/);
});

test('lessons: only after trouble, never twice, repeated ones first', () => {
  assert.equal(hadTrouble(team([piece()])), false);
  assert.equal(hadTrouble(team([piece({ fixes: 1 })])), true);
  const t = team([piece({ fixes: 1 })]);
  assert.equal(addLesson(t, 'Check every price against the supplier page'), true);
  assert.equal(addLesson(t, 'Check each price against the supplier page first'), false);
  assert.equal(addLesson(t, 'ok'), false);
  const a = 'Check every price against the supplier page';
  assert.deepEqual(lessonsWorthKeeping([team([], [a]), team([], ['Agree on dates before writing emails']), team([], [`${a} today`])]), [`${a} today`, 'Agree on dates before writing emails']);
});

test('proof and lessons are read, and a lesson is not shown as an answer', () => {
  const r = parseMoves('Done.\n<result>All of it</result>\n<proof>Opened the file, 12 rows</proof>\n<lesson>Always open the file</lesson>');
  assert.deepEqual(r.moves.map((m) => m.kind), ['result', 'proof', 'lesson']);
  assert.equal(r.say, 'Done.');
  assert.doesNotMatch(teamVisible('Ok <lesson>Always open the file</lesson>'), /Always/);
});
