// The team runner with scripted bots: the flow from opening to the one answer, and every way it can go wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TeamChats, type TeamDeps, type TeamTurn, type TeamTurnResult } from '../backend/team-chats.ts';
import type { AppState, Message, MessageInput, Thread } from '../backend/store.ts';
import { extractTeam, type TeamChat, type TeamPlan } from '../shared/team-chat.ts';

type State = Pick<AppState, 'projects' | 'threads'> & { teamChats?: TeamChat[] };
const BOTS = ['Chief', 'Ann', 'Bob', 'Cat'];
const REQUEST = 'Plan the launch: budget and emails';

const makeState = (): State => ({
  projects: BOTS.map((name) => ({ id: name.toLowerCase(), name, description: `${name} does things` })) as unknown as State['projects'],
  threads: [{ id: 'origin', projectId: 'chief', title: 'Chief', createdAt: '', updatedAt: '', messages: [] }],
});

type Answer = string | TeamTurnResult | Promise<string | TeamTurnResult>;
type Script = (turn: TeamTurn & { who: string; n: number }) => Answer;

/** What bots that know their job say. */
const good: Script = ({ prompt, who }) => {
  if (/talk the plan through/.test(prompt)) return `I'll take mine, @Chief.`;
  const work = /Your turn: do (p\d+) "([^"]+)"/.exec(prompt);
  if (work) return `${work[2]} is ready.\n<result>${work[2]} by ${who}</result>`;
  const check = /and you check it/.test(prompt) && /finished (p\d+)/.exec(prompt);
  if (check) return `Looks complete.\n<approve piece="${check[1]}"/>`;
  return 'Noted.';
};

function make(script: Script = good, over: Partial<TeamDeps> = {}, state = makeState()) {
  const turns: (TeamTurn & { who: string })[] = [];
  const finals: { prompt: string; files: unknown[] }[] = [];
  const cancelled: string[] = [];
  const notified: string[] = [];
  let n = 0;
  const store = {
    getState: () => state,
    scheduleSave() {},
    createThread(projectId: string, title: string, { team }: { team?: Thread['team'] } = {}): Thread {
      const t: Thread = { id: `thr${state.threads.length}_${Math.random().toString(36).slice(2, 6)}`, projectId, title, createdAt: '', updatedAt: '', messages: [], ...(team ? { team } : {}) };
      state.threads.push(t);
      return t;
    },
    appendMessage(threadId: string, m: MessageInput): Message | null {
      const t = state.threads.find((x) => x.id === threadId);
      if (!t) return null;
      const msg = { ...m, id: `m${++n}`, createdAt: '', orchestration: null } as Message;
      t.messages.push(msg);
      return msg;
    },
  };
  const result = async (a: Answer): Promise<TeamTurnResult> => {
    const r = await a;
    return typeof r === 'string' ? { outcome: { kind: 'reply', text: r }, raw: r } : r;
  };
  const chats = new TeamChats({
    store, log() {}, tickMs: 1_000_000,
    run: async (turn) => {
      const who = state.projects.find((p) => p.id === turn.projectId)!.name;
      turns.push({ ...turn, who });
      await new Promise((r) => setImmediate(r));
      return result(script({ ...turn, who, n: turns.length }));
    },
    final: async ({ prompt, files, team }) => {
      finals.push({ prompt, files });
      store.appendMessage(team.originThreadId, { role: 'assistant', content: 'The one answer', team: { id: team.id, event: 'final' } });
      return true;
    },
    cancel: (ids) => void cancelled.push(...ids),
    notify: (_t, title) => void notified.push(title),
    ...over,
  });
  const open = (plan = PLAN) => {
    const r = chats.open({ plan, request: REQUEST, leadId: 'chief', originThreadId: 'origin' });
    assert.ok(r.ok, r.ok ? '' : r.reason);
    return r.team;
  };
  const until = async (fn: () => unknown): Promise<void> => {
    for (let i = 0; i < 3000; i++) {
      if (fn()) return;
      await new Promise((r) => setImmediate(r));
    }
    throw new Error(`timed out: ${JSON.stringify(state.teamChats?.at(-1), null, 1)}`);
  };
  const ended = (t: TeamChat) => until(() => ['done', 'failed', 'stopped'].includes(t.status));
  const chat = (id: string) => state.threads.find((t) => t.id === id)!.messages;
  return { state, chats, open, until, ended, turns, finals, cancelled, notified, chat };
}

const PLAN: TeamPlan = {
  name: 'Coffee app launch', goal: 'Ready to launch', say: '@Ann budget, @Bob emails.',
  pieces: [
    { to: 'Ann', title: 'Budget', brief: 'Make a budget with monthly costs', after: [], check: 'Bob' },
    { to: 'Bob', title: 'Emails', brief: 'Write three emails to customers', after: ['Budget'], check: 'Ann' },
  ],
};

test('from opening to one answer: talk, own pieces, checks, and the lead tells the user once', async () => {
  const x = make();
  const team = x.open();
  await x.ended(team);
  assert.equal(team.status, 'done');
  assert.equal(x.finals.length, 1);
  assert.match(x.finals[0].prompt, /Budget by Ann/);
  assert.match(x.finals[0].prompt, /Emails by Bob/);
  assert.ok(team.pieces.every((p) => p.status === 'done' && p.checked));
  const group = x.chat(team.threadId);
  assert.deepEqual(group.filter((m) => m.by).map((m) => m.by).slice(0, 3), ['chief', 'ann', 'bob'], 'the lead opens, then each one speaks');
  assert.ok(group.every((m) => !/<(result|approve)/.test(m.content)));
  assert.ok(x.turns.every((t) => t.threadId !== 'origin' && t.threadId !== team.threadId), 'every bot works in a chat of its own');
  const emails = x.turns.find((t) => t.who === 'Bob' && /Your turn: do p2/.test(t.prompt))!;
  assert.match(emails.prompt, /Budget by Ann/, 'a later piece gets what it waited for');
  assert.ok(x.turns.some((t) => t.who === 'Bob' && /Ann: I'll take mine/.test(t.prompt)), 'they read each other');
  assert.deepEqual(x.chat('origin').map((m) => m.team?.event), ['opened', 'final']);
});

test('routing: checks and decisions think harder, pieces run as team work', async () => {
  const x = make();
  await x.ended(x.open());
  const routes = (re: RegExp) => [...new Set(x.turns.filter((t) => re.test(t.prompt)).map((t) => t.route))];
  assert.deepEqual(routes(/and you check it/), ['deep']);
  assert.deepEqual(routes(/talk the plan through/), ['task']);
  assert.ok(x.turns.filter((t) => /Your turn: do/.test(t.prompt)).every((t) => ['worker', 'write', 'deep'].includes(t.route)));
});

test('no group for less than two other bots, or twice in one chat', () => {
  const x = make();
  const one = x.chats.open({ plan: { ...PLAN, pieces: [PLAN.pieces[0]] }, request: 'r', leadId: 'chief', originThreadId: 'origin' });
  assert.equal(one.ok, false);
  assert.equal(x.state.threads.length, 1, 'nothing is left behind');
  const ghosts = x.chats.open({ plan: { ...PLAN, pieces: PLAN.pieces.map((p) => ({ ...p, to: 'Nobody' })) }, request: 'r', leadId: 'chief', originThreadId: 'origin' });
  assert.equal(ghosts.ok, false);
  x.open();
  assert.equal(x.chats.open({ plan: PLAN, request: 'r', leadId: 'chief', originThreadId: 'origin' }).ok, false);
});

test('the same work given to two bots ends up with one owner', async () => {
  const x = make();
  const team = x.open({ ...PLAN, pieces: [...PLAN.pieces, { to: 'Cat', title: 'Monthly budget', brief: 'Make a budget with the monthly costs', after: [], check: '' }] });
  assert.equal(team.pieces.length, 2);
  await x.ended(team);
  assert.equal(x.turns.filter((t) => t.who === 'Cat' && /Your turn: do/.test(t.prompt)).length, 0);
});

test('weak work goes back to its owner with the reason, and is checked again', async () => {
  let checks = 0;
  const x = make((t) => {
    if (/you check it/.test(t.prompt) && /finished p1/.test(t.prompt) && ++checks === 1) return 'Tax is missing. <fix piece="p1">Add tax per month</fix>';
    return good(t);
  });
  const team = x.open();
  await x.ended(team);
  const redo = x.turns.filter((t) => t.who === 'Ann' && /Your turn: do p1/.test(t.prompt));
  assert.equal(redo.length, 2);
  assert.match(redo[1].prompt, /Add tax per month/);
  assert.equal(checks, 2);
  assert.ok(team.pieces[0].checked);
});

test('a disagreement that does not end is settled by the lead', async () => {
  const x = make((t) => {
    if (/finished p1/.test(t.prompt)) return '<fix piece="p1">Not good enough</fix>';
    if (/needs your decision now/.test(t.prompt)) return 'It is fine for now, we use it.\n<accept piece="p1"/>';
    return good(t);
  });
  const team = x.open();
  await x.ended(team);
  assert.equal(team.status, 'done');
  assert.equal(team.pieces[0].fixes, 2);
  assert.equal(x.turns.filter((t) => /needs your decision now/.test(t.prompt)).length, 1);
});

test('a blocked bot: the lead gives the piece to someone else', async () => {
  const x = make((t) => {
    if (t.who === 'Ann' && /Your turn: do p1/.test(t.prompt)) return '<blocked>I cannot open the sheet</blocked>';
    if (/needs your decision now/.test(t.prompt)) return '@Cat please take it.\n<give piece="p1" to="Cat">Estimate it without the sheet</give>';
    return good(t);
  });
  const team = x.open();
  await x.ended(team);
  assert.equal(team.pieces[0].ownerId, 'cat');
  assert.match(team.pieces[0].result, /by Cat/);
  assert.match(x.turns.find((t) => t.who === 'Cat' && /Your turn: do p1/.test(t.prompt))!.prompt, /Estimate it without the sheet/);
});

test('a lead that settles nothing does not leave the job hanging', async () => {
  const x = make((t) => {
    if (/Your turn: do p1/.test(t.prompt)) return '<blocked>No idea</blocked>';
    if (/needs your decision now/.test(t.prompt)) return 'Hmm, let me think.';
    return good(t);
  });
  const team = x.open();
  await x.ended(team);
  assert.equal(team.pieces[0].status, 'dropped');
  assert.deepEqual([...team.pieces[0].tried].sort(), ['ann', 'bob']);
  assert.match(x.finals[0].prompt, /Not done:\n- Budget: No idea/);
});

test('a question to a teammate is answered, and the piece goes on with the answer', async () => {
  let asked = false;
  const x = make((t) => {
    if (t.who === 'Bob' && /Your turn: do p2/.test(t.prompt) && !asked) { asked = true; return '<ask to="Ann">Is it euro or dollar?</ask>'; }
    if (/Is it euro or dollar\?\n<\/question>/.test(t.prompt)) return 'Euro.';
    return good(t);
  });
  const team = x.open();
  await x.ended(team);
  const again = x.turns.filter((t) => t.who === 'Bob' && /Your turn: do p2/.test(t.prompt));
  assert.match(again[1].prompt, /Ann answered: Euro\./);
  assert.ok(x.chat(team.threadId).some((m) => m.by === 'ann' && m.content === '@Bob Euro.'));
  assert.equal(team.status, 'done');
});

test('a bot that only asks and asks runs out of questions and turns, not of time', async () => {
  const x = make((t) => (/Your turn: do p1/.test(t.prompt) ? '<ask to="Bob">And now?</ask>' : good(t)));
  const team = x.open();
  await x.ended(team);
  assert.ok(team.pieces[0].turns <= 6);
  assert.ok(['done', 'dropped'].includes(team.pieces[0].status));
});

test('a concern is settled before the work starts', async () => {
  const x = make((t) => {
    if (t.who === 'Bob' && /talk the plan through/.test(t.prompt)) return 'One thing.\n<concern>Nobody does the landing page</concern>';
    if (/needs your decision now/.test(t.prompt)) return 'Right.\n<add to="Cat" title="Landing page">Write the landing page text</add>';
    return good(t);
  });
  const team = x.open();
  await x.ended(team);
  assert.deepEqual(team.pieces.map((p) => p.title), ['Budget', 'Emails', 'Landing page']);
  const decide = x.turns.findIndex((t) => /needs your decision now/.test(t.prompt));
  assert.ok(decide < x.turns.findIndex((t) => /Your turn: do/.test(t.prompt)));
});

const fail = (error: string): TeamTurnResult => ({ outcome: { kind: 'failed', error }, raw: '' });

test('a failed turn is tried again, then goes to another bot', async () => {
  const x = make((t) => (t.who === 'Ann' && /Your turn: do p1/.test(t.prompt) ? fail('The line dropped') : good(t)));
  const team = x.open();
  await x.ended(team);
  assert.equal(x.turns.filter((t) => t.who === 'Ann' && /Your turn: do p1/.test(t.prompt)).length, 2);
  assert.equal(team.pieces[0].ownerId, 'bob');
  assert.equal(team.status, 'done');
});

test('when nothing works it ends and says why, in both chats', async () => {
  const x = make(() => fail('You are signed out of Antigravity.'));
  const team = x.open();
  await x.ended(team);
  assert.equal(team.status, 'failed');
  assert.equal(x.turns.length, 4, 'it does not keep trying');
  assert.match(x.chat(team.threadId).at(-1)!.content, /signed out/);
  assert.match(x.chat('origin').at(-1)!.content, /The team had to stop: You are signed out/);
  assert.deepEqual(x.chats.running(), []);
});

test('limits: turns and time end it with what there is', async () => {
  const x = make((t) => (/finished p/.test(t.prompt) ? '<fix piece="p1">again</fix>' : good(t)), { limits: { maxTurns: 5 } });
  const a = x.open();
  await x.ended(a);
  assert.ok(a.turns <= 5);
  assert.match(x.chat(a.threadId).map((m) => m.content).join('\n'), /all 5 turns/);

  let now = 1_000_000;
  const y = make((t) => (/Your turn: do p2/.test(t.prompt) ? new Promise<string>(() => {}) : good(t)), { now: () => now, limits: { maxMinutes: 30, maxTurnMinutes: 100 } });
  const b = y.open();
  await y.until(() => b.pieces[1].status === 'working');
  now += 31 * 60_000;
  y.chats.tick();
  await y.ended(b);
  assert.equal(b.status, 'done');
  assert.match(y.finals[0].prompt, /longer than 30 minutes/);
  assert.match(y.finals[0].prompt, /Not done:\n- Emails/);
  assert.ok(y.cancelled.length, 'the turn still running is ended');
});

test('a turn that hangs is cut off and the piece goes on', async () => {
  let now = 1_000_000;
  let hung = false;
  const x = make((t) => {
    if (/Your turn: do p1/.test(t.prompt) && !hung) { hung = true; return new Promise<string>(() => {}); }
    return good(t);
  }, { now: () => now });
  const team = x.open();
  await x.until(() => hung);
  now += 21 * 60_000;
  x.chats.tick();
  await x.ended(team);
  assert.equal(team.status, 'done');
  assert.ok(team.pieces[0].result);
});

test('stop ends every turn at once; a late reply changes nothing; "continue" goes on', async () => {
  let release: (s: string) => void = () => {};
  let first = true;
  const x = make((t) => {
    if (/Your turn: do p1/.test(t.prompt) && first) { first = false; return new Promise<string>((r) => { release = r; }); }
    return good(t);
  });
  const team = x.open();
  await x.until(() => team.pieces[0].status === 'working');
  x.chats.fromUser(team.threadId, 'stop');
  assert.equal(team.status, 'stopped');
  assert.equal(x.cancelled.length, 1);
  assert.match(x.chat('origin').at(-1)!.content, /Stopped the team/);
  release('<result>too late</result>');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(team.pieces[0].result, '');
  assert.equal(x.finals.length, 0);
  x.chats.fromUser(team.threadId, 'continue');
  await x.ended(team);
  assert.equal(team.status, 'done');
  assert.equal(x.finals.length, 1);
});

test('what the user writes goes to the lead, and @Name to that bot', async () => {
  let hold: (s: string) => void = () => {};
  const x = make((t) => {
    if (/Your turn: do p1/.test(t.prompt)) return new Promise<string>((r) => { hold = r; });
    if (/I \(the user\) wrote/.test(t.prompt)) return 'We keep it under 5k.';
    if (/I ask you, in the group/.test(t.prompt)) return 'Friday.';
    return good(t);
  });
  const team = x.open();
  await x.until(() => team.pieces[0].status === 'working');
  x.chats.fromUser(team.threadId, 'Keep the budget under 5k');
  x.chats.fromUser(team.threadId, '@Bob when are the emails due?');
  await x.until(() => x.chat(team.threadId).some((m) => m.content === 'Friday.' && m.by === 'bob') && x.chat(team.threadId).some((m) => m.content === 'We keep it under 5k.' && m.by === 'chief'));
  hold('<result>ok</result>');
  await x.ended(team);
  assert.equal(team.status, 'done');
});

test('a question only the user can answer waits for them, without the clock running', async () => {
  let now = 1_000_000;
  const x = make((t) => {
    if (/I \(the user\) wrote/.test(t.prompt)) return 'Then 5k it is.\n<retry piece="p1">The limit is 5k</retry>';
    if (/needs your decision now/.test(t.prompt)) return '<askuser>What is the most you want to spend?</askuser>';
    if (/Your turn: do p1/.test(t.prompt) && !/The limit is 5k/.test(t.prompt)) return '<blocked>I need the limit</blocked>';
    return good(t);
  }, { now: () => now });
  const team = x.open();
  await x.until(() => team.question);
  assert.equal(x.chat('origin').at(-1)!.content, 'What is the most you want to spend?');
  x.chats.tick();
  now += 5 * 60 * 60_000;
  x.chats.tick();
  assert.equal(team.status, 'active', 'hours of waiting for you do not end it');
  assert.deepEqual(x.notified, ['Coffee app launch needs your answer']);
  assert.ok(x.chats.answer('origin', '5k at most'));
  await x.ended(team);
  assert.equal(team.status, 'done');
  assert.equal(team.pieces[0].status, 'done');
});

test('a step that needs the user\'s OK waits, and goes on when it is given', async () => {
  const x = make((t) => (/Your turn: do p1/.test(t.prompt) ? { outcome: { kind: 'waiting', on: 'approval', text: 'May I open the sheet?' }, raw: '' } : good(t)));
  const team = x.open();
  await x.until(() => team.jobs.some((j) => j.waitingOn === 'approval'));
  assert.deepEqual(x.notified, ['Needs your OK']);
  const note = x.chat(team.threadId).at(-1)!;
  assert.equal(note.team?.threadId, team.workThreads.ann, 'the line leads to where the OK is asked');
  x.chats.landed(team.workThreads.ann, { outcome: { kind: 'reply', text: 'x' }, raw: 'Opened it.\n<result>Budget 4k</result>' });
  await x.ended(team);
  assert.equal(team.pieces[0].result, 'Budget 4k');
  assert.equal(team.status, 'done');
});

test('a restart in the middle: the saved job goes on, nothing done is done again', async () => {
  const x = make((t) => (/Your turn: do p2/.test(t.prompt) ? new Promise<string>(() => {}) : good(t)));
  const before = x.open();
  await x.until(() => before.pieces[1].status === 'working');
  // What was on disk is all the next start has
  const y = make(good, {}, JSON.parse(JSON.stringify(x.state)) as State);
  y.chats.resume();
  const team = y.state.teamChats![0];
  await y.ended(team);
  assert.equal(team.status, 'done');
  assert.equal(team.pieces[0].result, 'Budget by Ann');
  assert.equal(y.turns.filter((t) => /Your turn: do p1/.test(t.prompt)).length, 0, 'the finished piece stays finished');
  assert.match(y.turns.find((t) => /Your turn: do p2/.test(t.prompt))!.prompt, /Nimbus was closed in the middle of this/);
  assert.equal(y.finals.length, 1);
});

test('a job that keeps getting cut off ends instead of starting for ever', async () => {
  const x = make((t) => (/Your turn: do p2/.test(t.prompt) ? new Promise<string>(() => {}) : good(t)));
  const before = x.open();
  await x.until(() => before.pieces[1].status === 'working');
  before.resumes = 3;
  const y = make(good, {}, JSON.parse(JSON.stringify(x.state)) as State);
  y.chats.resume();
  await y.ended(y.state.teamChats![0]);
  assert.match(y.finals[0].prompt, /closed too many times/);
});

test('when the lead cannot write the answer, the pieces themselves are posted', async () => {
  const x = make(good, { final: async () => false });
  const team = x.open();
  await x.ended(team);
  const last = x.chat('origin').at(-1)!;
  assert.equal(last.team?.event, 'final');
  assert.match(last.content, /## Budget\n\nBudget by Ann/);
  assert.match(last.content, /## Emails/);
});

test('bots cannot change the board behind the lead\'s back', async () => {
  const x = make((t) => {
    if (t.who === 'Bob' && /talk the plan through/.test(t.prompt)) return 'I do it all.\n<give piece="p1" to="Bob"/><drop piece="p1"/><add to="Bob" title="More">x y z</add>';
    return good(t);
  });
  const team = x.open();
  await x.ended(team);
  assert.equal(team.pieces[0].ownerId, 'ann');
  assert.equal(team.pieces.length, 2);
  assert.match(x.turns.filter((t) => t.who === 'Bob')[1].prompt, /p1 is not yours to give away/);
});

test('a deleted bot leaves, and its piece goes to someone else', async () => {
  let x!: ReturnType<typeof make>;
  x = make((t) => {
    if (t.who === 'Bob' && /talk the plan through/.test(t.prompt)) x.state.projects = x.state.projects.filter((p) => p.id !== 'ann');
    return good(t);
  });
  const team = x.open();
  await x.ended(team);
  assert.equal(team.status, 'done');
  assert.equal(team.pieces[0].ownerId, 'bob');
});

test('a real lead reply opens the group it describes', () => {
  const { plan } = extractTeam('On it.\n<team name="Launch" goal="Go live"><say>Let\'s go.</say><piece to="@ann" title="Budget">Make it</piece><piece to="BOB" title="Emails" after="1">Write them</piece></team>');
  const team = make().open(plan!);
  assert.deepEqual(team.pieces.map((p) => [p.ownerId, p.after]), [['ann', []], ['bob', ['p1']]]);
});

// ---------- The name ----------

const NAMELESS: TeamPlan = { ...PLAN, name: '' };
const naming = (...names: string[]): Script => (t) => (/Name this group chat/.test(t.prompt) ? names.shift() ?? 'Noted.' : good(t));

test('the lead names a group that opened without a name, everywhere it shows', async () => {
  const x = make(naming('<rename>"Roastery opening."</rename>'));
  const team = x.open(NAMELESS);
  assert.equal(team.name, 'Budget and Emails', 'until then it is called after what it makes');
  await x.ended(team);
  assert.equal(team.status, 'done');
  assert.equal(team.name, 'Roastery opening');
  assert.equal(team.naming, undefined);
  for (const t of x.state.threads.filter((t) => t.team)) assert.equal(t.title, 'Roastery opening');
  assert.equal(x.chat('origin')[0].content, 'Roastery opening: Ann, Bob');
  assert.ok(x.chat(team.threadId).some((m) => m.content === 'Chief named the group “Roastery opening”'));
  assert.ok(x.turns.filter((t) => /Name this group chat/.test(t.prompt)).every((t) => t.who === 'Chief'));
});

test('a name that says nothing is sent back once with the reason, and never holds up the work', async () => {
  const x = make(naming('<rename>Team project</rename>', '<rename>Spring menu</rename>'));
  const team = x.open({ ...PLAN, name: 'Launch plan' });
  await x.ended(team);
  assert.equal(team.name, 'Spring menu');
  assert.match(x.turns.filter((t) => /Name this group chat/.test(t.prompt))[1].prompt, /"Team project" could be any group/);
  const y = make(naming('<rename>Team</rename>', '<rename>Group</rename>'));
  const kept = y.open(NAMELESS);
  await y.ended(kept);
  assert.equal(kept.status, 'done');
  assert.equal(kept.name, 'Budget and Emails');
  assert.equal(y.turns.filter((t) => /Name this group chat/.test(t.prompt)).length, 2);
});

test('a naming turn that fails costs nothing but the name', async () => {
  const x = make((t) => (/Name this group chat/.test(t.prompt) ? { outcome: { kind: 'failed', error: 'no connection' }, raw: '' } : good(t)));
  const team = x.open(NAMELESS);
  await x.ended(team);
  assert.equal(team.status, 'done');
  assert.equal(team.name, 'Budget and Emails');
});

test('asked for another name, the lead renames the group; nobody else can', async () => {
  const x = make((t) => (/needs your decision now/.test(t.prompt) ? 'Done.\n<rename>Bean Street opening</rename>' : /talk the plan/.test(t.prompt) ? 'Fine.\n<rename>Ann rules</rename>' : good(t)));
  const team = x.open();
  x.chats.fromUser(team.threadId, 'Call this group something with Bean Street in it');
  await x.ended(team);
  assert.equal(team.name, 'Bean Street opening');
  assert.ok(x.chat(team.threadId).every((m) => !/rename/.test(m.content)));
});

test('the user can name the group any time, and the lead leaves that name alone', async () => {
  const x = make(naming('<rename>Roastery opening</rename>'));
  const team = x.open(NAMELESS);
  assert.equal(x.chats.renameByUser(team.threadId, '  My   launch '), true);
  assert.equal(team.name, 'My launch');
  await x.ended(team);
  assert.equal(team.name, 'My launch', 'the naming turn already running does not undo it');
  assert.equal(x.state.threads.find((t) => t.id === team.threadId)!.title, 'My launch');
  assert.equal(x.chats.renameByUser(team.threadId, 'Team'), true, 'their group, their name, also after the job');
  assert.equal(x.chats.renameByUser(team.threadId, '   '), false);
  assert.equal(x.chats.renameByUser('origin', 'Nope'), false, 'only groups');
  assert.equal(team.name, 'Team');
});

test('a name the user chose changes when they ask the lead for another', async () => {
  const x = make((t) => (/needs your decision now/.test(t.prompt) ? 'Done.\n<rename>Bean Street opening</rename>' : good(t)));
  const team = x.open();
  x.chats.renameByUser(team.threadId, 'Mine');
  x.chats.fromUser(team.threadId, 'Find a better name for this group');
  await x.ended(team);
  assert.equal(team.name, 'Bean Street opening');
});

test('what the user writes while the answer is put together is not lost', async () => {
  let release = () => {};
  let told = 0;
  const x = make(good, {
    final: async () => {
      told++;
      if (told === 1) await new Promise<void>((r) => { release = r; });
      return true;
    },
  });
  const team = x.open();
  await x.until(() => team.status === 'wrapping' && told === 1);
  const before = x.turns.length;
  x.chats.fromUser(team.threadId, 'Also add a price list');
  release();
  await x.until(() => x.turns.slice(before).some((t) => /price list/.test(t.prompt)));
  await x.ended(team);
  assert.equal(team.issues.length, 0);
});

test('a deleted group ends even while it waits for the user', () => {
  const x = make();
  const team = x.open();
  team.jobs = [];
  team.question = { text: 'Which city?', at: '' } as never;
  x.state.threads = x.state.threads.filter((t) => t.id !== team.threadId);
  x.chats.tick();
  assert.equal(team.status, 'stopped');
});


const WHOLE = /look at them together/;

test('before the answer the lead looks at the whole once; when it fits, nothing more is asked', async () => {
  const { open, ended, turns, finals } = make((t) => (WHOLE.test(t.prompt) ? '<ready/>' : good(t)));
  const team = open();
  await ended(team);
  const looks = turns.filter((t) => WHOLE.test(t.prompt));
  assert.equal(looks.length, 1);
  assert.equal(looks[0].who, 'Chief');
  assert.ok(team.pieces.every((p) => looks[0].prompt.includes(p.result)));
  assert.equal(finals.length, 1);
});

test('pieces that contradict each other: the wrong one goes back, then a second look, then the answer', async () => {
  let looks = 0;
  const { open, ended, turns, finals } = make((t) => (WHOLE.test(t.prompt) ? (++looks === 1 ? 'The emails say another price. <retry piece="p2">Use the price from the budget</retry>' : 'Still not perfect. <retry piece="p2">Again</retry>') : good(t)));
  const team = open();
  await ended(team);
  assert.equal(team.status, 'done');
  assert.equal(looks, 2, 'never a third look');
  assert.ok(turns.some((t) => /Your turn: do p2/.test(t.prompt) && /Use the price from the budget/.test(t.prompt)));
  assert.equal(finals.length, 1);
});

test('a look at the whole that fails does not hold the answer back', async () => {
  const { open, ended, finals } = make((t) => (WHOLE.test(t.prompt) ? { outcome: { kind: 'failed', error: 'offline' }, raw: '' } : good(t)));
  const team = open();
  await ended(team);
  assert.equal(team.status, 'done');
  assert.equal(finals.length, 1);
});

test('a fact one bot finds is told to every other bot and to the final answer', async () => {
  const { open, ended, turns, finals, chats } = make((t) => (/Your turn: do p1/.test(t.prompt) ? '<fact>The total is $20,000</fact> Budget is in.\n<result>Budget: $20,000</result>' : WHOLE.test(t.prompt) ? '<ready/>' : good(t)));
  const team = open();
  await ended(team);
  const at = turns.findIndex((t) => /Your turn: do p1/.test(t.prompt));
  assert.match(turns.slice(at + 1).find((t) => WHOLE.test(t.prompt))!.prompt, /found or agreed[\s\S]*The total is \$20,000/);
  assert.match(finals[0].prompt, /The total is \$20,000/);
  assert.match(chats.pastWork(['ann', 'bob']), /Ann: did /);
  assert.equal(chats.pastWork(['cat-who-never-worked']), '');
});

test('a check: proof and missing files reach the checker, bigger work goes to another model, small things reach the answer', async () => {
  const seen: TeamTurn[] = [];
  const long = `Saved as /Users/x/budget.xlsx. ${'Numbers. '.repeat(400)}`;
  const t = make((turn) => {
    const { prompt, who } = turn;
    if (/Your turn: do p1/.test(prompt)) return { outcome: { kind: 'reply', text: '' }, raw: `In.\n<result>${long}</result>\n<proof>I added it up twice</proof>`, model: 'gemini-4-neon-high' };
    if (/and you check it/.test(prompt) && /finished p1/.test(prompt)) { seen.push(turn); return { outcome: { kind: 'reply', text: '' }, raw: 'Fine.\n<approve piece="p1">The title has a typo</approve>', model: 'gemini-4-neon-high' }; }
    return good({ ...turn, who });
  }, { exists: () => false });
  const team = t.open();
  await t.ended(team);
  assert.equal(seen[0].notModel, 'gemini-4-neon-high');
  assert.match(seen[0].prompt, /I added it up twice/);
  assert.match(seen[0].prompt, /not there: \/Users\/x\/budget\.xlsx/);
  assert.match(t.finals[0].prompt, /The title has a typo/);
  assert.match(t.finals[0].prompt, /files that are not there/);
  assert.ok(t.state.threads.find((x) => x.id === team.threadId)!.messages.some((m) => /same model that made it/.test(m.content)), 'never silent about it');
});
