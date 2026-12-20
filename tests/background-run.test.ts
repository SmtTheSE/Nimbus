import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBackgroundEvent, type ThreadRunState } from '../src/lib/threadSessions.ts';

test('a lead bot working in the background keeps its words, steps and start time for the chat', () => {
  const trace = { steps: [{ id: 's', status: 'running', label: 'Reading mail' }] } as never;
  let runs: Record<string, ThreadRunState> = {};
  runs = applyBackgroundEvent(runs, { type: 'lead_ack', threadId: 't' }, 1000);
  runs = applyBackgroundEvent(runs, { type: 'stream', threadId: 't', text: "I'll check your inbox." }, 2000);
  runs = applyBackgroundEvent(runs, { type: 'step_start', threadId: 't', trace }, 3000);
  assert.equal(runs.t.running, true);
  assert.equal(runs.t.startedAt, 1000);
  assert.equal(runs.t.streamText, "I'll check your inbox.");
  assert.equal(runs.t.trace?.steps[0].label, 'Reading mail');
  assert.equal('t' in applyBackgroundEvent(runs, { type: 'run_complete', threadId: 't' }), false);
  assert.equal('t' in applyBackgroundEvent(runs, { type: 'lead_done', threadId: 't' }), false);
  assert.equal(applyBackgroundEvent(runs, { type: 'lead_ack', threadId: 't' }, 9000).t.streamText, '', 'a new job starts clean');
});
