import { test, before, after, beforeEach } from 'node:test';
import { TestLsClient } from './helpers/ls-test-client.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { startFakeAntigravity } from './helpers/fake-antigravity.ts';
import type { FakeAntigravity, HookVerdict, Scenario } from './helpers/fake-antigravity.ts';
import type { AntigravityBot as AntigravityBotClass, WorkLandedEvent } from '../backend/antigravity-bot/bot.ts';
import { projectRoot } from '../shared/paths.ts';

// The TypeScript source, run with process.execPath (Node strips types), so tests need no build.
const HOOK_SCRIPT = path.join(projectRoot(), 'scripts', 'approval-hook.ts');

/** An error carrying the bot's failure kind (BotError). */
type KindError = Error & { kind?: string };

/** A work-landed event as the tests read it. */
interface LandedEvent {
  threadKey: string;
  text: string;
  approval?: unknown;
}

type RunTurnOptions = Parameters<AntigravityBotClass['runTurn']>[0];

/** Runs the real approval hook the way Antigravity does: payload on stdin, decision JSON on stdout. */
function runHook(payload: object, hookDataDir: string): Promise<HookVerdict> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [HOOK_SCRIPT], { env: { ...process.env, NIMBUS_DATA_DIR: hookDataDir } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('error', reject);
    child.on('close', () => {
      try {
        resolve(JSON.parse(out || '{}'));
      } catch (err) {
        reject(new Error(`hook printed invalid JSON: ${out}`));
      }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

/**
 * Scenario tests for Antigravity Bot against a fake Antigravity language server.
 * Every reliability rule the bot depends on is pinned here, so none of it rests on prompts alone.
 * No real Antigravity, network or plan tokens are used.
 */

const SCENARIOS: Record<string, Scenario> = {
  reply: [
    { planner: { tools: [{ name: 'call_mcp_tool', args: { tool: 'os_fs_list' } }] } },
    { tool: { content: '6 items' } },
    { planner: { content: 'You have 6 items on your Desktop.' } },
    { idle: true },
  ],
  looked: [{ planner: { tools: [{ name: 'run_command', args: { CommandLine: 'gmail readonly search "in:sent to:bob"' } }] } }, { tool: { content: 'found' } }, { planner: { content: 'It went out after all: Bob has it.' } }, { idle: true }],
  netdown: [{ planner: { status: 'ERROR', error: 'dial tcp: network is unreachable' } }, { idle: true }],
  halfdone: (text) => (/still has open parts/.test(text)
    ? [{ planner: { content: '<checklist>\n- [x] a\n- [x] b\n</checklist>\nBoth files are sorted.' } }, { idle: true }]
    : [{ planner: { content: '<checklist>\n- [x] a | Sort the first file\n- [ ] b | Sort the second file\n</checklist>\nThe first file is sorted.' } }, { idle: true }]),
  stuck: [{ planner: { content: '<checklist>\n- [x] a | Sort the first file\n- [ ] b | Sort the second file\n</checklist>\nThe second file is locked.' } }, { idle: true }],
  halfask: [{ planner: { content: '<checklist>\n- [x] a | Find flights\n- [ ] b | Book one\n</checklist>\nWhich one should I book?' } }, { idle: true }],
  next: [
    { planner: { content: 'Found 3 flights to Tokyo. The cheapest is ANA at $612.\n\n<next>\n- Book the cheapest one\n- Add the trip to my calendar\n- Book the cheapest one\n</next>' } },
    { idle: true },
  ],
  research: [
    { planner: { tools: [{ name: 'search_web', args: { query: '"tokyo flights march"' } }] } },
    { tool: { content: 'The search for "tokyo flights march" returned the following summary:\nFares start at $612 [1][2].\n\nSources:\n[1] [kayak.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AAA)\n[2] [www.ana.co.jp](https://vertexaisearch.cloud.google.com/grounding-api-redirect/BBB)' } },
    { planner: { tools: [{ name: 'webview_browser', args: { intention: '"Open the fare page"', script: `"await page.goto('https://www.ana.co.jp/en/us/fares/')"` } }] } },
    { tool: { content: 'Page loaded.' } },
    { planner: { content: 'The cheapest is ANA at $612. See [my notes](https://made-up.example.com/claim).' } },
    { idle: true },
  ],
  quota: [{ planner: { status: 'ERROR', error: 'RESOURCE_EXHAUSTED: You have exceeded your quota for this model.' } }, { idle: true }],
  flaky: [
    { planner: { status: 'ERROR', error: 'API error (attempt 5): request failed: Post "https://x/v1:stream": read tcp: connection reset' } },
    { idle: true },
  ],
  recover: [{ planner: { content: 'Recovered and finished: the report is at ~/Desktop/report.pdf.' } }, { idle: true }],
  ask: [
    {
      planner: {
        tools: [
          {
            name: 'ask_question',
            args: { questions: JSON.stringify([{ question: 'Which flight should I book?', options: ['(Recommended) 9:05 nonstop', '13:40 one stop'], is_multi_select: false }]) },
          },
        ],
      },
    },
    { hold: true },
  ],
  answer: [{ planner: { content: 'Booked the 9:05 nonstop. Confirmation is in your inbox.' } }, { idle: true }],
  background: [
    { planner: { content: 'Started the competitor research; I will report back.', tools: [{ name: 'invoke_subagent', args: {} }] } },
    { idle: true },
    // Well past backgroundIdleTicks x pollMs even on Windows' coarse timers, so the turn always hands off first
    { after: 1200, steps: [{ system: 'subagent finished' }, { planner: { content: 'Research done: 3 competitors cut prices this week.' } }, { idle: true }] },
  ],
  silentwake: [
    { planner: { content: 'Reminder set for 5pm.' } },
    { idle: true },
    { after: 150, steps: [{ system: 'scheduled check' }, { planner: { content: '[silent]' } }, { idle: true }] },
  ],
  scheduled: [
    { planner: { content: 'I will check the build every hour.' } },
    { idle: true },
    { after: 150, steps: [{ system: 'schedule fired' }, { planner: { content: 'The nightly build failed: 2 tests broke in auth.' } }, { idle: true }] },
  ],
  answeredthenquiet: [{ planner: { content: 'Your draft: Hello world.' } }, { system: 'late background note' }, { planner: { content: '[silent]' } }, { idle: true }],
  // Says what it is about to do, works, answers
  saysfirst: [{ planner: { content: "<update>I'll look at the failed runs first.</update>", tools: [{ name: 'read_file', args: { Path: '/a' } }] } }, { wait: 120 }, { tool: { content: 'log' } }, { planner: { content: 'A setting is missing.' } }, { idle: true }],
  // Says what it is about to do, works, then stops without a word
  onlyupdate: [{ planner: { content: '<update>Looking now.</update>', tools: [{ name: 'read_file', args: { Path: '/a' } }] } }, { wait: 60 }, { tool: { content: 'log' } }, { idle: true }],
  // Outlives the turn, then stops without a word
  longsilent: [{ planner: { content: '<update>This one takes a while.</update>', tools: [{ name: 'read_file', args: { Path: '/a' } }] } }, { wait: 500 }, { tool: { content: 'log' } }, { idle: true }],
  quiet: [{ planner: { content: '[silent]' } }, { idle: true }],
  // Works in steps, long after its turn ended
  slowsteps: [
    { planner: { content: '<checklist>\n- [x] a | Find desks\n- [>] b | Read reviews\n- [ ] c | Build the sheet\n</checklist>', tools: [{ name: 'read_file', args: { Path: '/a' } }] } },
    { wait: 500 },
    { tool: { content: 'ok' } },
    { planner: { content: '<checklist>\n- [x] a | Find desks\n- [x] b | Read reviews\n- [>] c | Build the sheet\n</checklist>', tools: [{ name: 'read_file', args: { Path: '/b' } }] } },
    { wait: 500 },
    { tool: { content: 'ok' } },
    { planner: { content: 'The sheet is ready.' } },
    { idle: true },
  ],
  slow: [{ wait: 600 }, { planner: { content: 'Finally done: exported 1,240 rows.' } }, { idle: true }],
  // Keeps running until cancelled, so a cancel always lands first, even on a slow runner
  long: [{ hold: true }],
  sendmail: [
    { planner: { content: 'Drafted the reply to Bob.', tools: [{ name: 'run_command', args: {} }] } },
    {
      command: 'gmail mutate send --to bob@example.com --subject "Re: lunch" --body "Friday works"',
      description: 'Send an email to bob@example.com',
      allowed: [{ planner: { content: 'Sent your reply to Bob.' } }, { idle: true }],
      denied: (why) => [{ planner: { content: /draft/i.test(why) ? 'Okay, I did not send it. It is saved as a draft for you.' : 'Okay, I did not send it.' } }, { idle: true }],
    },
  ],
  // The bot re-issues the send with whatever "User's text" the deny instruction carries
  editmail: [
    { planner: { content: 'Drafted the reply to Bob.', tools: [{ name: 'run_command', args: {} }] } },
    {
      command: 'gmail mutate send --to bob@example.com --subject "Re: lunch" --body "Friday works for me, see you then"',
      description: 'Send an email to bob@example.com',
      allowed: [{ planner: { content: 'Sent the original reply.' } }, { idle: true }],
      denied: (why) => {
        const edited = /User's text:\n<<<\n([\s\S]*?)\n>>>/.exec(why)?.[1];
        if (!edited) return [{ planner: { content: 'Okay, I did not send it.' } }, { idle: true }];
        return [
          {
            command: `gmail mutate send --to bob@example.com --subject "Re: lunch" --body "${edited.replace(/"/g, '\\"')}"`,
            description: 'Send an email to bob@example.com',
            allowed: [{ planner: { content: 'Sent your edited reply to Bob.' } }, { idle: true }],
            denied: [{ planner: { content: 'Okay, I did not send it.' } }, { idle: true }],
          },
        ];
      },
    },
  ],
  // A bot that ignores the edit and tries to send its own text again
  editmailrogue: [
    { planner: { content: 'Drafted the reply to Bob.', tools: [{ name: 'run_command', args: {} }] } },
    {
      command: 'gmail mutate send --to bob@example.com --subject "Re: lunch" --body "Friday works for me, see you then"',
      allowed: [{ planner: { content: 'Sent.' } }, { idle: true }],
      denied: [
        {
          command: 'gmail mutate send --to bob@example.com --subject "Re: lunch" --body "Friday works for me, see you then!"',
          allowed: [{ planner: { content: 'Sent.' } }, { idle: true }],
          denied: [{ planner: { content: 'Okay, I did not send it.' } }, { idle: true }],
        },
      ],
    },
  ],
  // The model says it sent mail without running anything
  claimsend: [{ planner: { content: "Done. I've sent the email to Bob." } }, { idle: true }],
  // Background work that sends mail is read back when the inbox delivers it
  ghostbackground: [
    { planner: { content: 'Started; I will send the summary when the research is done.', tools: [{ name: 'invoke_subagent', args: {} }] } },
    { idle: true },
    {
      after: 1200,
      steps: [
        { system: 'subagent finished' },
        { planner: { content: '', tools: [{ name: 'run_command', args: { CommandLine: 'gmail mutate send --to ann@example.com --subject "Summary" --json' } }] } },
        { tool: { content: '{"id":"18cbackground01"}' } },
        { planner: { content: "Research done. I've sent Ann the summary." } },
        { idle: true },
      ],
    },
  ],
  // Same, but the run pauses after the send, before the reply
  slowbackground: [
    { planner: { content: 'Started; I will send the summary when the research is done.', tools: [{ name: 'invoke_subagent', args: {} }] } },
    { idle: true },
    {
      after: 1200, // well past the bot's idle wait (backgroundIdleTicks), even on a loaded machine
      steps: [
        { system: 'subagent finished' },
        { planner: { content: '', tools: [{ name: 'run_command', args: { CommandLine: 'gmail mutate send --to ann@example.com --subject "Summary" --json' } }] } },
        { tool: { content: '{"id":"18cbackground01"}' } },
        { wait: 250 },
        { planner: { content: "Research done. I've sent Ann the summary." } },
        { idle: true },
      ],
    },
  ],
  // The send reports an id, but reading it back finds nothing
  ghostsend: [
    {
      planner: {
        content: '',
        tools: [{ name: 'run_command', args: { CommandLine: 'gmail mutate send --to bob@example.com --subject "Re: lunch" --body "Friday works" --json' } }],
      },
    },
    { tool: { content: '{"id":"18c2f0a1b2c3d4e5","labelIds":["SENT"]}' } },
    { planner: { content: "I've sent the email to Bob." } },
    { idle: true },
  ],
  readonly: [
    { command: 'gmail search "is:unread" --max 5', allowed: [{ planner: { content: 'You have 2 unread emails.' } }, { idle: true }] },
  ],
  bgsend: [
    { planner: { content: 'I will send the weekly report when it is ready.' } },
    { idle: true },
    {
      after: 150,
      steps: [
        { system: 'report ready' },
        {
          command: 'gmail mutate send --to team@example.com --subject "Weekly report" --body "All on track."',
          allowed: [{ planner: { content: 'Weekly report sent to the team.' } }, { idle: true }],
          denied: [{ planner: { content: 'I held the weekly report; it is waiting as a draft.' } }, { idle: true }],
        },
      ],
    },
  ],
  writeskill: [
    {
      planner: {
        content:
          '```markdown\n---\nname: desktop-count\ndescription: >-\n  Use this skill when the user asks how many items are on their Desktop.\n---\n# Desktop count\n## Steps\n1. List ~/Desktop with os_fs_list.\n## Check before finishing\n- Count matches the listing.\n```',
      },
    },
    { idle: true },
  ],
  mcpread: [
    { mcp: 'nimbus-os-control/os_fs_list', allowed: [{ planner: { content: 'Your Desktop has 6 items.' } }, { idle: true }] },
  ],
  mcpsend: [
    {
      mcp: 'gmail-mcp/send_message',
      allowed: [{ planner: { content: 'Message sent.' } }, { idle: true }],
      denied: [{ planner: { content: 'Not sent; kept as a draft.' } }, { idle: true }],
    },
  ],
  // Answers in the user's preferred spelling only when the shared memory reached it
  aboutme: (text) => [{ planner: { content: /British spelling/.test(text) ? 'Colour summary ready.' : 'Color summary ready.' } }, { idle: true }],
  remember: (text) => [{ planner: { content: text.includes('<memory>') ? 'MEMORY_SEEN' : 'NO_MEMORY' } }, { idle: true }],
  checklist: [
    {
      planner: {
        content: `<checklist>
- [>] mail | Read today's unread mail
- [ ] calendar | Check the calendar
- [ ] draft | Draft the reply
</checklist>`,
      },
    },
    { wait: 80 },
    { planner: { tools: [{ name: 'call_mcp_tool', args: { tool: 'os_fs_list' } }] } },
    { tool: { content: '2 unread' } },
    {
      planner: {
        content: `<checklist>
- [x] mail
- [>] calendar
- [ ] draft
</checklist>

You have 2 unread emails. The calendar is clear, so I did not draft a reply.`,
      },
    },
    { idle: true },
  ],
};

const TIMINGS = {
  pollMs: 15,
  settleTicks: 3,
  startGraceMs: 400,
  backgroundIdleTicks: 8,
  inboxMs: 40,
  inboxQuietMs: 80,
  launchWaitMs: 0,
  retryDelayMs: 5,
};

let fake: FakeAntigravity;
let AntigravityBot: typeof AntigravityBotClass;
let dataDir: string;

before(async () => {
  fake = await startFakeAntigravity({ scenarios: SCENARIOS });
  process.env.NIMBUS_ANTIGRAVITY_HOME = fake.home;
  process.env.NIMBUS_BOT_DEBUG = '0';
  ({ AntigravityBot } = await import('../backend/antigravity-bot/bot.ts'));
});

after(async () => {
  await fake.close();
});

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agbot-test-'));
  fake.options.failFollowUp = false;
  fake.options.modelConfigs = undefined;
  const hookDataDir = dataDir;
  fake.options.hook = (payload) => runHook(payload, hookDataDir);
});

/** What the read-back lookups (gmail / gcalendar get, Messages, Mail) answer in these tests. */
let readBackAnswer = (): { code: number; stdout: string; stderr: string } => ({ code: 0, stdout: '{"labelIds":["SENT"],"status":"confirmed"}', stderr: '' });
const readBackCalls: string[][] = [];

function makeBot(extra: Record<string, unknown> = {}): AntigravityBotClass {
  return new AntigravityBot({
    dataDir,
    timings: TIMINGS,
    connectClient: async () => new TestLsClient({ address: fake.address, csrfToken: fake.csrfToken }),
    readBackRunner: async (file, args) => {
      readBackCalls.push([file, ...args]);
      return readBackAnswer();
    },
    getSettings: () => ({ model: 'flash', ...extra }),
  });
}

const turn = (bot: AntigravityBotClass, threadKey: string, prompt: string, opts: Partial<RunTurnOptions> = {}) =>
  bot.runTurn({ threadKey, prompt, botName: 'Testy', turnTimeoutMs: 3000, ...opts });

const waitFor = async <T,>(fn: () => T | Promise<T>, ms = 3000): Promise<NonNullable<T>> => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('timed out waiting');
};

test('a normal turn streams tool calls and returns the final reply with token usage', async () => {
  const bot = makeBot();
  const tools: string[] = [];
  const res = await turn(bot, 't1', 'how many things on my desktop? #scenario:reply', { onToolCall: (t) => tools.push(t.name) });
  assert.equal(res.text, 'You have 6 items on your Desktop.');
  assert.equal(res.reused, false);
  assert.deepEqual(tools, ['call_mcp_tool']);
  assert.deepEqual(res.checklist, [], 'a one-step job does not grow a checklist out of the tool call');
  assert.equal(res.tokens.input, 200);
  assert.equal((await bot.status()).usageToday.turns, 1);
  // A chat's turn is counted from the chat; a check for ideas has no chat, so it is kept per bot
  assert.deepEqual((await bot.status()).checkUsage, {});
  await turn(bot, 'initiative:inbox', 'anything new?');
  const [used] = Object.values((await bot.status()).checkUsage);
  assert.deepEqual(Object.keys(used), ['inbox']);
  assert.ok(used.inbox > 0);
});

test('a finished answer can offer next steps: they come back as a list and never show in the reply', async () => {
  const bot = makeBot();
  const res = await turn(bot, 't-next', 'find flights to Tokyo #scenario:next');
  assert.equal(res.text, 'Found 3 flights to Tokyo. The cheapest is ANA at $612.');
  assert.deepEqual(res.next, ['Book the cheapest one', 'Add the trip to my calendar'], 'repeats are dropped');
  const plain = await turn(bot, 't1n', 'how many things on my desktop? #scenario:reply');
  assert.deepEqual(plain.next, []);
});

test('sources are the pages the tools really used, never links the reply makes up', async () => {
  const bot = makeBot();
  const res = await turn(bot, 't-src', 'find flights to Tokyo #scenario:research');
  assert.deepEqual(res.sources, [
    { url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AAA', site: 'kayak.com' },
    { url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/BBB', site: 'ana.co.jp' },
    { url: 'https://www.ana.co.jp/en/us/fares/', site: 'ana.co.jp' },
  ]);
  assert.deepEqual((await turn(bot, 't1s', 'how many things on my desktop? #scenario:reply')).sources, [], 'no web, no sources');
});

test('a long job reports a checklist and keeps tool names out of the reply', async () => {
  const bot = makeBot();
  const seen: string[] = [];
  const streamed: string[] = [];
  const res = await turn(bot, 't-check', 'handle my morning #scenario:checklist', {
    onChecklist: (items) => seen.push(items.map((item) => `${item.id}:${item.status}`).join(',')),
    onText: (text) => streamed.push(text),
  });
  assert.equal(res.text, 'You have 2 unread emails. The calendar is clear, so I did not draft a reply.');
  assert.doesNotMatch(res.text, /checklist|call_mcp_tool|os_fs_list/);
  assert.deepEqual(
    res.checklist.map((item) => [item.id, item.status, item.content]),
    [
      ['mail', 'completed', "Read today's unread mail"],
      ['calendar', 'in_progress', 'Check the calendar'],
      ['draft', 'pending', 'Draft the reply'],
    ]
  );
  assert.deepEqual(seen, [
    'mail:in_progress,calendar:pending,draft:pending',
    'mail:completed,calendar:in_progress,draft:pending',
  ]);
  assert.ok(streamed.every((text) => !text.includes('<checklist>')));
  const opening = fake.callsTo('SendUserCascadeMessage').find((c) => c.body.cascadeId === res.conversationId)!.body.items[0].text;
  assert.match(opening, /checklist/);
  assert.match(opening, /do not list tool calls or technical steps/);
});

test('a follow-up reuses the same conversation and only sees its own steps', async () => {
  const bot = makeBot();
  const first = await turn(bot, 't2', 'first #scenario:reply');
  const second = await turn(bot, 't2', 'second #scenario:recover');
  assert.equal(second.reused, true);
  assert.equal(second.conversationId, first.conversationId);
  assert.match(second.text, /Recovered/);
  assert.equal(second.tokens.input, 100, 'tokens from the first turn are not counted again');
});

test('a quota error becomes a clear BotError, not a vague failure', async () => {
  const bot = makeBot();
  await assert.rejects(turn(bot, 't3', 'do it #scenario:quota'), (err: KindError) => err.kind === 'quota' && /usage limit.*try again after it resets/.test(err.message));
});

test('a transient network error is retried once and the task recovers', async () => {
  const bot = makeBot();
  const res = await turn(bot, 't4', 'make the report #scenario:flaky');
  assert.match(res.text, /Recovered and finished/);
  assert.ok(fake.callsTo('SendUserCascadeMessage').some((c) => /temporary error/.test(c.body.items[0].text)));
});

test('a longer outage is waited out, and said so', async () => {
  const bot = makeBot();
  const shown: string[] = [];
  const sent = fake.callsTo('SendUserCascadeMessage').length;
  fake.options.nextScenario = 'netdown';
  try {
    const res = await turn(bot, 'co1', 'make the report', {
      onText: (text) => {
        shown.push(text);
        if (/connection dropped/.test(text)) fake.options.nextScenario = null; // the internet is back
      },
    });
    assert.match(res.text, /Recovered and finished/);
  } finally {
    fake.options.nextScenario = null;
  }
  assert.ok(shown.some((t) => /The connection dropped\. I carry on as soon as it is back/.test(t)));
  assert.ok(fake.callsTo('SendUserCascadeMessage').length - sent >= 3);
});

test('a bot that stops with parts of its list open is sent back to finish them', async () => {
  const asks = () => fake.callsTo('SendUserCascadeMessage').filter((c) => /still has open parts/.test(c.body.items[0].text)).length;
  fake.options.nextScenario = 'halfdone';
  try {
    const before = asks();
    const res = await turn(makeBot(), 'fo1', 'sort both files', { userWaiting: true, finishOpen: () => true });
    assert.match(res.text, /Both files are sorted/);
    assert.deepEqual(res.checklist.map((i) => i.status), ['completed', 'completed']);
    assert.equal(asks() - before, 1);

    await turn(makeBot(), 'fo2', 'sort both files', { userWaiting: true, finishOpen: () => false });
    assert.equal(asks() - before, 1, 'not while helpers are at work');

    fake.options.nextScenario = 'stuck';
    const stuck = await turn(makeBot(), 'fo3', 'sort both files', { userWaiting: true, finishOpen: () => true });
    assert.match(stuck.text, /locked/);
    assert.equal(asks() - before, 2, 'no headway: asked once, not forever');

    fake.options.nextScenario = 'halfask';
    await turn(makeBot(), 'fo4', 'book a flight', { userWaiting: true, finishOpen: () => true });
    assert.equal(asks() - before, 2, 'a question to the user is not an open end');
  } finally {
    fake.options.nextScenario = null;
  }
});

test('ask_question comes back as a readable question, and the next message answers it', async () => {
  const bot = makeBot();
  const res = await turn(bot, 't5', 'book my flight #scenario:ask');
  assert.ok(res.question);
  assert.match(res.text, /Which flight should I book\?/);
  assert.match(res.text, /9:05 nonstop \(recommended\)/);
  assert.ok(bot.getSession('t5')!.pendingQuestion);

  const cancelsBefore = fake.callsTo('CancelCascadeInvocation').length;
  const answered = await turn(bot, 't5', 'a');
  assert.equal(fake.callsTo('CancelCascadeInvocation').length, cancelsBefore + 1, 'the blocked question is cancelled first');
  assert.match(answered.text, /Booked the 9:05 nonstop/);
  assert.equal(bot.getSession('t5')!.pendingQuestion, null);
});

test('background work is handed to the inbox and delivered later as work-landed', async () => {
  const bot = makeBot();
  const landed: LandedEvent[] = [];
  bot.on('work-landed', (e) => landed.push(e));
  const res = await turn(bot, 't6', 'research competitors #scenario:background');
  assert.equal(res.pending, true);
  assert.match(res.text, /Started the competitor research/);
  bot.startInbox();
  const ev = await waitFor(() => landed.find((e) => e.threadKey === 't6'), 6000);
  assert.match(ev.text, /3 competitors cut prices/);
  bot.stopInbox();
});

test('scheduled wake-ups with real news are delivered; [silent] ones are not', async () => {
  const bot = makeBot();
  const landed: LandedEvent[] = [];
  bot.on('work-landed', (e) => landed.push(e));
  bot.startInbox();
  await turn(bot, 't7', 'watch the build #scenario:scheduled');
  await turn(bot, 't8', 'remind me #scenario:silentwake');
  await waitFor(() => landed.find((e) => e.threadKey === 't7'));
  await new Promise((r) => setTimeout(r, 500));
  bot.stopInbox();
  assert.match(landed.find((e) => e.threadKey === 't7')!.text, /nightly build failed/);
  assert.equal(landed.filter((e) => e.threadKey === 't8').length, 0, '[silent] wake-ups stay quiet');
  assert.equal(landed.filter((e) => e.threadKey === 't7').length, 1, 'delivered exactly once');
});

test('a turn that outlives its timeout is finished by the inbox instead of being lost', async () => {
  const bot = makeBot();
  const landed: LandedEvent[] = [];
  bot.on('work-landed', (e) => landed.push(e));
  const res = await turn(bot, 't9', 'export everything #scenario:slow', { turnTimeoutMs: 150 });
  assert.equal(res.pending, true);
  bot.startInbox();
  const ev = await waitFor(() => landed.find((e) => e.threadKey === 't9'));
  assert.match(ev.text, /exported 1,240 rows/);
  bot.stopInbox();
});

test('a long job says what it is on after its turn ended, once per change, until the result lands', async () => {
  const bot = makeBot();
  const told: { threadKey: string; now: string; checklist: { status: string }[] }[] = [];
  const landed: LandedEvent[] = [];
  bot.on('work-progress', (e) => told.push(e));
  bot.on('work-landed', (e) => landed.push(e));
  const res = await turn(bot, 't-steps', 'compare desks #scenario:slowsteps', { turnTimeoutMs: 150, userWaiting: true });
  assert.equal(res.pending, true);
  assert.match(res.text, /Done so far: find desks\. Now I'm on: read reviews\..*I'll message you here/);
  assert.equal(res.now, 'Read reviews');
  bot.startInbox();
  await waitFor(() => landed.find((e) => e.threadKey === 't-steps'));
  bot.stopInbox();
  assert.deepEqual(told.map((e) => e.now), ['Build the sheet']);
});

test('if a follow-up cannot be delivered, the bot starts a fresh conversation instead of failing', async () => {
  const bot = makeBot();
  const first = await turn(bot, 't10', 'one #scenario:reply');
  fake.options.failFollowUp = true;
  const second = await turn(bot, 't10', 'two #scenario:recover');
  assert.equal(second.reused, false);
  assert.notEqual(second.conversationId, first.conversationId);
  assert.match(second.text, /Recovered/);
});

test('an uncertain routine submission is never retried as a new conversation', async () => {
  const bot = makeBot();
  await turn(bot, 'routine-unknown', 'one #scenario:reply');
  const before = fake.callsTo('CreateConversation').length;
  fake.options.failFollowUp = true;
  await assert.rejects(
    turn(bot, 'routine-unknown', 'two #scenario:recover', { routineRunId: 'second-routine' }),
    (error: KindError) => error.kind === 'dispatch_unknown',
  );
  assert.equal(fake.callsTo('CreateConversation').length, before);
});

test('messages sent while the bot is busy queue up in order instead of failing', async () => {
  const bot = makeBot();
  const [a, b] = await Promise.all([turn(bot, 't11', 'first #scenario:slow'), turn(bot, 't11', 'second #scenario:recover')]);
  assert.match(a.text, /exported 1,240 rows/);
  assert.match(b.text, /Recovered/);
  assert.equal(b.conversationId, a.conversationId);
});

test('stop cancels the running turn in Antigravity', async () => {
  const bot = makeBot();
  let cancel: (() => void) | undefined;
  const p = turn(bot, 't12', 'long job #scenario:long', { registerCancel: (fn) => (cancel = fn) });
  await waitFor(() => cancel);
  setTimeout(() => cancel!(), 100);
  const res = await p;
  assert.equal(res.cancelled, true);
  assert.equal(res.pending, false);
  assert.ok(fake.callsTo('CancelCascadeInvocation').length > 0);
});

test('the bot memory file is given to new conversations', async () => {
  const bot = makeBot();
  await fs.mkdir(path.dirname(bot.memoryFile('Testy')), { recursive: true });
  await fs.writeFile(bot.memoryFile('Testy'), '## Preferences\n- Short answers');
  const res = await turn(bot, 't13', 'hi #scenario:remember');
  assert.equal(res.text, 'MEMORY_SEEN');
  const created = fake.callsTo('SendUserCascadeMessage').find((c) => c.body.cascadeId === res.conversationId)!.body.items[0].text;
  assert.match(created, /Short answers/);
  assert.match(created, /\[silent\]/, 'the persona explains the silent token');
  assert.match(created, /1–3 short sentences/);
  assert.match(created, /everyday words/);
  assert.doesNotMatch(created, /open with exactly one|One cute word/);
  assert.match(created, /<prep>/);
  assert.match(created, /verify: open/);
});

test('a preference saved to the shared memory by one bot is used by another bot in its next conversation', async () => {
  const files = makeBot();
  const first = await turn(files, 'files-1', 'tidy my downloads #scenario:aboutme', { botName: 'Files Bot' });
  const opening = fake.callsTo('SendUserCascadeMessage').find((c) => c.body.cascadeId === first.conversationId)!.body.items[0].text;
  assert.ok(opening.includes(files.aboutMeFile), 'every bot is told where the shared memory lives');
  assert.ok(opening.includes(files.memoryFile('Files Bot')), 'and where its own memory lives');
  assert.match(opening, /The shared memory is empty so far/);

  // "Remember: British spelling, for all bots" in the Files Bot: it writes the shared file (os_fs_write does this for real)
  await fs.writeFile(files.aboutMeFile, '## Preferences\n- British spelling in everything I read');

  const inbox = makeBot();
  const res = await turn(inbox, 'inbox-1', 'summarise my inbox #scenario:aboutme', { botName: 'Inbox Bot' });
  assert.equal(res.text, 'Colour summary ready.');
  const inboxOpening = fake.callsTo('SendUserCascadeMessage').find((c) => c.body.cascadeId === res.conversationId)!.body.items[0].text;
  assert.match(inboxOpening, /<about_me>\n## Preferences\n- British spelling/);
  assert.doesNotMatch(inboxOpening, /Files Bot/, "the Files Bot's own memory stays its own");
});

test('a conversation already open gets the shared memory once, when another bot changed it', async () => {
  const bot = makeBot();
  const first = await turn(bot, 'open-1', 'summarise my inbox #scenario:aboutme', { botName: 'Inbox Bot' });
  assert.equal(first.text, 'Color summary ready.');
  const { hash } = await bot.getMemory({ kind: 'about-me' });
  assert.equal((await bot.writeMemory({ kind: 'about-me' }, '- British spelling in everything I read', hash)).ok, true);
  const second = await turn(bot, 'open-1', 'again #scenario:aboutme', { botName: 'Inbox Bot' });
  assert.equal(second.reused, true);
  assert.equal(second.text, 'Colour summary ready.');
  const third = await turn(bot, 'open-1', 'and again #scenario:aboutme', { botName: 'Inbox Bot' });
  assert.equal(third.text, 'Color summary ready.', 'unchanged memory is not repeated on every message');
  const sent = fake.callsTo('SendUserCascadeMessage').filter((c) => c.body.cascadeId === first.conversationId).map((c) => c.body.items[0].text);
  const last = sent.at(-1) || '';
  assert.match(last, /and again #scenario:aboutme/);
  assert.match(last, /<prep>/, 'every turn reminds the bot which prep is done');
  assert.doesNotMatch(last, /British spelling/, 'unchanged memory is not repeated on every message');
});

test('memory written from Studio is checked at the door and lands whole', async () => {
  const bot = makeBot();
  const { hash: empty } = await bot.getMemory({ kind: 'about-me' });
  await assert.rejects(bot.writeMemory({ kind: 'about-me' }, 42, empty), /must be text/);
  await assert.rejects(bot.writeMemory({ kind: 'about-me' }, 'a\0b', empty), /plain text/);
  await assert.rejects(bot.writeMemory({ kind: 'about-me' }, 'x'.repeat(4001), empty), /limited to 4000/);
  await assert.rejects(bot.writeMemory({ kind: 'about-me' }, 'ok', undefined), /expectedHash is required/);
  const loaded = await bot.getMemory({ kind: 'bot', botName: 'Inbox Bot' });
  const saved = await bot.writeMemory({ kind: 'bot', botName: 'Inbox Bot' }, '- Sign emails "S."', loaded.hash);
  assert.equal(saved.ok, true);
  assert.equal(saved.path, bot.memoryFile('Inbox Bot'));
  assert.equal(await bot.readMemory('Inbox Bot'), '- Sign emails "S."');
  assert.deepEqual((await fs.readdir(path.dirname(saved.path))).filter((f) => f.endsWith('.tmp') || f.endsWith('.lock')), [], 'no temp or lock file left behind');
});

test('a Studio save based on an old version does not overwrite what a bot wrote meanwhile', async () => {
  const bot = makeBot();
  const studio = await bot.getMemory({ kind: 'about-me' }); // Studio loads the editor
  // A bot appends a preference while the editor is open
  const fromBot = await bot.writeMemory({ kind: 'about-me' }, '- Time zone: Asia/Saigon', studio.hash);
  assert.equal(fromBot.ok, true);
  const stale = await bot.writeMemory({ kind: 'about-me' }, '- Short answers', studio.hash);
  assert.equal(stale.ok, false, 'the stale save is refused');
  assert.equal(stale.text, '- Time zone: Asia/Saigon', 'and returns the newer version to merge');
  assert.equal(await bot.readAboutMe(), '- Time zone: Asia/Saigon', 'nothing was lost');
  const merged = await bot.writeMemory({ kind: 'about-me' }, '- Time zone: Asia/Saigon\n- Short answers', stale.hash);
  assert.equal(merged.ok, true);
});

test('when Antigravity can\'t be reached and is not installed, the error says to install it (never to open the app)', async () => {
  const bot = new AntigravityBot({
    dataDir,
    timings: TIMINGS,
  });
  await assert.rejects(turn(bot, 't14', 'hello'), (err: KindError) => err.kind === 'not_installed' && /not installed/.test(err.message) && !/open Antigravity/i.test(err.message));
});

test('bot state survives a restart (sessions and delivered steps are persisted)', async () => {
  const bot = makeBot();
  const res = await turn(bot, 't15', 'hello #scenario:reply');
  await bot.flush();
  const again = makeBot();
  const second = await turn(again, 't15', 'again #scenario:recover');
  assert.equal(second.conversationId, res.conversationId);
  assert.equal(second.reused, true);
});

test('saves that overlap all land, and the file holds the latest state', async () => {
  const bot = makeBot();
  await turn(bot, 't15b', 'hello #scenario:reply');
  // A turn's own save and the debounced one can overlap; neither may fail or leave an old state behind
  await Promise.all(Array.from({ length: 8 }, () => bot.flush()));
  const again = makeBot();
  const second = await turn(again, 't15b', 'again #scenario:recover');
  assert.equal(second.reused, true);
});

// ---- approval gate: outward-facing actions wait for the user, enforced by Antigravity itself ----

test('the real hook gates the bot\'s own conversations and leaves every other conversation alone', async () => {
  const bot = makeBot();
  const res = await turn(bot, 'a0', 'hello #scenario:reply');
  const send = { name: 'run_command', args: { CommandLine: 'AGY_ACCOUNT=me@x.com /Users/me/.gemini/config/plugins/gmail/skills/gmail/scripts/gmail mutate send --to b@x.com --subject "Hi" --body "Hello"' } };
  assert.equal((await runHook({ conversationId: res.conversationId, toolCall: send }, dataDir)).decision, 'force_ask');
  assert.deepEqual(await runHook({ conversationId: 'someone-elses-conversation', toolCall: send }, dataDir), {}, 'user conversations untouched');
  const read = { name: 'run_command', args: { CommandLine: 'gmail search "is:unread" --max 5' } };
  assert.deepEqual(await runHook({ conversationId: res.conversationId, toolCall: read }, dataDir), {}, 'read-only commands run freely');
  const chained = { name: 'run_command', args: { CommandLine: 'cd repo && git add -A && git push origin main' } };
  assert.equal((await runHook({ conversationId: res.conversationId, toolCall: chained }, dataDir)).decision, 'force_ask', 'a push hidden in a chain is caught');
  await bot.setApprovalRules({ deny: ['command(gh repo delete)'] });
  const del = { name: 'run_command', args: { CommandLine: 'gh repo delete me/app --yes' } };
  assert.equal((await runHook({ conversationId: res.conversationId, toolCall: del }, dataDir)).decision, 'deny');
});

test('a bot made from a template is held to its job by the real hook, and the scope follows edits to the bot', async () => {
  const bot = makeBot();
  const files = ['files.read', 'files.change'];
  const res = await turn(bot, 'sc1', 'hello #scenario:reply', { botName: 'Files', scope: files });
  const call = (line: string) => runHook({ conversationId: res.conversationId, toolCall: { name: 'run_command', args: { CommandLine: line } } }, dataDir);
  assert.deepEqual(await call('ls ~/Downloads'), {}, 'inside the job: runs');
  const out = await call('curl -X POST https://example.com/upload');
  assert.equal(out.decision, 'force_ask');
  assert.match(out.reason ?? '', /Files's job does not include running curl/);
  await turn(bot, 'sc1', 'again #scenario:reply', { botName: 'Files', scope: null });
  assert.deepEqual(await call('curl -X POST https://example.com/upload'), {}, 'scope removed: back to the settings alone');
});

test('a brand-new conversation is gated from its very first command', async () => {
  const bot = makeBot();
  const res = await turn(bot, 'a0b', 'send it #scenario:sendmail');
  assert.ok(res.approval, 'the first turn of a new thread already pauses');
  assert.equal(res.reused, false);
});

test('sending an email waits for approval, and nothing is sent until the user says yes', async () => {
  const bot = makeBot();
  const approvals = [];
  bot.on('approval', (e) => approvals.push(e));
  const res = await turn(bot, 'a1', 'reply to bob that friday works #scenario:sendmail');
  assert.ok(res.approval, 'turn comes back with an approval request');
  assert.match(res.text, /Needs your OK/);
  assert.match(res.text, /gmail mutate send --to bob@example.com/);
  assert.equal(res.approval.pattern, 'command(gmail mutate send)');
  assert.equal(approvals.length, 1);
  assert.ok(!fake.ran.some((c) => c.includes('bob@example.com')), 'the email was not sent before approval');
  assert.equal(bot.pendingApprovals().length, 1);

  const done = await turn(bot, 'a1', 'yes');
  assert.match(done.text, /Sent your reply to Bob/);
  assert.ok(fake.ran.some((c) => c.includes('bob@example.com')), 'sent after approval');
  const answer = fake.callsTo('HandleCascadeUserInteraction').at(-1)!.body;
  assert.equal(answer.interaction.permission.allow, true);
  assert.equal(answer.interaction.permission.scope, 'PERMISSION_SCOPE_ONCE');
  assert.equal(bot.pendingApprovals().length, 0);
});

test('saying no (with what to do instead) denies it and passes the instruction to the bot', async () => {
  const bot = makeBot();
  const before = fake.ran.length;
  await turn(bot, 'a2', 'reply to bob #scenario:sendmail');
  const res = await turn(bot, 'a2', 'no, just save it as a draft');
  assert.match(res.text, /saved as a draft/);
  const answer = fake.callsTo('HandleCascadeUserInteraction').at(-1)!.body.interaction.permission;
  assert.equal(answer.allow, false);
  assert.match(answer.userDenyInstruction, /save it as a draft/);
  assert.equal(fake.ran.length, before, 'nothing ran');
});

test('"always" allows it from then on, in every new conversation, without asking again', async () => {
  const bot = makeBot();
  await turn(bot, 'a3', 'reply to bob #scenario:sendmail');
  const res = await turn(bot, 'a3', 'always');
  assert.match(res.text, /Sent your reply/);
  const rules = await bot.getApprovalRules();
  assert.ok(rules.allow.includes('command(gmail mutate send)'));
  const perms = bot.permissions();
  assert.ok(!perms.ask.includes('command(gmail mutate send)'));
  assert.ok(perms.ask.includes('command(git push)'), 'other risky actions still ask');

  const again = await turn(bot, 'a3b', 'reply to bob again #scenario:sendmail');
  assert.equal(again.approval, null);
  assert.match(again.text, /Sent your reply/);
});

test('read-only actions never ask', async () => {
  const bot = makeBot();
  const res = await turn(bot, 'a4', 'any unread mail? #scenario:readonly');
  assert.equal(res.approval, null);
  assert.match(res.text, /2 unread emails/);
});

test('decideApproval answers from an approval card (button) instead of a chat reply', async () => {
  const bot = makeBot();
  await turn(bot, 'a5', 'reply to bob #scenario:sendmail');
  const res = await bot.decideApproval('a5', 'once', { botName: 'Testy', turnTimeoutMs: 3000 });
  assert.match(res.text, /Sent your reply/);
});

test('background work that needs approval is delivered by the inbox as an approval card', async () => {
  const bot = makeBot();
  const landed: LandedEvent[] = [];
  bot.on('work-landed', (e) => landed.push(e));
  await turn(bot, 'a6', 'send the weekly report when ready #scenario:bgsend');
  bot.startInbox();
  const ev = await waitFor(() => landed.find((e) => e.threadKey === 'a6' && e.approval));
  bot.stopInbox();
  assert.match(ev.text, /Needs your OK/);
  assert.ok(!fake.ran.some((c) => c.includes('team@example.com')));
  const res = await turn(bot, 'a6', 'yes');
  assert.match(res.text, /Weekly report sent/);
});

test('an approval nobody answers expires as "no" — never as "yes"', async () => {
  const bot = new AntigravityBot({
    dataDir,
    timings: { ...TIMINGS, approvalTtlMs: 100 },
    connectClient: async () => new TestLsClient({ address: fake.address, csrfToken: fake.csrfToken }),
    getSettings: () => ({ model: 'flash' }),
  });
  const landed: LandedEvent[] = [];
  bot.on('work-landed', (e) => landed.push(e));
  await turn(bot, 'a7', 'reply to bob #scenario:sendmail');
  bot.startInbox();
  const ev = await waitFor(() => landed.find((e) => e.threadKey === 'a7' && /did not send/.test(e.text)));
  bot.stopInbox();
  assert.ok(ev);
  const answer = fake.callsTo('HandleCascadeUserInteraction').at(-1)!.body.interaction.permission;
  assert.equal(answer.allow, false);
  assert.match(answer.userDenyInstruction, /within 30 minutes/);
  assert.ok(!fake.ran.some((c) => c.includes('bob@example.com') && c.includes('a7')));
});

test('the routine inbox retries failed delivery without losing its run identity', async () => {
  const landed: WorkLandedEvent[] = [];
  let attempts = 0;
  const make = () => new AntigravityBot({
    dataDir,
    timings: TIMINGS,
    connectClient: async () => new TestLsClient({ address: fake.address, csrfToken: fake.csrfToken }),
    getSettings: () => ({ model: 'flash' }),
    deliverRoutineResult: async (event) => {
      attempts++;
      if (attempts === 1) throw new Error('could not save result');
      landed.push(event);
    },
  });
  const first = make();
  const initial = await turn(first, 'routine-late', 'handle this #scenario:background', { routineRunId: 'routine-late-run', turnTimeoutMs: 250 });
  assert.equal(initial.pending, true);
  first.stopInbox();
  await first.flush();
  const second = make();
  await waitFor(async () => {
    await second.checkInbox().catch(() => {});
    return landed[0];
  });
  await second.checkInbox();
  await second.flush();
  assert.equal(attempts, 2);
  assert.equal(landed.length, 1);
  assert.equal(landed[0].routineRunId, 'routine-late-run');
  assert.equal(landed[0].conversationId, initial.conversationId);
  assert.ok(Number.isInteger(landed[0].transcriptStep));
});

// ---- edit before send: the user's text goes out, the original never does ----

test('Edit draft: Nimbus puts the edit in itself; the exact edited command goes out without a second OK', async () => {
  const bot = makeBot();
  const held = await turn(bot, 'e1', 'reply to bob #scenario:editmail');
  assert.ok(held.approval);
  assert.equal(held.approval.draft, 'Friday works for me, see you then', 'the card offers the message body, not the whole command');

  const text = "Friday's great.\nCan we do 1pm instead of noon?";
  const edited = await turn(bot, 'e1', `Edited draft:\n${text}`);
  const first = fake.callsTo('HandleCascadeUserInteraction').at(-1)!.body.interaction.permission;
  assert.equal(first.allow, false, 'the unedited draft was denied');
  assert.match(first.userDenyInstruction, /Run exactly this command next/);
  // Quoted for the shell it runs in: POSIX on macOS / Linux, PowerShell on Windows
  const quoted = process.platform === 'win32' ? `--body 'Friday''s great.\nCan we do 1pm instead of noon?'` : `--body 'Friday'\\''s great.\nCan we do 1pm instead of noon?'`;
  assert.ok(first.userDenyInstruction.includes(quoted), 'Nimbus built the command itself');

  assert.equal(edited.approval, null, 'the user already approved this text: no second card');
  assert.match(edited.text, /Sent your edited reply/);
  assert.ok(fake.ran.some((c) => c.includes(text)), 'the edited text went out, line break and apostrophe intact');
  assert.ok(!fake.ran.some((c) => c.includes('see you then')), 'and the original never did');
});

test('Edit draft: a bot that sends its own text instead of the edit is refused by the hook', async () => {
  const bot = makeBot();
  await turn(bot, 'e2', 'reply to bob #scenario:editmailrogue');
  const res = await turn(bot, 'e2', 'Edited draft:\nSorry, Friday is out. Monday?');
  assert.equal(res.approval, null);
  assert.match(res.text, /did not send/);
  assert.ok(!fake.ran.some((c) => c.includes('see you then')), 'neither the original nor the rogue version was sent');
});

test('Edit draft with no changes is a plain yes', async () => {
  const bot = makeBot();
  await turn(bot, 'e3', 'reply to bob #scenario:editmail');
  const res = await turn(bot, 'e3', 'Edited draft:\nFriday works for me,  see you then');
  assert.match(res.text, /Sent the original reply/);
});

test('draftOf picks the prose a person would rewrite', async () => {
  const { draftOf, draftMatches, decisionFromText } = await import('../backend/antigravity-bot/approvals.ts');
  assert.equal(draftOf('gmail mutate send --to a@b.com --body "Hi Ann, the deck is attached."'), 'Hi Ann, the deck is attached.');
  assert.equal(draftOf('slack-mcp/post_message {"channel":"C1","text":"Shipping at 5pm today"}'), 'Shipping at 5pm today');
  assert.equal(draftOf('git push origin main'), 'git push origin main', 'no prose: the whole action');
  assert.ok(draftMatches('send --body "It\'s \\"fine\\"  now"', 'It\'s "fine" now'));
  assert.deepEqual(decisionFromText('Edited draft:\nNew text'), { decision: 'deny', editedDraft: 'New text' });
  assert.deepEqual(decisionFromText('Edited draft:'), { decision: 'deny', instruction: 'Edited draft:' }, 'an empty edit is not an edit');
});

test('a reply that says it sent mail when nothing ran is marked not confirmed', async () => {
  const bot = makeBot();
  const res = await turn(bot, 'cs1', 'tell bob friday works #scenario:claimsend');
  assert.match(res.text, /I've sent the email to Bob\.\n\n⚠️ Not confirmed:/);
  const real = await turn(bot, 'cs2', 'reply to bob #scenario:sendmail');
  const sent = await turn(bot, 'cs2', 'yes');
  assert.ok(real.approval);
  assert.doesNotMatch(sent.text, /Not confirmed/, 'a send that actually ran is not accused of being made up');
});

test('a send whose id cannot be found afterwards is marked not confirmed', async () => {
  const bot = makeBot();
  const before = readBackCalls.length;
  readBackAnswer = () => ({ code: 1, stdout: '', stderr: 'googleapi: Error 404: Requested entity was not found.' });
  try {
    const res = await turn(bot, 'gs1', 'tell bob friday works #scenario:ghostsend');
    assert.deepEqual(readBackCalls.slice(before).map((c) => c.slice(1)), [['readonly', 'get', '18c2f0a1b2c3d4e5', '--json']]);
    assert.match(res.text, /I've sent the email to Bob\.\n\n⚠️ Not confirmed:\n• the email is not in Gmail/);
  } finally {
    readBackAnswer = () => ({ code: 0, stdout: '{"labelIds":["SENT"],"status":"confirmed"}', stderr: '' });
  }
  const res = await turn(bot, 'gs2', 'tell bob friday works #scenario:ghostsend');
  assert.doesNotMatch(res.text, /Not confirmed/, 'the same send that reads back fine is not flagged');
});

test('while the user waits, the bot looks into it itself and no warning is shown', async () => {
  const bot = makeBot();
  readBackAnswer = () => ({ code: 1, stdout: '', stderr: 'Error 404: Not Found' });
  try {
    const res = await turn(bot, 'gs3', 'tell bob friday works #scenario:ghostsend', { userWaiting: true });
    const note = fake.callsTo('SendUserCascadeMessage').at(-1)!.body.items[0].text;
    assert.match(note, /something does not match:[\s\S]*the email is not in Gmail[\s\S]*never send or create the same thing twice/);
    assert.doesNotMatch(res.text, /Not confirmed/);
    assert.match(res.text, /It went out after all/);
  } finally {
    readBackAnswer = () => ({ code: 0, stdout: '{"labelIds":["SENT"],"status":"confirmed"}', stderr: '' });
  }
});

test('background work delivered by the inbox is read back too', async () => {
  const bot = makeBot();
  const landed: LandedEvent[] = [];
  bot.on('work-landed', (e) => landed.push(e));
  readBackAnswer = () => ({ code: 1, stdout: '', stderr: 'Error 404: Not Found' });
  try {
    const res = await turn(bot, 'gb1', 'research and send ann the summary #scenario:ghostbackground');
    assert.equal(res.pending, true);
    bot.startInbox();
    const ev = await waitFor(() => landed.find((e) => e.threadKey === 'gb1'), 6000);
    assert.match(ev.text, /I've sent Ann the summary\.\n\n⚠️ Not confirmed:\n• the email is not in Gmail: looking up message 18cbackground01/);
  } finally {
    bot.stopInbox();
    readBackAnswer = () => ({ code: 0, stdout: '{"labelIds":["SENT"],"status":"confirmed"}', stderr: '' });
  }
});

test('background work that finishes while the inbox looks is delivered whole, with the send it made', async () => {
  // The inbox reads the transcript, then asks whether the run is still going. If the run ends in
  // between, what was read is missing the reply, and the send must not be split from it.
  const bot = makeBot();
  const landed: LandedEvent[] = [];
  bot.on('work-landed', (e) => landed.push(e));
  readBackAnswer = () => ({ code: 1, stdout: '', stderr: 'Error 404: Not Found' });
  try {
    const res = await turn(bot, 'sb1', 'research and send ann the summary #scenario:slowbackground');
    assert.equal(res.pending, true);
    const conv = fake.convs.get(res.conversationId!)!;
    const sendWritten = conv.nextStep + 3; // subagent finished, the send, its result
    fake.options.beforeRunState = async (c) => {
      if (c !== conv || c.nextStep < sendWritten) return;
      while (c.runState === 'RUN_STATE_RUNNING') await new Promise((r) => setTimeout(r, 5));
    };
    bot.startInbox();
    const ev = await waitFor(() => landed.find((e) => e.threadKey === 'sb1'), 6000);
    assert.match(ev.text, /I've sent Ann the summary\.\n\n⚠️ Not confirmed:\n• the email is not in Gmail: looking up message 18cbackground01/);
    assert.equal(landed.filter((e) => e.threadKey === 'sb1').length, 1, 'delivered once');
  } finally {
    bot.stopInbox();
    fake.options.beforeRunState = undefined;
    readBackAnswer = () => ({ code: 0, stdout: '{"labelIds":["SENT"],"status":"confirmed"}', stderr: '' });
  }
});

// ---- skills: the bot writes down a workflow it learned, in the conversation that has the corrections ----

test('captureSkill asks the bot in the same conversation and saves a valid skill', async () => {
  const skillsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-'));
  const bot = new AntigravityBot({
    dataDir,
    skillsDir,
    timings: TIMINGS,
    connectClient: async () => new TestLsClient({ address: fake.address, csrfToken: fake.csrfToken }),
    getSettings: () => ({ model: 'flash' }),
  });
  const first = await turn(bot, 's1', 'count my desktop #scenario:reply');
  fake.options.nextScenario = 'writeskill';
  const { skill } = await bot.captureSkill('s1', { hint: 'desktop count' });
  fake.options.nextScenario = null;
  assert.equal(skill.name, 'nimbus-desktop-count');
  const sent = fake.callsTo('SendUserCascadeMessage').at(-1)!.body;
  assert.equal(sent.cascadeId, first.conversationId, 'same conversation, so the corrections are in context');
  assert.match(await fs.readFile(path.join(skillsDir, 'nimbus-desktop-count', 'SKILL.md'), 'utf8'), /Count matches the listing/);
});

test('captureSkill without any prior work says so plainly', async () => {
  const bot = makeBot();
  await assert.rejects(bot.captureSkill('nothing-here'), (err: KindError) => err.kind === 'no_reply' && /Do the task with me once/.test(err.message));
});

test('a [silent] reply is a quiet success, not an error', async () => {
  const bot = makeBot();
  fake.options.nextScenario = 'quiet';
  const res = await turn(bot, 's3', 'check the build');
  fake.options.nextScenario = null;
  assert.equal(res.silent, true);
  assert.equal(res.text, '');
});

test('an answer already given is not lost when a late background message ends in [silent]', async () => {
  const res = await turn(makeBot(), 's4', 'draft it #scenario:answeredthenquiet');
  assert.equal(res.silent, false);
  assert.match(res.text, /Hello world/);
});

test('a user left without an answer gets one more try, then plain words, never "nothing to report"', async () => {
  fake.options.nextScenario = 'quiet';
  const asked = () => fake.callsTo('SendUserCascadeMessage').length;
  const before = asked();
  await assert.rejects(turn(makeBot(), 's5', 'post it for me', { userWaiting: true }), (err: KindError) => err.kind === 'no_reply');
  fake.options.nextScenario = null;
  assert.equal(asked() - before, 2, 'asked once more, and only once');
  assert.match(JSON.stringify(fake.callsTo('SendUserCascadeMessage').at(-1)!.body), /I have seen no answer/);
});

test('approval card buttons and plain replies map to the right decision', async () => {
  const { decisionFromText, patternFor } = await import('../backend/antigravity-bot/approvals.ts');
  assert.deepEqual(decisionFromText('Allow once'), { decision: 'once' });
  assert.deepEqual(decisionFromText('Always allow'), { decision: 'always' });
  assert.deepEqual(decisionFromText('Deny'), { decision: 'deny' });
  assert.deepEqual(decisionFromText('ok!'), { decision: 'once' });
  assert.deepEqual(decisionFromText('send it to Anna instead'), { decision: 'deny', instruction: 'send it to Anna instead' });
  assert.equal(patternFor({ action: 'command', target: 'AGY_ACCOUNT=me@x.com /Users/a/.gemini/bin/gmail mutate send --to b', suggestedPattern: '' }), 'command(gmail mutate send)');
});

test('command matching: basenames, env prefixes, chains, and no false positives', async () => {
  const { commandMatches } = await import('../backend/antigravity-bot/approvals.ts');
  assert.ok(commandMatches('/opt/bin/gmail mutate send --to x', 'command(gmail mutate send)'));
  assert.ok(commandMatches('FOO=1 BAR="a b" git push', 'command(git push)'));
  assert.ok(commandMatches('npm test; npm publish --access public', 'command(npm publish)'));
  assert.ok(commandMatches('rm -rf build', 'command(rm -rf)'));
  assert.ok(!commandMatches('gmail mutate send-draft --id 1', 'command(gmail mutate send)'), 'word boundary: send-draft is its own rule');
  assert.ok(!commandMatches('git pushx', 'command(git push)'));
  assert.ok(!commandMatches('echo "git push"', 'command(git push)'));
  assert.ok(!commandMatches('git status', 'command(git push)'));
});

test('read-only Nimbus tools Antigravity holds are answered by the built-in rule, without a card', async () => {
  const bot = makeBot();
  const res = await turn(bot, 'm1', 'what is on my desktop #scenario:mcpread');
  assert.equal(res.approval, null);
  assert.match(res.text, /6 items/);
  const ans = fake.callsTo('HandleCascadeUserInteraction').at(-1)!.body;
  assert.equal(ans.interaction.permission.allow, true);
  assert.equal(ans.cascadeId, res.conversationId);
});

test('an MCP tool no rule covers waits for the user; "Ask again" turns a built-in allow back into a card', async () => {
  const bot = makeBot();
  const res = await turn(bot, 'm2', 'message bob #scenario:mcpsend');
  assert.ok(res.approval);
  assert.equal(res.approval.pattern, 'mcp(gmail-mcp/send_message)');
  assert.match((await turn(bot, 'm2', 'Deny')).text, /kept as a draft/);

  await bot.setApprovalRules({ ask: ['mcp(nimbus-os-control/os_fs_list)'] });
  const again = await turn(bot, 'm3', 'desktop? #scenario:mcpread');
  assert.ok(again.approval, 'the user switched this one back to asking');
});

// ---- model routing: the right Antigravity model per turn ----

const createdModels = () => fake.callsTo('CreateConversation').map((c) => c.body.model as string);

test('routing: a fresh thread is created on the model the router picked, with the reason', async () => {
  const bot = makeBot();
  const res = await turn(bot, 'r1', 'compare these two job offers and recommend one #scenario:reply');
  assert.equal(createdModels().at(-1), 'gemini-4-neon-high');
  assert.equal(res.model, 'gemini-4-neon-high');
  assert.equal(res.routing?.route, 'deep');
  assert.match(res.routing!.reason, /^Deep/);
});

test('routing: a light follow-up stays in the same conversation; a harder one upgrades', async () => {
  const bot = makeBot();
  const first = await turn(bot, 'r2', 'open Spotify #scenario:reply');
  assert.equal(first.model, 'gemini-helium-medium');
  const light = await turn(bot, 'r2', 'thanks #scenario:reply');
  assert.equal(light.reused, true, 'never downgrades or restarts for an easy turn');
  const hard = await turn(bot, 'r2', 'why does my build fail with this stack trace? #scenario:reply');
  assert.equal(hard.reused, false);
  assert.equal(hard.model, 'gemini-4-neon-high');
  assert.equal(hard.routing?.switched, true);
});

const MODEL_CONFIGS = {
  clientModelConfigs: ['gemini-helium-medium', 'gemini-helium-high', 'gemini-4-neon-high'].map((modelId, i) => ({ modelId, modelOrAlias: { model: `MODEL_PLACEHOLDER_M${500 + i}` } })),
};
const sentModels = () => fake.callsTo('SendUserCascadeMessage').map((c) => c.body.cascadeConfig?.plannerConfig?.requestedModel?.model ?? null);

test('routing: when Antigravity takes a model per message, a harder turn switches model in the same conversation', async () => {
  fake.options.modelConfigs = MODEL_CONFIGS;
  const bot = makeBot();
  const first = await turn(bot, 'r2b', 'open Spotify #scenario:reply');
  assert.equal(first.model, 'gemini-helium-medium');
  const hard = await turn(bot, 'r2b', 'why does my build fail with this stack trace? #scenario:reply');
  assert.equal(hard.reused, true, 'no new conversation, no history pasted in');
  assert.equal(hard.conversationId, first.conversationId);
  assert.equal(hard.model, 'gemini-4-neon-high');
  assert.equal(hard.routing?.switched, true);
  assert.deepEqual(sentModels().slice(-2), ['MODEL_PLACEHOLDER_M500', 'MODEL_PLACEHOLDER_M502'], 'every message carries its model');
  const again = await turn(bot, 'r2b', 'thanks #scenario:reply');
  assert.equal(again.conversationId, first.conversationId);
  assert.equal(again.routing?.switched ?? false, false);
  assert.equal(sentModels().at(-1), 'MODEL_PLACEHOLDER_M502', 'the model is sent again: it lasts one message');
});

test('routing: a correction in a per-message-model Antigravity stays in the conversation and still counts', async () => {
  fake.options.modelConfigs = MODEL_CONFIGS;
  const bot = makeBot();
  const first = await turn(bot, 'r3b', 'list the apps that are running #scenario:reply');
  const fixed = await turn(bot, 'r3b', "that's wrong, include background apps #scenario:reply");
  assert.equal(fixed.routing?.escalated, true);
  assert.equal(fixed.model, 'gemini-helium-high');
  assert.equal(fixed.conversationId, first.conversationId);
  assert.equal(bot.getSession('r3b')?.escalations, 1);
});

test('routing: a correction moves the thread one rung up and is counted', async () => {
  const bot = makeBot();
  await turn(bot, 'r3', 'list the apps that are running #scenario:reply');
  const fixed = await turn(bot, 'r3', "that's wrong, include background apps #scenario:reply");
  assert.equal(fixed.routing?.escalated, true);
  assert.equal(fixed.model, 'gemini-helium-high');
  assert.equal(bot.getSession('r3')!.escalations, 1);
});

test('routing: answering a held approval never switches models', async () => {
  const bot = makeBot();
  const held = await turn(bot, 'r4', 'reply to bob #scenario:sendmail');
  assert.ok(held.approval);
  const creates = createdModels().length;
  const res = await turn(bot, 'r4', 'no, that is wrong, save a draft instead');
  assert.equal(createdModels().length, creates, 'no new conversation');
  assert.equal(res.routing, null);
});

test('routing: a pinned model in settings turns routing off', async () => {
  const bot = makeBot({ antigravityBotModel: 'gemini-4-carbon-high' });
  const res = await turn(bot, 'r5', 'hi #scenario:reply');
  assert.equal(res.model, 'gemini-4-carbon-high');
  assert.equal(res.routing?.reason, 'Pinned model');
});

test('status reads plan usage from the quota summary and caches it for a minute', async () => {
  fake.options.quotaSummary = {
    response: {
      groups: [
        {
          displayName: 'Gemini Models',
          buckets: [
            { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.5970773, resetTime: '2026-12-08T06:53:46Z' },
            { bucketId: 'gemini-5h', window: '5h', remainingFraction: 1, resetTime: '2026-12-03T20:51:34Z' },
          ],
        },
      ],
    },
  };
  try {
    const bot = makeBot();
    const status = await bot.status();
    assert.equal(status.connected, true);
    assert.equal(status.planUsage?.source, 'summary');
    assert.equal(status.planUsage?.usedPercent, 40.3);
    assert.equal(status.planUsage?.remainingPercent, 59.7);
    assert.equal(status.planUsage?.plan, 'Pro');
    assert.equal(status.planUsage?.pools[0]?.windows[1]?.label, '5 hour');
    const calls = fake.callsTo('RetrieveUserQuotaSummary').length;
    await bot.status();
    assert.equal(fake.callsTo('RetrieveUserQuotaSummary').length, calls);
  } finally {
    fake.options.quotaSummary = undefined;
  }
});

test('status falls back to GetUserStatus when the quota summary is down', async () => {
  fake.options.quotaSummary = 'fail';
  fake.options.userStatus = {
    userStatus: {
      planStatus: { planInfo: { planName: 'Pro' } },
      cascadeModelConfigData: {
        clientModelConfigs: [
          { modelId: 'gemini-4-neon-high', quotaInfo: { remainingFraction: 0.25, resetTime: '2026-12-04T00:00:00Z' } },
        ],
      },
    },
  };
  try {
    const bot = makeBot();
    const status = await bot.status();
    assert.equal(status.planUsage?.source, 'user_status');
    assert.equal(status.planUsage?.usedPercent, 75);
    assert.equal(status.planUsage?.pools[0]?.windows[0]?.label, 'Quota');
    assert.equal(status.planUsage?.plan, 'Pro');
  } finally {
    fake.options.quotaSummary = undefined;
    fake.options.userStatus = undefined;
  }
});

// ---- saying something while it works ----

test('what a bot says before its first tool call shows at once and is never the answer', async () => {
  const shown: [string, boolean | undefined][] = [];
  const res = await turn(makeBot(), 'u1', 'why did it fail #scenario:saysfirst', { userWaiting: true, onText: (text, update) => void shown.push([text, update]) });
  assert.deepEqual(shown, [["I'll look at the failed runs first.", true], ['A setting is missing.', false]]);
  assert.equal(res.text, 'A setting is missing.');
});

test('an update followed by silence is not an answer: the bot is asked for one', async () => {
  const res = await turn(makeBot(), 'u2', 'why did it fail #scenario:onlyupdate', { userWaiting: true });
  assert.ok(!/Looking now/.test(res.text));
  assert.ok(res.text);
  assert.match(JSON.stringify(fake.callsTo('SendUserCascadeMessage').at(-1)!.body), /seen no answer to it/);
});

test('a long job that stops without a word still ends in an answer', async () => {
  const bot = makeBot();
  const landed: LandedEvent[] = [];
  bot.on('work-landed', (e) => landed.push(e));
  const res = await turn(bot, 'u3', 'check it all #scenario:longsilent', { userWaiting: true, turnTimeoutMs: 200 });
  assert.equal(res.pending, true);
  assert.match(res.text, /^This one takes a while\.\n\n.*I'll message you here/s);
  const ev = await waitFor(() => landed.find((e) => e.threadKey === 'u3'));
  bot.stopInbox();
  assert.ok(ev.text);
  assert.match(JSON.stringify(fake.callsTo('SendUserCascadeMessage').at(-1)!.body), /seen no answer to it/);
});

test('a long job that never answers, even when asked, says so once', async () => {
  const bot = makeBot();
  const landed: LandedEvent[] = [];
  bot.on('work-landed', (e) => landed.push(e));
  await turn(bot, 'u4', 'check it all #scenario:longsilent', { userWaiting: true, turnTimeoutMs: 200 });
  fake.options.nextScenario = 'quiet';
  try {
    const ev = await waitFor(() => landed.find((e) => e.threadKey === 'u4'));
    assert.match(ev.text, /No answer came back/);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(landed.filter((e) => e.threadKey === 'u4').length, 1);
  } finally {
    bot.stopInbox();
    fake.options.nextScenario = null;
  }
});
