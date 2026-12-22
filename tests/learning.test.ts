import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { NimbusStore } from '../backend/store.ts';
import { CORRECTION_NOTE, isCorrection, newLessons } from '../shared/learning.ts';

test('corrections are told apart from thanks, answers and ordinary requests', () => {
  for (const s of ['No, use the other address', "that's not what I meant", 'not that one', 'I told you to keep it short', "don't send emails on Sunday", 'stop adding emojis', 'you used the wrong contact', 'still wrong', 'sai rồi'])
    assert.equal(isCorrection(s), true, s);
  for (const s of ['no', 'No.', 'no thanks', 'No problem!', 'I told my boss about it', 'hi', 'send the report', 'what is not working?', 'nope'])
    assert.equal(isCorrection(s), false, s);
});

test('what was learned is the new lines only, never headings or the work log', () => {
  const before = '## Rules\n- Keep emails short\n\n## Work log\n- 2026-12-20: sent the brief';
  const after = '## Rules\n- **Keep emails short**\n- No emojis in client mail\n\n## Work log\n- 2026-12-20: sent the brief\n- 2026-12-22: wrote a note';
  assert.deepEqual(newLessons(before, after), ['No emojis in client mail']);
  assert.deepEqual(newLessons(before, before), []);
  assert.equal(newLessons('', `- ${'x'.repeat(400)}`)[0].length, 140);
});

async function setup(t: { after: (fn: () => Promise<void>) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-learning-'));
  const store = new NimbusStore(dir);
  await store.load();
  store.getState().settings.provider = 'antigravity-pro' as never;
  const orch = new NimbusOrchestrator(store, Object.assign(new EventEmitter(), { getAllTools: () => [], getSnapshot: () => ({ servers: [] }) }) as never);
  t.after(async () => { orch.agBot.stopInbox(); await store.saveNow(); fs.rmSync(dir, { recursive: true, force: true }); });
  const thread = store.getState().threads[0];
  store.appendMessage(thread.id, { role: 'user', content: 'mail the plan to Ann' });
  store.appendMessage(thread.id, { role: 'assistant', content: 'Sent it to Ann Lee.' });
  const name = store.getState().projects.find((p) => p.id === thread.projectId)!.name;
  return { store, orch, thread, memory: orch.agBot.memoryFile(name) };
}

test('a correction reaches the engine with the note, and only what is on disk counts as learned', async (t) => {
  const { store, orch, thread, memory } = await setup(t);
  const notes: string[] = [];
  const turn = (write: boolean) =>
    (orch.agBot.runTurn = (async (o: { accountsNote?: string; onToolCall?: (c: unknown) => void }) => {
      notes.push(o.accountsNote || '');
      o.onToolCall?.({ id: 'm1', name: 'os_memory_write', args: { filePath: memory } });
      if (write) {
        fs.mkdirSync(path.dirname(memory), { recursive: true });
        fs.writeFileSync(memory, '## Rules\n- Ann means Ann Chu, not Ann Lee\n');
      }
      return { text: 'Fixed: it went to Ann Chu.', toolCalls: [], toolResults: [], tokens: { input: 1, output: 1, cacheRead: 0 }, conversationId: 'c', checklist: [], pending: false, approval: null, silent: false, next: [], plugins: [], files: [] };
    }) as never);
  const last = () => store.getState().threads.find((x) => x.id === thread.id)!.messages.at(-1)!.orchestration as { learned?: string[] } | null;

  turn(true);
  const res = await orch.runPrompt({ prompt: 'no, the other Ann', threadId: thread.id, source: 'studio' });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.ok(notes[0].includes(CORRECTION_NOTE));
  assert.deepEqual(last()?.learned, ['Ann means Ann Chu, not Ann Lee']);

  turn(false);
  await orch.runPrompt({ prompt: 'now sort the files in my downloads folder', threadId: thread.id, source: 'studio' });
  assert.ok(!notes[1].includes(CORRECTION_NOTE));
  assert.equal(last()?.learned, undefined, 'saying it saved something is not enough');
});
