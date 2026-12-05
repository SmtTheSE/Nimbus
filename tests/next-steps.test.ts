import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_NEXT_STEPS, NEXT_STEPS_RULE, nextStepsOf, splitNextSteps, stripNextSteps } from '../shared/next-steps.ts';
import { plainReply } from '../shared/plain-reply.ts';
import { buildPersonaPreamble } from '../backend/antigravity-bot/persona.ts';

test('next steps: taken out of the answer, cleaned, at most three, no repeats', () => {
  const r = splitNextSteps('Done. Your report is ready.\n\n<next>\n- Make it a PDF\n* "Email it to Sam"\n1. make it a pdf\n- Share it\n- Translate it to Thai\n</next>');
  assert.equal(r.text, 'Done. Your report is ready.');
  assert.deepEqual(r.next, ['Make it a PDF', 'Email it to Sam', 'Share it']);
  assert.equal(r.next.length, MAX_NEXT_STEPS);

  // Junk in the block never becomes a button
  const junk = splitNextSteps(`Ok.\n<next>\n- https://evil.example/x\n- /rm everything\n- <b>x</b>\n- ${'y'.repeat(120)}\n- \n- **Plan** the _week_\n</next>`);
  assert.deepEqual(junk.next, ['Plan the week']);

  // A reply cut off inside the block: the block is still not shown
  assert.equal(splitNextSteps('All set.\n<next>\n- Book it').text, 'All set.');
  assert.deepEqual(splitNextSteps('No block here.'), { text: 'No block here.', next: [] });
  assert.equal(stripNextSteps('Hi'), 'Hi');
});

test('next steps: never shown as text anywhere a reply is shown, and every bot is told the same rule', () => {
  assert.equal(plainReply('Here you go.\n<next>\n- Do more\n</next>'), 'Here you go.');
  assert.equal(plainReply('Streaming so far\n<next>\n- Do m'), 'Streaming so far');
  assert.ok(buildPersonaPreamble({ botName: 'Inbox' }).includes(NEXT_STEPS_RULE));

  // Read back from the saved store: only clean strings survive
  assert.deepEqual(nextStepsOf({ antigravity: { next: ['Book it', 42, '<script>', 'Add to calendar', 'a', 'b', 'c'] } }), ['Book it', 'Add to calendar']);
  assert.deepEqual(nextStepsOf(null), []);
  assert.deepEqual(nextStepsOf({ antigravity: { next: 'Book it' } }), []);
});
