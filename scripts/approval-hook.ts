#!/usr/bin/env node
/**
 * Antigravity PreToolUse hook for the Nimbus approval gate (installed into ~/.gemini/config/hooks.json
 * only when the user turns the gate on). Reads the hook payload on stdin, prints the decision JSON.
 *
 * Fails safe: for a Nimbus bot conversation an internal error means "ask"; for any other
 * conversation it means "no opinion", so the user's own Antigravity work is never blocked.
 */
import fs from 'node:fs';
import path from 'node:path';
import { hookDecision } from '../backend/antigravity-bot/approvals.ts';
import { getDataDir } from '../backend/store.ts';

/** The PreToolUse hook payload Antigravity writes on stdin (only the field this script reads directly). */
interface HookPayload {
  conversationId?: string;
  [key: string]: unknown;
}

/** The persisted bot state (antigravity-bot.json), as far as this script reads it. */
interface BotStateFile {
  sessions?: Record<string, { conversationId?: string }>;
  [key: string]: unknown;
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d: string) => (input += d));
process.stdin.on('end', () => {
  let payload: HookPayload = {};
  let state: BotStateFile = {};
  try {
    payload = JSON.parse(input || '{}') as HookPayload;
  } catch {
    process.stdout.write('{}');
    return;
  }
  try {
    state = JSON.parse(fs.readFileSync(path.join(getDataDir(), 'antigravity-bot.json'), 'utf8')) as BotStateFile;
  } catch {
    process.stdout.write('{}'); // no bot state: not a bot conversation
    return;
  }
  try {
    process.stdout.write(JSON.stringify(hookDecision(payload, state)));
  } catch (caught) {
    const err = caught instanceof Error ? caught : new Error(String(caught));
    const owned = Object.values(state.sessions || {}).some((s) => s.conversationId === payload.conversationId);
    process.stdout.write(JSON.stringify(owned ? { decision: 'force_ask', reason: `Nimbus approval check failed (${err.message}); asking to be safe.` } : {}));
  }
});
