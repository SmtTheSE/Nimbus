#!/usr/bin/env node
/**
 * Antigravity PreToolUse hook for Nimbus device permissions and the approval gate (installed into
 * ~/.gemini/config/hooks.json only when the user turns the gate on, matching every tool).
 * Reads the hook payload on stdin, prints the decision JSON.
 *
 * Only the bot's own conversations are gated; any other conversation gets "no opinion" ({} for the
 * app, empty output for the headless engine), so the user's own Antigravity work is never blocked. For a bot conversation:
 *   - an internal error means "ask" (fail safe),
 *   - an unreadable permissions file means Never for everything (fail closed, with the reason).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { HookPayload, HookState } from '../backend/antigravity-bot/approvals.ts';
import { defaultDataDir, loadPolicy, audit } from '../mcp-server/permissions.mjs';
import { hookReplyText } from '../backend/antigravity-bot/hook-reply.ts';

// This runs before every tool in every Antigravity conversation: decide "not ours" with plain file
// reads, and load the rule engine only for the bot's own conversations.
const owns = (state: HookState, id: string | undefined): boolean => !!id && Object.values(state.sessions || {}).some((s) => s.conversationId === id);

/** Allowed calls worth a line in the audit log (everything denied or asked is always logged). */
const AUDIT_ALLOWED = /^(mail|messages|computer)\./;

function respond(text: string): void {
  if (text) process.stdout.write(text);
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d: string) => (input += d));
process.stdin.on('end', async () => {
  const dataDir = defaultDataDir();
  let payload: HookPayload = {};
  let state: HookState = {};
  // "No opinion" is {} for the app and nothing at all for the headless engine, which reads {} as deny
  const noOpinion = () => respond(hookReplyText(payload.artifactDirectoryPath || payload.transcriptPath ? payload : input, null));
  try {
    payload = JSON.parse(input || '{}') as HookPayload;
  } catch {
    return noOpinion();
  }
  const stateFile = path.join(dataDir, 'antigravity-bot.json');
  try {
    state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as HookState;
  } catch {
    try {
      state = JSON.parse(fs.readFileSync(`${stateFile}.bak`, 'utf8')) as HookState; // the last good copy
    } catch {
      return noOpinion(); // no bot state: not a bot conversation
    }
  }
  if (!owns(state, payload.conversationId)) return noOpinion();

  try {
    const { hookVerdict } = await import('../backend/antigravity-bot/approvals.ts');
    const { frontAppNameSync } = await import('../mcp-server/computer-use.mjs');
    const policy = loadPolicy(dataDir);
    const v = hookVerdict(payload, state, policy.modes, { dataDir, frontApp: () => frontAppNameSync() });
    if (v && (v.decision !== 'allow' || (v.key && AUDIT_ALLOWED.test(v.key)) || v.code === 'rule:allow' || v.code === 'standing')) {
      audit(dataDir, { source: 'hook', conversationId: payload.conversationId, tool: payload.toolCall?.name, decision: v.decision, code: v.code, key: v.key, target: v.target });
    }
    const note = policy.error ? ` (Nimbus permissions are locked because ${policy.error}.)` : '';
    return respond(hookReplyText(payload, v, note));
  } catch (caught) {
    const err = caught instanceof Error ? caught : new Error(String(caught));
    return respond(JSON.stringify({ decision: 'force_ask', reason: `Nimbus permission check failed (${err.message}); asking to be safe.` }));
  }
});
