import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_TEAMS, botTeam, teamTemplates } from '../shared/bot-teams.ts';
import { botTemplate } from '../shared/bot-templates.ts';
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
  assert.deepEqual(res.added, ['Chief of Staff', 'Sales', 'Marketing', 'Finance', 'Support', 'Operations']);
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
  assert.equal(res.lead.thread, null);
  assert.equal(store.projects.length, before + botTeam('founder-office')!.members.length);
  assert.ok(!store.projects.some((p) => p.name === 'Chief of Staff 2'));
});

test('an unknown team is a plain error', () => {
  assert.throws(() => addTeamFromTemplate('nope', { store: fakeStore() as any, routines: routines() as any }), /No team called "nope"/);
});
