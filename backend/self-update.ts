/**
 * Restart-to-update, like Claude's: a newer release is downloaded and checked in the background, then
 * one restart puts it in place.
 *
 * macOS: the release's app zip is checked against SHA256SUMS.txt, unpacked with ditto, and its bundle
 * id and version are read back before it is offered. A copy signed differently from this one still goes
 * in place; the card warns that macOS will ask for permissions again. On restart a small script waits for Nimbus to
 * quit, swaps the app folder and opens it again (see macSwapScript). An app folder Nimbus cannot write
 * to (an admin-owned copy, a translocated copy) falls back to opening the installer.
 * Windows: the setup exe is checked the same way, and on restart runs silently over the current
 * install and starts Nimbus again.
 *
 * Made for real networks: a download carries on where it stopped (updates.ts), an update that is ready
 * stays ready after Nimbus quits, a failed check never hides one that was found, and a failure is
 * tried again within minutes.
 */
import { AGENT_LABEL } from './background-runner.ts';
import { execFile, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  WINDOWS_SILENT_ARGS,
  windowsRelaunchArgs,
  appBundleOf,
  checkForUpdate,
  compareVersions,
  designatedRequirement,
  keepsPermissions,
  downloadInstaller,
  readableUpdateError,
  macSwapScript,
  selfUpdateFileName,
  sha256,
  type UpdateEnv,
  type UpdateStatus,
} from './updates.ts';

const run = promisify(execFile);
export const BUNDLE_ID = 'io.github.smtthese.nimbus';

export interface SelfUpdaterOptions {
  version: string;
  /** Where downloads and the unpacked app are kept (a folder of its own). */
  dir: string;
  exePath: string;
  pid?: number;
  platform?: NodeJS.Platform;
  arch?: string;
  env?: UpdateEnv;
  /** Tests replace how the swap script or installer is started. Returns the started process's id. */
  launch?: (command: string, args: string[]) => number | void;
  /** Tests replace how an app's signing requirement is read (codesign). */
  readRequirement?: (bundle: string) => Promise<string | null>;
  /** Waits before trying again after failures, one after another. */
  retryMs?: number[];
}

/**
 * Removes an old download. On Windows a file still in use (the installer that is finishing right
 * after Nimbus reopens) cannot be deleted yet: it is left for the next check, never an error.
 */
export function removeQuietly(target: string): void {
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES' && code !== 'ENOTEMPTY') throw err;
  }
}

/** The update that is ready, kept beside it so it is still ready after Nimbus quits. */
const READY_FILE = 'ready.json';
const RETRY_MS = [60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000];

export type ApplyResult = { ok: true; how: 'swap' | 'installer' } | { ok: false; error: string };

export class SelfUpdater extends EventEmitter {
  status: UpdateStatus | null = null;
  private staged: { version: string; path: string; asksAgain: boolean; page: string } | null = null;
  private failures = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private restored: Promise<void> | null = null;
  private busy: Promise<UpdateStatus> | null = null;
  private readonly platform: NodeJS.Platform;
  private readonly arch: string;
  private readonly opts: SelfUpdaterOptions;

  constructor(opts: SelfUpdaterOptions) {
    super();
    this.opts = opts;
    this.platform = opts.platform ?? process.platform;
    this.arch = opts.arch ?? process.arch;
  }

  /** The app folder a swap would replace, when Nimbus can write there. */
  swapTarget(): string | null {
    if (this.platform !== 'darwin') return null;
    const app = appBundleOf(this.opts.exePath);
    if (!app || app.includes('/AppTranslocation/')) return null;
    try {
      fs.accessSync(app, fs.constants.W_OK);
      fs.accessSync(path.dirname(app), fs.constants.W_OK);
      return app;
    } catch {
      return null;
    }
  }

  /** Whether an update can be downloaded and put in place here, with a restart. */
  canSelfUpdate(): boolean {
    const name = selfUpdateFileName(this.platform, this.arch);
    return this.platform === 'win32' ? Boolean(name) : Boolean(name && this.swapTarget());
  }

  private set(status: UpdateStatus): UpdateStatus {
    this.status = status;
    this.emit('status', status);
    return status;
  }

  private lastCheckAt = 0;

  /**
   * Checks again only when the last check is at least `minGapMs` old. For the moments a real app checks
   * (coming back to the app, waking the Mac) without asking GitHub on every ⌘-Tab. After a failure
   * a minute is enough: coming back online is often why someone is back.
   */
  checkIfStale(minGapMs: number, now = Date.now()): Promise<UpdateStatus> | null {
    if (this.busy) return this.busy;
    if (now - this.lastCheckAt < (this.failures ? Math.min(60_000, minGapMs) : minGapMs)) return null;
    return this.check();
  }

  /** Checks GitHub and, when a newer version can be put in place here, gets it ready. */
  check(): Promise<UpdateStatus> {
    this.lastCheckAt = Date.now();
    this.busy ??= this.checkNow().finally(() => {
      this.busy = null;
    });
    return this.busy;
  }

  private worked(): void {
    this.failures = 0;
    clearTimeout(this.retry);
  }

  private failed(): void {
    const waits = this.opts.retryMs ?? RETRY_MS;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => void this.check(), waits[Math.min(this.failures, waits.length - 1)]);
    this.retry.unref?.();
    this.failures += 1;
  }

  private get hasStaged(): boolean {
    return Boolean(this.staged && fs.existsSync(this.staged.path));
  }

  private setReady(): UpdateStatus {
    const { version, page, asksAgain } = this.staged!;
    return this.set({ state: 'ready', version: this.opts.version, latest: version, page, checkedAt: new Date().toISOString(), asksAgain });
  }

  private async checkNow(): Promise<UpdateStatus> {
    // What was ready before Nimbus last quit is shown at once, before asking GitHub
    await (this.restored ??= this.restore());
    const found = await checkForUpdate(this.opts.version, { platform: this.platform, arch: this.arch, ...this.opts.env });
    if (found.state === 'error') {
      // Offline, or GitHub busy: that must never hide an update that was already found
      this.failed();
      if (this.hasStaged) return this.status?.state === 'ready' ? this.status : this.setReady();
      return this.status?.state === 'available' ? this.status : this.set(found);
    }
    if (found.state !== 'available') {
      // Nothing newer: drop any download a restart never used
      this.worked();
      this.staged = null;
      removeQuietly(this.opts.dir);
      return this.set(found);
    }
    if (this.hasStaged && this.staged?.version === found.latest) {
      this.worked();
      return this.setReady();
    }
    const name = selfUpdateFileName(this.platform, this.arch);
    if (!this.canSelfUpdate()) {
      this.worked();
      return this.set(found);
    }

    // An older update that is ready stays on offer until the newer one is
    const progress = (percent?: number) => {
      if (!this.hasStaged) this.set({ state: 'downloading', version: found.version, latest: found.latest, page: found.page, checkedAt: found.checkedAt, percent });
    };
    progress();
    try {
      const { file, version } = await downloadInstaller(this.opts.dir, { platform: this.platform, arch: this.arch, ...this.opts.env }, name, progress);
      this.staged = { version, page: found.page, ...(await this.unpack(file, version)) };
      this.remember();
      this.worked();
      return this.setReady();
    } catch (err) {
      // Still offer the update, through the installer or the release page, and try again soon
      const error = readableUpdateError(err, 'download');
      console.warn('[update] could not get the update ready:', (err as Error).message);
      this.failed();
      return this.hasStaged ? this.setReady() : this.set({ ...found, error });
    }
  }

  /** Notes the update that is ready, and drops the files of any other. */
  private remember(): void {
    const { version, path: file, asksAgain, page } = this.staged!;
    const keep = path.relative(this.opts.dir, file).split(path.sep)[0];
    for (const name of fs.readdirSync(this.opts.dir)) {
      if (name !== keep) removeQuietly(path.join(this.opts.dir, name));
    }
    fs.writeFileSync(path.join(this.opts.dir, READY_FILE), JSON.stringify({ version, file: path.relative(this.opts.dir, file), asksAgain, page, sha256: this.stagedHash }), { mode: 0o600 });
  }
  /** Of the Windows installer, which is run as it is. */
  private stagedHash: string | undefined;

  /** Finds the update that was ready when Nimbus last quit, checked again before it is offered. */
  private async restore(): Promise<void> {
    if (this.staged) return;
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(this.opts.dir, READY_FILE), 'utf8')) as Record<string, unknown>;
      const version = String(saved.version);
      const file = path.resolve(this.opts.dir, String(saved.file));
      if (!(compareVersions(version, this.opts.version) > 0) || !file.startsWith(path.resolve(this.opts.dir) + path.sep)) return;
      if (this.platform === 'win32') {
        if (typeof saved.sha256 !== 'string' || (await sha256(file)) !== saved.sha256) return;
        this.stagedHash = saved.sha256;
      } else {
        if (!this.swapTarget()) return;
        await this.readBack(file, version);
      }
      const page = typeof saved.page === 'string' && saved.page.startsWith('https://github.com/') ? saved.page : 'https://github.com/SmtTheSE/Nimbus/releases/latest';
      this.staged = { version, path: file, asksAgain: saved.asksAgain === true, page };
      this.setReady();
    } catch {
      /* nothing usable there: it is downloaded again */
    }
  }

  /** Reads back that an app is Nimbus at the expected version. */
  private async readBack(app: string, version: string): Promise<void> {
    const plist = path.join(app, 'Contents', 'Info.plist');
    const read = async (key: string) => (await run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist])).stdout.trim();
    if ((await read('CFBundleIdentifier')) !== BUNDLE_ID) throw new Error('The downloaded app is not Nimbus. It was deleted.');
    if ((await read('CFBundleShortVersionString')) !== version) throw new Error(`The downloaded app is not version ${version}. It was deleted.`);
  }

  /**
   * Unpacks the app zip and reads back that it is Nimbus at the expected version. `asksAgain` is true
   * when the new app is signed differently (say, a copy built on this Mac), so macOS will ask again
   * for Accessibility and Screen Recording: the update still goes in place, and the card says so.
   */
  private async unpack(zip: string, version: string): Promise<{ path: string; asksAgain: boolean }> {
    if (this.platform !== 'darwin') {
      this.stagedHash = await sha256(zip);
      return { path: zip, asksAgain: false };
    }
    // One folder per version: an older update that is still on offer is left alone
    const out = path.join(this.opts.dir, `staged-${version}`);
    fs.rmSync(out, { recursive: true, force: true });
    const app = path.join(out, 'Nimbus.app');
    try {
      await run('/usr/bin/ditto', ['-x', '-k', zip, out]);
      await this.readBack(app, version);
    } catch (err) {
      fs.rmSync(out, { recursive: true, force: true });
      throw err;
    } finally {
      fs.rmSync(zip, { force: true });
    }
    // A different signature means macOS drops Accessibility and Screen Recording after the swap: say so
    const requirement =
      this.opts.readRequirement ??
      (async (bundle: string) =>
        designatedRequirement(await run('/usr/bin/codesign', ['-d', '-r-', bundle]).then((r) => `${r.stdout}\n${r.stderr}`, () => '')));
    const current = this.swapTarget();
    const asksAgain = Boolean(current && !keepsPermissions(await requirement(current), await requirement(app)));
    return { path: app, asksAgain };
  }

  /**
   * Starts putting the ready update in place. The caller quits Nimbus right after an ok result:
   * the swap script (macOS) or the silent installer (Windows) waits for that.
   */
  apply(): ApplyResult {
    if (this.status?.state !== 'ready' || !this.staged || !fs.existsSync(this.staged.path)) {
      return { ok: false, error: 'No update is ready yet.' };
    }
    const launch =
      this.opts.launch ??
      ((command: string, args: string[]) => {
        const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
        child.on('error', () => {}); // a missing PowerShell must never crash the update
        child.unref();
        return child.pid;
      });
    if (this.platform === 'win32') {
      const installerPid = launch(this.staged.path, [...WINDOWS_SILENT_ARGS]);
      // Opens Nimbus again after the installer, should its own start at the end not happen
      if (typeof installerPid === 'number' && installerPid > 0) {
        const powershell = `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
        launch(powershell, windowsRelaunchArgs({ installerPid, exe: this.opts.exePath }));
      }
      return { ok: true, how: 'installer' };
    }
    const app = this.swapTarget();
    if (!app) return { ok: false, error: 'Nimbus cannot replace itself in this folder. Download the update from the release page.' };
    const script = path.join(this.opts.dir, 'swap.sh');
    fs.writeFileSync(
      script,
      macSwapScript({ pid: this.opts.pid ?? process.pid, app, staged: this.staged.path, backup: path.join(this.opts.dir, 'previous.app'), agentLabel: AGENT_LABEL }),
      { mode: 0o700 },
    );
    launch('/bin/sh', [script]);
    return { ok: true, how: 'swap' };
  }
}
