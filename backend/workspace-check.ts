/**
 * Google Workspace coverage: are Antigravity's Workspace programs (gmail, gcalendar, gdrive, gdocs,
 * gsheets) there, signed in, and do they have the commands the "Real requests" jobs need?
 *
 * The local check is free: it looks for the binaries, runs `auth status` (local, no network) and reads
 * `readonly --help` / `mutate --help`. Inside Antigravity's terminal the programs use Antigravity's
 * Google sign-in, which a plain shell may not see, so there is also an opt-in check that asks one
 * fast-model turn to run `auth status` there. That reply is parsed, never followed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { firstJsonObject, type Ask } from './ask.ts';
import { runFile, type Run } from './mail-source.ts';

export type ServiceId = 'gmail' | 'gcalendar' | 'gdrive' | 'gdocs' | 'gsheets';

interface ServiceSpec {
  id: ServiceId;
  label: string;
  /** Commands the landing page jobs use: reading, and acting (each acting one still asks first). */
  needs: { readonly: string[]; mutate: string[] };
}

export const SERVICES: readonly ServiceSpec[] = Object.freeze([
  { id: 'gmail', label: 'Gmail', needs: { readonly: ['search', 'read', 'threads'], mutate: ['send', 'reply', 'create-draft'] } },
  { id: 'gcalendar', label: 'Calendar', needs: { readonly: ['today', 'events', 'freebusy'], mutate: ['create', 'update'] } },
  { id: 'gdrive', label: 'Drive', needs: { readonly: ['search', 'ls', 'download'], mutate: ['upload', 'mkdir', 'mv'] } },
  { id: 'gdocs', label: 'Docs', needs: { readonly: ['read', 'info'], mutate: ['create', 'append', 'replace'] } },
  { id: 'gsheets', label: 'Sheets', needs: { readonly: ['read', 'list-sheets'], mutate: ['create', 'write', 'append'] } },
]);

export type ServiceState = 'ready' | 'signed-out' | 'missing-commands' | 'not-installed' | 'error';
/** Where sign-in was confirmed: this computer's shell, inside Antigravity, or nowhere yet. */
export type SignedInVia = 'shell' | 'antigravity' | null;

export interface ServiceStatus {
  id: ServiceId;
  label: string;
  state: ServiceState;
  signedInVia: SignedInVia;
  missing: string[];
  /** The next step, in words. Empty when ready. */
  next: string;
}

export interface WorkspaceReport {
  checkedAt: string;
  via: 'local' | 'antigravity';
  /** Plan tokens the check used (0 for the local check). */
  tokens: number;
  services: ServiceStatus[];
}

export const defaultBinDir = () => path.join(os.homedir(), '.gemini', 'antigravity', 'bin');
const exeName = (id: ServiceId) => (process.platform === 'win32' ? `${id}.exe` : id);
const NOT_SIGNED_IN = /not (logged|signed) in|no (credentials|token)|login required|unauthenticated/i;

/** Command names listed in a `--help` page (the first word of each indented line). */
export function helpCommands(help: string): Set<string> {
  const out = new Set<string>();
  for (const line of help.split(/\r?\n/)) {
    const m = /^\s{2,}([a-z][a-z0-9-]*)(\s|$)/.exec(line);
    if (m) out.add(m[1]);
  }
  return out;
}

function nextStep(s: Pick<ServiceStatus, 'state' | 'label' | 'missing'>, id: ServiceId): string {
  switch (s.state) {
    case 'ready':
      return '';
    case 'not-installed':
      return `Antigravity's ${s.label} tool is not on this computer. Update Antigravity, then check again.`;
    case 'missing-commands':
      return `This ${s.label} tool lacks ${s.missing.join(', ')}. Update Antigravity, then check again.`;
    case 'signed-out':
      return `Sign in once: run \`${id} auth login\` in Antigravity's terminal, or try "Check through Antigravity".`;
    default:
      return `Could not run ${s.label}'s tool. Check again; if it keeps failing, reinstall Antigravity.`;
  }
}

/** The free check: binaries, local sign-in state, needed commands. */
export async function checkWorkspaceLocal({ binDir = defaultBinDir(), run = runFile }: { binDir?: string; run?: Run } = {}): Promise<WorkspaceReport> {
  const services = await Promise.all(
    SERVICES.map(async (spec): Promise<ServiceStatus> => {
      const exe = path.join(binDir, exeName(spec.id));
      const base = { id: spec.id, label: spec.label, signedInVia: null as SignedInVia, missing: [] as string[] };
      const done = (st: Omit<ServiceStatus, 'next'>): ServiceStatus => ({ ...st, next: nextStep(st, spec.id) });
      if (!fs.existsSync(exe)) return done({ ...base, state: 'not-installed' });
      try {
        const [ro, mu, auth] = await Promise.all([
          run(exe, ['readonly', '--help'], 10_000),
          run(exe, ['mutate', '--help'], 10_000),
          run(exe, ['auth', 'status'], 10_000),
        ]);
        const have = { readonly: helpCommands(`${ro.stdout}\n${ro.stderr}`), mutate: helpCommands(`${mu.stdout}\n${mu.stderr}`) };
        if (!have.readonly.size && !have.mutate.size) return done({ ...base, state: 'error' });
        const missing = (['readonly', 'mutate'] as const).flatMap((g) => spec.needs[g].filter((c) => !have[g].has(c)).map((c) => `${g} ${c}`));
        if (missing.length) return done({ ...base, state: 'missing-commands', missing });
        const authText = `${auth.stdout}\n${auth.stderr}`;
        const signedIn = auth.code === 0 && !NOT_SIGNED_IN.test(authText) && /logged in|signed in|authenticated/i.test(authText);
        return done({ ...base, state: signedIn ? 'ready' : 'signed-out', signedInVia: signedIn ? 'shell' : null });
      } catch {
        return done({ ...base, state: 'error' });
      }
    })
  );
  return { checkedAt: new Date().toISOString(), via: 'local', tokens: 0, services };
}

/** The prompt for the opt-in check inside Antigravity. */
export function workspaceCheckPrompt(binDir = defaultBinDir()): string {
  const lines = SERVICES.map((s) => `- ${path.join(binDir, exeName(s.id))} auth status`);
  return [
    'Run each of these commands in your terminal and look only at whether it says you are signed in. Do not run anything else and do not change anything.',
    ...lines,
    `Reply with only a JSON object: {${SERVICES.map((s) => `"${s.id}": true|false`).join(', ')}} where true means that command said you are signed in.`,
  ].join('\n');
}

/** Reads the reply to workspaceCheckPrompt: only booleans for the five known ids count. */
export function parseSignedIn(text: string): Partial<Record<ServiceId, boolean>> | null {
  const obj = firstJsonObject(text);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const out: Partial<Record<ServiceId, boolean>> = {};
  for (const s of SERVICES) {
    const v = (obj as Record<string, unknown>)[s.id];
    if (typeof v === 'boolean') out[s.id] = v;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * The opt-in check: the local one, then one fast-model turn that runs `auth status` inside
 * Antigravity for any service the local shell does not see as signed in.
 */
export async function checkWorkspaceThroughAntigravity(
  ask: Ask,
  projectId: string,
  { binDir = defaultBinDir(), run = runFile }: { binDir?: string; run?: Run } = {}
): Promise<WorkspaceReport> {
  const local = await checkWorkspaceLocal({ binDir, run });
  if (!local.services.some((s) => s.state === 'signed-out')) return local;
  const res = await ask({ projectId, threadKey: `workspace-check:${projectId}`, prompt: workspaceCheckPrompt(binDir) });
  const seen = parseSignedIn(res.text);
  if (!seen) throw new Error("Antigravity's answer to the sign-in check was not readable. Try again.");
  const services = local.services.map((s): ServiceStatus => {
    if (s.state !== 'signed-out' || seen[s.id] !== true) return s;
    return { ...s, state: 'ready', signedInVia: 'antigravity', next: '' };
  });
  return { checkedAt: new Date().toISOString(), via: 'antigravity', tokens: res.tokens, services };
}
