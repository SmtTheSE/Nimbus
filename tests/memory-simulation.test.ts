import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NimbusStore } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import {
  buildMemoryContext,
  buildMemoryContextUpdate,
  ESSENTIAL_MEMORY_BUDGET_BYTES,
  essentialMemoryBytes,
  MemoryBank,
} from '../backend/memory-bank.ts';
import { extractFactsDeterministic } from '../backend/memory-reviewer.ts';
import type { TurnOptions, TurnResult } from '../backend/antigravity-bot/bot.ts';
import type { McpHub } from '../backend/mcp-hub.ts';

async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-memsim-'));
}

function fakeMcpHub(): McpHub {
  return Object.assign(new EventEmitter(), {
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
    tokens: { input: 400, output: 100, cacheRead: 0 },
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

test('End-to-end OpenBot memory lifecycle in Nimbus: passive learning -> delta cache warmth -> searchable recall -> contradiction update', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project } = store.createProject({ name: 'Atlas', description: 'Single-stream partner' });
    const orchestrator = new NimbusOrchestrator(store, fakeMcpHub());

    const turns: TurnOptions[] = [];
    const memoryEvents: unknown[] = [];
    orchestrator.on('orchestrator:event', (ev: { type: string }) => {
      if (ev.type === 'memory_updated') memoryEvents.push(ev);
    });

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
      runTurn: async (opts: TurnOptions): Promise<TurnResult> => {
        turns.push(opts);
        return makeTurnResult(`Handled: ${opts.prompt.slice(0, 50)}`);
      },
    };

    // Add 1 manual userControlled memory that background review must NEVER overwrite
    const manual = await orchestrator.addBotMemory(project.id, 'Never push directly to main branch.');
    assert.equal(manual.userControlled, true);

    // Phase 1: Passive user messages WITHOUT saying "remember"
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'I prefer concise bullet points without emojis. My timezone is Bangkok ICT.',
      source: 'studio',
    });
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'Our backend database uses Postgres 16 for order storage.',
      source: 'studio',
    });

    // Turn 1 got initial <saved_memories> (manual entry); Turn 2 had unchanged memories -> 0 delta bytes!
    assert.ok(String(turns[0].recalledContext || '').includes('<saved_memories>'));
    assert.ok(!String(turns[1].recalledContext || '').includes('<saved_memories>'), 'unchanged turns must emit 0 memory bytes (cache warm)');

    // Phase 2: Auto topic-shift to Kyoto -> triggers pre-reset memory review on Project A!
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: "We're done with backend setup, now let's plan a 3-day Kyoto coffee trip.",
      source: 'studio',
    });

    // Verify passive facts were auto-learned and split properly between essential & searchable!
    const { entries, selection } = await orchestrator.listBotMemories(project.id);
    assert.ok(entries.some((e) => e.inclusion === 'essential' && e.text.includes('Bangkok ICT')));
    assert.ok(entries.some((e) => e.inclusion === 'essential' && e.text.includes('concise bullet')));
    assert.ok(entries.some((e) => e.inclusion === 'searchable' && e.text.includes('Postgres 16')));
    assert.ok(selection.usedBytes <= ESSENTIAL_MEMORY_BUDGET_BYTES);
    assert.ok(memoryEvents.length >= 1, 'should emit live memory_updated event');

    // Fresh Kyoto backing session must receive <saved_memories> with essential prefs, NOT Postgres 16!
    const kyotoCtx = String(turns[2].recalledContext || '');
    assert.ok(kyotoCtx.includes('<saved_memories>'), 'fresh rotated session must receive full essential block');
    assert.ok(kyotoCtx.includes('Bangkok ICT'), 'essential preference must carry into new topic');
    assert.ok(!kyotoCtx.includes('Postgres 16'), 'searchable database fact must cost 0 tokens during unrelated Kyoto chat');

    // Phase 3: Mention Postgres later -> BM25 recalls searchable memory on demand!
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'Quick question on our Postgres database indexing strategy.',
      source: 'studio',
    });
    const pgRecallCtx = String(turns[3].recalledContext || '');
    assert.ok(pgRecallCtx.includes('<recalled_memories>'), 'searchable Postgres fact must be recalled on demand');
    assert.ok(pgRecallCtx.includes('Postgres 16'));

    // Phase 4: Contradiction — switch Postgres -> SQLite, then click New topic -> updates old fact!
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'We switched from Postgres to SQLite for local builds.',
      source: 'studio',
    });
    await orchestrator.startNewTopic(project.id, 'Next Project');

    const afterSwitch = (await orchestrator.listBotMemories(project.id)).entries;
    assert.ok(afterSwitch.some((e) => e.text.includes('SQLite')), 'new SQLite fact should be stored');
    assert.ok(!afterSwitch.some((e) => e.text.includes('Postgres 16')), 'stale Postgres 16 fact must be updated, not left contradicting');
    assert.ok(afterSwitch.some((e) => e.id === manual.id), 'manual userControlled memory must stay intact');

    await store.saveNow();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('Quantitative benchmarks: budget cap, delta cache savings, 200-entry BM25 latency/precision, and passive review speed', async () => {
  const dir = await tempDir();
  try {
    const bank = new MemoryBank(dir, { limit: 250 });
    const botId = 'proj_benchmark';

    // Benchmark 1: Essential 8 KB hard budget vs raw flat dump (50 entries ~22 KB raw)
    let rawBytes = 0;
    for (let batch = 0; batch < 5; batch++) {
      const snap = await bank.reviewSnapshot(botId);
      const ops = Array.from({ length: 10 }, (_, j) => {
        const idx = batch * 10 + j;
        const text = `Decision #${idx}: service-alpha-${idx} uses structured telemetry pipeline with retention window ${idx + 7} days. ${'detail '.repeat(45)}`;
        rawBytes += Buffer.byteLength(text, 'utf8');
        return { type: 'add' as const, text, inclusion: 'essential' as const };
      });
      await bank.applyReviewOperations(botId, snap, ops, `b_${batch}`);
    }
    const sel = await bank.selectionState(botId);
    assert.ok(sel.usedBytes <= ESSENTIAL_MEMORY_BUDGET_BYTES, 'essential budget cap must hold');
    const promptSavingsPct = Number((((rawBytes - sel.usedBytes) / rawBytes) * 100).toFixed(1));

    // Benchmark 2: Delta context bytes across 20 unchanged turns
    const entries = await bank.list(botId);
    const ctx = buildMemoryContext(entries, bank.limit);
    const turn1Bytes = Buffer.byteLength(buildMemoryContextUpdate(null, ctx) || '', 'utf8');
    let followUpBytes = 0;
    for (let t = 0; t < 19; t++) {
      const delta = buildMemoryContextUpdate(ctx, ctx);
      followUpBytes += delta ? Buffer.byteLength(delta, 'utf8') : 0;
    }
    assert.equal(followUpBytes, 0, '19 unchanged follow-up turns must add exactly 0 memory bytes');
    const deltaSavingsPct = Number((((turn1Bytes * 19 - followUpBytes) / (turn1Bytes * 19)) * 100).toFixed(1));

    // Benchmark 3: 200-entry searchable bank BM25 latency, top-1 accuracy (10/10 needles), 0% false positives
    const benchBot = 'proj_bm25_200';
    const needles = [
      { kw: 'ArgoCD canary EKS', text: 'Deployment: Kubernetes cluster runs ArgoCD canary rollouts on EKS eu-west-1.' },
      { kw: 'Snowflake parquet zorder', text: 'Analytics: Snowflake staging tables use parquet z-order clustering on tenant_id.' },
      { kw: 'Stripe HMAC webhook', text: 'Billing: Stripe webhook endpoint verifies raw buffer HMAC-SHA256 signatures.' },
      { kw: 'ClickHouse materialized', text: 'Telemetry: ClickHouse materialized views aggregate event streams every 5 minutes.' },
      { kw: 'WebRTC TURN coturn', text: 'Video: WebRTC calls route through self-hosted coturn TURN relay on port 3478.' },
      { kw: 'Playwright visual regression', text: 'QA: Playwright runs nightly visual regression diffs against staging snapshots.' },
      { kw: 'Cloudflare Workers D1', text: 'Edge: Auth API runs on Cloudflare Workers backed by regional D1 replicas.' },
      { kw: 'Rust WASM lexer', text: 'Compiler: Parser compiles Rust lexer to WASM using wasm-bindgen.' },
      { kw: 'Redis ZSET sliding', text: 'Rate limit: API gateway enforces Redis ZSET sliding-window quotas per tenant.' },
      { kw: 'APNs p8 Keychain', text: 'Mobile: iOS push notifications authenticate with APNs p8 token stored in Keychain.' },
    ];
    for (let i = 0; i < 200; i += 20) {
      const snap = await bank.reviewSnapshot(benchBot);
      const ops = Array.from({ length: 20 }, (_, k) => {
        const idx = i + k;
        const needle = idx < 10 ? needles[idx] : null;
        return {
          type: 'add' as const,
          text: needle ? needle.text : `Synthetic background fact #${idx}: legacy subsystem module_${idx} archived in vault_${idx}.`,
          inclusion: 'searchable' as const,
        };
      });
      await bank.applyReviewOperations(benchBot, snap, ops, `bm_${i}`);
    }

    let top1Hits = 0;
    const tSearchStart = performance.now();
    for (const n of needles) {
      const hits = await bank.search(benchBot, `How does our ${n.kw} setup work?`, { searchableOnly: true, limit: 3 });
      if (hits[0]?.entry.text === n.text) top1Hits += 1;
    }
    const avgSearchMs = Number(((performance.now() - tSearchStart) / needles.length).toFixed(2));
    assert.equal(top1Hits, 10, `expected 10/10 top-1 needle hits, got ${top1Hits}`);

    const unrelatedQueries = [
      'Recommend a pasta carbonara recipe',
      'What is the weather in Reykjavik',
      'Write a haiku about autumn rain',
      'Best hiking trails near Yosemite',
      'How to tune an acoustic guitar',
    ];
    let falsePositives = 0;
    for (const q of unrelatedQueries) {
      const hits = await bank.search(benchBot, q, { searchableOnly: true, limit: 3 });
      if (hits.length > 0) falsePositives += 1;
    }
    assert.equal(falsePositives, 0, 'unrelated queries must produce 0 false-positive recalls');

    // Benchmark 4: Deterministic passive extraction speed across 40 messages
    const fortyMsgs = Array.from({ length: 40 }, (_, i) => ({
      id: `bm_msg_${i}`,
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content:
        i === 4
          ? 'I prefer short TypeScript examples. Our frontend runs on Vite and React 19.'
          : i === 22
            ? 'We switched from Jest to Node native test runner for speed.'
            : `Regular discussion turn #${i} checking file output and verifying tests.`,
      createdAt: '2026-12-16T06:00:00Z',
      orchestration: null,
    }));
    const tRevStart = performance.now();
    const extracted = extractFactsDeterministic(fortyMsgs, []);
    const reviewMs = Number((performance.now() - tRevStart).toFixed(2));
    assert.ok(extracted.length >= 2);

    console.log(
      `[MEMORY BENCHMARKS] essential=${sel.usedBytes}/${ESSENTIAL_MEMORY_BUDGET_BYTES}B (saved ${promptSavingsPct}% vs ${rawBytes}B raw) | delta_cache_savings=${deltaSavingsPct}% (0B on unchanged turns) | bm25_200_avg=${avgSearchMs}ms top1=${top1Hits}/10 fp=${falsePositives}/${unrelatedQueries.length} | review_40msgs=${reviewMs}ms`,
    );

    assert.ok(essentialMemoryBytes(ctx.entries) <= ESSENTIAL_MEMORY_BUDGET_BYTES);
    await bank.flush();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('OpenBot 2-strike compaction circuit breaker prevents infinite auto-compaction loops and resets on manual trigger', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project, thread } = store.createProject({ name: 'BreakerBot' });
    store.appendMessage(thread.id, { role: 'user', content: 'Long task message 1 for compaction breaker test.' });
    store.appendMessage(thread.id, { role: 'assistant', content: 'Long task reply 1.' });

    const orchestrator = new NimbusOrchestrator(store, fakeMcpHub());
    (orchestrator as unknown as { agBot: unknown }).agBot = { resetThread: async () => {} };

    // Simulate a broken appendSystemDivider throwing twice -> trips 2-strike breaker
    const origAppend = store.appendSystemDivider.bind(store);
    let attempts = 0;
    store.appendSystemDivider = () => {
      attempts += 1;
      throw new Error('simulated disk error');
    };

    await assert.rejects(() => orchestrator.compactThread(thread.id, 'context-full'));
    await assert.rejects(() => orchestrator.compactThread(thread.id, 'context-full'));
    assert.equal(attempts, 2);

    // 3rd automatic context-full trigger MUST short-circuit cleanly without throwing or retrying!
    const blocked = await orchestrator.compactThread(thread.id, 'context-full');
    assert.equal(blocked.compacted, false);
    assert.equal(attempts, 2, 'circuit breaker must block 3rd consecutive auto-compaction');

    // Restore store and verify manual compact clears the breaker and succeeds!
    store.appendSystemDivider = origAppend;
    const recovered = await orchestrator.compactThread(thread.id, 'manual');
    assert.equal(recovered.compacted, true);
    await store.saveNow();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('UX fixes: compound "and" splitting, manual deduplication, and instant live per-turn memory updates', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project } = store.createProject({ name: 'Atlas' });
    const orchestrator = new NimbusOrchestrator(store, fakeMcpHub());

    const liveUpdates: Array<{ changes: Array<{ action: string; text: string }> }> = [];
    orchestrator.on('orchestrator:event', (ev: { type: string; changes?: Array<{ action: string; text: string }> }) => {
      if (ev.type === 'memory_updated' && ev.changes) liveUpdates.push({ changes: ev.changes });
    });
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
      runTurn: async (opts: TurnOptions): Promise<TurnResult> => makeTurnResult(`OK: ${opts.prompt.slice(0, 30)}`),
    };

    const waitFor = async (cond: () => boolean, timeoutMs = 2000) => {
      const deadline = Date.now() + timeoutMs;
      while (!cond() && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 15));
      }
    };

    // 1. Compound sentence splits into 2 atomic entries LIVE without clicking Review chat or New topic!
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'My timezone is Bangkok ICT and our backend database uses Postgres 16.',
      source: 'studio',
    });
    await waitFor(() => liveUpdates.length >= 1);

    const after1 = (await orchestrator.listBotMemories(project.id)).entries;
    assert.equal(after1.length, 2, 'compound sentence must split into 2 atomic facts');
    assert.ok(after1.some((e) => e.inclusion === 'essential' && e.text.includes('Bangkok ICT') && !e.text.includes('Postgres')));
    assert.ok(after1.some((e) => e.inclusion === 'searchable' && e.text.includes('Postgres 16') && !e.text.includes('Bangkok')));
    assert.ok(liveUpdates.length >= 1, 'live per-turn update must emit memory_updated immediately');

    // 2. Switch Postgres -> SQLite LIVE: updates ONLY the database fact, leaving Bangkok ICT untouched!
    const updatesBefore2 = liveUpdates.length;
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'We switched from Postgres to SQLite for local builds.',
      source: 'studio',
    });
    await waitFor(() => liveUpdates.length > updatesBefore2);

    const after2 = (await orchestrator.listBotMemories(project.id)).entries;
    assert.equal(after2.length, 2);
    assert.ok(after2.some((e) => e.text.includes('Bangkok ICT')), 'Bangkok ICT essential fact must remain intact');
    assert.ok(after2.some((e) => e.text.includes('SQLite')), 'Postgres fact must update live to SQLite');
    assert.ok(!after2.some((e) => e.text.includes('Postgres 16')));

    // 3. Near-duplicate against Manual entry is skipped (no duplicate Manual + Auto pair)
    await orchestrator.addBotMemory(project.id, 'My favorite editor is Neovim');
    await orchestrator.runPrompt({
      projectId: project.id,
      prompt: 'I prefer my favorite editor Neovim.',
      source: 'studio',
    });
    await new Promise((r) => setTimeout(r, 60));
    const neovimEntries = (await orchestrator.listBotMemories(project.id)).entries.filter((e) =>
      e.text.toLowerCase().includes('neovim'),
    );
    assert.equal(neovimEntries.length, 1, 'must not create a duplicate Auto entry alongside an existing Manual entry');

    await store.saveNow();
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
