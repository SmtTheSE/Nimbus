import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
export async function startFakeAntigravity({ scenarios = {}, stepMs = 15 } = {}) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'fake-antigravity-'));
  const csrfToken = crypto.randomBytes(8).toString('hex');
  const convs = new Map();
  const calls = [];
  const options = { failFollowUp: false, nextScenario: null };
  const ran = []; // commands that actually executed (the thing the approval gate must protect)
  let seq = 0;

  const transcriptFile = (id) => path.join(home, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');

  async function append(conv, entry) {
    const line = { step_index: conv.nextStep++, created_at: new Date().toISOString(), status: 'DONE', ...entry };
    await fs.appendFile(transcriptFile(conv.id), JSON.stringify(line) + '\n');
  }

  async function runSteps(conv, steps, token) {
    for (const s of steps) {
      if (conv.token !== token) return; // cancelled or superseded
      if (s.wait) {
        await sleep(s.wait);
        continue;
      }
      if (s.hold) return;
      if (s.idle) {
        conv.runState = 'RUN_STATE_IDLE';
        continue;
      }
      if (s.mcp) {
        // Like real Antigravity: MCP tools no grant covers are held for permission (TYPE_DEFAULT_FALLBACK)
        conv.waiting = { stepIndex: conv.nextStep, step: { ...s, command: s.mcp, action: 'mcp' }, token };
        return;
      }
      if (s.command) {
        // Like real Antigravity: per-message permissionsConfig is ignored; the PreToolUse hook decides
        const verdict = options.hook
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
      if (s.after) {
        setTimeout(() => {
          if (conv.token !== token) return;
          conv.runState = 'RUN_STATE_RUNNING';
          runSteps(conv, s.steps, token).catch(() => {});
        }, s.after);
        continue;
      }
      await sleep(stepMs);
      if (s.planner) {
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
      } else if (s.tool) {
        await append(conv, { source: 'MODEL', type: 'GENERIC', status: s.tool.status || 'DONE', content: s.tool.content || '' });
      } else if (s.system) {
        await append(conv, { source: 'SYSTEM', type: 'SYSTEM_MESSAGE', content: `<SYSTEM_MESSAGE>${s.system}</SYSTEM_MESSAGE>` });
      }
    }
  }

  async function userMessage(conv, text) {
    conv.waiting = null;
    await append(conv, { source: 'USER_EXPLICIT', type: 'USER_INPUT', content: text });
    const name = options.nextScenario || text.match(/#scenario:([\w-]+)/)?.[1] || (/My answer:/.test(text) ? 'answer' : /temporary error/.test(text) ? 'recover' : 'reply');
    const scenario = scenarios[name] || scenarios.reply;
    conv.token = Symbol(name);
    conv.runState = 'RUN_STATE_RUNNING';
    runSteps(conv, typeof scenario === 'function' ? scenario(text) : scenario, conv.token).catch(() => {});
  }

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const method = req.url.split('/').pop();
    calls.push({ method, body });
    const send = (status, data) => {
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
          const conv = { id, trajectoryId: `traj-${id}`, runState: 'RUN_STATE_IDLE', nextStep: 0, token: null, model: body.model, tags: body.tags, permissions: null, waiting: null };
          convs.set(id, conv);
          await fs.mkdir(path.dirname(transcriptFile(id)), { recursive: true });
          await fs.writeFile(transcriptFile(id), '');
          if (body.prompt?.[0]?.text) await userMessage(conv, body.prompt[0].text);
          return send(200, { conversation: { id } });
        }
        case 'GetConversation': {
          const conv = convs.get(body.conversationId);
          if (!conv) return send(404, { error: 'not found' });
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
          const steps = Array.from({ length: conv.nextStep }, () => ({ type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', status: 'CORTEX_STEP_STATUS_DONE' }));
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
              if (p.scope === 'PERMISSION_SCOPE_CONVERSATION') (conv.allowedForConversation ||= new Set()).add(w.step.command.split(' ').slice(0, 3).join(' '));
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
          return send(200, { userStatus: { name: 'Test User', planName: 'Pro' } });
        default:
          return send(404, { error: `unknown method ${method}` });
      }
    } catch (err) {
      return send(500, { error: err.message });
    }
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const address = `127.0.0.1:${server.address().port}`;

  return {
    home,
    address,
    csrfToken,
    calls,
    options,
    convs,
    ran,
    callsTo: (method) => calls.filter((c) => c.method === method),
    async close() {
      for (const c of convs.values()) c.token = null;
      await new Promise((r) => server.close(r));
      await fs.rm(home, { recursive: true, force: true });
    },
  };
}
