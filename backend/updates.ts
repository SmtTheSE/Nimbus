/**
 * Updates from GitHub Releases. Finds the latest stable release by where github.com/<repo>/releases/latest
 * leads (no hourly limit), with the REST API as a second way, and downloads the installer for
 * this platform only after checking it against the release's SHA256SUMS.txt. No install happens
 * here: the caller opens the verified file and the OS installer does the rest.
 *
 * Boundaries: the release JSON comes from the network, so every field is validated before use, and
 * a download URL must sit under the repository's own releases path.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const REPO = 'SmtTheSE/Nimbus';
export const RELEASES_API = `https://api.github.com/repos/${REPO}/releases/latest`;
/** Sends a browser on to the latest release's own page. Not counted against the API's hourly limit. */
export const LATEST_PAGE = `https://github.com/${REPO}/releases/latest`;
export const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;
const SUMS_NAME = 'SHA256SUMS.txt';
const MAX_INSTALLER_BYTES = 600 * 1024 * 1024;

export interface ReleaseAsset {
  name: string;
  url: string;
  /** Null when only the release's page could be reached, not its details. */
  size: number | null;
}
export interface Release {
  version: string;
  tag: string;
  page: string;
  assets: ReleaseAsset[];
}
export type UpdateStatus =
  | { state: 'current'; version: string; checkedAt: string }
  | { state: 'available'; version: string; latest: string; page: string; file: string | null; checkedAt: string; error?: string }
  /** Downloading and checking the new version in the background. */
  | { state: 'downloading'; version: string; latest: string; page: string; checkedAt: string; percent?: number }
  /** Downloaded, checked and unpacked: one restart puts it in place. */
  | { state: 'ready'; version: string; latest: string; page: string; checkedAt: string; asksAgain?: boolean }
  | { state: 'error'; version: string; error: string; checkedAt: string };

/** What pressing Update came to. `relaunching`: Nimbus is quitting to start the new version. */
export type UpdateInstallResult = { ok: true; version: string; file: string; relaunching?: boolean } | { ok: false; error: string };

export interface UpdateEnv {
  /** Where the release JSON and assets come from; tests point these at a local server. */
  api?: string;
  prefix?: string;
  /** The page that leads to the latest release, for when the API will not answer. */
  latestPage?: string;
  /** How long a download may be slow or fail before it is tried again. */
  patience?: Partial<Patience>;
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
export function macSwapScript(input: { pid: number; app: string; staged: string; backup: string; agentLabel?: string }): string {
  const app = shQuote(input.app);
  const staged = shQuote(input.staged);
  const backup = shQuote(input.backup);
  return [
    '#!/bin/sh',
    `pid=${Math.floor(input.pid)}`,
    'i=0',
    'while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 240 ]; do sleep 0.5; i=$((i+1)); done',
    // The background runner must not start from a half-swapped app; the new Nimbus loads it again
    ...(input.agentLabel ? [`launchctl bootout "gui/$(id -u)/${input.agentLabel.replace(/[^A-Za-z0-9._-]/g, '')}" 2>/dev/null`] : []),
    `rm -rf ${backup}`,
    `if mv ${app} ${backup}; then`,
    `  if mv ${staged} ${app}; then rm -rf ${backup}; else mv ${backup} ${app}; fi`,
    'fi',
    `open ${app}`,
    '',
  ].join('\n');
}

/** Windows: the setup exe installs silently over the current install, then starts Nimbus. */
export const WINDOWS_SILENT_ARGS = ['/S', '--force-run', '--updated'] as const;

/**
 * Windows: a hidden PowerShell that opens Nimbus again once the installer is done, in case the
 * installer's own start at the end does not (it relies on Explorer, and sometimes nothing opens).
 * It waits for the installer to exit (at most 10 minutes), then starts Nimbus only if it is not running.
 */
export function windowsRelaunchArgs(input: { installerPid: number; exe: string }): string[] {
  const exe = `'${input.exe.replace(/'/g, "''")}'`;
  const name = `'${(input.exe.split(/[\\/]/).pop() ?? 'Nimbus.exe').replace(/\.exe$/i, '').replace(/'/g, "''")}'`;
  const script = [
    `$p = ${Math.floor(input.installerPid)}`,
    `$exe = ${exe}`,
    `$lock = Join-Path (Split-Path -Parent $exe) '.updating'`,
    'Wait-Process -Id $p -Timeout 600 -ErrorAction SilentlyContinue',
    '$w = 0; while ((Test-Path -LiteralPath $lock) -and $w -lt 120) { Start-Sleep -Milliseconds 250; $w++ }',
    'Start-Sleep -Milliseconds 1200',
    `$running = @(Get-Process -Name ${name} -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })`,
    'if ($running.Count -eq 0 -and (Test-Path -LiteralPath $exe)) { Start-Process -FilePath $exe }',
  ].join('; ');
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', script];
}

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

/** Every file a release publishes (see artifactName in electron-builder.base.yml and release.yml). */
export const RELEASE_FILES = [SUMS_NAME, 'Nimbus-mac-arm64.dmg', 'Nimbus-mac-arm64.zip', 'Nimbus-mac-x64.dmg', 'Nimbus-mac-x64.zip', 'Nimbus-win-x64.exe'] as const;

/** The tag a `/releases/tag/<tag>` address names, or null. */
export function tagFromUrl(url: string | null | undefined): string | null {
  const tag = /\/releases\/tag\/(v?\d{1,6}\.\d{1,6}\.\d{1,6})\/?(?:[?#].*)?$/.exec(String(url ?? ''))?.[1];
  return tag && parseVersion(tag) ? tag : null;
}

/** A release known only by its tag: its files sit at fixed addresses under the tag. */
export function releaseFromTag(tag: string, prefix = DOWNLOAD_PREFIX): Release | null {
  const version = parseVersion(tag)?.join('.');
  if (!version) return null;
  return {
    version,
    tag,
    page: `https://github.com/${REPO}/releases/tag/${tag}`,
    assets: RELEASE_FILES.map((name) => ({ name, url: `${prefix}${tag}/${name}`, size: null })),
  };
}

/**
 * The release that GitHub's "latest" page leads to. This is the first way Nimbus looks: unlike the API,
 * which allows only 60 requests an hour for everyone behind one internet address (an office, a
 * school, a VPN), it has no hourly limit. Reads the redirect itself or, where the network stack has
 * already followed it, the address it ended at.
 */
async function latestFromPage(f: typeof fetch, page: string, prefix: string): Promise<Release> {
  const res = await f(page, { method: 'HEAD', redirect: 'follow', headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(15_000) });
  await res.body?.cancel().catch(() => {});
  const tag = tagFromUrl(res.headers.get('location')) ?? tagFromUrl(res.url);
  if (!tag) throw new UpdateError(res.ok || (res.status >= 300 && res.status < 400) ? 'GitHub did not say which release is the latest.' : `GitHub answered ${res.status} for the latest release page.`);
  return releaseFromTag(tag, prefix)!;
}

async function latestFromApi(f: typeof fetch, api: string, prefix?: string): Promise<Release> {
  const res = await f(api, { headers: { accept: 'application/vnd.github+json', 'user-agent': USER_AGENT, 'x-github-api-version': '2022-11-28' }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    const limited = (res.status === 403 || res.status === 429) && (res.headers.get('x-ratelimit-remaining') === '0' || res.status === 429);
    if (limited) throw new UpdateError(RATE_LIMITED);
    throw new UpdateError(`GitHub answered ${res.status} when asking for the latest release.`);
  }
  const release = parseRelease(await res.json(), prefix);
  if (!release) throw new UpdateError('The latest release on GitHub could not be read.');
  return release;
}

const USER_AGENT = 'Nimbus-Updater';
const RATE_LIMITED = 'GitHub is limiting update checks from this network for now. Nimbus will try again in a few minutes.';
const OFFLINE = 'Nimbus could not reach GitHub. Check your internet connection, proxy or VPN, then try again.';

/** An update problem already worded for people. */
export class UpdateError extends Error {}

/** Low-level network failures, from Node's fetch or Chromium's (net::ERR_...). */
export function isNetworkError(err: unknown): boolean {
  const e = err as { name?: string; message?: string; code?: string; cause?: { code?: string; name?: string } } | null;
  if (!e || err instanceof UpdateError) return false;
  if (e.name === 'AbortError' || e.name === 'TimeoutError' || e.cause?.name === 'ConnectTimeoutError') return true;
  const code = e.code ?? e.cause?.code ?? '';
  if (/^(E(CONN|NOTFOUND|AI_AGAIN|TIMEDOUT|HOSTUNREACH|NETUNREACH|PIPE|PROTO)|UND_ERR_)/.test(code)) return true;
  return /fetch failed|net::ERR_|network|socket|timed? ?out|too slow|terminated/i.test(e.message ?? '');
}

/**
 * Words any update failure for the person who clicked Update. Never a raw stack, never an IPC wrapper.
 * `during` says what Nimbus was doing, so a failed download is told apart from a failed check.
 */
export function readableUpdateError(err: unknown, during: 'check' | 'download' = 'check'): string {
  const raw = String((err as Error)?.message ?? err ?? '').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  if (err instanceof UpdateError) return raw;
  if (isNetworkError(err)) {
    return during === 'download'
      ? "The download could not reach GitHub's file server. Check your internet connection, proxy or VPN. Nimbus will carry on from where it stopped."
      : OFFLINE;
  }
  return raw || 'Something went wrong with the update.';
}

export async function fetchLatest(env: UpdateEnv = {}): Promise<Release> {
  const f = env.fetch ?? fetch;
  const page = env.latestPage ?? (env.api ? null : LATEST_PAGE);
  const problems: unknown[] = [];
  if (page) {
    try {
      return await latestFromPage(f, page, env.prefix ?? DOWNLOAD_PREFIX);
    } catch (err) {
      problems.push(err);
    }
  }
  try {
    return await latestFromApi(f, env.api ?? RELEASES_API, env.prefix);
  } catch (err) {
    problems.push(err);
  }
  // The most useful thing to say: offline beats a rate limit (that is why the page failed too)
  if (problems.some(isNetworkError)) throw new UpdateError(OFFLINE);
  throw new UpdateError(readableUpdateError(problems[problems.length - 1]));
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
    return { state: 'error', version: current, error: readableUpdateError(err), checkedAt };
  }
}

export interface Patience {
  /** How often the speed is looked at. */
  windowMs: number;
  /** A connection that brought less than this in one window is dropped and opened again. */
  minBytes: number;
  /** Tries in a row that brought nothing before giving up for now. */
  tries: number;
  /** Wait before the next try, times the number of tries that brought nothing. */
  pauseMs: number;
}
// About 17 KB/s: a connection to GitHub's file servers sometimes drops to a crawl for good, while a
// new one is fast at once. On a line that really is this slow nothing is lost, as each try carries on.
const PATIENCE: Patience = { windowMs: 30_000, minBytes: 512 * 1024, tries: 5, pauseMs: 3_000 };

/** Trying again would end the same way. */
class FinalError extends Error {}

/**
 * Brings `url` into `part`, carrying on from what is already there. A stuck or crawling connection is
 * replaced by a new one; it gives up only after several tries in a row bring nothing.
 */
async function fetchInto(part: string, url: string, size: number | null, env: UpdateEnv, onBytes?: (bytes: number, total: number) => void): Promise<void> {
  const f = env.fetch ?? fetch;
  const patience = { ...PATIENCE, ...env.patience };
  let empty = 0;
  let best = 0;
  let last: Error = new Error('Nothing came down.');
  while (empty < patience.tries) {
    if (empty) await new Promise((r) => setTimeout(r, patience.pauseMs * empty));
    let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    if (size !== null && have === size) return;
    if (size !== null && have > size) {
      fs.rmSync(part, { force: true });
      have = 0;
    }
    best = Math.max(best, have);
    const stop = new AbortController();
    let arrived = 0;
    let before = 0;
    const watch = setInterval(() => {
      if (arrived - before < patience.minBytes) stop.abort(new Error('The connection was too slow.'));
      before = arrived;
    }, patience.windowMs);
    let out: fs.promises.FileHandle | null = null;
    try {
      const res = await f(url, { headers: have ? { range: `bytes=${have}-`, 'user-agent': USER_AGENT } : { 'user-agent': USER_AGENT }, signal: stop.signal });
      if (res.status === 416) {
        // Nothing beyond what is here: either all of it, or not this file
        await res.body?.cancel().catch(() => {});
        const all = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1]);
        if (size === null && all === have) return;
        if (size !== null && all === have) throw new FinalError(`The update came down incomplete (${have} of ${size} bytes).`);
        fs.rmSync(part, { force: true });
        throw new Error('The part on disk does not belong to this file.');
      }
      if (!res.ok || !res.body) {
        const gone = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
        throw new (gone ? FinalError : Error)(`Could not download the update (${res.status}).`);
      }
      const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(res.headers.get('content-range') ?? '');
      const resumed = res.status === 206 && Number(range?.[1]) === have;
      if (res.status === 206 && !resumed) throw new Error('The server sent another part of the file.');
      const start = resumed ? have : 0;
      const total = size ?? (resumed ? Number(range?.[2]) : Number(res.headers.get('content-length')));
      if (!(total > 0) || total > MAX_INSTALLER_BYTES) throw new FinalError('The update has an unexpected size.');
      out = await fs.promises.open(part, resumed ? 'a' : 'w', 0o600);
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        await out.writeFile(chunk);
        arrived += chunk.length;
        if (start + arrived > total) {
          await out.close();
          out = null;
          fs.rmSync(part, { force: true });
          throw new FinalError('The update is larger than the release says.');
        }
        onBytes?.(start + arrived, total);
      }
      if (start + arrived === total) return;
      throw new Error(`The update came down incomplete (${start + arrived} of ${total} bytes).`);
    } catch (err) {
      if (err instanceof FinalError) throw err;
      last = stop.signal.aborted ? (stop.signal.reason as Error) : (err as Error);
    } finally {
      clearInterval(watch);
      await out?.close().catch(() => {});
    }
    // Only getting further than ever counts, so a file that always stops short is given up on
    const reached = fs.existsSync(part) ? fs.statSync(part).size : 0;
    empty = reached > best ? 1 : empty + 1;
  }
  throw last;
}

export async function sha256(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/**
 * Downloads this platform's installer of the latest release into `dir` and returns its path, only
 * once its SHA-256 matches SHA256SUMS.txt. A file that does not match is deleted and refused. What
 * came down before a failure stays, and the next call carries on from it.
 */
export async function downloadInstaller(dir: string, env: UpdateEnv = {}, fileName?: string | null, onPercent?: (percent: number) => void): Promise<{ file: string; version: string }> {
  try {
    return await download(dir, env, fileName, onPercent);
  } catch (err) {
    throw err instanceof UpdateError ? err : new UpdateError(readableUpdateError(err, 'download'));
  }
}

async function download(dir: string, env: UpdateEnv, fileName: string | null | undefined, onPercent?: (percent: number) => void): Promise<{ file: string; version: string }> {
  const f = env.fetch ?? fetch;
  const release = await fetchLatest(env);
  const name = fileName === undefined ? installerName(env.platform ?? process.platform, env.arch ?? process.arch) : fileName;
  if (!name) throw new Error('There is no installer for this computer in the release.');
  const asset = release.assets.find((a) => a.name === name);
  const sums = release.assets.find((a) => a.name === SUMS_NAME);
  if (!asset) throw new Error(`The release has no ${name}.`);
  if (!sums) throw new Error(`The release has no ${SUMS_NAME}, so the download cannot be checked. Nothing was downloaded.`);
  if (asset.size !== null && (asset.size <= 0 || asset.size > MAX_INSTALLER_BYTES)) throw new Error(`${name} has an unexpected size.`);

  const sumsRes = await f(sums.url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });
  if (!sumsRes.ok) throw new UpdateError(`Nimbus ${release.version} was found, but its checksums could not be downloaded (GitHub answered ${sumsRes.status}).`);
  const want = parseSums(await sumsRes.text()).get(name);
  if (!want) throw new Error(`${SUMS_NAME} does not list ${name}, so the download cannot be checked. Nothing was downloaded.`);

  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, name);
  // Named after its checksum, so a part is only ever carried on as the very same file
  const part = `${target}.${want.slice(0, 16)}.part`;
  for (const old of fs.readdirSync(dir)) {
    if (old.startsWith(`${name}.`) && old.endsWith('.part') && old !== path.basename(part)) fs.rmSync(path.join(dir, old), { force: true });
  }
  let shown = -1;
  await fetchInto(part, asset.url, asset.size, env, (bytes, total) => {
    const percent = Math.floor((bytes / total) * 100);
    if (percent !== shown) onPercent?.((shown = percent));
  });
  if ((await sha256(part)) !== want) {
    fs.rmSync(part, { force: true });
    throw new Error(`${name} does not match its published checksum. It was deleted and not opened.`);
  }
  fs.renameSync(part, target);
  return { file: target, version: release.version };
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
