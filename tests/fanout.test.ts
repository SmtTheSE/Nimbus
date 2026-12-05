import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReadOnlyWorkerPrompt, MAX_FANOUT, parseFanoutCommand, runFanout } from '../backend/fanout.ts';

test('parseFanoutCommand splits explicit lists, defaults to 3 angles, and caps at MAX_FANOUT', () => {
  const semi = parseFanoutCommand('/fanout check auth; check db; check ui; check tests; check extra');
  assert.ok(semi);
  assert.equal(semi.tasks.length, MAX_FANOUT);
  assert.equal(semi.tasks[0].task, 'check auth');
  assert.equal(semi.tasks[3].task, 'check tests');

  const bullets = parseFanoutCommand('/fanout\n- inspect report.ts\n- inspect model-router.ts');
  assert.ok(bullets);
  assert.equal(bullets.tasks.length, 2);
  assert.equal(bullets.tasks[1].task, 'inspect model-router.ts');

  const broad = parseFanoutCommand('/fanout audit the webhook security model');
  assert.ok(broad);
  assert.equal(broad.tasks.length, 3);
  assert.equal(broad.tasks[0].label, 'Architecture & Flow');
  assert.match(broad.tasks[1].task, /audit the webhook security model/);

  assert.equal(parseFanoutCommand('regular message'), null);
  assert.equal(parseFanoutCommand('/fanout   '), null);
});

test('runFanout runs read-only workers in parallel and survives partial failure', async () => {
  const cmd = parseFanoutCommand('/fanout check A; check B; check C')!;
  const prompts: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;

  const summary = await runFanout({
    topic: cmd.topic,
    tasks: cmd.tasks,
    runWorker: async (task, workerPrompt) => {
      prompts.push(workerPrompt);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight--;
      if (task.id === 'w2') throw new Error('Track B timed out');
      return `Findings for ${task.task}`;
    },
  });

  assert.equal(maxInFlight, 3, 'workers ran concurrently');
  assert.equal(summary.succeeded, 2);
  assert.equal(summary.failed, 1);
  assert.ok(prompts.every((p) => /Do NOT modify files/.test(p)));
  assert.match(summary.markdown, /Findings for check A/);
  assert.match(summary.markdown, /Track B timed out/);
  assert.match(summary.markdown, /No files or outward actions were modified/);

  const single = buildReadOnlyWorkerPrompt('Topic', cmd.tasks[0]);
  assert.match(single, /READ-ONLY FAN-OUT WORKER/);
});
