/**
 * Google Workspace coverage: are Antigravity's Workspace programs (gmail, gcalendar, gdrive, gdocs,
 * gsheets) there, signed in, and do they have the commands the "Real requests" jobs need?
 *
 * The bot mostly reaches Google through accounts signed in in Nimbus itself (google-accounts.ts: its
 * os_google_read / os_google_act tools hand the program a token), so those count first: a service an
 * account in Nimbus covers, and that this bot may use, is ready whatever the shell's own sign-in says.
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
import { accountOpenTo, appIsOff, googleKey, type AccountBots } from '../shared/account-access.ts';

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

export type ServiceState = 'ready' | 'signed-out' | 'not-allowed' | 'missing-commands' | 'not-installed' | 'error';
/** Where sign-in was confirmed: a Google account in Nimbus, this computer's shell, inside Antigravity, or nowhere yet. */
export type SignedInVia = 'nimbus' | 'shell' | 'antigravity' | null;

/** Google accounts signed in in Nimbus, as one bot sees them. */
export interface NimbusGoogle {
  /** Each account's apps (plugin ids), and those of them the bot may use. */
  accounts: { email: string; apps: string[]; open: string[] }[];
  /** Installed Google plugins, and whether Nimbus found the program to run. */
  apps: { id: string; ready: boolean }[];
}

export interface ServiceStatus {
  id: ServiceId;
  label: string;
  state: ServiceState;
  signedInVia: SignedInVia;
  /** The Nimbus accounts the bot may use for this service. */
  accounts: string[];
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
      return `Add a Google account for ${s.label} in Settings → Connected apps.`;
    case 'not-allowed':
      return `Signed in in Nimbus, but not for this bot. Allow it in Settings → Connected apps.`;
    default:
      return `Could not run ${s.label}'s tool. Check again; if it keeps failing, reinstall Antigravity.`;
  }
}

/**
 * The Google accounts in Nimbus as one bot sees them, by the same rules its google tools keep: an account
 * given to the bot (or to every bot), and apps not turned off for it. No bot: only what every bot may use.
 */
export function nimbusGoogleFor(
  status: { accounts: { email: string; apps: string[] }[]; apps: { id: string; ready: boolean }[] },
  accountBots: AccountBots | undefined,
  bot: { id: string; disabledIntegrationIds?: readonly string[] } | null
): NimbusGoogle {
  return {
    apps: status.apps.map((a) => ({ id: a.id, ready: a.ready })),
    accounts: status.accounts.map((a) => ({
      email: a.email,
      apps: [...a.apps],
      open: accountOpenTo(accountBots, googleKey(a.email), bot?.id ?? null) ? a.apps.filter((id) => !appIsOff(bot?.disabledIntegrationIds, id)) : [],
    })),
  };
}

/** Lays the Nimbus accounts over what the programs themselves said. */
export function withNimbusAccounts(services: ServiceStatus[], nimbus: NimbusGoogle | undefined): ServiceStatus[] {
  if (!nimbus) return services;
  return services.map((s): ServiceStatus => {
    const open = nimbus.accounts.filter((a) => a.open.includes(s.id)).map((a) => a.email);
    const appReady = nimbus.apps.some((a) => a.id === s.id && a.ready);
    // A program that lacks commands or will not run fails for Nimbus's accounts too
    if (open.length && appReady && (s.state === 'ready' || s.state === 'signed-out' || s.state === 'not-installed')) {
      return { ...s, state: 'ready', signedInVia: 'nimbus', accounts: open, missing: [], next: '' };
    }
    if (s.state === 'signed-out' && nimbus.accounts.some((a) => a.apps.includes(s.id))) {
      const st = { ...s, state: 'not-allowed' as const };
      return { ...st, next: nextStep(st, s.id) };
    }
    return s;
  });
}

/** The free check: binaries, local sign-in state, needed commands, and the Google accounts in Nimbus. */
export async function checkWorkspaceLocal({ binDir = defaultBinDir(), run = runFile, nimbus }: { binDir?: string; run?: Run; nimbus?: NimbusGoogle } = {}): Promise<WorkspaceReport> {
  const services = await Promise.all(
    SERVICES.map(async (spec): Promise<ServiceStatus> => {
      const exe = path.join(binDir, exeName(spec.id));
      const base = { id: spec.id, label: spec.label, signedInVia: null as SignedInVia, accounts: [] as string[], missing: [] as string[] };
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
  return { checkedAt: new Date().toISOString(), via: 'local', tokens: 0, services: withNimbusAccounts(services, nimbus) };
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
  { binDir = defaultBinDir(), run = runFile, nimbus }: { binDir?: string; run?: Run; nimbus?: NimbusGoogle } = {}
): Promise<WorkspaceReport> {
  const local = await checkWorkspaceLocal({ binDir, run, nimbus });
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
