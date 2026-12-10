/**
 * Updates from GitHub Releases. Checks the latest stable release, and downloads the installer for
 * this platform only after checking it against the release's SHA256SUMS.txt. No install happens
 * here: the caller opens the verified file and the OS installer does the rest.
 *
 * Boundaries: the release JSON comes from the network, so every field is validated before use, and
 * a download URL must sit under the repository's own releases path.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const REPO = 'SmtTheSE/Nimbus';
export const RELEASES_API = `https://api.github.com/repos/${REPO}/releases/latest`;
export const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;
const SUMS_NAME = 'SHA256SUMS.txt';
const MAX_INSTALLER_BYTES = 600 * 1024 * 1024;

export interface ReleaseAsset {
  name: string;
  url: string;
  size: number;
}
export interface Release {
  version: string;
  tag: string;
  page: string;
  assets: ReleaseAsset[];
}
export type UpdateStatus =
  | { state: 'current'; version: string; checkedAt: string }
  | { state: 'available'; version: string; latest: string; page: string; file: string | null; checkedAt: string }
  /** Downloading and checking the new version in the background. */
  | { state: 'downloading'; version: string; latest: string; page: string; checkedAt: string }
  /** Downloaded, checked and unpacked: one restart puts it in place. */
  | { state: 'ready'; version: string; latest: string; page: string; checkedAt: string; asksAgain?: boolean }
  | { state: 'error'; version: string; error: string; checkedAt: string };

export interface UpdateEnv {
  /** Where the release JSON and assets come from; tests point these at a local server. */
  api?: string;
  prefix?: string;
  fetch?: typeof fetch;
  platform?: NodeJS.Platform;
  arch?: string;
}

/** "1.2.3" or "v1.2.3" to [1,2,3]; null for anything else (pre-releases are never offered). */
export function parseVersion(v: unknown): [number, number, number] | null {
  const m = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(v ?? '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** >0 when a is newer than b. NaN when either is not a plain version. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return NaN;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** The installer built for this platform (see artifactName in electron-builder.base.yml). */
export function installerName(platform: NodeJS.Platform, arch: string): string | null {
  if (platform === 'darwin') return arch === 'arm64' || arch === 'x64' ? `Nimbus-mac-${arch}.dmg` : null;
  if (platform === 'win32') return arch === 'x64' ? 'Nimbus-win-x64.exe' : null;
  return null;
}

/**
 * The file a restart-to-update uses: the zip of the app on macOS (unpacked and swapped in place),
 * the setup exe on Windows (run silently). Null where Nimbus cannot update itself.
 */
export function selfUpdateFileName(platform: NodeJS.Platform, arch: string): string | null {
  if (platform === 'darwin') return arch === 'arm64' || arch === 'x64' ? `Nimbus-mac-${arch}.zip` : null;
  if (platform === 'win32') return installerName(platform, arch);
  return null;
}

/** The .app bundle a macOS executable runs from, or null (a dev run, or not inside a bundle). */
export function appBundleOf(exePath: string): string | null {
  const m = /^(.*\/[^/]+\.app)\/Contents\/MacOS\/[^/]+$/.exec(exePath);
  if (!m || m[1].includes('/node_modules/')) return null;
  return m[1];
}

/** One shell word, safe whatever the path holds. */
export function shQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * The macOS restart-to-update script: waits for Nimbus (pid) to quit, moves the running app aside,
 * moves the checked new app into its place, and opens it. If the swap fails, the old app goes back,
 * so Nimbus always opens again.
 */
export function macSwapScript(input: { pid: number; app: string; staged: string; backup: string }): string {
  const app = shQuote(input.app);
  const staged = shQuote(input.staged);
  const backup = shQuote(input.backup);
  return [
    '#!/bin/sh',
    `pid=${Math.floor(input.pid)}`,
    'i=0',
    'while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 240 ]; do sleep 0.5; i=$((i+1)); done',
    `rm -rf ${backup}`,
    `if mv ${app} ${backup}; then`,
    `  if mv ${staged} ${app}; then rm -rf ${backup}; else mv ${backup} ${app}; fi`,
    'fi',
    `open ${app}`,
    '',
  ].join('\n');
}

/** Windows: the setup exe installs silently over the current install, then starts Nimbus. */
export const WINDOWS_SILENT_ARGS = ['/S', '--force-run'] as const;

/** Reads a release from the GitHub API reply. Null when it is not a usable stable release. */
export function parseRelease(json: unknown, prefix = DOWNLOAD_PREFIX): Release | null {
  if (!json || typeof json !== 'object') return null;
  const r = json as Record<string, unknown>;
  if (r.draft === true || r.prerelease === true) return null;
  const tag = typeof r.tag_name === 'string' ? r.tag_name : '';
  const parsed = parseVersion(tag);
  if (!parsed) return null;
  const assets: ReleaseAsset[] = [];
  if (Array.isArray(r.assets)) {
    for (const a of r.assets) {
      const o = a as Record<string, unknown>;
      if (typeof o?.name !== 'string' || typeof o.browser_download_url !== 'string' || typeof o.size !== 'number') continue;
      // Only files this repository's release published, and only plain file names
      if (!o.browser_download_url.startsWith(prefix) || o.name !== path.basename(o.name)) continue;
      assets.push({ name: o.name, url: o.browser_download_url, size: o.size });
    }
  }
  const page = typeof r.html_url === 'string' && r.html_url.startsWith(`https://github.com/${REPO}/`) ? r.html_url : `https://github.com/${REPO}/releases/latest`;
  return { version: parsed.join('.'), tag, page, assets };
}

/** `hash  name` lines (sha256sum output) to a map of name to lower-case hash. */
export function parseSums(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m) out.set(m[2], m[1].toLowerCase());
  }
  return out;
}

export async function fetchLatest(env: UpdateEnv = {}): Promise<Release> {
  const f = env.fetch ?? fetch;
  const res = await f(env.api ?? RELEASES_API, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'nimbus-update-check' }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} when asking for the latest release.`);
  const release = parseRelease(await res.json(), env.prefix);
  if (!release) throw new Error('The latest release on GitHub could not be read.');
  return release;
}

export async function checkForUpdate(current: string, env: UpdateEnv = {}): Promise<UpdateStatus> {
  const checkedAt = new Date().toISOString();
  try {
    const release = await fetchLatest(env);
    if (!(compareVersions(release.version, current) > 0)) return { state: 'current', version: current, checkedAt };
    const file = installerName(env.platform ?? process.platform, env.arch ?? process.arch);
    const has = file && release.assets.some((a) => a.name === file) && release.assets.some((a) => a.name === SUMS_NAME);
    return { state: 'available', version: current, latest: release.version, page: release.page, file: has ? file : null, checkedAt };
  } catch (err) {
    return { state: 'error', version: current, error: (err as Error).message, checkedAt };
  }
}

/**
 * Downloads this platform's installer of the latest release into `dir` and returns its path, only
 * once its SHA-256 matches SHA256SUMS.txt. A file that does not match is deleted and refused.
 */
export async function downloadInstaller(dir: string, env: UpdateEnv = {}, fileName?: string | null): Promise<{ file: string; version: string }> {
  const f = env.fetch ?? fetch;
  const release = await fetchLatest(env);
  const name = fileName === undefined ? installerName(env.platform ?? process.platform, env.arch ?? process.arch) : fileName;
  if (!name) throw new Error('There is no installer for this computer in the release.');
  const asset = release.assets.find((a) => a.name === name);
  const sums = release.assets.find((a) => a.name === SUMS_NAME);
  if (!asset) throw new Error(`The release has no ${name}.`);
  if (!sums) throw new Error(`The release has no ${SUMS_NAME}, so the download cannot be checked. Nothing was downloaded.`);
  if (asset.size <= 0 || asset.size > MAX_INSTALLER_BYTES) throw new Error(`${name} has an unexpected size.`);

  const sumsRes = await f(sums.url, { signal: AbortSignal.timeout(15_000) });
  if (!sumsRes.ok) throw new Error(`Could not download ${SUMS_NAME} (${sumsRes.status}).`);
  const want = parseSums(await sumsRes.text()).get(name);
  if (!want) throw new Error(`${SUMS_NAME} does not list ${name}, so the download cannot be checked. Nothing was downloaded.`);

  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, name);
  const tmp = `${target}.${process.pid}.part`;
  try {
    const res = await f(asset.url, { signal: AbortSignal.timeout(30 * 60_000) });
    if (!res.ok || !res.body) throw new Error(`Could not download ${name} (${res.status}).`);
    const hash = crypto.createHash('sha256');
    let bytes = 0;
    const body = Readable.fromWeb(res.body as never);
    body.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      hash.update(chunk);
      if (bytes > asset.size) body.destroy(new Error(`${name} is larger than the release says.`));
    });
    await pipeline(body, fs.createWriteStream(tmp, { mode: 0o600 }));
    if (bytes !== asset.size) throw new Error(`${name} came down incomplete (${bytes} of ${asset.size} bytes).`);
    if (hash.digest('hex') !== want) throw new Error(`${name} does not match its published checksum. It was deleted and not opened.`);
    fs.renameSync(tmp, target);
    return { file: target, version: release.version };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** The designated requirement from `codesign -d -r-` output (null when there is none). */
export function designatedRequirement(codesignOutput: string): string | null {
  const m = /^designated => (.+)$/m.exec(String(codesignOutput || ''));
  return m ? m[1].trim() : null;
}

/**
 * Whether swapping to an update keeps macOS permissions (Accessibility, Screen Recording...). macOS ties
 * each grant to the app's designated requirement: a certificate-signed app must update to one with the
 * same requirement, or every grant silently stops matching. Unsigned (cdhash) apps have nothing to keep.
 */
export function keepsPermissions(current: string | null, next: string | null): boolean {
  if (!current || !/certificate (?:root|leaf)(?:\[[^\]]*\])? = H"|anchor apple generic/.test(current)) return true;
  return next === current;
}
