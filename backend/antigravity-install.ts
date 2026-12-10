/**
 * Installs Antigravity's engine (`agy`), Google's own command-line agent that Nimbus's bots run on. It is
 * a separate download from the Antigravity app, so someone can have the app, be signed in, and still not
 * have it. Runs only when the user asks.
 *
 * Boundaries: the manifest comes from the network, so it is validated; the download must sit under Google's
 * own release folder and match the manifest's SHA-512; and the program must carry Google's code signature
 * before it is put in place. Nothing is ever overwritten.
 */
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** The release server Google's install script (antigravity.google/cli/install.sh) uses. */
const MANIFESTS = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/';
const DOWNLOADS = 'https://storage.googleapis.com/antigravity-public/antigravity-cli/';
const GOOGLE_TEAM = 'EQHXZ8M8AV';
const MAX_BYTES = 800 * 1024 * 1024;

export interface EngineManifest {
  version: string;
  url: string;
  sha512: string;
}
export interface InstallProgress {
  phase: 'downloading' | 'checking';
  /** 0 to 100; null while the size is unknown. */
  percent: number | null;
}
export interface InstallEnv {
  home?: string;
  platform?: NodeJS.Platform;
  arch?: string;
  fetch?: typeof fetch;
  /** Throws unless the file is signed by Google. */
  verify?: (file: string, platform: NodeJS.Platform) => Promise<void>;
  onProgress?: (p: InstallProgress) => void;
}

/** An error whose message is meant for the user. */
export class InstallError extends Error {}

/** Where Antigravity itself keeps the engine, and the first place Nimbus looks. */
export function engineTarget(home = os.homedir(), platform = process.platform): string {
  return path.join(home, '.gemini', 'bin', platform === 'win32' ? 'agy.exe' : 'agy');
}

/** The release manifest, or null when it is not exactly what Google publishes. */
export function parseManifest(json: unknown): EngineManifest | null {
  const m = (json ?? {}) as Record<string, unknown>;
  if (typeof m.version !== 'string' || typeof m.url !== 'string' || typeof m.sha512 !== 'string') return null;
  if (!m.url.startsWith(DOWNLOADS) || /\.\.|[\s?#\\%]/.test(m.url)) return null;
  if (!/^[0-9a-f]{128}$/i.test(m.sha512)) return null;
  return { version: m.version, url: m.url, sha512: m.sha512.toLowerCase() };
}

async function verifyGoogleSignature(file: string, platform: NodeJS.Platform): Promise<void> {
  if (platform === 'darwin') {
    await run('/usr/bin/codesign', ['--verify', '--strict', `-R=anchor apple generic and certificate leaf[subject.OU] = "${GOOGLE_TEAM}"`, file], { timeout: 60_000 });
    return;
  }
  // The path goes through the environment, never into the script
  const script = '$s = Get-AuthenticodeSignature -LiteralPath $env:NIMBUS_CHECK_FILE; if ($s.Status -ne "Valid" -or $s.SignerCertificate.Subject -notmatch "(^|, )O=Google LLC(,|$)") { exit 1 }';
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 120_000, windowsHide: true, env: { ...process.env, NIMBUS_CHECK_FILE: file } });
}

const OFFLINE = 'Nimbus could not download the engine from Google. Check your internet connection, then try again.';

async function install(env: InstallEnv): Promise<string> {
  const platform = env.platform ?? process.platform;
  const arch = (env.arch ?? process.arch) === 'arm64' ? 'arm64' : 'amd64';
  const f = env.fetch ?? fetch;
  const target = engineTarget(env.home, platform);
  if (fs.existsSync(target)) return target;
  if (platform !== 'darwin' && platform !== 'win32') throw new InstallError('Nimbus can install the engine on Mac and Windows only.');

  const manifestRes = await f(`${MANIFESTS}${platform === 'win32' ? 'windows' : 'darwin'}_${arch}.json`, { redirect: 'error', signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!manifestRes?.ok) throw new InstallError(OFFLINE);
  const manifest = parseManifest(await manifestRes.json().catch(() => null));
  if (!manifest) throw new InstallError('Google changed how the engine is downloaded, so Nimbus stopped to be safe. Use Google’s install guide instead.');

  const dir = path.dirname(target);
  fs.mkdirSync(dir, { recursive: true });
  const work = fs.mkdtempSync(path.join(dir, '.nimbus-install-'));
  try {
    const packed = manifest.url.endsWith('.tar.gz');
    const file = path.join(work, packed ? 'engine.tar.gz' : path.basename(target));
    const res = await f(manifest.url, { redirect: 'error', signal: AbortSignal.timeout(60 * 60_000) }).catch(() => null);
    if (!res?.ok || !res.body) throw new InstallError(OFFLINE);
    const total = Number(res.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha512');
    let bytes = 0;
    let shown = -1;
    const body = Readable.fromWeb(res.body as never);
    body.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      hash.update(chunk);
      if (bytes > MAX_BYTES) body.destroy(new Error('too large'));
      const percent = total ? Math.min(100, Math.floor((bytes / total) * 100)) : null;
      if (percent !== null && percent === shown) return;
      if (percent === null && shown === -2) return;
      shown = percent ?? -2;
      env.onProgress?.({ phase: 'downloading', percent });
    });
    await pipeline(body, fs.createWriteStream(file, { mode: 0o600 })).catch((err: NodeJS.ErrnoException) => {
      throw new InstallError(err.code === 'ENOSPC' ? 'There is not enough free space on this computer. Free up about 1 GB, then try again.' : OFFLINE);
    });
    env.onProgress?.({ phase: 'checking', percent: null });
    if (hash.digest('hex') !== manifest.sha512) throw new InstallError('The download was damaged on the way, so Nimbus deleted it. Try again.');

    let program = file;
    if (packed) {
      await run('/usr/bin/tar', ['-xzf', file, '-C', work, 'antigravity'], { timeout: 120_000 });
      program = path.join(work, 'antigravity');
      if (!fs.lstatSync(program).isFile()) throw new InstallError('The download was not what Nimbus expected, so it was deleted.');
    }
    await (env.verify ?? verifyGoogleSignature)(program, platform).catch(() => {
      throw new InstallError('Nimbus could not confirm the download came from Google, so it was deleted. Try again, or use Google’s install guide.');
    });
    fs.chmodSync(program, 0o755);
    // Antigravity may have put its own copy there meanwhile: keep that one
    if (!fs.existsSync(target)) fs.renameSync(program, target);
    return target;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

let installing: Promise<string> | null = null;

/** Installs the engine and returns its path. Calls made while one is running share it. */
export function installEngine(env: InstallEnv = {}): Promise<string> {
  installing ||= install(env)
    .catch((err: NodeJS.ErrnoException) => {
      console.warn('[antigravity] engine install failed:', err.message);
      if (err instanceof InstallError) throw err;
      if (err.code === 'ENOSPC') throw new InstallError('There is not enough free space on this computer. Free up about 1 GB, then try again.');
      if (err.code === 'EACCES' || err.code === 'EPERM') throw new InstallError('Nimbus is not allowed to write to the .gemini folder in your home folder. Check its permissions, then try again.');
      throw new InstallError('The engine could not be installed. Try again, or use Google’s install guide.');
    })
    .finally(() => {
      installing = null;
    });
  return installing;
}
