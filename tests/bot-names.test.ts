import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renamedBots, withOwnNames } from '../shared/bot-names.ts';
import { botTemplate } from '../shared/bot-templates.ts';
import { planHandoff } from '../backend/handoffs.ts';

const team = [
  { name: 'Chief of Staff', templateId: 'chief-of-staff' },
  { name: 'Jenny', templateId: 'creative-strategist' },
  { name: 'Constraint', templateId: 'constraint-finder' },
  { name: 'Deal', templateId: 'deal-manager' },
];

test('a renamed bot is called by its new name in its own job text and in its teammates\'', () => {
  const renames = renamedBots(team);
  assert.deepEqual(renames, [{ from: 'Creative', to: 'Jenny' }]);
  const own = withOwnNames(botTemplate('creative-strategist')!.instructions, renames);
  assert.match(own, /^You are Jenny, the team's creative strategist\./);
  assert.match(own, /~\/Documents\/Nimbus\/Creative/, 'its folder keeps its name');
  const lead = withOwnNames(botTemplate('chief-of-staff')!.instructions, renames);
  assert.match(lead, /Jenny \(content that brings customers/);
  assert.doesNotMatch(lead.replace(/~\/Documents\/Nimbus\/\w+/g, ''), /\bCreative\b(?! strategist)/);
  assert.match(lead, /Constraint \(finds/, 'bots the user did not rename keep their names');
});

test('no rename when another bot still has the template name, or none was made from a template', () => {
  assert.deepEqual(renamedBots([{ name: 'Jenny', templateId: 'creative-strategist' }, { name: 'Creative' }]), []);
  assert.deepEqual(renamedBots([{ name: 'Creative', templateId: 'creative-strategist' }, { name: 'notes' }]), []);
});

test('a handoff written to the old name still reaches the renamed bot', () => {
  const bots = [
    { id: 'a', name: 'Chief of Staff' },
    { id: 'b', name: 'Jenny', aliases: ['Creative'] },
  ];
  const plan = planHandoff({ settings: { enabled: true, maxDepth: 3, maxParallel: 3 } as never, bots, chain: [], fromId: 'a', toName: 'Creative' });
  assert.equal(plan.to?.name, 'Jenny');
});
