import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyRoadmap,
  isLeadTemplate,
  isShortQuestion,
  isTaskStatus,
  isTerminalStatus,
  milestoneLine,
  parseRoadmap,
  roadmapProgress,
  shouldStartLeadRun,
  stringifyRoadmap,
} from '../shared/tasks.ts';

const NOW = '2026-12-04T11:00:00.000Z';

test('parseRoadmap fills defaults and drops unknown fields', () => {
  const r = parseRoadmap(
    {
      goal: 'Ship the week',
      extra: true,
      milestones: [{ id: 'm1', title: 'Research', status: 'in_progress', update: 'Reading the brief' }],
      tasks: [{ title: '  ', status: 'nope', assignee: 'Inbox Bot', handoffId: 'hof_ab' }],
    },
    NOW,
  );
  assert.equal(r.goal, 'Ship the week');
  assert.equal(r.milestones[0].id, 'm1');
  assert.equal(r.milestones[0].status, 'in_progress');
  assert.equal(r.tasks[0].title, 'Task 1');
  assert.equal(r.tasks[0].status, 'queued');
  assert.equal(r.tasks[0].assignee, 'Inbox Bot');
  assert.equal(r.tasks[0].handoffId, 'hof_ab');
  assert.ok(!('extra' in r));
});

test('parseRoadmap reads its own JSON and treats empty as a blank roadmap', () => {
  const r = parseRoadmap({ goal: 'G', tasks: [{ id: 't1', title: 'A', status: 'done' }] }, NOW);
  const again = parseRoadmap(stringifyRoadmap(r), NOW);
  assert.equal(again.goal, 'G');
  assert.equal(again.tasks[0].id, 't1');
  assert.equal(again.tasks[0].status, 'done');
  assert.deepEqual(parseRoadmap('', NOW), emptyRoadmap(NOW));
  assert.deepEqual(parseRoadmap('{}', NOW).tasks, []);
  assert.throws(() => parseRoadmap('{', NOW), /not valid JSON/);
});

test('progress and terminal statuses', () => {
  const r = parseRoadmap(
    {
      tasks: [
        { title: 'a', status: 'queued' },
        { title: 'b', status: 'in_progress' },
        { title: 'c', status: 'done' },
        { title: 'd', status: 'canceled' },
        { title: 'e', status: 'for_review' },
      ],
    },
    NOW,
  );
  assert.deepEqual(roadmapProgress(r), { open: 3, done: 1, canceled: 1, total: 5 });
  assert.equal(isTerminalStatus('done'), true);
  assert.equal(isTerminalStatus('for_review'), false);
  assert.ok(TASKS_OK());
  function TASKS_OK() {
    return isTaskStatus('for_review') && !isTaskStatus('running');
  }
});

test('milestoneLine is one short sentence', () => {
  assert.equal(
    milestoneLine({ title: 'Inbox sweep', status: 'done', update: '12 unreads sorted', assignee: 'Inbox Bot' }, 2),
    'Inbox Bot: Inbox sweep — 12 unreads sorted. 2 still running.',
  );
  assert.equal(milestoneLine({ title: 'Draft', status: 'done', update: '', assignee: null }, 0), 'Draft — done.');
});

test('lead runs start for a lead or in Autonomous mode, but not for a short question or a hand-off', () => {
  assert.equal(isShortQuestion('What is the time?'), true);
  assert.equal(isShortQuestion('Plan my week across mail, deals and the site'), false);
  assert.equal(shouldStartLeadRun({ isLead: true, autonomous: false, prompt: 'Plan my week and brief the team.' }), true);
  assert.equal(shouldStartLeadRun({ isLead: false, autonomous: true, prompt: 'Send the invoices and file last month.' }), false);
  assert.equal(shouldStartLeadRun({ isLead: true, autonomous: true, prompt: 'What is the time?' }), false);
  assert.equal(shouldStartLeadRun({ isLead: false, autonomous: false, prompt: 'Plan my week.' }), false);
  assert.equal(shouldStartLeadRun({ isLead: true, autonomous: false, prompt: 'Plan my week.', source: 'handoff' }), false);
  assert.equal(shouldStartLeadRun({ isLead: true, autonomous: false, prompt: 'Plan my week.', source: 'collect' }), false);
  assert.equal(isLeadTemplate('chief-of-staff', ['chief-of-staff']), true);
  assert.equal(isLeadTemplate('inbox-manager', ['chief-of-staff']), false);
  assert.equal(isLeadTemplate(undefined, ['chief-of-staff']), false);
});
