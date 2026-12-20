import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_TEAMS, botTeam, teamTemplates } from '../shared/bot-teams.ts';
import { botTemplate, ENGINEERING, TEAM_INTELLIGENCE } from '../shared/bot-templates.ts';
import { looksBigJob } from '../shared/team-chat.ts';
import { buildPersonaPreamble } from '../backend/antigravity-bot/persona.ts';
import { addTeamFromTemplate } from '../backend/bot-library.ts';

function fakeStore() {
  const projects: any[] = [];
  let n = 0;
  return {
    projects,
    createProject(input: any) {
      const project = { id: `p${++n}`, ...input };
      projects.push(project);
      return { project, thread: { id: `t${n}`, projectId: project.id } as any };
    },
    updateProject(id: string, patch: any) {
      const p = projects.find((x) => x.id === id);
      Object.assign(p, patch);
      return p;
    },
    getState: () => ({ projects }),
  };
}
const routines = () => {
  const made: any[] = [];
  return { made, create: (r: any) => (made.push(r), { id: `r${made.length}`, ...r }) };
};

test('every team names templates that exist, with the lead first', () => {
  for (const team of BOT_TEAMS) {
    assert.ok(botTemplate(team.lead), `${team.id} lead`);
    for (const m of team.members) assert.ok(botTemplate(m), `${team.id} member ${m}`);
    const bots = teamTemplates(team);
    assert.equal(bots[0].id, team.lead);
    assert.equal(bots.length, 1 + team.members.length);
    assert.equal(new Set(bots.map((b) => b.id)).size, bots.length, `${team.id} has no repeats`);
  }
});

test('the lead knows every specialist by name, so it can hand work to them', () => {
  for (const team of BOT_TEAMS) {
    const [lead, ...members] = teamTemplates(team);
    for (const m of members) assert.ok(lead.instructions.includes(m.name), `${lead.name} mentions ${m.name}`);
  }
});

test('specialists draft for review and never send money', () => {
  const team = botTeam('business-team')!;
  for (const t of teamTemplates(team)) {
    assert.match(t.instructions, /Review mode/);
    assert.ok(!t.scope.includes('money.pay' as any));
  }
});

test('adding a team adds the lead and each specialist, routines switched off', () => {
  const store = fakeStore();
  const r = routines();
  const res = addTeamFromTemplate('business-team', { store: store as any, routines: r as any });
  assert.deepEqual(res.added, ['Chief of Staff', 'Constraint', 'Creative', 'Deal', 'Brand']);
  assert.deepEqual(res.reused, []);
  assert.equal(res.lead.project.name, 'Chief of Staff');
  assert.ok(res.lead.thread);
  assert.ok(r.made.length > 0 && r.made.every((x) => x.enabled === false));
  assert.equal(res.firstRun, botTeam('business-team')!.firstRun);
});

test('a bot already added joins the team instead of being duplicated', () => {
  const store = fakeStore();
  addTeamFromTemplate('business-team', { store: store as any, routines: routines() as any });
  const before = store.projects.length;
  const res = addTeamFromTemplate('founder-office', { store: store as any, routines: routines() as any });
  assert.deepEqual(res.reused, ['Chief of Staff']);
  const back = addTeamFromTemplate('back-office', { store: store as any, routines: routines() as any });
  assert.deepEqual(back.reused, ['Chief of Staff', 'Inbox']);
  assert.equal(res.lead.thread, null);
  assert.equal(store.projects.length, before + botTeam('founder-office')!.members.length + 2);
  assert.ok(!store.projects.some((p) => p.name === 'Chief of Staff 2'));
});

test('an unknown team is a plain error', () => {
  assert.throws(() => addTeamFromTemplate('nope', { store: fakeStore() as any, routines: routines() as any }), /No team called "nope"/);
});

test('the business team is the five-bot layout: a Chief of Staff driving Constraint, Creative, Deal and Brand', () => {
  assert.deepEqual(teamTemplates(botTeam('business-team')!).map((t) => t.name), ['Chief of Staff', 'Constraint', 'Creative', 'Deal', 'Brand']);
  const constraint = botTemplate('constraint-finder')!;
  assert.match(constraint.instructions, /Do you agree\?/);
  assert.match(constraint.instructions, /leadership/);
  assert.match(botTemplate('creative-strategist')!.instructions, /find what works, then amplify/);
  assert.match(botTemplate('deal-manager')!.instructions, /sales manager/);
  assert.match(botTemplate('brand-builder')!.instructions, /reach .* reputation/);
});

test('every team bot works from reality: real data with sources, the shared Business brief, and its own work log', () => {
  for (const team of BOT_TEAMS) {
    for (const t of teamTemplates(team)) {
      if (t.id === 'inbox-manager' || t.id === 'meeting-prep' || t.id === 'research-analyst' || t.id === 'docs-writer') continue; // personal bots, not business ones
      if (t.profile.categories[0] === 'engineering') {
        assert.ok(t.instructions.includes(ENGINEERING), `${t.id} carries the code rules`);
        continue;
      }
      assert.ok(t.instructions.includes(TEAM_INTELLIGENCE), `${t.id} carries the team intelligence rules`);
    }
  }
  assert.match(TEAM_INTELLIGENCE, /Never invent a figure/);
  assert.match(TEAM_INTELLIGENCE, /"Business" section/);
  assert.match(TEAM_INTELLIGENCE, /Current constraint/);
  assert.match(TEAM_INTELLIGENCE, /Work log/);
  assert.match(botTemplate('constraint-finder')!.instructions, /write it into the shared Business brief/);
  assert.match(botTemplate('chief-of-staff')!.instructions, /hand it back once/);
  assert.match(botTemplate('chief-of-staff')!.instructions, /How you lead a job/);
  assert.match(botTemplate('chief-of-staff')!.instructions, /Autonomous mode/);
});

test('the lead sees what each bot does, so it routes by job', () => {
  const text = buildPersonaPreamble({
    botName: 'Chief of Staff',
    handoffTargets: ['Deal', 'Brand', 'notes'],
    handoffRoles: { Deal: 'Your sales manager.', Brand: 'Reach and reputation.' },
    platform: 'darwin',
  });
  assert.match(text, /Other bots you can hand work to: Deal, Brand, notes\./);
  assert.match(text, /- Deal: Your sales manager\./);
  assert.match(text, /- Brand: Reach and reputation\./);
  assert.doesNotMatch(text, /- notes:/);
  assert.doesNotMatch(buildPersonaPreamble({ handoffTargets: ['Deal'], platform: 'darwin' }), /What each one does/);
});

test('every team has a page: what it does together, and steps that end with the lead', () => {
  for (const team of BOT_TEAMS) {
    assert.ok(team.about.length >= 90 && team.about.length <= 200, `${team.id}: about is ${team.about.length} characters`);
    assert.equal(team.steps.length, 4);
    assert.ok(team.steps[3].what.includes(botTemplate(team.lead)!.name));
  }
});

test('the software team is a Tech Lead with builders and checkers, and who wrote it never checks it', () => {
  assert.deepEqual(teamTemplates(botTeam('software-team')!).map((t) => t.name), ['Tech Lead', 'Frontend', 'Backend', 'Reviewer', 'QA']);
  const lead = botTemplate('tech-lead')!;
  assert.match(lead.instructions, /Who wrote it never checks it/);
  assert.match(ENGINEERING, /git worktree add/);
  assert.match(ENGINEERING, /never weaken a test/);
});

test('a feature with several parts looks like work for the team; a small fix does not', () => {
  assert.ok(looksBigJob('Build a login feature with an API, a screen and tests'));
  assert.ok(!looksBigJob('Fix the flaky login test in the api folder'));
  assert.ok(!looksBigJob('Rename this variable in the settings page please'));
});
