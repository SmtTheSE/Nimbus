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
 */
import { execFile, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  WINDOWS_SILENT_ARGS,
  appBundleOf,
  checkForUpdate,
  designatedRequirement,
  keepsPermissions,
  downloadInstaller,
  macSwapScript,
  selfUpdateFileName,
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
  /** Tests replace how the swap script or installer is started. */
  launch?: (command: string, args: string[]) => void;
  /** Tests replace how an app's signing requirement is read (codesign). */
  readRequirement?: (bundle: string) => Promise<string | null>;
}

export type ApplyResult = { ok: true; how: 'swap' | 'installer' } | { ok: false; error: string };

export class SelfUpdater extends EventEmitter {
  status: UpdateStatus | null = null;
  private staged: { version: string; path: string; asksAgain: boolean } | null = null;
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

  private set(status: UpdateStatus): UpdateStatus {
    this.status = status;
    this.emit('status', status);
    return status;
  }

  private lastCheckAt = 0;

  /**
   * Checks again only when the last check is at least `minGapMs` old. For the moments a real app checks
   * (coming back to the app, waking the Mac) without asking GitHub on every ⌘-Tab.
   */
  checkIfStale(minGapMs: number, now = Date.now()): Promise<UpdateStatus> | null {
    if (this.busy) return this.busy;
    if (now - this.lastCheckAt < minGapMs) return null;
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

  private async checkNow(): Promise<UpdateStatus> {
    const found = await checkForUpdate(this.opts.version, { platform: this.platform, arch: this.arch, ...this.opts.env });
    // A failed check (offline, GitHub busy) must not hide an update that is already downloaded
    if (found.state === 'error' && this.staged && this.status?.state === 'ready' && fs.existsSync(this.staged.path)) {
      return this.status;
    }
    if (found.state !== 'available') {
      // Nothing newer: drop any download a restart never used
      if (found.state === 'current' && !this.staged) fs.rmSync(this.opts.dir, { recursive: true, force: true });
      return this.set(found);
    }
    if (this.staged?.version === found.latest && fs.existsSync(this.staged.path)) {
      return this.set({ state: 'ready', version: found.version, latest: found.latest, page: found.page, checkedAt: found.checkedAt, asksAgain: this.staged.asksAgain });
    }
    const name = selfUpdateFileName(this.platform, this.arch);
    const canSelfUpdate = this.platform === 'win32' ? Boolean(name) : Boolean(name && this.swapTarget());
    if (!canSelfUpdate) return this.set(found);

    this.set({ state: 'downloading', version: found.version, latest: found.latest, page: found.page, checkedAt: found.checkedAt });
    try {
      fs.rmSync(this.opts.dir, { recursive: true, force: true });
      const { file, version } = await downloadInstaller(this.opts.dir, { platform: this.platform, arch: this.arch, ...this.opts.env }, name);
      const staged = this.platform === 'darwin' ? await this.unpack(file, version) : { path: file, asksAgain: false };
      this.staged = { version, ...staged };
      return this.set({ state: 'ready', version: found.version, latest: version, page: found.page, checkedAt: new Date().toISOString(), asksAgain: staged.asksAgain });
    } catch (err) {
      this.staged = null;
      // The download did not work out: still offer the update, through the installer or the release page.
      console.warn('[update] could not get the update ready:', (err as Error).message);
      return this.set(found);
    }
  }

  /**
   * Unpacks the app zip and reads back that it is Nimbus at the expected version. `asksAgain` is true
   * when the new app is signed differently (say, a copy built on this Mac), so macOS will ask again
   * for Accessibility and Screen Recording: the update still goes in place, and the card says so.
   */
  private async unpack(zip: string, version: string): Promise<{ path: string; asksAgain: boolean }> {
    const out = path.join(this.opts.dir, 'staged');
    fs.rmSync(out, { recursive: true, force: true });
    await run('/usr/bin/ditto', ['-x', '-k', zip, out]);
    fs.rmSync(zip, { force: true });
    const app = path.join(out, 'Nimbus.app');
    const plist = path.join(app, 'Contents', 'Info.plist');
    const read = async (key: string) => (await run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist])).stdout.trim();
    if ((await read('CFBundleIdentifier')) !== BUNDLE_ID) throw new Error('The downloaded app is not Nimbus. It was deleted.');
    if ((await read('CFBundleShortVersionString')) !== version) throw new Error(`The downloaded app is not version ${version}. It was deleted.`);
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
        spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      });
    if (this.platform === 'win32') {
      launch(this.staged.path, [...WINDOWS_SILENT_ARGS]);
      return { ok: true, how: 'installer' };
    }
    const app = this.swapTarget();
    if (!app) return { ok: false, error: 'Nimbus cannot replace itself in this folder. Download the update from the release page.' };
    const script = path.join(this.opts.dir, 'swap.sh');
    fs.writeFileSync(
      script,
      macSwapScript({ pid: this.opts.pid ?? process.pid, app, staged: this.staged.path, backup: path.join(this.opts.dir, 'previous.app') }),
      { mode: 0o700 },
    );
    launch('/bin/sh', [script]);
    return { ok: true, how: 'swap' };
  }
}
