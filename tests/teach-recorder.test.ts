import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SkillStore } from '../backend/antigravity-bot/skills.ts';
import { TeachSessionManager } from '../backend/teach-recorder.ts';
import type { TeachWatcherHandle } from '../mcp-server/mac-ax.mjs';

function createMockWatcher() {
  const eventListeners = new Set<(ev: Record<string, unknown>) => void>();
  const exitListeners = new Set<(info: { code: number | null; signal: string | null }) => void>();
  let paused = false;
  let stopped = false;

  const handle: TeachWatcherHandle = {
    child: {},
    pause: () => {
      paused = true;
    },
    resume: () => {
      paused = false;
    },
    stop: async () => {
      stopped = true;
    },
    onEvent: (fn) => {
      eventListeners.add(fn);
      return () => eventListeners.delete(fn);
    },
    onExit: (fn) => {
      exitListeners.add(fn);
      return () => exitListeners.delete(fn);
    },
  };

  return {
    handle,
    isPaused: () => paused,
    isStopped: () => stopped,
    emit: (ev: Record<string, unknown>) => {
      for (const fn of eventListeners) fn(ev);
    },
  };
}

test('TeachSessionManager records sanitized JSONL, captures keyframes, deletes raw capture on save, and manages versions/rollback/fixes', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-teach-data-'));
  const skillsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-teach-skills-'));
  try {
    const store = new SkillStore(skillsDir);
    const mockWatcher = createMockWatcher();

    const manager = new TeachSessionManager({
      dataDir,
      skills: store,
      spawnWatcher: async () => mockWatcher.handle,
      captureFrame: async (outPath) => {
        await fs.writeFile(outPath, Buffer.from('PNG_FAKE_BYTES'));
        return true;
      },
      getBrowserUrl: async () => 'https://mail.example.com/compose',
      draftWithLlm: async () => {
        throw new Error('simulated LLM offline — test deterministic fallback');
      },
    });

    const st = await manager.start({ title: 'Weekly Status Email', micEnabled: false, lowFpsEnabled: false });
    assert.equal(st.state, 'recording');
    assert.ok(st.sessionId);

    // Emit click + typing + secure password field
    mockWatcher.emit({ type: 'ready', t: 0 });
    mockWatcher.emit({
      t: 100,
      type: 'click',
      button: 'left',
      clickCount: 1,
      x: 200,
      y: 120,
      app: 'Safari',
      windowTitle: 'Inbox',
      element: { role: 'AXButton', label: 'Compose', frame: { x: 180, y: 100, w: 60, h: 30 } },
    });
    mockWatcher.emit({
      t: 300,
      type: 'key',
      key: 's',
      chars: 's',
      app: 'Safari',
      element: { role: 'AXSecureTextField', label: 'Password', secure: true },
    });
    mockWatcher.emit({
      t: 400,
      type: 'key',
      key: 'h',
      chars: 'h',
      app: 'Safari',
      element: { role: 'AXTextField', label: 'Subject' },
    });
    mockWatcher.emit({
      t: 430,
      type: 'key',
      key: 'i',
      chars: 'i',
      app: 'Safari',
      element: { role: 'AXTextField', label: 'Subject' },
    });

    await manager.pause();
    assert.equal(manager.status().state, 'paused');
    assert.equal(mockWatcher.isPaused(), true);
    await manager.resume();
    assert.equal(manager.status().state, 'recording');
    assert.equal(mockWatcher.isPaused(), false);

    // Wait for the serialized click/key writes to land (a fixed sleep was too short on slow Windows runners)
    const sessionDir = path.join(dataDir, 'teach-sessions', st.sessionId!);
    let eventsJsonl = '';
    for (const until = Date.now() + 3000; Date.now() < until; await new Promise((r) => setTimeout(r, 25))) {
      eventsJsonl = await fs.readFile(path.join(sessionDir, 'events.jsonl'), 'utf8').catch(() => '');
      if (eventsJsonl.includes('"type":"secure_input"') && eventsJsonl.includes('"label":"Subject"')) break;
    }

    // Verify events.jsonl exists and contains zero password characters
    assert.match(eventsJsonl, /"type":"click"/);
    assert.match(eventsJsonl, /"frame":"f001\.png"/);
    assert.match(eventsJsonl, /"type":"secure_input"/);
    assert.ok(!eventsJsonl.includes('"chars":"s"'));

    const stopRes = await manager.stopAndDraft({
      transcript: [{ tStart: 50, tEnd: 500, text: 'Enter the weekly subject' }],
    });
    assert.equal(stopRes.ok, true);
    if (!stopRes.ok) throw new Error('Expected stopRes.ok');
    assert.equal(mockWatcher.isStopped(), true);
    assert.equal(manager.status().state, 'review');
    assert.ok(stopRes.draft.steps.length >= 2);

    // Preview session keyframe before saving
    const frameUrl = await manager.getSessionFrameDataUrl(stopRes.sessionId, 'f001.png');
    assert.match(frameUrl || '', /^data:image\/png;base64,/);

    // Save draft with deleteRaw: true -> copies keyframes to skill dir & removes temp session dir
    const saved = await manager.saveDraft(stopRes.draft, { deleteRaw: true, note: 'First taught draft' });
    assert.equal(saved.ok, true);
    if (!saved.ok) throw new Error('Expected saved.ok');
    assert.equal(manager.status().state, 'idle');

    // Session dir should be deleted
    await assert.rejects(fs.stat(sessionDir));

    // Saved skill has SKILL.md, teach.json, keyframes/f001.png, and v1
    const skillName = saved.skill.name;
    const kfUrl = await store.getKeyframeDataUrl(skillName, 'f001.png');
    assert.match(kfUrl || '', /^data:image\/png;base64,/);
    const meta = await store.getMeta(skillName);
    assert.ok(meta);
    assert.equal(meta.version, 1);

    // Log a failed run, propose a fix, save v2, then rollback to v1
    const run = await store.logRun(skillName, {
      threadId: 'thread-1',
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      status: 'failed',
      failedStep: 'Could not find Compose button',
      error: 'Element not found',
      screenshotPath: null,
    });
    const runs = await store.listRuns(skillName);
    assert.equal(runs.length, 1);
    assert.equal(runs[0].id, run.id);

    const fixRes = await manager.proposeFixFromThread({
      skillName,
      recentFailure: run,
      messages: [
        { role: 'user', content: 'Click New Mail instead of Compose' },
      ],
    });
    assert.equal(fixRes.ok, true);
    if (!fixRes.ok) throw new Error('Expected fixRes.ok');
    assert.ok(fixRes.draft.steps.some((s) => s.intent.includes('New Mail')));

    const savedV2 = await manager.saveDraft(fixRes.draft, { note: fixRes.draft.note });
    assert.equal(savedV2.ok, true);
    const versionsBeforeRollback = await store.listVersions(skillName);
    assert.equal(versionsBeforeRollback.length, 2);
    assert.equal(versionsBeforeRollback[0].version, 2);
    assert.equal(versionsBeforeRollback[1].version, 1);

    await store.rollback(skillName, versionsBeforeRollback[1].id);
    const versionsAfterRollback = await store.listVersions(skillName);
    assert.equal(versionsAfterRollback.length, 3);
    assert.equal(versionsAfterRollback[0].version, 3);
    assert.match(versionsAfterRollback[0].note, /Rolled back to v1/);
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(skillsDir, { recursive: true, force: true });
  }
});
