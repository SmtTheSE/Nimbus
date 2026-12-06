import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-home-'));
process.env.NIMBUS_ANTIGRAVITY_HOME = home;
const { readTranscript, fullReplies } = await import('../backend/antigravity-bot/ls-client.ts');
const { extractReports } = await import('../shared/report.ts');

const REPORT = '```nimbus-report\n' + JSON.stringify({ title: 'Orchestration', sources: ['docs'], sections: [{ type: 'stats', items: Array.from({ length: 10 }, (_, i) => ({ label: `Limit ${i}`, value: String(i * 50), hint: 'x'.repeat(80) })) }] }, null, 2) + '\n```';
const WHOLE = `Doopie. Here is the breakdown.\n\n${REPORT}`;

function write(id: string, short: object[], full: object[] | null) {
  const dir = path.join(home, 'brain', id, '.system_generated', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'transcript.jsonl'), short.map((e) => JSON.stringify(e)).join('\n') + '\n');
  if (full) fs.writeFileSync(path.join(dir, 'transcript_full.jsonl'), full.map((e) => JSON.stringify(e)).join('\n') + '\n');
}

const user = { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'research it' };
const cut = (text: string) => text.slice(0, 400) + '\n<truncated 1200 bytes>\n' + text.slice(-120);

test('a long reply cut short in transcript.jsonl is read whole from transcript_full.jsonl', async () => {
  write('conv-cut', [user, { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: cut(WHOLE), truncated_fields: ['content'] }], [user, { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: WHOLE }]);
  const t = await readTranscript('conv-cut');
  assert.equal(t.reply, WHOLE.trim());
  const { reports, errors } = extractReports(t.reply);
  assert.deepEqual(errors, []);
  assert.equal(reports.length, 1, 'the report the bot wrote is drawn, not "not valid JSON"');
});

test('without a full transcript the short one is still used; untouched replies never read it', async () => {
  write('conv-nofull', [user, { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: cut(WHOLE), truncated_fields: ['content'] }], null);
  assert.match((await readTranscript('conv-nofull')).reply, /<truncated 1200 bytes>/);
  write('conv-short', [user, { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: 'Woopie. Done.' }], [user, { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: 'SHOULD NOT BE USED' }]);
  assert.equal((await readTranscript('conv-short')).reply, 'Woopie. Done.');
});

test('fullReplies keeps only model replies, by step, and skips half-written lines', () => {
  const raw = [JSON.stringify(user), JSON.stringify({ step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'whole' }), '{"step_index": 4, "source": "MODEL", "type": "PLANNER_RESP'].join('\n');
  assert.deepEqual([...fullReplies(raw)], [[3, 'whole']]);
});

test('the conversation size is the latest model call: fresh plus cached input', async () => {
  write(
    'conv-size',
    [
      user,
      { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: 'a', input_tokens: 40_000, cache_read_tokens: 0, output_tokens: 10 },
      { step_index: 2, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: 'b', input_tokens: 3_000, cache_read_tokens: 150_000, output_tokens: 10 },
    ],
    null,
  );
  const t = await readTranscript('conv-size');
  assert.equal(t.contextTokens, 153_000);
  assert.equal(t.tokens.cacheRead, 150_000);
});
