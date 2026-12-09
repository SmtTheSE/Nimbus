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

function activePauses(dataDir, now) {
  if (!dataDir) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dataDir, PAUSE_FILE), 'utf8'));
    const records = Array.isArray(raw?.pauses) ? raw.pauses : [raw]; // older releases stored one pause
    return records.flatMap((entry) => {
      const until = Date.parse(entry?.until);
      if (!Number.isFinite(until) || until <= now) return [];
      return [{ site: String(entry.site || '').slice(0, 40) || 'a site', threadId: String(entry.threadId || ''), until: new Date(until).toISOString() }];
    });
  } catch {
    return [];
  }
}

/** The most recent active pause is used to explain the computer lock. */
export function readSignInPause(dataDir, now = Date.now()) {
  return activePauses(dataDir, now).at(-1) ?? null;
}

function writePauses(dataDir, pauses) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, PAUSE_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ pauses }), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Starts (or restarts) the pause for one chat's sign-in. */
export function startSignInPause(dataDir, { site, threadId }, now = Date.now()) {
  const body = { site: String(site || '').slice(0, 40), threadId: String(threadId || ''), startedAt: new Date(now).toISOString(), until: new Date(now + PAUSE_MS).toISOString() };
  const others = activePauses(dataDir, now).filter((pause) => pause.threadId !== body.threadId);
  writePauses(dataDir, [...others, body]);
  return body;
}

/** Ends the matching pause without clearing any other chat's computer lock. */
export function endSignInPause(dataDir, threadId) {
  const file = path.join(dataDir, PAUSE_FILE);
  try {
    const pauses = activePauses(dataDir, Date.now());
    const remaining = threadId ? pauses.filter((pause) => pause.threadId !== threadId) : [];
    if (threadId && remaining.length === pauses.length) return false;
    if (remaining.length) writePauses(dataDir, remaining);
    else fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}
