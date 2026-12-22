import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Steps run after a permission prompt is denied; a function receives the user's deny instruction. */
export type DeniedSteps = ScenarioStep[] | ((instruction: string) => ScenarioStep[]);

export interface ScriptedToolCall {
  name: string;
  args?: Record<string, unknown>;
}

/** A model turn: optional text, tool calls, and an error status. */
export interface PlannerStep {
  planner: { content?: string | null; tools?: ScriptedToolCall[]; status?: string; error?: string };
}
/** Tool output (MODEL GENERIC). */
export interface ToolStep {
  tool: { content?: string; status?: string };
}
/** SYSTEM_MESSAGE wake-up. */
export interface SystemStep {
  system: string;
}
/** Pause while RUNNING. */
export interface WaitStep {
  wait: number;
}
/** RUNNING -> IDLE (end of turn). */
export interface IdleStep {
  idle: true;
}
/** Stop here and stay RUNNING (e.g. waiting on ask_question). */
export interface HoldStep {
  hold: true;
}
/** Later, in the background: run more steps (RUNNING again). */
export interface AfterStep {
  after: number;
  steps: ScenarioStep[];
}
/** A shell command, gated by the PreToolUse hook. */
export interface CommandStep {
  command: string;
  description?: string;
  allowed?: ScenarioStep[];
  denied?: DeniedSteps;
}
/** An MCP tool call no grant covers: always held for permission. */
export interface McpStep {
  mcp: string;
  description?: string;
  allowed?: ScenarioStep[];
  denied?: DeniedSteps;
}

export type ScenarioStep = PlannerStep | ToolStep | SystemStep | WaitStep | IdleStep | HoldStep | AfterStep | CommandStep | McpStep;

/** A scenario is a fixed list of steps, or built from the prompt text. */
export type Scenario = ScenarioStep[] | ((prompt: string) => ScenarioStep[]);

/** What the fake sends the approval hook, shaped like Antigravity's PreToolUse payload. */
export interface HookPayload {
  conversationId: string;
  hookEventName?: string;
  toolCall: { id?: string; name: string; args: Record<string, unknown> };
  stepIdx?: number;
}

/** The hook's answer (an empty object means "no opinion"). */
export interface HookVerdict {
  decision?: string;
  reason?: string;
}

export interface FakeOptions {
  failFollowUp: boolean;
  nextScenario: string | null;
  hook?: (payload: HookPayload) => Promise<HookVerdict>;
  /** Awaited before GetConversation answers, so a test can let the run move on between two reads. */
  beforeRunState?: (conv: FakeConversation) => Promise<void>;
  /** RetrieveUserQuotaSummary body. 'fail' answers 503 so the bot falls back to GetUserStatus. */
  quotaSummary?: unknown;
  /** GetCascadeModelConfigData body: models a message can be switched to. Unset answers 404, like an older Antigravity. */
  modelConfigs?: unknown;
  /** Replaces the default GetUserStatus body when a test needs quota fractions. */
  userStatus?: unknown;
}

/** A step held as WAITING until HandleCascadeUserInteraction answers it. */
interface HeldStep {
  command: string;
  action?: 'mcp' | 'command';
  description?: string;
  allowed?: ScenarioStep[];
  denied?: DeniedSteps;
}

interface Waiting {
  stepIndex: number;
  step: HeldStep;
  token: symbol;
}

export interface FakeConversation {
  id: string;
  trajectoryId: string;
  runState: 'RUN_STATE_IDLE' | 'RUN_STATE_RUNNING';
  nextStep: number;
  token: symbol | null;
  model: unknown;
  tags: unknown;
  permissions: unknown;
  waiting: Waiting | null;
  allowedForConversation?: Set<string>;
}

export interface RecordedCall {
  method: string;
  // Raw Connect JSON request from the bot; tests poke into it freely.
  body: any;
}

export interface FakeAntigravity {
  home: string;
  address: string;
  csrfToken: string;
  calls: RecordedCall[];
  options: FakeOptions;
  convs: Map<string, FakeConversation>;
  ran: string[];
  callsTo(method: string): RecordedCall[];
  close(): Promise<void>;
}

export interface FakeAntigravityOptions {
  scenarios?: Record<string, Scenario>;
  stepMs?: number;
}

/**
 * A stand-in for Antigravity's local language server, for tests. It speaks the same Connect
 * HTTP+JSON API (ConversationService + the LanguageServerService calls the bot uses) and writes
 * the same transcript.jsonl files, driven by scripted scenarios instead of a real model.
 *
 * A prompt picks its scenario with a tag like `#scenario:reply`. Scenario steps:
 *   { planner: { content?, tools?: [{name, args}], status?, error? } }
 *   { tool: { content, status? } }      tool output (MODEL GENERIC)
 *   { system: 'text' }                  SYSTEM_MESSAGE wake-up
 *   { wait: ms }                        pause while RUNNING
 *   { idle: true }                      RUNNING -> IDLE (end of turn)
 *   { hold: true }                      stop here and stay RUNNING (e.g. waiting on ask_question)
 *   { after: ms, steps: [...] }         later, in the background: run more steps (RUNNING again)
 *   { command: 'gmail mutate send ...', allowed: [...], denied: [...] }
 *                                       run a shell command. If the conversation's permissionsConfig
 *                                       says `ask` for it (and not `allow`), Antigravity holds the step
 *                                       as WAITING until HandleCascadeUserInteraction answers; then
 *                                       `allowed` or `denied` steps run. Unguarded commands just run.
 */
export async function startFakeAntigravity({ scenarios = {}, stepMs = 15 }: FakeAntigravityOptions = {}): Promise<FakeAntigravity> {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'fake-antigravity-'));
  let closed = false;
  const csrfToken = crypto.randomBytes(8).toString('hex');
  const convs = new Map<string, FakeConversation>();
  const calls: RecordedCall[] = [];
  const options: FakeOptions = { failFollowUp: false, nextScenario: null };
  const ran: string[] = []; // commands that actually executed (the thing the approval gate must protect)
  let seq = 0;

  const transcriptFile = (id: string): string => path.join(home, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');

  async function append(conv: FakeConversation, entry: Record<string, unknown>): Promise<void> {
    const line = { step_index: conv.nextStep++, created_at: new Date().toISOString(), status: 'DONE', ...entry };
    if (closed) return; // a turn still playing must not write into the folder being removed
    await fs.appendFile(transcriptFile(conv.id), JSON.stringify(line) + '\n');
  }

  async function runSteps(conv: FakeConversation, steps: ScenarioStep[], token: symbol): Promise<void> {
    for (const s of steps) {
      if (conv.token !== token) return; // cancelled or superseded
      if ('wait' in s && s.wait) {
        await sleep(s.wait);
        continue;
      }
      if ('hold' in s && s.hold) return;
      if ('idle' in s && s.idle) {
        conv.runState = 'RUN_STATE_IDLE';
        continue;
      }
      if ('mcp' in s && s.mcp) {
        // Like real Antigravity: MCP tools no grant covers are held for permission (TYPE_DEFAULT_FALLBACK)
        conv.waiting = { stepIndex: conv.nextStep, step: { ...s, command: s.mcp, action: 'mcp' }, token };
        return;
      }
      if ('command' in s && s.command) {
        // Like real Antigravity: per-message permissionsConfig is ignored; the PreToolUse hook decides
        const verdict: HookVerdict = options.hook
          ? await options.hook({ conversationId: conv.id, hookEventName: 'PreToolUse', toolCall: { id: `call_${conv.nextStep}`, name: 'run_command', args: { CommandLine: s.command } }, stepIdx: conv.nextStep })
          : {};
        if (verdict.decision === 'deny') {
          await append(conv, { source: 'MODEL', type: 'GENERIC', status: 'ERROR', error: `permission check failed for command "${s.command}": ${verdict.reason || 'denied by hook'}` });
          await runSteps(conv, typeof s.denied === 'function' ? s.denied('') : s.denied || [], token);
          continue;
        }
        const asks = verdict.decision === 'force_ask' || (verdict.decision === 'ask' && !conv.allowedForConversation?.has(s.command.split(' ').slice(0, 3).join(' ')));
        if (asks) {
          conv.waiting = { stepIndex: conv.nextStep, step: s, token };
          return; // held: stays RUNNING, nothing is written to the transcript until someone answers
        }
        await sleep(stepMs);
        ran.push(s.command);
        await append(conv, { source: 'MODEL', type: 'RUN_COMMAND', content: `$ ${s.command}\nok` });
        await runSteps(conv, s.allowed || [], token);
        continue;
      }
      if ('after' in s && s.after) {
        setTimeout(() => {
          if (conv.token !== token) return;
          conv.runState = 'RUN_STATE_RUNNING';
          runSteps(conv, s.steps, token).catch(() => {});
        }, s.after);
        continue;
      }
      await sleep(stepMs);
      if ('planner' in s) {
        const p = s.planner;
        await append(conv, {
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: p.status || 'DONE',
          content: p.content ?? null,
          tool_calls: (p.tools || []).map((t) => ({ name: t.name, args: t.args || {} })),
          ...(p.error ? { error: p.error } : {}),
          model: 'fake-flash',
          input_tokens: 100,
          output_tokens: 10,
          cache_read_tokens: 0,
        });
      } else if ('tool' in s) {
        await append(conv, { source: 'MODEL', type: 'GENERIC', status: s.tool.status || 'DONE', content: s.tool.content || '' });
      } else if ('system' in s && s.system) {
        await append(conv, { source: 'SYSTEM', type: 'SYSTEM_MESSAGE', content: `<SYSTEM_MESSAGE>${s.system}</SYSTEM_MESSAGE>` });
      }
    }
  }

  async function userMessage(conv: FakeConversation, text: string): Promise<void> {
    conv.waiting = null;
    await append(conv, { source: 'USER_EXPLICIT', type: 'USER_INPUT', content: text });
    const name = options.nextScenario || (/ got back to you\. This is what came in/.test(text) && scenarios.passon ? 'passon' : '') || text.match(/#scenario:([\w-]+)/)?.[1] || (/My answer:/.test(text) ? 'answer' : /temporary error/.test(text) ? 'recover' : /something does not match/.test(text) ? 'looked' : 'reply');
    const scenario = scenarios[name] || scenarios.reply;
    conv.token = Symbol(name);
    conv.runState = 'RUN_STATE_RUNNING';
    runSteps(conv, typeof scenario === 'function' ? scenario(text) : scenario, conv.token).catch(() => {});
  }

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    // Raw Connect JSON request from the bot.
    const body: any = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const method = (req.url ?? '').split('/').pop() ?? '';
    calls.push({ method, body });
    const send = (status: number, data: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (req.headers['x-antigravity-csrf-token'] !== csrfToken) return send(403, { error: 'bad csrf' });

    try {
      switch (method) {
        case 'ListConversations':
          return send(200, { conversations: [...convs.values()].map((c) => ({ id: c.id })) });
        case 'CreateConversation': {
          const id = `conv-${++seq}-${crypto.randomBytes(3).toString('hex')}`;
          const conv: FakeConversation = { id, trajectoryId: `traj-${id}`, runState: 'RUN_STATE_IDLE', nextStep: 0, token: null, model: body.model, tags: body.tags, permissions: null, waiting: null };
          convs.set(id, conv);
          await fs.mkdir(path.dirname(transcriptFile(id)), { recursive: true });
          await fs.writeFile(transcriptFile(id), '');
          if (body.prompt?.[0]?.text) await userMessage(conv, body.prompt[0].text);
          return send(200, { conversation: { id } });
        }
        case 'GetConversation': {
          const conv = convs.get(body.conversationId);
          if (!conv) return send(404, { error: 'not found' });
          await options.beforeRunState?.(conv);
          return send(200, { conversation: { id: conv.id, state: { runState: conv.runState } } });
        }
        case 'UpdateConversation':
          return send(200, { conversation: { id: body.conversationId } });
        case 'SendUserCascadeMessage': {
          const conv = convs.get(body.cascadeId);
          if (!conv || (options.failFollowUp && conv.nextStep > 0)) return send(500, { error: 'cannot deliver' });
          if (body.permissionsConfig) conv.permissions = body.permissionsConfig;
          await userMessage(conv, body.items?.[0]?.text || '');
          return send(200, { cascadeId: conv.id });
        }
        case 'CancelCascadeInvocation': {
          const conv = convs.get(body.cascadeId);
          if (conv) {
            conv.token = null;
            conv.runState = 'RUN_STATE_IDLE';
          }
          return send(200, {});
        }
        case 'GetCascadeTrajectorySteps': {
          const conv = convs.get(body.cascadeId);
          if (!conv) return send(404, { error: 'not found' });
          const steps: Record<string, unknown>[] = Array.from({ length: conv.nextStep }, () => ({ type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'CORTEX_STEP_STATUS_DONE' }));
          if (conv.waiting) {
            steps.push({
              type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
              status: 'CORTEX_STEP_STATUS_WAITING',
              metadata: { sourceTrajectoryStepInfo: { trajectoryId: conv.trajectoryId, stepIndex: conv.waiting.stepIndex, cascadeId: conv.id } },
              ...(conv.waiting.step.action === 'mcp' ? {} : { runCommand: { commandLine: conv.waiting.step.command } }),
              requestedInteraction: {
                permission: {
                  resource: { action: conv.waiting.step.action || 'command', target: conv.waiting.step.command },
                  actionDescription: conv.waiting.step.description || '',
                },
              },
            });
          }
          return send(200, { steps });
        }
        case 'HandleCascadeUserInteraction': {
          const conv = convs.get(body.cascadeId);
          if (!conv) return send(400, { code: 'invalid_argument', message: 'conversation id is required' });
          const i = body.interaction || {};
          const w = conv?.waiting;
          if (!w) return send(500, { error: 'run state not found' });
          if (i.trajectoryId !== conv.trajectoryId || i.stepIndex !== w.stepIndex) return send(400, { error: 'wrong step' });
          conv.waiting = null;
          const p = i.permission || {};
          (async () => {
            if (p.allow) {
              if (p.scope === 'PERMISSION_SCOPE_CONVERSATION') (conv.allowedForConversation ||= new Set<string>()).add(w.step.command.split(' ').slice(0, 3).join(' '));
              ran.push(w.step.command);
              await append(conv, { source: 'MODEL', type: 'RUN_COMMAND', content: `$ ${w.step.command}\nok` });
              await runSteps(conv, w.step.allowed || [], w.token);
            } else {
              await append(conv, {
                source: 'MODEL',
                type: 'GENERIC',
                status: 'ERROR',
                error: `permission check failed for command "${w.step.command}": user denied permission. ${p.userDenyInstruction || ''}`,
              });
              await runSteps(conv, typeof w.step.denied === 'function' ? w.step.denied(p.userDenyInstruction || '') : w.step.denied || [], w.token);
            }
          })().catch(() => {});
          return send(200, {});
        }
        case 'GetUserStatus':
          return send(200, options.userStatus ?? { userStatus: { name: 'Test User', planName: 'Pro' } });
        case 'RetrieveUserQuotaSummary':
          if (options.quotaSummary === 'fail') return send(503, { error: 'unavailable' });
          return send(200, options.quotaSummary ?? { response: { groups: [] } });
        case 'GetCascadeModelConfigData':
          if (!options.modelConfigs) return send(404, { error: 'unknown method' });
          return send(200, options.modelConfigs);
        default:
          return send(404, { error: `unknown method ${method}` });
      }
    } catch (err) {
      return send(500, { error: (err as Error).message });
    }
  });

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const address = `127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    home,
    address,
    csrfToken,
    calls,
    options,
    convs,
    ran,
    callsTo: (method: string) => calls.filter((c) => c.method === method),
    async close() {
      closed = true;
      for (const c of convs.values()) c.token = null;
      await new Promise<void>((r) => server.close(() => r()));
      await fs.rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    },
  };
}
