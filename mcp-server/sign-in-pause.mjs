/**
 * While a "Sign in once" card waits (shared/sign-in.ts), no bot may see or control the screen: the
 * person is typing a password and maybe a code. Nimbus writes a small file when the card appears and
 * removes it when they press I'm signed in or Skip, or send anything in that chat. Every permission
 * gate (the bot hook, the Hub, the OS-control server) reads it and refuses computer.* actions.
 *
 * A pause always ends on its own after PAUSE_MS, so a crash can never leave the screen locked.
 */
import fs from 'node:fs';
import path from 'node:path';

export const PAUSE_FILE = 'sign-in-pause.json';
export const PAUSE_MS = 20 * 60 * 1000;

/** The active pause, or null when there is none, it ran out, or the file is unreadable. */
export function readSignInPause(dataDir, now = Date.now()) {
  if (!dataDir) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dataDir, PAUSE_FILE), 'utf8'));
    const until = Date.parse(raw?.until);
    if (!Number.isFinite(until) || until <= now) return null;
    const site = String(raw.site || '').slice(0, 40) || 'a site';
    return { site, threadId: String(raw.threadId || ''), until: new Date(until).toISOString() };
  } catch {
    return null;
  }
}

/** Starts (or restarts) the pause for one chat's sign-in. */
export function startSignInPause(dataDir, { site, threadId }, now = Date.now()) {
  const body = { site: String(site || '').slice(0, 40), threadId: String(threadId || ''), startedAt: new Date(now).toISOString(), until: new Date(now + PAUSE_MS).toISOString() };
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, PAUSE_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(body), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return body;
}

/** Ends the pause. With a threadId, only that chat's pause ends. Returns true when one was removed. */
export function endSignInPause(dataDir, threadId) {
  const file = path.join(dataDir, PAUSE_FILE);
  if (threadId) {
    const cur = readSignInPause(dataDir);
    if (cur && cur.threadId && cur.threadId !== threadId) return false;
  }
  try {
    fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}
