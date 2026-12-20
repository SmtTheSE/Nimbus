// The board of a team job: what counts as big, how replies are read, and the rules nobody can talk around.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TEAM_LIMITS, addFact, addPiece, boardText, extractTeam, fits, givePiece, judgePiece, leadRules, looksBigJob, nextJobs, parseMoves, settleAlone, submitPiece, teamVisible, trackRecord, wantsOneBot, withoutTeam,
  type TeamChat, type TeamPiece, cleanTeamName, nameFromPieces, teamNameProblem } from '../shared/team-chat.ts';

const team = (over: Partial<TeamChat> = {}): TeamChat => ({
  id: 't', name: 'Launch', goal: 'g', request: 'r', leadId: 'lead', memberIds: ['ann', 'bob', 'cat'], threadId: 'th', originThreadId: 'o', workThreads: {},
  status: 'active', talk: [], pieces: [], asks: [], issues: [], jobs: [], hints: {}, seen: {}, turns: 0, questions: 0, failures: 0, resumes: 0, dirty: true, nextId: 1,
  createdAt: '2026-12-01T00:00:00Z', deadlineAt: '2026-12-01T01:00:00Z', finishedAt: null, ...over,
});
const piece = (t: TeamChat, ownerId: string, title: string, brief = title, after: string[] = []): TeamPiece => {
  const r = addPiece(t, TEAM_LIMITS, { ownerId, title, brief, after });
  assert.ok(r.ok, r.ok ? '' : r.reason);
  return r.piece;
};

test('big jobs are told from small ones', () => {
  for (const p of [
    'Plan the launch of my coffee app: a landing page, launch emails and a budget',
    'I want to start a small catering business. Research the market, set the pricing and write a proposal I can send to clients',
    'Get everything we need ready for the product launch in May',
    'Work on this together as a team: which city should we open in next?',
    '1. research competitors\n2. write the report\n3. make the slides\n4. draft the email to investors',
    'Lên kế hoạch ra mắt sản phẩm, gồm ngân sách và bài viết giới thiệu',
  ]) assert.equal(looksBigJob(p), true, p);
  for (const p of [
    'hi', 'open Spotify', 'What is on my calendar today?', 'Write an email to Ann saying I will be late', 'Summarize this report', 'remind me at 5pm to call mom',
    'Plan my day', 'Translate this blog post into German please', 'why is my build failing?', 'Make the second paragraph shorter and friendlier',
  ]) assert.equal(looksBigJob(p), false, p);
});

test('a user who wants one bot gets one bot', () => {
  const p = 'Plan the launch: landing page, emails and budget. Do it yourself, no group';
  assert.equal(wantsOneBot(p), true);
  assert.equal(looksBigJob(p), false);
});

test('the team block is read, and never shown', () => {
  const { text, plan } = extractTeam('I am putting a team on this.\n\n<team name="Launch" goal="Ready to launch">\n<say>@Ann takes the budget.</say>\n<piece to="Ann" title="Budget" check="Bob">Make a budget.</piece>\n<piece to="Bob" title="Emails" after="Budget">Write three emails.</piece>\n</team>');
  assert.equal(text, 'I am putting a team on this.');
  assert.equal(plan!.name, 'Launch');
  assert.equal(plan!.say, '@Ann takes the budget.');
  assert.deepEqual(plan!.pieces.map((p) => [p.to, p.title, p.check, p.after]), [['Ann', 'Budget', 'Bob', []], ['Bob', 'Emails', '', ['Budget']]]);
  // Cut off, or still being written
  assert.equal(extractTeam('Ok. <team name="X"><piece to="Ann" title="A">do a').plan!.pieces.length, 1);
  assert.equal(withoutTeam('Putting a team on it. <team name="La'), 'Putting a team on it.');
  assert.equal(withoutTeam('Putting a team on it. <tea'), 'Putting a team on it.');
  assert.equal(extractTeam('No team here').plan, null);
});

test('moves are read however loosely they are written', () => {
  const r = parseMoves('Budget is in, 12k in total.\n<result>\n# Budget\n<ask to="x">not a move</ask>\n</result>');
  assert.equal(r.say, 'Budget is in, 12k in total.');
  assert.deepEqual(r.moves, [{ kind: 'result', text: '# Budget\n<ask to="x">not a move</ask>' }]);
  assert.deepEqual(parseMoves('<approve piece="p1">Nice and complete.'), { say: 'Nice and complete.', moves: [{ kind: 'approve', piece: 'p1', text: '' }] });
  assert.deepEqual(parseMoves("<fix piece='p2'>Add the tax").moves, [{ kind: 'fix', piece: 'p2', text: 'Add the tax' }]);
  assert.deepEqual(parseMoves('<give piece="p1" to="Bob">short</give><drop piece="p3"/>').moves.map((m) => m.kind), ['give', 'drop']);
  assert.deepEqual(parseMoves('<handoff to="Bob">What is the date?</handoff>').moves, [{ kind: 'ask', to: 'Bob', text: 'What is the date?' }], 'in a team, a hand-off is a question, never a second owner');
  assert.equal(teamVisible('Done.\n<result>The text</result>'), 'Done.\n\nThe text');
  assert.doesNotMatch(teamVisible('Ok <approve piece="p1"/> <concern>Two do the same</concern>'), /</);
});

test('the same work is never on the board twice', () => {
  const t = team();
  piece(t, 'ann', 'Launch budget plan', 'Make a budget for the launch with costs per month');
  const again = addPiece(t, TEAM_LIMITS, { ownerId: 'bob', title: 'Launch plan budget', brief: 'x' });
  assert.equal(again.ok, false);
  const sameBrief = addPiece(t, TEAM_LIMITS, { ownerId: 'bob', title: 'Money', brief: 'Make a budget for the launch with the costs per month' });
  assert.equal(sameBrief.ok, false);
  assert.equal(t.pieces.length, 1);
  piece(t, 'bob', 'Launch emails', 'Write three emails to our customers about the opening');
  assert.equal(addPiece(t, TEAM_LIMITS, { ownerId: 'stranger', title: 'Logo', brief: 'Draw it' }).ok, false, 'only bots in the group own anything');
});

test('one owner: only the owner delivers, and a piece moves in one step', () => {
  const t = team();
  const p = piece(t, 'ann', 'Budget');
  p.status = 'working';
  assert.equal(submitPiece(t, p, 'bob', 'mine now').ok, false);
  assert.equal(givePiece(t, p, 'bob', 'bob').ok, false, 'nobody takes a piece');
  assert.equal(givePiece(t, p, 'lead', 'cat', 'Ann is stuck').ok, true);
  assert.equal(p.ownerId, 'cat');
  assert.equal(submitPiece(t, p, 'ann', 'late result').ok, false, 'the old owner can no longer write to it');
  p.status = 'working';
  assert.equal(submitPiece(t, p, 'cat', 'done').ok, true);
  assert.equal(p.status, 'review');
});

test('nobody checks their own work, and fixes have an end', () => {
  const t = team();
  const p = piece(t, 'ann', 'Budget');
  assert.notEqual(p.reviewerId, 'ann');
  const deliver = (): void => { p.status = 'working'; assert.ok(submitPiece(t, p, 'ann', 'v').ok); };
  deliver();
  assert.equal(judgePiece(t, TEAM_LIMITS, p, 'ann', 'approve', '').ok, false);
  const other = ['bob', 'cat'].find((x) => x !== p.reviewerId)!;
  assert.equal(judgePiece(t, TEAM_LIMITS, p, other, 'approve', '').ok, false, 'only the one who checks it, or the lead');
  for (let i = 0; i < TEAM_LIMITS.maxFixes; i++) {
    assert.ok(judgePiece(t, TEAM_LIMITS, p, p.reviewerId, 'fix', 'more').ok);
    assert.equal(p.status, 'todo');
    deliver();
  }
  const last = judgePiece(t, TEAM_LIMITS, p, p.reviewerId, 'fix', 'more');
  assert.ok(!last.ok && last.tooMany);
  givePiece(t, p, 'lead', p.reviewerId);
  assert.notEqual(p.reviewerId, p.ownerId, 'the one who checked it and now owns it no longer checks it');
});

test('only the lead accepts, drops and sends back', () => {
  const t = team();
  const p = piece(t, 'ann', 'Budget');
  assert.equal(leadRules(t, p, 'ann', 'drop', '').ok, false);
  assert.equal(leadRules(t, p, 'lead', 'accept', '').ok, false, 'nothing to accept yet');
  assert.ok(leadRules(t, p, 'lead', 'drop', 'not needed').ok);
  assert.equal(p.status, 'dropped');
});

test('a stuck piece goes to someone new, then is used as it is or left out with the reason', () => {
  const t = team({ memberIds: ['ann', 'bob'] });
  const p = piece(t, 'ann', 'Budget');
  assert.equal(settleAlone(t, TEAM_LIMITS, p, 'no access'), 'given');
  assert.equal(p.ownerId, 'bob');
  assert.equal(settleAlone(t, TEAM_LIMITS, p, 'no access'), 'dropped');
  assert.equal(p.reason, 'no access');
  const q = piece(t, 'ann', 'Emails');
  q.result = 'a draft';
  assert.equal(settleAlone(t, TEAM_LIMITS, q, 'x'), 'accepted');
  assert.match(boardText(t, (id) => id), /not fully checked/);
});

test('turns: the talk first, one turn per bot, earlier pieces first, never over the limit', () => {
  const t = team({ talk: ['ann', 'bob'] });
  const a = piece(t, 'ann', 'Budget');
  piece(t, 'ann', 'Pricing');
  const c = piece(t, 'bob', 'Emails to customers', 'Emails', [a.id]);
  t.talk = ['ann', 'bob', 'cat'];
  assert.deepEqual(nextJobs(t, TEAM_LIMITS), [{ kind: 'talk', botId: 'ann' }], 'one opens the talk');
  t.talk = ['bob', 'cat'];
  assert.deepEqual(nextJobs(t, TEAM_LIMITS).map((j) => j.botId), ['bob', 'cat'], 'the others react at the same time');
  t.talk = [];
  assert.deepEqual(nextJobs(t, TEAM_LIMITS).map((j) => [j.botId, j.pieceId]), [['ann', a.id]], 'ann has two pieces and does one; bob waits for the budget');
  a.status = 'done';
  assert.deepEqual(nextJobs(t, TEAM_LIMITS).map((j) => j.botId).sort(), ['ann', 'bob']);
  assert.equal(nextJobs(t, { ...TEAM_LIMITS, maxParallel: 1 }).length, 1);
  t.turns = TEAM_LIMITS.maxTurns - 1;
  assert.deepEqual(nextJobs(t, TEAM_LIMITS), []);
  t.turns = 0;
  t.issues.push({ id: 'i1', kind: 'concern', from: 'bob', pieceId: null, text: 'two do the same' });
  assert.deepEqual(nextJobs(t, TEAM_LIMITS).map((j) => j.kind), ['decide'], 'a concern is settled before anyone starts');
  assert.equal(c.status, 'todo');
});

test('names: what the job is about, not a label, a copy, a list of bots or a name in use', () => {
  const about = { request: 'Plan the launch of my coffee app: a budget and emails', bots: ['Numbers', 'Writer'], taken: ['Spring menu'] };
  for (const ok of ['Coffee app launch', 'Đà Nẵng offsite', 'Q3 pricing', '新店开业']) assert.equal(teamNameProblem(ok, about), '', ok);
  assert.match(teamNameProblem('', about), /no name/);
  for (const bad of ['Team', 'New Project', 'Launch plan', 'The team chat']) assert.match(teamNameProblem(bad, about), /any group/, bad);
  assert.match(teamNameProblem('Plan the launch of my coffee', about), /copied/);
  assert.match(teamNameProblem('Everything we need for a coffee launch in May', about), /too long/);
  assert.match(teamNameProblem('Numbers and Writer', about), /who is in it/);
  assert.match(teamNameProblem('spring menu', about), /already/);
  assert.equal(cleanTeamName('**Group name: “Coffee app launch”.**'), 'Coffee app launch');
  assert.equal(nameFromPieces(['Budget', 'Emails', 'Site']), 'Budget, Emails +1');
});

test('what most others wait for is started first', () => {
  const t = team({ memberIds: ['ann', 'bob', 'cat'] });
  piece(t, 'ann', 'Poster');
  const b = piece(t, 'bob', 'Budget numbers');
  const c = piece(t, 'cat', 'Price list', 'What each thing costs', [b.id]);
  piece(t, 'ann', 'Launch emails', 'Three mails for customers', [c.id]);
  assert.equal(nextJobs(t, { ...TEAM_LIMITS, maxParallel: 1 })[0].pieceId, b.id);
});

test('a bot that waits for the user does not keep a colleague from working', () => {
  const t = team();
  piece(t, 'ann', 'Poster');
  const b = piece(t, 'bob', 'Budget numbers');
  t.jobs = [{ id: 'j', kind: 'work', botId: 'ann', pieceId: 'p1', startedAt: '', waitingOn: 'approval' }];
  t.pieces[0].status = 'working';
  assert.deepEqual(nextJobs(t, { ...TEAM_LIMITS, maxParallel: 1 }).map((j) => j.pieceId), [b.id]);
  t.jobs[0].waitingOn = 'background';
  assert.deepEqual(nextJobs(t, { ...TEAM_LIMITS, maxParallel: 1 }), []);
});

test('facts: said once, and another number is another fact', () => {
  const t = team();
  assert.ok(addFact(t, 'ann', 'The launch budget is $20,000 in total.'));
  assert.ok(!addFact(t, 'bob', 'the launch budget is $20,000 in total'));
  assert.ok(addFact(t, 'bob', 'The launch budget is $25,000 in total.'));
  assert.ok(!addFact(t, 'bob', '  '));
  assert.equal(t.facts?.length, 2);
  const { say, moves } = parseMoves('Done with it. <fact>Launch is on May 4</fact> <ready/>');
  assert.equal(say, 'Done with it.');
  assert.deepEqual(moves, [{ kind: 'fact', text: 'Launch is on May 4' }, { kind: 'ready', text: '' }]);
  assert.equal(teamVisible('Hi <fact>Launch is on May 4</fact><ready/>'), 'Hi');
});

test('a stuck piece goes to the bot it suits, and past work is remembered', () => {
  const t = team();
  const p = piece(t, 'ann', 'Press release');
  const about: Record<string, string> = { bob: 'Looks after the numbers', cat: 'Writes every press text' };
  settleAlone(t, TEAM_LIMITS, p, 'no idea', (id) => fits(p, about[id] ?? ''));
  assert.equal(p.ownerId, 'cat');
  p.status = 'done';
  p.checked = true;
  assert.deepEqual(trackRecord([t], 'cat'), { well: ['Press release'], passedOn: [] });
  assert.deepEqual(trackRecord([t], 'ann'), { well: [], passedOn: ['Press release'] });
  assert.deepEqual(trackRecord([t], 'bob'), { well: [], passedOn: [] });
});
