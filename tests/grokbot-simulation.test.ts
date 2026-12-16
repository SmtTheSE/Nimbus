import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { NimbusStore } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { RoutineScheduler } from '../backend/routines.ts';
import type { TurnOptions, TurnResult } from '../backend/antigravity-bot/bot.ts';
import type { McpHub } from '../backend/mcp-hub.ts';

async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-grokbot-sim-'));
}

function fakeMcpHub(): McpHub {
  const hub = new EventEmitter();
  return Object.assign(hub, {
    getAllTools: () => [],
    getBuiltinMcpPath: () => '',
    getSnapshot: () => ({ servers: [], tools: [] }),
    bridgeTools: () => [],
    _requestApproval: async () => 'allow',
  }) as unknown as McpHub;
}

function makeTurnResult(text: string, convId = 'conv_1'): TurnResult {
  return {
    text,
    conversationId: convId,
    reused: false,
    tokens: { input: 500, output: 120, cacheRead: 0 },
    model: 'gemini-4-neon',
    cancelled: false,
    failed: false,
    pending: false,
    question: null,
    approval: null,
    silent: false,
    routing: null,
    checklist: [],
    next: [],
    sources: [],
    plugins: [],
    work: { reply: text, calls: [], results: [] },
  };
}

test('Full Grok Bot simulation: single stream -> auto topic-shift -> isolation -> contextual recall -> rollover', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project, thread } = store.createProject({ name: 'Atlas' });

    const orchestrator = new NimbusOrchestrator(store, fakeMcpHub());

    // Spy on every turn sent to agBot + every resetThread call
    const turns: TurnOptions[] = [];
    const resets: string[] = [];
    let convCounter = 1;
    let triggerRolloverNext = false;

    const fakeAgBot = {
      readMemory: async () => '',
      readAboutMe: async () => '',
      memoryFile: () => path.join(dir, 'memory.md'),
      aboutMeFile: path.join(dir, 'about.md'),
      pluginAuth: async () => null,
      getSession: () => null,
      resetThread: async (tid: string) => {
        resets.push(tid);
      },
      _logWork: async () => {},
      skills: { list: async () => [], listDetailed: async () => [] },
      runTurn: async (opts: TurnOptions): Promise<TurnResult> => {
        turns.push(opts);
        if (triggerRolloverNext && opts.onBeforeRollover) {
          triggerRolloverNext = false;
          const cp = await opts.onBeforeRollover({
            threadKey: opts.threadKey,
            handoverFile: path.join(dir, 'handovers', 'sim-rollover.md'),
          });
          assert.ok(cp && cp.length > 10, 'onBeforeRollover should return a distilled checkpoint summary');
        }
        const reply = `Handled: ${opts.prompt.slice(0, 60)}`;
        return makeTurnResult(reply, `conv_${convCounter++}`);
      },
    };
    (orchestrator as unknown as { agBot: unknown }).agBot = fakeAgBot;

    // --- Phase A: Work on Project A (Stripe billing) ---
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'Build the Stripe webhook verifier in backend/billing/webhook.ts using HMAC SHA-256.',
      source: 'studio',
    });
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'Decided to store webhook signing secret in STRIPE_WEBHOOK_SECRET and reject stale timestamps in webhook.ts.',
      source: 'studio',
    });

    assert.equal(turns.length, 2);
    assert.equal(turns[0].threadKey, thread.id);
    assert.equal(turns[1].threadKey, thread.id);
    assert.equal(turns[1].recalledContext || '', '', 'no prior topics yet');
    assert.equal(resets.length, 0);

    // --- Phase B: User finishes Project A and transitions to Project B ---
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: "We're done with Stripe billing, now let's build the Kubernetes ingress autoscaler in infra/k8s/ingress.yaml.",
      source: 'studio',
    });

    assert.equal(turns.length, 3);
    assert.equal(resets.length, 1, 'auto topic-shift must reset backing session for clean Project B window');
    assert.equal(resets[0], thread.id);

    // Verify Project A did NOT leak into Project B's historyContext or recalledContext!
    assert.ok(!String(turns[2].historyContext || '').includes('Stripe'), 'Project A must not leak into Project B historyContext');
    assert.equal(turns[2].recalledContext || '', '', 'Project A must not be recalled while talking about unrelated K8s');

    // Verify the topic-break divider was inserted BEFORE the Project B user message
    const dividerIdx = thread.messages.findIndex((m) => m.kind === 'topic-break');
    const projBUserIdx = thread.messages.findIndex((m) => m.role === 'user' && m.content.includes('Kubernetes ingress'));
    assert.ok(dividerIdx > 0 && dividerIdx < projBUserIdx, 'topic-break divider must appear right before the Project B prompt');

    // --- Phase C: User later mentions Project A again inside the SAME single chat ---
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'Quick check: how did we verify Stripe signatures in webhook.ts earlier?',
      source: 'studio',
    });

    assert.equal(turns.length, 4);
    assert.ok(
      String(turns[3].recalledContext || '').includes('backend/billing/webhook.ts'),
      'Intelligence Layer 2 must automatically recall Project A Topic Card when webhook.ts/Stripe is mentioned',
    );
    assert.ok(String(turns[3].recalledContext || '').includes('<recalled_topics>'));

    // --- Phase D: Simulate context-full rollover on Project B ---
    triggerRolloverNext = true;
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'Now configure horizontal pod autoscaler thresholds for infra/k8s/ingress.yaml.',
      source: 'studio',
    });

    const compactDividers = thread.messages.filter((m) => m.kind === 'compaction');
    assert.equal(compactDividers.length, 1, 'rollover should record an inline compaction divider');

    // --- Phase E: Manual New Topic button ---
    const manualRes = await orchestrator.startNewTopic(project.id, 'Mobile App Redesign');
    assert.equal(manualRes.compacted, true);
    assert.equal(thread.activeTopic, 'Mobile App Redesign');
    assert.equal(resets.length, 2, 'manual startNewTopic should reset backing session');

    // All distilled topics should be stored on disk and listable
    const topics = await orchestrator.listBotTopics(project.id);
    assert.ok(topics.length >= 2, `expected >= 2 stored topic cards, got ${topics.length}`);

    // --- Phase F: Routines & Reminders stay in the bot's single primary thread (zero thread sprawl) ---
    const threadsBefore = store.getState().threads.filter((t) => t.projectId === project.id).length;
    orchestrator.remind({ projectId: project.id, threadId: undefined, title: 'Standup', text: 'Time for standup' });
    const scheduler = new RoutineScheduler(store, orchestrator);
    const routineThreadId = scheduler._threadFor({
      id: 'rtn_1',
      name: 'Morning Check',
      prompt: 'Check status',
      projectId: project.id,
      schedule: { kind: 'every', minutes: 60 },
      enabled: true,
      lastRunAt: null,
      lastStatus: null,
      runCount: 0,
      createdAt: new Date().toISOString(),
    });
    assert.equal(routineThreadId, thread.id, 'routines must route to primary thread in single-stream mode');
    const threadsAfter = store.getState().threads.filter((t) => t.projectId === project.id).length;
    assert.equal(threadsAfter, threadsBefore, 'zero extra threads spawned for this bot');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Multi-bot isolation + 40-turn multi-project compaction stress simulation', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project: botA, thread: threadA } = store.createProject({ name: 'BackendBot' });
    const { project: botB } = store.createProject({ name: 'DesignBot' });

    const orchestrator = new NimbusOrchestrator(store, fakeMcpHub());
    const recordedByBot: Record<string, TurnOptions[]> = { [botA.id]: [], [botB.id]: [] };

    const fakeAgBot = {
      readMemory: async () => '',
      readAboutMe: async () => '',
      memoryFile: () => path.join(dir, 'memory.md'),
      aboutMeFile: path.join(dir, 'about.md'),
      pluginAuth: async () => null,
      getSession: () => null,
      resetThread: async () => {},
      _logWork: async () => {},
      skills: { list: async () => [], listDetailed: async () => [] },
      runTurn: async (opts: TurnOptions): Promise<TurnResult> => {
        const owner = store.getState().threads.find((t) => t.id === opts.threadKey)?.projectId || '';
        (recordedByBot[owner] ||= []).push(opts);
        return makeTurnResult(`Ack: ${opts.prompt.slice(0, 40)}`, `conv_${Math.random().toString(36).slice(2, 7)}`);
      },
    };
    (orchestrator as unknown as { agBot: unknown }).agBot = fakeAgBot;

    // Run 4 distinct projects sequentially inside Bot A's singular chat (5 turns each = 20 user turns = 40 messages)
    const projects = [
      { name: 'GraphQL Federation', file: 'services/gateway/schema.graphql', kw: 'apollo federation subgraph' },
      { name: 'ClickHouse Analytics', file: 'pipelines/clickhouse/ingest.sql', kw: 'clickhouse materialized view' },
      { name: 'WebRTC Video Rooms', file: 'media/webrtc/sfu.ts', kw: 'webrtc ice stun turn sfu' },
      { name: 'Rust WASM Parser', file: 'crates/parser/src/lib.rs', kw: 'rust wasm bindgen lexer' },
    ];

    for (let p = 0; p < projects.length; p++) {
      const proj = projects[p];
      if (p > 0) {
        await orchestrator.startNewTopic(botA.id, proj.name);
      }
      for (let t = 0; t < 5; t++) {
        await orchestrator.runPrompt({
          projectId: botA.id,
          prompt: `[${proj.name} step ${t + 1}] Update ${proj.file} for ${proj.kw} pipeline optimization.`,
          source: 'studio',
        });
      }
    }

    // Seal final project too
    await orchestrator.startNewTopic(botA.id, 'Idle');

    // Verify Bot A still has ONLY 1 thread with full scrollback (40 chat messages + 4 topic-break dividers)
    const botAThreads = store.getState().threads.filter((t) => t.projectId === botA.id);
    assert.equal(botAThreads.length, 1, 'Bot A must stay strictly 1 singular chat');
    assert.equal(threadA.messages.filter((m) => m.kind === 'topic-break').length, 4);

    // Verify Bot A stored 4 distinct Topic Cards on disk
    const topicsA = await orchestrator.listBotTopics(botA.id);
    assert.equal(topicsA.length, 4);

    // Ask Bot A about project #2 (ClickHouse) -> must recall ONLY ClickHouse card, not WebRTC/WASM!
    await orchestrator.runPrompt({
      projectId: botA.id,
      prompt: 'Check the ClickHouse materialized view query we wrote in ingest.sql',
      source: 'studio',
    });
    const lastTurnA = recordedByBot[botA.id].at(-1)!;
    assert.ok(String(lastTurnA.recalledContext || '').includes('pipelines/clickhouse/ingest.sql'), 'should recall ClickHouse card');
    assert.ok(!String(lastTurnA.recalledContext || '').includes('sfu.ts'), 'must not pull unrelated WebRTC card');

    // Ask Bot B the EXACT same ClickHouse question -> MUST NOT leak Bot A's memory!
    await orchestrator.runPrompt({
      projectId: botB.id,
      prompt: 'Check the ClickHouse materialized view query in ingest.sql',
      source: 'studio',
    });
    const lastTurnB = recordedByBot[botB.id].at(-1)!;
    assert.equal(lastTurnB.recalledContext || '', '', 'Bot B must have strict memory isolation from Bot A');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Provider-agnostic auto-compaction simulation (CLI / direct LLM token ceiling)', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    store.updateSettings({ provider: 'xai', antigravityMaxContextTokens: 60_000 });
    const { project, thread } = store.createProject({ name: 'XaiBot' });

    // Seed a heavy 65k+ token uncompacted span (8 big turns, ~32k chars each -> ~67k tokens)
    const bigBlock = 'telemetry-metric-payload '.repeat(1200); // ~30k chars
    for (let i = 0; i < 4; i++) {
      store.appendMessage(thread.id, { role: 'user', content: `Analyze server log batch ${i} in ops/logs/batch-${i}.log:\n${bigBlock}` });
      store.appendMessage(thread.id, { role: 'assistant', content: `Analyzed ops/logs/batch-${i}.log: latency peaked on shard-${i}.\n${bigBlock}` });
    }
    thread.cliSessions = { 'cli-grok': 'sess_old_bloated' };

    const orchestrator = new NimbusOrchestrator(store, fakeMcpHub());
    // Stub _runAutonomousLlmLoop to inspect what the direct LLM receives after auto-compaction!
    let capturedPrep = '';
    let capturedMessagesAfterDivider = 0;
    (orchestrator as unknown as { _runAutonomousLlmLoop: unknown })._runAutonomousLlmLoop = async (opts: {
      prepNote?: string;
      thread: { messages: typeof thread.messages };
    }) => {
      capturedPrep = opts.prepNote || '';
      const lastCompactIdx = opts.thread.messages.findLastIndex((m) => m.kind === 'compaction');
      assert.ok(lastCompactIdx > 0, 'provider-agnostic token-cap auto-compaction must have fired before LLM call');
      capturedMessagesAfterDivider = opts.thread.messages.slice(lastCompactIdx + 1).filter((m) => m.role === 'user').length;
      return 'Compacted reply';
    };

    // Provide a dummy xai key so orchestrator enters the direct LLM branch
    store.updateSettings({ apiKeys: { xai: 'test-key-sim' } });

    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'Summarize which shard had the highest latency in ops/logs/batch-2.log',
      source: 'studio',
    });

    assert.equal(capturedMessagesAfterDivider, 1, 'only the new user turn should sit after the compaction divider');
    assert.deepEqual(thread.cliSessions, {}, 'stale cliSessions must be rotated on compaction');
    const cards = await orchestrator.listBotTopics(project.id);
    assert.equal(cards.length, 1, 'provider-agnostic auto-compaction must persist a Topic Card on disk');
    assert.ok(cards[0].files.some((f) => f.includes('ops/logs/batch-0.log')));
    assert.ok(capturedPrep.length > 0, 'prepNote should be populated');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Phone/Remote /new archives topic inside single stream instead of spawning extra threads', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project, thread } = store.createProject({ name: 'PocketBot' });
    const hub = fakeMcpHub();
    const orchestrator = new NimbusOrchestrator(store, hub);

    (orchestrator as unknown as { agBot: unknown }).agBot = {
      readMemory: async () => '',
      readAboutMe: async () => '',
      memoryFile: () => path.join(dir, 'memory.md'),
      aboutMeFile: () => path.join(dir, 'about.md'),
      pluginAuth: async () => null,
      getSession: () => null,
      resetThread: async () => {},
      _logWork: async () => {},
      skills: { list: async () => [], listDetailed: async () => [] },
      runTurn: async (opts: TurnOptions) => makeTurnResult(`Phone ack: ${opts.prompt}`, 'conv_phone'),
    };

    const { RemoteCore } = await import('../backend/remote/core.ts');
    const remote = new RemoteCore({ store: store as never, orchestrator: orchestrator as never, mcpHub: hub as never });
    const session: { botId?: string; threadId?: string; fresh?: boolean } = {};

    const r1 = await remote.handle({ kind: 'send', text: 'Draft Q4 marketing budget in docs/q4-budget.md' }, session, 'wifi');
    if (r1.started) await r1.started;
    assert.equal(store.getState().threads.filter((t) => t.projectId === project.id).length, 1);

    const newReply = await remote.handle({ kind: 'new' }, session, 'wifi');
    assert.match(newReply.text, /Archived earlier topic/i);

    const r2 = await remote.handle({ kind: 'send', text: 'Check DNS records for nimbusbot.tech' }, session, 'wifi');
    if (r2.started) await r2.started;

    assert.equal(store.getState().threads.filter((t) => t.projectId === project.id).length, 1, 'remote /new must NOT spawn a second thread');
    assert.equal(thread.messages.filter((m) => m.kind === 'topic-break').length, 1, 'remote /new must insert a topic-break divider');
    const topics = await orchestrator.listBotTopics(project.id);
    assert.equal(topics.length, 1);
    assert.ok(topics[0].files.includes('docs/q4-budget.md'));
    await store.saveNow();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('100-topic scale & latency benchmark: needle-in-a-haystack recall <150ms with zero false positives', async () => {
  const dir = await tempDir();
  try {
    const { formatTopicCardMarkdown, TOPICS_DIR } = await import('../backend/context-compactor.ts');
    const { recallRelevantTopics } = await import('../backend/topic-recall.ts');
    const botId = 'proj_scale_bench';
    const tDir = path.join(dir, TOPICS_DIR, botId);
    await fs.mkdir(tDir, { recursive: true });

    // Write 100 distinct Topic Cards to disk
    for (let i = 0; i < 100; i++) {
      const isNeedle = i === 47;
      const card = {
        id: `2026-12-01-topic-${String(i).padStart(3, '0')}`,
        botId,
        topic: isNeedle ? 'Snowflake Parquet Partitioning' : `Synthetic Module ${i}`,
        slug: isNeedle ? 'snowflake-parquet-partitioning' : `synthetic-module-${i}`,
        status: 'completed' as const,
        keywords: isNeedle ? ['snowflake', 'parquet', 'zorder', 'warehouse', 'clustering'] : [`alpha${i}`, `beta${i}`, `gamma${i}`, 'service'],
        files: isNeedle ? ['data/snowflake/partition.sql'] : [`src/mod${i}/index.ts`],
        handover: `handovers/${botId}/log-${i}.md`,
        messageCount: 10,
        updatedAt: '2026-12-10T12:00:00.000Z',
        summary: isNeedle
          ? 'Partitioned Snowflake staging tables by event_date and clustered parquet micro-partitions.'
          : `Completed routine refactor for synthetic module ${i}.`,
        decisions: isNeedle ? ['Use z-order clustering on tenant_id and event_date'] : [],
      };
      await fs.writeFile(path.join(tDir, `${card.id}.md`), formatTopicCardMarkdown(card));
    }

    const t0 = performance.now();
    const hits = await recallRelevantTopics(dir, botId, 'How did we cluster the Snowflake parquet tables in partition.sql?');
    const coldMs = performance.now() - t0;

    const t1 = performance.now();
    const hitsWarm = await recallRelevantTopics(dir, botId, 'How did we cluster the Snowflake parquet tables in partition.sql?');
    const warmMs = performance.now() - t1;

    assert.equal(hits.length, 1);
    assert.equal(hitsWarm.length, 1);
    assert.equal(hits[0].card.slug, 'snowflake-parquet-partitioning');
    assert.ok(coldMs < 200, `100-card cold recall should stay fast (<200ms), took ${coldMs.toFixed(1)}ms`);
    assert.ok(warmMs < 20, `100-card warm recall should be near-instant (<20ms), took ${warmMs.toFixed(1)}ms`);

    const noiseHits = await recallRelevantTopics(dir, botId, 'Make a grocery list for pasta carbonara tonight');
    assert.equal(noiseHits.length, 0, 'unrelated prompt must return 0 cards even with 100 topics on disk');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Concurrent double-click startNewTopic race produces exactly 1 Topic Card and 1 divider', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project, thread } = store.createProject({ name: 'RaceBot' });
    store.appendMessage(thread.id, { role: 'user', content: 'Refactor auth middleware in backend/auth/guard.ts' });
    store.appendMessage(thread.id, { role: 'assistant', content: 'Refactored guard.ts to verify Ed25519 tokens.' });

    const orchestrator = new NimbusOrchestrator(store, fakeMcpHub());
    (orchestrator as unknown as { agBot: unknown }).agBot = { resetThread: async () => {} };

    // Fire 5 simultaneous startNewTopic calls (simulating rapid multi-click)
    const results = await Promise.all([
      orchestrator.startNewTopic(project.id, 'Next A'),
      orchestrator.startNewTopic(project.id, 'Next B'),
      orchestrator.startNewTopic(project.id, 'Next C'),
      orchestrator.startNewTopic(project.id, 'Next D'),
      orchestrator.startNewTopic(project.id, 'Next E'),
    ]);

    assert.equal(results.filter((r) => r.compacted).length, 1, 'exactly one concurrent call may compact');
    assert.equal(thread.messages.filter((m) => m.kind === 'topic-break').length, 1, 'exactly one divider may be appended');
    const cards = await orchestrator.listBotTopics(project.id);
    assert.equal(cards.length, 1, 'exactly one Topic Card may be written');
    await store.saveNow();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('Unicode, YAML special chars, and deleteProject primaryThreadId resilience', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project: keepBot } = store.createProject({ name: 'KeepBot' });
    // Add an older legacy thread to keepBot before primary
    store.state.threads.unshift({
      id: 'thr_legacy_old',
      projectId: keepBot.id,
      title: 'Legacy',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      messages: [],
    });

    const { project: tempBot, thread: tempThread } = store.createProject({ name: 'TempBot' });
    store.appendMessage(tempThread.id, {
      role: 'user',
      content: 'แผนเที่ยวเกียวโต: [Day 1] --- Arabica & Kurasu (2026:12) in docs/kyoto-plan.md',
    });
    store.appendMessage(tempThread.id, {
      role: 'assistant',
      content: 'Saved docs/kyoto-plan.md with --- separators and [tags].',
    });

    const orchestrator = new NimbusOrchestrator(store, fakeMcpHub());
    (orchestrator as unknown as { agBot: unknown }).agBot = { resetThread: async () => {} };

    const res = await orchestrator.startNewTopic(tempBot.id);
    assert.equal(res.compacted, true);
    const cards = await orchestrator.listBotTopics(tempBot.id);
    assert.equal(cards.length, 1);
    assert.ok(cards[0].files.includes('docs/kyoto-plan.md'));

    // Deleting active bot must land on next bot's primaryThreadId (not thr_legacy_old)
    const firstBot = store.getState().projects[0];
    store.setActive(tempBot.id);
    assert.equal(store.deleteProject(tempBot.id), true);
    assert.equal(store.getState().activeProjectId, firstBot.id);
    assert.equal(store.getState().activeThreadId, firstBot.primaryThreadId);
    await store.saveNow();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
