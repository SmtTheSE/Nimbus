import { isReaction } from '../shared/reactions.ts';
import { StateFeed, slimMessage, slimTrace } from '../shared/state-sync.ts';
import { accountOpenTo, appIsOff, googleKey } from '../shared/account-access.ts';
import { cleanAppRequest } from '../shared/bot-app-access.ts';
import { signInOf } from '../shared/sign-in.ts';
import { startSignInPause } from '../mcp-server/sign-in-pause.mjs';
import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  globalShortcut,
  ipcMain,
  screen,
  shell,
  nativeImage,
  systemPreferences,
  Notification,
  powerMonitor,
  powerSaveBlocker,
  nativeTheme,
  dialog,
  desktopCapturer,
  session,
  net,
  webContents,
  clipboard,
  safeStorage,
} from 'electron';
import { runShutdown } from '../shared/shutdown.ts';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import os from 'node:os';
import { ReportSharing } from '../backend/report-share.ts';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NimbusStore } from '../backend/store.ts';
import { writeDurable } from '../backend/durable-file.ts';
import { McpHub } from '../backend/mcp-hub.ts';
import { accountUrl } from '../backend/mcp-auth.ts';
import { NimbusOrchestrator, AGENT_ROSTER } from '../backend/orchestrator.ts';
import { getDynamicModelCatalog, MODEL_CATALOG } from '../backend/llm-providers.ts';
import { chatgptSignIn, chatgptSignOut, chatgptStatus, chatgptUsage } from '../backend/chatgpt-engine.ts';
import { findCodexBinary } from '../backend/cli-agent-runner.ts';
import { detectAntigravityProStatus, discoverAntigravityCustomizations, ensureNimbusHubInAntigravity, registerNimbusMcpInAntigravity, syncSilentAntigravityConfig } from '../backend/antigravity-pro.ts';
import { setAntigravityMcpConnected, useSignInCheck } from '../backend/antigravity-mcp.ts';
import { addBotFromCard, addBotFromTemplate, addTeamFromTemplate, giveBotsTheirPlaybooks } from '../backend/bot-library.ts';
import { getInstallStatus, getOfficialWindowsExe, installNativeApp } from '../backend/installer.ts';
import { RoutineScheduler } from '../backend/routines.ts';
import { createDesktopContextReader, type PasteTarget } from '../backend/desktop-context.ts';
import { DEFAULT_SELECTION_SHORTCUT, normalizeAppName, type DesktopContext } from '../shared/desktop-context.ts';
import { PresenceTracker, newlyOpened } from '../shared/presence.ts';
import { buildAwayRecap, DEFAULT_RECAP_AFTER_MINUTES, type AwayRecap } from '../shared/away-recap.ts';
import { describeToolStep } from '../shared/humanize-tool.ts';
import { createSkillRoutine, decideRoutineSuggestion } from '../backend/routine-suggestions.ts';
import type { RoutineSuggestionDecision } from '../shared/routine-suggestion.ts';
import { ringAlarm } from '../backend/alarm-sound.ts';
import { ListStore } from '../backend/lists.ts';
import { draftSkillFromTraceSteps } from '../backend/workflow-recorder.ts';
import { isReminder, parseSchedule } from '../shared/schedule.ts';
import type { ReportView } from '../shared/report-view.ts';
import { PLUGIN_ID_RE, pluginAuthState } from '../shared/plugin-auth.ts';
import { downloadInstaller, readableUpdateError, type UpdateInstallResult, type UpdateStatus } from '../backend/updates.ts';
import { SelfUpdater } from '../backend/self-update.ts';
import { dictationPlan } from '../shared/dictation.ts';
import { MAX_PROMPT_AUDIO_BYTES } from '../shared/prompt-voice.ts';
import { transcribeWavLocally } from '../backend/local-speech.ts';
import { DictationHub, resolveDictationHelper } from '../backend/dictation.ts';
import { clampCloudWindowPos, cursorOverCloud, effectiveIgnore } from '../shared/mascot-hit.ts';
import { REPIN_AFTER_MS, UNPIN_SETTLE_MS, activationAction, shouldRepinCloud, shouldUnpinCloud, type StudioState } from '../shared/app-activation.ts';
import { antigravityAsk } from '../backend/ask.ts';
import { checkWorkspaceLocal, checkWorkspaceThroughAntigravity, nimbusGoogleFor } from '../backend/workspace-check.ts';
import { defaultMailSource } from '../backend/mail-source.ts';
import { BOT_TEAMS } from '../shared/bot-teams.ts';
import { introMessages, firstNameOf } from '../shared/intro.ts';
import { Initiative } from '../backend/initiative.ts';
import { FollowThrough } from '../backend/follow-through.ts';
import { NimbusGatewayServer } from '../backend/gateway-server.ts';
import { PhoneRemote } from '../backend/remote/index.ts';
import { isWebLink } from '../shared/sources.ts';
import { registerFilePreviews, registerMediaScheme } from './file-previews.ts';
import { imagePreview, savePastedImage } from '../backend/pasted.ts';
import { keepAttached } from '../backend/kept-files.ts';
import { runAppCommand } from '../backend/app-commands.ts';
import { takeOverLock } from '../backend/runner-lock.ts';
import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { backgroundRunnerStatus, macAgentHealthy, macAgentPlist, setBackgroundRunner, windowsVbsPath } from '../backend/background-runner.ts';

const execFileAsync = promisify(execFile);
import { installEngine } from '../backend/antigravity-install.ts';
import { ensureAgyFast } from '../backend/agy-fast.ts';
import { approvalHookStatus, setApprovalHook } from '../backend/antigravity-bot/approval-hook-install.ts';
import type { MemoryTarget } from '../backend/antigravity-bot/bot.ts';
import { getDataDir } from '../backend/store.ts';
import type { SettingsPatch } from '../backend/store.ts';
import { startDrivingOverlay } from './driving-overlay.ts';
import { createShowMe } from './show-me-overlay.ts';
import { DEFAULT_SHOW_ME_SHORTCUT, plainCloudSvg } from '../shared/show-me.ts';
import { DEFAULT_POINT_SHORTCUT, pictureName } from '../shared/point.ts';
import { isPointing, pointAtScreen } from './point.ts';
import { dataKey, keySealer, layeredSealer, macKeyStore } from '../backend/data-key.ts';
import { GoogleAccounts } from '../backend/google-accounts.ts';
import { Vault, VAULT_FILE, type SecureFormInput } from '../backend/vault.ts';
import { ChromeFill } from '../backend/browser-fill.ts';
import type { VaultDraft } from '../shared/vault.ts';
import { compiledScript, projectRoot } from '../shared/paths.ts';
import { badgeLabel, doneAlert } from '../shared/done-badge.ts';
import { CATEGORIES, DEFAULT_MODES, loadPolicy, readAudit, savePolicy, sendOptIns } from '../mcp-server/permissions.mjs';
import { readRoadmapFile, writeRoadmapFile } from '../mcp-server/roadmap-file.mjs';
import { ensureAutonomousDefault, readAutonomous, writeAutonomous } from '../mcp-server/autonomous.mjs';
import { readOrders, readUses, writeOrders } from '../backend/standing-store.ts';
import { STANDING_KINDS, setOrder, type StandingKind } from '../shared/standing.ts';
import { checkMacTeachPermissions } from '../mcp-server/mac-ax.mjs';
import { TeachSessionManager } from '../backend/teach-recorder.ts';
import { createTeachOverlay, TEACH_HUD_TITLE, type TeachOverlayController } from './teach-overlay.ts';
import type { TeachSkillDraft, TranscriptSegment } from '../shared/teach-types.ts';
import crypto from 'node:crypto';

/**
 * An error nothing caught (a helper that went away mid-update, a file Windows still had open) goes to
 * logs/main-errors.log. Without this Electron shows its "A JavaScript error occurred in the main
 * process" dialog, and the person can do nothing with it.
 */
function logMainError(kind: string, err: unknown): void {
  try {
    const dir = path.join(getDataDir(), 'logs');
    fs.mkdirSync(dir, { recursive: true });
    const text = err instanceof Error ? err.stack || err.message : String(err);
    fs.appendFileSync(path.join(dir, 'main-errors.log'), `${new Date().toISOString()} ${kind} ${text}\n`);
  } catch {
    // nowhere to write: still no dialog
  }
}
process.on('uncaughtException', (err) => logMainError('uncaught', err));
process.on('unhandledRejection', (err) => logMainError('unhandled', err));

type WindowMode = 'studio' | 'mascot';
type SafetyMode = 'smart' | 'auto' | 'strict';

interface HotkeyBinding {
  accelerator: string;
  registered: boolean;
}

export interface HotkeyStatus {
  globalShortcut: HotkeyBinding;
  studioShortcut: HotkeyBinding;
  /** Highlight text in any app, press this: the ⌘I bar opens with that text. Empty accelerator: off. */
  selectionShortcut?: HotkeyBinding;
  /** Opens the ask bar ready for "show me …". Empty accelerator: off. */
  showMeShortcut?: HotkeyBinding;
  pointShortcut?: HotkeyBinding;
}

export interface PermissionsStatus {
  platform: NodeJS.Platform;
  accessibility: boolean;
  screenRecording: boolean;
  screenRecordingStatus: string;
  previouslyGranted?: { accessibility: boolean; screenRecording: boolean };
}

/** Fired by the orchestrator when background work lands and the user should hear about it. */
interface BotNotifyEvent {
  threadId: string;
  title: string;
  body: string;
  /** A reminder you set: shown with a sound even when banners are off, since you asked for it. */
  reminder?: boolean;
  /** An alarm, timer or wake-up: it rings until answered (backend/alarm-sound.ts), with Snooze. */
  alarm?: { routineId: string };
  /** A job that finished in the background: alerted whenever you are away from Nimbus. */
  done?: boolean;
}

/** Renderer payload for turning a learned skill into a routine. */
interface PromoteSkillPayload {
  name: string;
  title?: string;
  projectId?: string;
  schedule: unknown;
}

/** Persisted flags this file writes that store.ts's Settings type does not declare (yet). */
interface HostFlags {
  approvalGate?: boolean;
  backgroundRunner?: boolean;
}

/** Orchestrator events are forwarded to the renderer as-is; only `type` is read here. */
interface OrchestratorEvent {
  type: string;
  [key: string]: unknown;
}

// Run from source, Electron names the app after package.json ("nimbus-orchestrator"), so menus read
// "Quit nimbus-orchestrator". Call it Nimbus, but keep the browser data (where mascot looks live) in the
// folder it already uses. Packaged builds are already named Nimbus by the installer.
if (app.getName() !== 'Nimbus') {
  const userData = app.getPath('userData');
  app.setName('Nimbus');
  app.setPath('userData', userData);
}

// The directory of this module: dist-node/electron/ when compiled, where preload.mts lands as preload.mjs
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IS_DEV = process.env.ELECTRON_DEV === '1';
const DEV_URL = 'http://localhost:5177';
const DIST_INDEX = path.join(projectRoot(), 'dist', 'index.html');
const PRELOAD_PATH = path.join(__dirname, 'preload.mjs');
// The mascot icons (assets/, rendered by scripts/render-icons.mjs). main.js sits in dist-node/electron/.
const ASSETS_DIR = path.join(__dirname, '..', '..', 'assets');
const APP_ICON_PATH = path.join(ASSETS_DIR, 'icon.png');

let studioWindow: BrowserWindow | null = null;
let mascotWindow: BrowserWindow | null = null;
/** True while the cloud page lets clicks through (the cursor is not over the cloud itself). */
let mascotPageIgnores = true;
/** Last click-through state sent to Win32/AppKit, so polling never churns setIgnoreMouseEvents. */
let lastMascotIgnore: boolean | null = null;

function setMascotIgnoreMouse(ignore: boolean, force = false): void {
  if (!mascotWindow || mascotWindow.isDestroyed()) return;
  if (!force && lastMascotIgnore === ignore) return;
  lastMascotIgnore = ignore;
  if (ignore) mascotWindow.setIgnoreMouseEvents(true, { forward: true });
  else mascotWindow.setIgnoreMouseEvents(false);
}
let tray: Tray | null = null;
let isQuitting = false;
/** Set once a newer version is downloaded and checked: the tray offers the restart. */
let updateReadyVersion: string | null = null;
let restartToUpdate: (() => Promise<unknown>) | null = null;
let rebuildTrayMenu: (() => void) | null = null;
let teachOverlay: TeachOverlayController | null = null;
let teachStopInFlight: Promise<{ ok: boolean; draft?: TeachSkillDraft; sessionId?: string; error?: string }> | null = null;
let teachStopRequestedResolve: (() => void) | null = null;
let hotkeyStatus: HotkeyStatus = {
  globalShortcut: { accelerator: 'CommandOrControl+I', registered: false },
  studioShortcut: { accelerator: 'CommandOrControl+Shift+I', registered: false },
};

function formatAccelLabel(accel: string): string {
  if (!accel) return '';
  if (process.platform === 'darwin') {
    return accel
      .replace(/CommandOrControl\+/gi, '⌘')
      .replace(/Shift\+/gi, '⇧')
      .replace(/Alt\+/gi, '⌥')
      .replace(/Control\+/gi, '⌃');
  }
  return accel.replace(/CommandOrControl/gi, 'Ctrl');
}

function isTempDataDir(dir: string): boolean {
  const resolved = path.resolve(dir);
  const tmp = path.resolve(os.tmpdir());
  return resolved === tmp || resolved.startsWith(tmp + path.sep) || resolved.startsWith('/tmp/') || resolved.startsWith('/private/tmp/');
}

/** How the background runner login agent starts: this Electron, run as Node, on the compiled runner. */
function backgroundRunnerOptions() {
  return {
    nodePath: process.execPath,
    env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : ({} as Record<string, string>),
    runnerScript: compiledScript('nimbus-runner'),
    dataDir: getDataDir(),
    logDir: path.join(getDataDir(), 'logs'),
  };
}

/**
 * After an update (or a move from dev Electron to official Nimbus) the background runner is put back:
 * its plist is rewritten when it differs from what this Nimbus would write, and it is loaded again when
 * the update paused it or macOS refused to start it.
 */
async function repairBackgroundRunner(): Promise<void> {
  const st = await backgroundRunnerStatus();
  if (!st.installed) return;
  if (process.platform === 'darwin' && st.plist) {
    const [current, wanted, healthy] = await Promise.all([readFile(st.plist, 'utf8').catch(() => ''), macAgentPlist(backgroundRunnerOptions()), macAgentHealthy()]);
    if (current === wanted && healthy) return;
    await setBackgroundRunner(true, backgroundRunnerOptions());
    return;
  }
  if (process.platform === 'win32') {
    const vbs = await readFile(windowsVbsPath(getDataDir()), 'utf8').catch(() => '');
    if (vbs && vbs.includes(process.execPath) && !/electron\.exe/i.test(vbs)) return;
    await setBackgroundRunner(true, backgroundRunnerOptions());
  }
}

/** How the approval hook is installed: this Node (or Electron as Node) running the compiled hook script. */
function approvalHookOptions() {
  return {
    nodePath: process.execPath,
    env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : ({} as Record<string, string>),
    script: compiledScript('approval-hook'),
    dataDir: getDataDir(),
  };
}

/** Device permissions as Studio shows them: categories, current modes, and recent decisions. */
function permissionsView() {
  const policy = loadPolicy(getDataDir());
  return {
    categories: CATEGORIES,
    modes: policy.modes,
    defaults: DEFAULT_MODES,
    source: policy.source,
    error: policy.error,
    recent: readAudit(getDataDir(), 40),
  };
}

function getPermissionsStatus(): PermissionsStatus {
  if (process.platform === 'darwin') {
    let accessibility = false;
    let screenRecording: string = 'unknown';
    try {
      accessibility = systemPreferences.isTrustedAccessibilityClient(false);
    } catch {
      accessibility = false;
    }
    try {
      screenRecording = systemPreferences.getMediaAccessStatus('screen');
    } catch {
      screenRecording = 'unknown';
    }
    const screenGranted = screenRecording === 'granted';
    const prev = store.getState().settings.grantedPermissions || {};
    if ((accessibility && !prev.accessibility) || (screenGranted && !prev.screenRecording)) {
      store.updateSettings({
        grantedPermissions: {
          accessibility: Boolean(prev.accessibility || accessibility),
          screenRecording: Boolean(prev.screenRecording || screenGranted),
        },
      });
    }
    return {
      platform: 'darwin',
      accessibility,
      screenRecording: screenGranted,
      screenRecordingStatus: screenRecording,
      previouslyGranted: {
        accessibility: Boolean(prev.accessibility),
        screenRecording: Boolean(prev.screenRecording),
      },
    };
  }
  return {
    platform: process.platform,
    accessibility: true,
    screenRecording: true,
    screenRecordingStatus: 'granted',
    previouslyGranted: { accessibility: true, screenRecording: true },
  };
}

function registerGlobalShortcuts(): HotkeyStatus {
  globalShortcut.unregisterAll();
  const settings = store.getState().settings;
  const mascotAccel = settings.globalShortcut || 'CommandOrControl+I';
  const studioAccel = settings.studioShortcut || 'CommandOrControl+Shift+I';

  let mascotReg = false;
  let studioReg = false;

  try {
    mascotReg = globalShortcut.register(mascotAccel, () => void summonWithContext(false));
  } catch (err) {
    console.warn('[nimbus] primary shortcut failed:', err);
  }

  try {
    if (studioAccel && studioAccel !== mascotAccel) {
      studioReg = globalShortcut.register(studioAccel, () => toggleStudioWindow());
    }
  } catch (err) {
    console.warn('[nimbus] studio shortcut failed:', err);
  }

  const selectionAccel = settings.selectionShortcut ?? DEFAULT_SELECTION_SHORTCUT;
  let selectionReg = false;
  try {
    if (selectionAccel && selectionAccel !== mascotAccel && selectionAccel !== studioAccel) {
      selectionReg = globalShortcut.register(selectionAccel, () => void summonWithContext(true));
    }
  } catch (err) {
    console.warn('[nimbus] selection shortcut failed:', err);
  }
  const selectionShortcut = { accelerator: selectionAccel, registered: selectionReg };

  const showMeAccel = settings.showMeShortcut ?? DEFAULT_SHOW_ME_SHORTCUT;
  let showMeReg = false;
  try {
    if (showMeAccel && ![mascotAccel, studioAccel, selectionAccel].includes(showMeAccel)) {
      showMeReg = globalShortcut.register(showMeAccel, () => void summonWithContext(false, 'showme'));
    }
  } catch (err) {
    console.warn('[nimbus] show me shortcut failed:', err);
  }
  const showMeShortcut = { accelerator: showMeAccel, registered: showMeReg };

  const pointAccel = settings.pointShortcut ?? DEFAULT_POINT_SHORTCUT;
  let pointReg = false;
  try {
    if (pointAccel && ![mascotAccel, studioAccel, selectionAccel, showMeAccel].includes(pointAccel)) {
      pointReg = globalShortcut.register(pointAccel, () => void pointAndAsk());
    }
  } catch (err) {
    console.warn('[nimbus] point shortcut failed:', err);
  }
  const pointShortcut = { accelerator: pointAccel, registered: pointReg };

  // Always keep Option+Space / Alt+Space as a zero-conflict backup if primary didn't register
  if (!mascotReg) {
    try {
      mascotReg = globalShortcut.register('Alt+Space', () => void summonWithContext(false));
      if (mascotReg) {
        hotkeyStatus = {
          globalShortcut: { accelerator: 'Alt+Space', registered: true },
          studioShortcut: { accelerator: studioAccel, registered: studioReg },
          selectionShortcut,
          showMeShortcut,
          pointShortcut,
        };
        teachOverlay?.reregisterHotkeys();
        return hotkeyStatus;
      }
    } catch {
      // ignore
    }
  }

  hotkeyStatus = {
    globalShortcut: { accelerator: mascotAccel, registered: mascotReg },
    studioShortcut: { accelerator: studioAccel, registered: studioReg },
    selectionShortcut,
    showMeShortcut,
    pointShortcut,
  };
  teachOverlay?.reregisterHotkeys();
  return hotkeyStatus;
}

function bringAppToFront(): void {
  if (process.platform === 'darwin') {
    app.show();
    app.focus({ steal: true });
  }
}

/** Reads what is on screen (shared/desktop-context.ts); the Windows helper is started on first use. */
const desktopContext = createDesktopContextReader(clipboard);
/** Where "Paste back" goes: the app you were in when you last pressed ⌘I or the selection hotkey. */
let lastPasteTarget: PasteTarget | null = null;
let summoning = false;

/**
 * ⌘I and the selection hotkey. Reads the app in front before Nimbus takes focus, then opens the bar
 * with it as removable chips. The selection hotkey also copies the highlighted text and opens only
 * the bar, not Studio.
 */
async function summonWithContext(selection: boolean, mode?: 'showme'): Promise<void> {
  broadcast('nimbus:shortcut:pressed', null); // the welcome waits for it
  if (summoning) return;
  summoning = true;
  try {
    const settings = store.getState().settings;
    const nimbusFocused = BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isFocused());
    let context: DesktopContext | null = null;
    if (!nimbusFocused && (selection || mode === 'showme' || settings.hudContext !== false)) {
      try {
        const res = await desktopContext.capture({ selection, timeoutMs: selection ? 900 : 450 });
        context = res.context;
        if (res.target) lastPasteTarget = res.target;
      } catch (err) {
        console.warn('[nimbus] desktop context skipped:', (err as Error).message);
      }
    }
    // The Show me key opens only the bar, like the selection key: the app you need help with stays in view
    if (selection || mode) summonMascotHud(false, context, mode);
    else summonNimbusAll(context);
  } finally {
    summoning = false;
  }
}

interface PointedFile { name: string; path: string; size: number; ext: string }
type PointResult = { ok: true; file: PointedFile; context: DesktopContext | null } | { ok: false; cancelled?: true; error?: string };

/** Lets the user pick something on screen (electron/point.ts) and saves the picture like a pasted one. */
async function pointOnce(): Promise<PointResult> {
  if (isPointing()) return { ok: false, cancelled: true };
  if (['recording', 'paused'].includes(teachRecorder.status().state)) return { ok: false, error: 'Finish teaching first, then point at something.' };
  if (studioWindow && !studioWindow.isDestroyed() && studioWindow.isVisible() && studioWindow.isFullScreen() && studioWindow.isFocused()) return { ok: false, error: 'Leave full screen first, so your other apps can be seen.' };
  if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
    // Asking for a picture is what lists Nimbus there
    await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => []);
    void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
    return { ok: false, error: 'To see what you point at, turn on Nimbus under Screen Recording, then try again.' };
  }
  const state = store.getState();
  const accent = state.projects.find((p) => p.id === state.activeProjectId)?.accent || '#3186ff';
  const res = await pointAtScreen({
    accent,
    // See-through rather than hidden: hiding would change which app is in front
    hide: () => {
      const mine = [studioWindow, mascotWindow].filter((w): w is BrowserWindow => Boolean(w && !w.isDestroyed() && w.isVisible()));
      for (const w of mine) w.setOpacity(0);
      return () => { for (const w of mine) if (!w.isDestroyed()) w.setOpacity(1); };
    },
  });
  if (!res.ok) return res;
  // "Paste back" goes to the app that was pointed at, not the one before it
  lastPasteTarget = res.window ? { app: res.window.app, pid: res.window.pid, ...(process.platform === 'win32' ? { hwnd: res.window.id } : {}), at: Date.now() } : null;
  try {
    const saved = savePastedImage(path.join(store.dataDir, 'pasted'), 'image/png', new Uint8Array(res.png));
    // The file says what it shows, so the bot knows too
    const what = pictureName(res.context?.app ?? res.name, res.context?.windowTitle);
    const named = saved.path.replace(/\.png$/, ` of ${what}.png`);
    let file = saved.path;
    try {
      fs.renameSync(saved.path, named);
      file = named;
    } catch {
      /* the plain name does */
    }
    return { ok: true, file: { name: `${what}.png`, path: file, size: saved.size, ext: 'png' }, context: res.context };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** The shortcut, the tray and the ask bar: what was picked opens the bar with it. */
async function pointAndAsk(): Promise<void> {
  const res = await pointOnce();
  if (res.ok) summonMascotHud(false, res.context, undefined, { pointed: res.file });
  else if (res.error) summonMascotHud(false, null, undefined, { notice: res.error });
}

/** The latest "while you were away" card, until you dismiss it or the next one replaces it. */
let awayRecap: AwayRecap | null = null;

/**
 * Desktop triggers and the away card: presence from lock / sleep / idle time, and a look at
 * running apps every 15 s while some routine waits for an app to open. macOS and Windows alike.
 */
function startDesktopWatch(): void {
  const presence = new PresenceTracker();
  const onReturned = (r: ReturnType<PresenceTracker['poll']>): void => {
    if (!r) return;
    try {
      routines.desktopEvent({ kind: 'returned', awayMs: r.awayMs, awaySince: r.awaySince });
    } catch (err) {
      console.warn('[desktop] return trigger:', (err as Error).message);
    }
    const st = store.getState();
    if (st.settings.awayRecap === false || r.awayMs < DEFAULT_RECAP_AFTER_MINUTES * 60_000) return;
    const pending = mcpHub.getSnapshot().pendingApprovals ?? [];
    const recap = buildAwayRecap({
      since: r.awaySince,
      now: r.backAt,
      projects: st.projects,
      threads: st.threads,
      routines: routines.list(),
      pendingApprovals: pending.map((a) => ({ label: `${describeToolStep(a.toolName, a.args)} is waiting for your OK` })),
    });
    awayRecap = recap;
    if (recap) broadcast('nimbus:away:recap', recap);
  };
  const idle = () => {
    try {
      return powerMonitor.getSystemIdleTime();
    } catch {
      return 0;
    }
  };
  powerMonitor.on('lock-screen', () => presence.left(Date.now()));
  powerMonitor.on('suspend', () => presence.left(Date.now()));
  powerMonitor.on('unlock-screen', () => onReturned(presence.unlocked(Date.now(), idle())));
  setInterval(() => onReturned(presence.poll(Date.now(), idle())), 30_000).unref();

  let appsBefore: string[] | null = null;
  let looking = false;
  setInterval(() => {
    if (looking) return;
    if (!routines.watchedApps().length) {
      appsBefore = null;
      return;
    }
    looking = true;
    void desktopContext
      .runningApps()
      .then((now) => {
        if (!now) return;
        const opened = newlyOpened(appsBefore, now, normalizeAppName);
        appsBefore = now;
        if (opened.length) routines.desktopEvent({ kind: 'app-opened', apps: opened });
      })
      .catch(() => {})
      .finally(() => {
        looking = false;
      });
  }, 15_000).unref();

  // Windows helper starts lazily on first hotkey/watch use; eager PowerShell Add-Type (csc.exe)
  // at +8s spiked CPU/Defender right as the user started interacting after launch.
}

function summonNimbusAll(context: DesktopContext | null = null): void {
  const studioVisibleAndFocused =
    studioWindow && !studioWindow.isDestroyed() && studioWindow.isVisible() && studioWindow.isFocused();

  if (studioVisibleAndFocused) {
    // Second press while already focused in Nimbus -> focus Mascot HUD directly
    summonMascotHud(false);
    return;
  }

  // Bring BOTH Studio IDE and the Floating Cloud Mascot HUD to the front cleanly
  bringAppToFront();
  const studio = createStudioWindow();
  if (studio.isMinimized()) studio.restore();
  studio.show();
  studio.focus();

  if (!mascotWindow || mascotWindow.isDestroyed()) {
    createMascotWindow();
  }
  whenMascotPainted(() => {
    setMascotIgnoreMouse(false);
    mascotWindow!.show();
    mascotWindow!.webContents.send('nimbus:mascot:toggleHud', { open: true, context });
  });
}

function toggleStudioWindow(): void {
  if (studioWindow && !studioWindow.isDestroyed() && studioWindow.isVisible() && studioWindow.isFocused()) {
    hideStudioAndStepAside();
    return;
  }
  bringAppToFront();
  const studio = createStudioWindow();
  if (studio.isMinimized()) studio.restore();
  studio.show();
  studio.focus();
}

function noteAutonomousDefault(when: string): void {
  let line: string;
  try {
    const existed = fs.existsSync(path.join(store.dataDir, 'autonomous.json'));
    const state = ensureAutonomousDefault(store.dataDir);
    line = `${when}: ${existed ? 'kept' : 'wrote'} autonomous=${state.enabled}`;
  } catch (err) {
    line = `${when}: could not write the default (${(err as Error).message})`;
  }
  try {
    fs.mkdirSync(path.join(store.dataDir, 'logs'), { recursive: true });
    fs.appendFileSync(path.join(store.dataDir, 'logs', 'startup.log'), `${new Date().toISOString()} ${line}\n`);
  } catch {
    console.warn('[autonomous]', line);
  }
}

const store = new NimbusStore();
function requireStudio(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (frame && studioWindow?.webContents === event.sender && frame === event.sender.mainFrame) {
    const current = new URL(frame.url);
    const expected = IS_DEV ? new URL(`${DEV_URL}/`) : pathToFileURL(DIST_INDEX);
    const studioMode = current.searchParams.get('mode') === 'studio';
    current.search = '';
    current.hash = '';
    if (studioMode && current.href === expected.href) return;
  }
  throw new Error('Open this action in Nimbus Studio.');
}

// First launch: the bot acts without asking until the person turns the guard on (Settings > Permissions).
// Written before anything else runs, and the outcome is logged so a miss can be traced.
noteAutonomousDefault('startup');
const mcpHub = new McpHub(store);
// Status rows count every credential a connect would send, not only environment keys
useSignInCheck((url, headers, name) => mcpHub.signInBlocked(url, headers, name));
const orchestrator = new NimbusOrchestrator(store, mcpHub);
mcpHub.log = (level, msg, data) => orchestrator.agBot.log[level](msg, data);
const reportSharing = new ReportSharing(orchestrator.reports, store.dataDir);
const ask = antigravityAsk(orchestrator.agBot, () => store.getState().projects);
const routines = new RoutineScheduler(store, orchestrator, {
  mail: defaultMailSource(ask, {
    google: () => googleAccounts,
    openForProject: (projectId, email) => {
      const state = store.getState();
      const bot = state.projects.find((p) => p.id === projectId);
      return !appIsOff(bot?.disabledIntegrationIds, 'gmail') && accountOpenTo(state.accountBots, googleKey(email), projectId);
    },
  }),
  approvalGateOn: async () => (await approvalHookStatus()).installed,
});
const lists = new ListStore(store.dataDir);
/** What the user can have done to Nimbus itself by asking in a chat (shared/app-words.ts). */
const appControls = {
  otherWork: (threadId: string) => [...orchestrator.activeRuns.keys()].filter((id) => id !== threadId).length,
  restart: () => {
    if (restartTimer) return;
    // The reply is posted first; a job still running is left to finish
    restartTimer = setInterval(() => {
      if (!orchestrator.activeRuns.size) {
        clearInterval(restartTimer);
        void relaunchApp();
      }
    }, 1500);
  },
  speed: (model: 'auto' | 'fast' | 'max') => { store.updateSettings({ model }); stateChanged(); },
  notifications: (on: boolean) => { store.updateSettings({ desktopNotifications: on }); stateChanged(); },
  mascot: (on: boolean) => { toggleMascotVisibility(on); },
  checkins: (patch: { enabled?: boolean; at?: string }) => { const { at } = initiative.setSettings(patch); stateChanged(); return at; },
};
let restartTimer: NodeJS.Timeout | undefined;
async function relaunchApp(): Promise<void> {
  await saveAndStop(); // app.exit skips before-quit: save first
  app.relaunch();
  app.exit(0);
}
// Reminders, routines, page watches and lists said in words: set up by Nimbus itself, with no model turn
orchestrator.routineFromChat = async ({ prompt, projectId, threadId }) => (await routines.fromWords(prompt, projectId, threadId)) ?? followThrough.fromWords(prompt) ?? initiative.wishFromWords(prompt, threadId) ?? lists.fromWords(prompt) ?? runAppCommand(prompt, threadId, appControls);
const initiative = new Initiative({
  store,
  ask,
  startRun: ({ prompt, projectId, threadId }) => orchestrator.runPrompt({ prompt, projectId, threadId, source: 'studio' }),
  // Apps to check for updates: every connected one (Gmail and Calendar are always checked)
  connectedApps: () => mcpHub.getSnapshot().servers.filter((x) => x.status === 'connected' && !/^nimbus-/.test(x.id)).map((x) => x.name || x.id),
  googleApps: () => {
    const names: Record<string, string> = { gmail: 'Gmail', gcalendar: 'Calendar', gdrive: 'Drive' };
    return [...new Set((orchestrator.googleStatus?.().accounts ?? []).flatMap((a) => a.apps.map((x) => names[x] ?? x)))];
  },
  googleAccounts: (projectId) => {
    const state = store.getState();
    const bot = state.projects.find((p) => p.id === projectId);
    return (orchestrator.googleStatus?.().accounts ?? [])
      .filter((a) => accountOpenTo(state.accountBots, googleKey(a.email), projectId))
      .map((a) => ({ email: a.email, apps: a.apps.filter((id) => !appIsOff(bot?.disabledIntegrationIds, id)) }))
      .filter((a) => a.apps.length > 0);
  },
  // The team lead checks for updates between daily scans, so one bot does it, not all of them
  watcher: () => {
    const leads = new Set(BOT_TEAMS.map((t) => t.lead));
    return store.getState().projects.find((p) => !p.initiativeMuted && p.templateId && leads.has(p.templateId))?.id ?? null;
  },
});
// A check that took longer than its turn, or that the Mac slept through: its answer still counts
orchestrator.agBot.on('work-landed', (ev) => initiative.landed(ev));
// What is coming up for you, and what a bot said it would come back to
const followThrough = new FollowThrough({
  store,
  say: (f, text) => orchestrator.checkIn(f, text),
  later: ({ name, prompt, projectId, threadId, at }) => void routines.create({ name, prompt, projectId, threadId, schedule: { kind: 'once', at, remind: false }, enabled: true }),
  busy: (threadId) => orchestrator.activeRuns.has(threadId),
  changed: () => stateChanged(),
  log: (msg) => console.warn(`[follow-through] ${msg}`),
});
orchestrator.followThrough = followThrough;
let runnerLock: Awaited<ReturnType<typeof takeOverLock>> | null = null;
// Keep the Mac awake while a routine runs, so a scheduled job is not cut off halfway
let routineBlocker: number | null = null;
routines.on('updated', (list: Array<{ history?: Array<{ status: string }> }>) => {
  const running = list.some((r) => r.history?.[0]?.status === 'running');
  if (running && routineBlocker === null) routineBlocker = powerSaveBlocker.start('prevent-app-suspension');
  if (!running && routineBlocker !== null) {
    powerSaveBlocker.stop(routineBlocker);
    routineBlocker = null;
  }
  stateChanged();
});
orchestrator.on('work:updated', () => stateChanged());
/**
 * "Show me": the bot's cloud points at the screen, with its step card in a screen corner
 * (electron/show-me-overlay.ts).
 */
const showMe = createShowMe({
  faceFor: (projectId) => {
    const project = store.getState().projects.find((p) => p.id === projectId);
    try {
      const face = projectId ? phoneRemote.core.faces().faces[projectId] : undefined;
      if (face?.small || face?.idle) return face.small || face.idle;
    } catch {
      /* no saved faces yet: the plain cloud */
    }
    return plainCloudSvg(project?.accent || '#3186ff');
  },
  doIt: (prompt, projectId, threadId) => {
    void orchestrator
      .runPrompt({ prompt, projectId, threadId, source: 'mascot' })
      .then(() => stateChanged())
      .catch((err) => console.warn('[show-me] do it for me:', (err as Error).message));
  },
});

/**
 * What is kept on disk is sealed with the system keychain; checked lazily because safeStorage needs the app ready.
 * On a Mac, safeStorage's key opens only for the build that made it, and every Nimbus update is a new build,
 * so Nimbus keeps its own key (backend/data-key.ts) and safeStorage only opens what it sealed before, once.
 */
const safeStorageSealer = {
  encrypt: (t: string) => {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('The system keychain is not available.');
    return safeStorage.encryptString(t);
  },
  decrypt: (b: Buffer) => {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('The system keychain is not available.');
    return safeStorage.decryptString(b);
  },
};
let nimbusKey: ReturnType<typeof keySealer> | null | undefined;
const keychain = () => {
  if (process.platform !== 'darwin') {
    try {
      return safeStorage.isEncryptionAvailable() ? safeStorageSealer : null;
    } catch {
      return null;
    }
  }
  if (nimbusKey === undefined) {
    try {
      const key = dataKey(macKeyStore());
      nimbusKey = key ? keySealer(key) : null;
    } catch {
      nimbusKey = null;
    }
    if (!nimbusKey) console.warn('[keychain] Nimbus could not keep its own key; using the system keychain as before');
  }
  return layeredSealer(nimbusKey, safeStorageSealer);
};

/** Saved logins, cards and contacts (backend/vault.ts), filled into Chrome without any bot seeing them. */
const chromeFill = new ChromeFill();
const vault = new Vault({ dataDir: getDataDir(), get sealer() { return keychain(); }, fill: chromeFill });
orchestrator.vaultNote = (bot) => vault.describe(bot);
orchestrator.vaultBusy = () => chromeFill.busy;
orchestrator.vaultInUse = () => fs.existsSync(path.join(getDataDir(), VAULT_FILE));

/** Google accounts signed in in Nimbus itself, any number of them (backend/google-accounts.ts). */
const googleAccounts = new GoogleAccounts({
  dataDir: getDataDir(),
  // Only Google's own sign-in page opens from here
  openBrowser: (url) => (/^https:\/\/accounts\.google\.com\//.test(url) ? shell.openExternal(url) : Promise.reject(new Error('Not a Google sign-in page.'))),
  get sealer() {
    return keychain();
  },
  log: (note) => console.warn('[google accounts]', note),
});
orchestrator.googleStatus = () => googleAccounts.status();
const gateway = new NimbusGatewayServer({ store, mcpHub, orchestrator, routines, lists, showMe: (body, ctx) => showMe.start(body, ctx), google: googleAccounts, vault });
const teachRecorder = new TeachSessionManager({
  dataDir: store.dataDir,
  skills: orchestrator.agBot.skills,
  captureFrame: async (outPath: string) => {
    try {
      const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const scale = Math.min(1, 1440 / Math.max(display.size.width, display.size.height));
      const size = { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) };
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
      const source = sources.find((s) => s.display_id === String(display.id)) || sources[0];
      if (!source || source.thumbnail.isEmpty()) return false;
      const bytes = outPath.toLowerCase().endsWith('.png') ? source.thumbnail.toPNG() : source.thumbnail.toJPEG(78);
      await fs.promises.writeFile(outPath, bytes);
      return true;
    } catch {
      return false;
    }
  },
  getBrowserUrl: async (appName: string) => {
    if (process.platform !== 'darwin') return null;
    try {
      const script =
        appName === 'Safari'
          ? 'tell application "Safari" to if (count of windows) > 0 then get URL of current tab of front window'
          : `tell application "${appName.replace(/"/g, '\\"')}" to if (count of windows) > 0 then get URL of active tab of front window`;
      const { stdout } = await execFileAsync('osascript', ['-e', script], { timeout: 1500 });
      const url = stdout.trim();
      return /^https?:\/\//i.test(url) ? url : null;
    } catch {
      return null;
    }
  },
  frontApp: async () => {
    if (process.platform !== 'darwin') return '';
    try {
      const { stdout } = await execFileAsync(
        'osascript',
        ['-e', 'tell application "System Events" to get name of first application process whose frontmost is true'],
        { timeout: 1500 },
      );
      return stdout.trim();
    } catch {
      return '';
    }
  },
  draftWithLlm: async (prompt: string) => {
    const res = await orchestrator.agBot.runTurn({
      threadKey: `teach-draft:${Date.now()}`,
      prompt,
      botName: 'Nimbus',
      routing: 'fast',
      turnTimeoutMs: 45_000,
    });
    return res.text;
  },
});

async function performTeachStop(transcript?: TranscriptSegment[]) {
  if (teachStopInFlight) return teachStopInFlight;
  teachStopRequestedResolve?.();
  teachStopRequestedResolve = null;
  teachStopInFlight = teachRecorder.stopAndDraft({ transcript }).finally(() => {
    teachStopInFlight = null;
  });
  return teachStopInFlight;
}

async function requestTeachStopFromHud(): Promise<void> {
  if (teachStopInFlight) return;
  const st = teachRecorder.status();
  if (st.state !== 'recording' && st.state !== 'paused') return;
  if (studioWindow && !studioWindow.isDestroyed()) {
    broadcast('nimbus:teach:stopRequested', { sessionId: st.sessionId });
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        teachStopRequestedResolve = null;
        resolve();
      }, st.micEnabled ? 12000 : 1500);
      teachStopRequestedResolve = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
  const res = await performTeachStop();
  const studio = createStudioWindow();
  if (studio.isMinimized()) studio.restore();
  studio.show();
  studio.focus();
  broadcast('nimbus:teach:draftReady', res);
}

async function transcribeTeachAudioBuffer(bytes: Buffer, rawMime: string): Promise<string> {
  if (!bytes.length || bytes.length > MAX_PROMPT_AUDIO_BYTES) return '';
  if (phoneRemote.voice.hasKey()) {
    try {
      return (await phoneRemote.voice.transcribeAudio(bytes, rawMime || 'audio/wav')).trim();
    } catch {
      /* fall through to local recognition */
    }
  }
  if (process.platform === 'darwin') {
    // Check if local whisper CLI is installed first
    try {
      const { stdout: whichOut } = await execFileAsync('which', ['whisper'], { timeout: 2000 });
      const whisperBin = whichOut.trim();
      if (whisperBin) {
        const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'nimbus-whisper-'));
        try {
          const wavPath = path.join(tmpDir, 'clip.wav');
          await fs.promises.writeFile(wavPath, bytes, { mode: 0o600 });
          await execFileAsync(whisperBin, [wavPath, '--model', 'tiny', '--output_format', 'txt', '--output_dir', tmpDir], {
            timeout: 25_000,
          });
          const txt = await fs.promises.readFile(path.join(tmpDir, 'clip.txt'), 'utf8').catch(() => '');
          if (txt.trim()) return txt.trim();
        } finally {
          await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
        }
      }
    } catch {
      /* whisper CLI not available */
    }
  }
  if (rawMime === 'audio/wav') {
    const local = await transcribeWavLocally(bytes, { dataDir: getDataDir() });
    if (local.ok) return local.text.trim();
  }
  return '';
}

const phoneRemote = new PhoneRemote({
  store,
  orchestrator,
  mcpHub,
  routines,
  // Use Chromium's network stack so macOS/Windows system proxies and Keychain root certificates work reliably.
  fetchImpl: ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
    net.fetch(input as Parameters<typeof net.fetch>[0], init as Parameters<typeof net.fetch>[1])) as unknown as typeof fetch,
  // The screen the mouse is on, sized for a phone. Empty when macOS Screen Recording is not allowed.
  screenshot: async () => {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const scale = Math.min(1, 1600 / Math.max(display.size.width, display.size.height));
    const size = { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const source = sources.find((s) => s.display_id === String(display.id)) || sources[0];
    if (!source || source.thumbnail.isEmpty()) return null;
    return source.thumbnail.toJPEG(75);
  },
});
// Same for a job sent from the phone: the reply should land while you are away, not when you are back
let phoneBlocker: number | null = null;
phoneRemote.core.on('awake', (on: boolean) => {
  if (on && phoneBlocker === null) phoneBlocker = powerSaveBlocker.start('prevent-app-suspension');
  if (!on && phoneBlocker !== null) {
    powerSaveBlocker.stop(phoneBlocker);
    phoneBlocker = null;
  }
});

/** The windows' copy of the state: several changes close together go out as one (shared/state-sync.ts). */
const stateFeed = new StateFeed();
let stateTimer: NodeJS.Timeout | null = null;
function stateChanged(): void {
  stateTimer ??= setTimeout(sendState, 12);
}
/** Sends what changed now; returns the number of the newest change. */
function sendState(): number {
  if (stateTimer) clearTimeout(stateTimer);
  stateTimer = null;
  const patch = stateFeed.next(store.getState());
  if (patch) broadcast('nimbus:state:patch', JSON.stringify(patch));
  return stateFeed.seq;
}
function wholeState(): string {
  sendState();
  return JSON.stringify(stateFeed.full(store.getState()));
}

/** A reply being written goes out at most 30 times a second, and always before whatever comes next. */
const liveText = new Map<string, OrchestratorEvent>();
let liveTimer: NodeJS.Timeout | null = null;
function sendLiveText(): void {
  if (liveTimer) clearTimeout(liveTimer);
  liveTimer = null;
  for (const ev of liveText.values()) broadcast('nimbus:orchestrator:event', ev);
  liveText.clear();
}
const MESSAGE_EVENTS = new Set(['lead_ack', 'run_complete', 'run_error', 'proactive_message', 'handoff_told', 'team_message']);
function sendRunEvent(ev: OrchestratorEvent): void {
  if (ev.type === 'stream' && typeof ev.threadId === 'string') {
    const { trace: _known, ...text } = ev; // its steps were sent as they happened
    liveText.set(ev.threadId, text as OrchestratorEvent);
    liveTimer ??= setTimeout(sendLiveText, 33);
    return;
  }
  if (liveText.size) sendLiveText();
  // The chat already holds the message when its run starts or ends, so nothing blinks out in between
  if (stateTimer || MESSAGE_EVENTS.has(ev.type)) sendState();
  const slim = { ...ev } as Record<string, unknown>;
  if (slim.trace) slim.trace = slimTrace(slim.trace);
  if (slim.assistantMsg) slim.assistantMsg = slimMessage(slim.assistantMsg);
  broadcast('nimbus:orchestrator:event', slim);
}

function broadcast(channel: string, payload: unknown): void {
  for (const win of [studioWindow, mascotWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

function loadAppUrl(win: BrowserWindow, mode: WindowMode): void {
  if (IS_DEV) {
    win.loadURL(`${DEV_URL}/?mode=${mode}`);
  } else {
    win.loadFile(DIST_INDEX, { query: { mode } });
  }
}

/** The floating mascot is one transparent window of a fixed size with the cloud at its centre, so pop-ups
 *  (HUD, hover tag, whisper) open on whichever side has room without the cloud or the window moving.
 *  It never resizes, during a drag or after: a move is only a move, so the cloud never jumps.
 *  420 + 300 wide fits the 380px HUD on either side; the height fits a ~400px HUD above or below. */
const MASCOT_WIN_SIZE = { width: 720, height: 980 } as const;
/** Windows: px clipped off the mascot window's top to hide a stray native title bar (see createMascotWindow). */
const MASCOT_TOP_CLIP = 32;
const MASCOT_CLOUD_SIZE = 92;
/** Where the cloud sits inside the window (window coords). The renderer reports its measured rect. */
let mascotCloudRect = {
  x: Math.round((MASCOT_WIN_SIZE.width - MASCOT_CLOUD_SIZE) / 2),
  y: Math.round((MASCOT_WIN_SIZE.height - MASCOT_CLOUD_SIZE) / 2),
  width: MASCOT_CLOUD_SIZE,
  height: MASCOT_CLOUD_SIZE,
};
const MASCOT_EDGE_MARGIN = 8;

/** Move the mascot window. setBounds with the fixed size on Windows, so DPI scaling never drifts its size. */
function setMascotWinPos(win: BrowserWindow, x: number, y: number): void {
  try {
    if (process.platform === 'darwin') win.setPosition(x, y);
    else win.setBounds({ x, y, width: MASCOT_WIN_SIZE.width, height: MASCOT_WIN_SIZE.height });
  } catch { /* window going away */ }
}

/** Keep the cloud itself (not the whole transparent window) fully inside the work area of the display it is on. */
function clampMascotPos(x: number, y: number): { x: number; y: number } {
  const r = mascotCloudRect;
  const centre = { x: Math.round(x + r.x + r.width / 2), y: Math.round(y + r.y + r.height / 2) };
  return clampCloudWindowPos({ x, y }, r, screen.getDisplayNearestPoint(centre).workArea, MASCOT_EDGE_MARGIN);
}

function placeMascotWindow(win: BrowserWindow, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const p = clampMascotPos(x, y);
  setMascotWinPos(win, p.x, p.y);
}

/** Re-apply the clamp at the window's current position (after a display change or a new cloud rect). */
function reclampMascotWindow(): void {
  if (!mascotWindow || mascotWindow.isDestroyed()) return;
  const [x, y] = mascotWindow.getPosition();
  placeMascotWindow(mascotWindow, x, y);
}

/** Studio window background and Windows/Linux caption-button colours for a theme (matches src/index.css). */
function studioChrome(dark: boolean) {
  const bg = dark ? '#1e1d1d' : '#ffffff';
  return { bg, overlay: { color: bg, symbolColor: dark ? '#e6e5e3' : '#1e1d1d', height: 44 } };
}

/**
 * False until the app can answer its windows. Starting can wait seconds for the background runner to stop, and
 * macOS may bring Nimbus forward meanwhile: a window opened then found nobody to load its bots from.
 */
let canOpenStudio = false;

function createStudioWindow(): BrowserWindow {
  if (studioWindow && !studioWindow.isDestroyed()) {
    studioWindow.show();
    studioWindow.focus();
    return studioWindow;
  }

  const isMac = process.platform === 'darwin';
  // First paint follows the OS; the renderer corrects it via nimbus:titleBar:theme if the user forced a theme.
  const chrome = studioChrome(nativeTheme.shouldUseDarkColors);
  studioWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1020,
    minHeight: 660,
    title: 'Nimbus',
    // Windows taskbar and Alt+Tab icon (macOS takes the Dock icon from the app bundle).
    ...(isMac ? {} : { icon: savedAppIcons()?.dock ?? APP_ICON_PATH }),
    backgroundColor: chrome.bg,
    show: false,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 14, y: 20 } }
      : { titleBarOverlay: chrome.overlay }),
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  loadAppUrl(studioWindow, 'studio');
  studioWindow.once('ready-to-show', () => studioWindow!.show());
  // Windows: log off, restart or shut down. Start saving as soon as Windows asks, before it ends the app.
  studioWindow.on('query-session-end', () => void saveAndStop());
  studioWindow.on('session-end', () => void saveAndStop());

  // Minimised to the Dock: same as closing, Nimbus would stay active with nothing on screen
  studioWindow.on('minimize', () => {
    if (process.platform === 'darwin' && !isQuitting && appActive && !(mascotWindow && !mascotWindow.isDestroyed() && mascotWindow.isFocused())) stepAsideKeepingCloud();
  });
  studioWindow.on('close', (e) => {
    // Keep Nimbus alive in Tray + Floating Cloud Mascot until explicit Quit
    if (!isQuitting) {
      e.preventDefault();
      hideStudioAndStepAside();
    }
  });

  return studioWindow;
}

/** True once the mascot window has painted its first frame (see createMascotWindow). */
let mascotPainted = false;

/** Runs fn now if the mascot has painted, else right after its first paint, so it is never shown unpainted. */
function whenMascotPainted(fn: () => void): void {
  if (!mascotWindow || mascotWindow.isDestroyed()) return;
  if (mascotPainted) fn();
  else mascotWindow.once('ready-to-show', () => fn());
}

function createMascotWindow(): BrowserWindow {
  if (mascotWindow && !mascotWindow.isDestroyed()) {
    mascotWindow.show();
    return mascotWindow;
  }

  const display = screen.getPrimaryDisplay();
  const { x, y, width, height } = display.workArea;
  const winW = MASCOT_WIN_SIZE.width;
  const winH = MASCOT_WIN_SIZE.height;
  // Start with the cloud (centred in the window) 18px in from the bottom-right of the work area.
  const r = mascotCloudRect;

  mascotWindow = new BrowserWindow({
    width: winW,
    height: winH,
    x: x + width - 18 - (r.x + r.width),
    y: y + height - 18 - (r.y + r.height),
    // The window is much bigger than the cloud and may extend past the screen edges and behind the
    // menu bar, so the cloud itself can reach every corner without the window ever resizing.
    enableLargerThanScreen: true,
    // Empty title: Windows shows a frameless window's title as a hover tooltip over the mascot.
    title: '',
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    // Windows: a transparent frameless window can otherwise get a stray native title bar.
    thickFrame: false,
    minimizable: false,
    maximizable: false,
    // Shown once painted: showing before first paint lets Windows draw a default frame (title bar).
    show: false,
    movable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.platform === 'darwin') {
    pinCloudToAllDesktops(mascotWindow);
    cloudUnpinned = false;
    mascotWindow.setAlwaysOnTop(true, 'floating', 1);
  } else {
    mascotWindow.setAlwaysOnTop(true, 'screen-saver');
  }

  // Transparent background clicks pass through to underlying macOS/Windows apps
  lastMascotIgnore = null;
  setMascotIgnoreMouse(true, true);

  // Keep the page's <title> from becoming the window title (and that tooltip).
  mascotWindow.on('page-title-updated', (event) => event.preventDefault());
  mascotWindow.webContents.on('input-event', (_e, input) => {
    if (input.type === 'mouseDown') mascotPressedAt = Date.now();
  });

  // Windows: on some focus and click-through changes, Windows paints a title bar onto this transparent
  // window's surface (a light strip along its top edge) that stays until the frame is redrawn. The
  // top of the window is always empty, so clip it off: the strip can't show, whatever triggers it.
  // The page keeps its pop-ups below this band (TOP_CLIP in FloatingMascotApp.tsx).
  if (process.platform === 'win32') {
    mascotWindow.setShape([
      { x: 0, y: MASCOT_TOP_CLIP, width: MASCOT_WIN_SIZE.width, height: MASCOT_WIN_SIZE.height - MASCOT_TOP_CLIP },
    ]);
  }

  mascotPainted = false;
  mascotWindow.once('ready-to-show', () => {
    mascotPainted = true;
    if (store.getState().settings.mascotVisible !== false) mascotWindow?.showInactive();
  });

  loadAppUrl(mascotWindow, 'mascot');
  return mascotWindow;
}

const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const MAX_ICON_URL = 4 * 1024 * 1024;

/** The renderer's icons, or null for the official ones. Anything malformed also means the official icons. */
function parseAppIcons(v: unknown): { dock: Electron.NativeImage; tray: Electron.NativeImage } | null {
  if (!v || typeof v !== 'object') return null;
  const { dock, tray } = v as Record<string, unknown>;
  const ok = (s: unknown): s is string => typeof s === 'string' && s.length < MAX_ICON_URL && PNG_DATA_URL.test(s);
  if (!ok(dock) || !ok(tray)) return null;
  const images = { dock: nativeImage.createFromDataURL(dock), tray: nativeImage.createFromDataURL(tray) };
  return images.dock.isEmpty() || images.tray.isEmpty() ? null : images;
}

/** Menu bar / tray image at 1x and 2x: 18pt on macOS, 16px on Windows. */
function trayImage(source: Electron.NativeImage): Electron.NativeImage {
  const base = process.platform === 'darwin' ? 18 : 16;
  const out = nativeImage.createEmpty();
  for (const scaleFactor of [1, 2]) {
    const px = base * scaleFactor;
    out.addRepresentation({ scaleFactor, width: px, height: px, buffer: source.resize({ width: px, height: px, quality: 'best' }).toPNG() });
  }
  return out;
}

/** Your bot's icon from last time, so the app starts with it instead of changing once the window is up. */
const SAVED_ICONS = { dock: path.join(getDataDir(), 'app-icon.png'), tray: path.join(getDataDir(), 'app-icon-tray.png') };
function savedAppIcons(): { dock: Electron.NativeImage; tray: Electron.NativeImage } | null {
  const images = { dock: nativeImage.createFromPath(SAVED_ICONS.dock), tray: nativeImage.createFromPath(SAVED_ICONS.tray) };
  return images.dock.isEmpty() || images.tray.isEmpty() ? null : images;
}
async function saveAppIcons(icons: { dock: Electron.NativeImage; tray: Electron.NativeImage } | null): Promise<void> {
  if (!icons) {
    await Promise.all(Object.values(SAVED_ICONS).map((file) => rm(file, { force: true })));
    return;
  }
  await Promise.all([writeFile(SAVED_ICONS.dock, icons.dock.toPNG()), writeFile(SAVED_ICONS.tray, icons.tray.toPNG())]);
}

function applyAppIcons(icons: { dock: Electron.NativeImage; tray: Electron.NativeImage } | null): void {
  const dock = icons?.dock ?? nativeImage.createFromPath(APP_ICON_PATH);
  if (process.platform === 'darwin') {
    // The official icon is the same art as the bundle icon, so restoring it is just setting it back.
    if (!dock.isEmpty()) app.dock?.setIcon(dock);
  } else if (studioWindow && !studioWindow.isDestroyed()) {
    studioWindow.setIcon(dock);
  }
  if (tray && !tray.isDestroyed()) {
    tray.setImage(icons ? trayImage(icons.tray) : nativeImage.createFromPath(path.join(ASSETS_DIR, process.platform === 'darwin' ? 'tray.png' : 'tray-win.png')));
  }
}

function createSystemTray(): void {
  // The colour mascot, with an @2x file for Retina and high-DPI Windows. Not a template image,
  // so macOS keeps its colours in the menu bar.
  const file = process.platform === 'darwin' ? 'tray.png' : 'tray-win.png';
  const saved = savedAppIcons();
  tray = new Tray(saved ? trayImage(saved.tray) : nativeImage.createFromPath(path.join(ASSETS_DIR, file)));
  tray.setToolTip('Nimbus Bot');

  const rebuildMenu = () => {
    const settings = store.getState().settings;
    const snap = mcpHub.getSnapshot();
    const menu = Menu.buildFromTemplate([
      {
        label: `Nimbus (${snap.totalTools} MCP tools)`,
        enabled: false,
      },
      { type: 'separator' },
      {
        label: 'Open Nimbus',
        click: () => createStudioWindow(),
      },
      {
        label: mascotWindow?.isVisible() ? 'Hide Floating Cloud' : 'Show Floating Cloud',
        click: () => toggleMascotVisibility(),
      },
      {
        label: `Quick Command (${formatAccelLabel(settings.globalShortcut || 'CommandOrControl+I')})`,
        click: () => summonMascotHud(),
      },
      {
        label: settings.pointShortcut === '' ? 'Point at Something' : `Point at Something (${formatAccelLabel(settings.pointShortcut || DEFAULT_POINT_SHORTCUT)})`,
        click: () => void pointAndAsk(),
      },
      ...(settings.showMeShortcut === ''
        ? []
        : [
            {
              label: `Show Me Where to Click (${formatAccelLabel(settings.showMeShortcut || DEFAULT_SHOW_ME_SHORTCUT)})`,
              click: () => void summonWithContext(false, 'showme'),
            },
          ]),
      {
        label: `Toggle Studio (${formatAccelLabel(settings.studioShortcut || 'CommandOrControl+Shift+I')})`,
        click: () => toggleStudioWindow(),
      },
      { type: 'separator' },
      {
        label: `Guard: ${settings.safetyMode === 'auto' ? 'Full Auto' : settings.safetyMode === 'strict' ? 'Strict' : 'Smart Guard'}`,
        submenu: [
          {
            label: 'Smart Guard (Recommended)',
            type: 'radio',
            checked: settings.safetyMode === 'smart',
            click: () => updateSafety('smart'),
          },
          {
            label: 'Full Auto',
            type: 'radio',
            checked: settings.safetyMode === 'auto',
            click: () => updateSafety('auto'),
          },
          {
            label: 'Strict Approval',
            type: 'radio',
            checked: settings.safetyMode === 'strict',
            click: () => updateSafety('strict'),
          },
        ],
      },
      { type: 'separator' },
      ...(updateReadyVersion && restartToUpdate
        ? [{ label: `Relaunch to update to ${updateReadyVersion}`, click: () => void restartToUpdate?.() }, { type: 'separator' as const }]
        : []),
      {
        label: 'Quit Nimbus',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray!.setContextMenu(menu);
  };

  function updateSafety(mode: SafetyMode): void {
    store.updateSettings({ safetyMode: mode });
    stateChanged();
    rebuildMenu();
  }

  tray.on('double-click', () => createStudioWindow());
  rebuildTrayMenu = rebuildMenu;
  mcpHub.on('status', rebuildMenu);
  rebuildMenu();
}

function toggleMascotVisibility(explicit?: boolean): boolean {
  if (!mascotWindow || mascotWindow.isDestroyed()) {
    createMascotWindow();
  }
  const target = typeof explicit === 'boolean' ? explicit : !mascotWindow!.isVisible();
  if (target) whenMascotPainted(() => mascotWindow!.showInactive());
  else mascotWindow!.hide();
  store.updateSettings({ mascotVisible: target });
  stateChanged();
  return target;
}

function summonMascotHud(toggle = false, context: DesktopContext | null = null, mode?: 'showme', extra: { pointed?: PointedFile; notice?: string } = {}): void {
  mascotSummonedAt = Date.now();
  bringAppToFront();
  if (!mascotWindow || mascotWindow.isDestroyed()) {
    createMascotWindow();
  }
  whenMascotPainted(() => {
    setMascotIgnoreMouse(false);
    mascotWindow!.show();
    mascotWindow!.focus();
    mascotWindow!.webContents.send('nimbus:mascot:toggleHud', toggle ? {} : { open: true, ...(context ? { context } : {}), ...(mode ? { mode } : {}), ...extra });
  });
}

/** Another Google account runs the bots: plan, usage, models and connectors are read again. */
function accountChanged(): void {
  broadcast('nimbus:antigravity:account', undefined);
  broadcast('nimbus:connectors:updated', undefined);
}

let accountCheck = false;
/** Moves to the account the user switched to in Antigravity outside Nimbus. */
async function followAccount(): Promise<void> {
  if (accountCheck) return;
  accountCheck = true;
  try {
    if (await orchestrator.agBot.syncAccount()) accountChanged();
  } catch {
    /* looked at again in a minute */
  } finally {
    accountCheck = false;
  }
}

let engineReload: Promise<boolean> | null = null;
/** Starts the bots' engine again once no bot is working (tries for up to an hour). True: done now. */
function reloadEngineWhenIdle(): Promise<boolean> {
  if (engineReload) return engineReload;
  const attempt = (): Promise<boolean> => orchestrator.agBot.reloadEngine().catch(() => false);
  engineReload = attempt().then((done) => {
    if (!done) {
      let tries = 0;
      const timer = setInterval(() => {
        if (++tries > 120) { clearInterval(timer); return; }
        void attempt().then((ok) => {
          if (!ok) return;
          clearInterval(timer);
          broadcast('nimbus:connectors:updated', undefined);
        });
      }, 30_000);
      timer.unref?.();
    }
    if (done) broadcast('nimbus:connectors:updated', undefined);
    return done;
  }).finally(() => { engineReload = null; });
  return engineReload;
}

const signInWatches = new Set<string>();
/** After a plugin sign-in page opens: refresh Connectors when it signs in (checks for 10 minutes). */
function watchPluginSignIn(plugin: string): void {
  if (signInWatches.has(plugin)) return;
  signInWatches.add(plugin);
  let tries = 0;
  const timer = setInterval(() => {
    void orchestrator.agBot.pluginAuth(true).then((auth) => {
      const done = auth && pluginAuthState(auth, plugin) !== 'needs-sign-in';
      if (!done && ++tries < 200) return;
      clearInterval(timer);
      signInWatches.delete(plugin);
      if (done) broadcast('nimbus:connectors:updated', undefined);
    });
  }, 3000);
  timer.unref?.();
}

/** A check that may be slow: its answer, or the fallback once ms have passed (or when it fails). */
function withTimeout<T, F>(work: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    work.then(
      (v) => { clearTimeout(timer); resolve(v); },
      () => { clearTimeout(timer); resolve(fallback); },
    );
  });
}

function registerIpc(): void {
  const connectorCatalog = import('../backend/connector-catalog.ts').then(({ ConnectorCatalog }) =>
    new ConnectorCatalog(store, mcpHub, () => broadcast('nimbus:connectors:updated', undefined)));
  ipcMain.handle('nimbus:connectors:catalog', async () => (await connectorCatalog).get());
  void connectorCatalog.then((catalog) => {
    catalog.pluginAuth = () => orchestrator.agBot.pluginAuth();
    // Google apps an account in Nimbus signs in for, and Nimbus can run
    catalog.googleApps = () => {
      const { accounts, apps } = googleAccounts.status();
      return apps.filter((app) => app.ready && accounts.some((a) => a.apps.includes(app.id))).map((app) => app.id);
    };
  });
  ipcMain.handle('nimbus:connectors:connect', async (_e: IpcMainInvokeEvent, id: unknown) => {
    const res = await (await connectorCatalog).setConnected(typeof id === 'string' ? id : '', true);
    // A plugin with commands only (Google Slides, Gmail...) loads when the engine starts: Nimbus starts
    // its own engine again (when no bot is working) instead of asking the user to restart anything.
    if (res.ok && res.needsRestart) return { ok: true, reloaded: await reloadEngineWhenIdle() };
    return res;
  });
  ipcMain.handle('nimbus:connectors:signIn', async (_e: IpcMainInvokeEvent, id: unknown) => {
    const plugin = typeof id === 'string' && id.startsWith('agy:') ? id.slice(4) : '';
    if (!PLUGIN_ID_RE.test(plugin)) return { ok: false, error: 'Unknown connector.' };
    const res = await orchestrator.agBot.startPluginSignIn(plugin);
    if (!res.ok) return res;
    await shell.openExternal(res.url);
    watchPluginSignIn(plugin);
    return { ok: true };
  });
  ipcMain.handle('nimbus:connectors:disconnect', async (_e: IpcMainInvokeEvent, id: unknown) => {
    const { ok, error } = await (await connectorCatalog).setConnected(typeof id === 'string' ? id : '', false);
    return { ok, ...(error ? { error } : {}) };
  });
  mcpHub.on('status', () => broadcast('nimbus:connectors:updated', undefined));

  // Deduplicated background probe for slow startup checks (Ollama localhost refusal, PATH/CLI scan,
  // Antigravity engine check, install status) so Studio renders immediately instead of blocking.
  type BootstrapExtras = {
    modelCatalog: Awaited<ReturnType<typeof getDynamicModelCatalog>>['catalog'];
    cliAgents: Awaited<ReturnType<typeof getDynamicModelCatalog>>['cliAgents'];
    antigravity: Awaited<ReturnType<typeof detectAntigravityProStatus>>;
    install: Awaited<ReturnType<typeof getInstallStatus>>;
  };
  let bootstrapExtrasCache: BootstrapExtras | null = null;
  let bootstrapExtrasInFlight: Promise<BootstrapExtras> | null = null;

  const loadBootstrapExtras = (): Promise<BootstrapExtras> => {
    bootstrapExtrasInFlight ??= (async () => {
      const settings = store.getState().settings;
      const [{ catalog: modelCatalog, cliAgents }, antigravity, install] = await Promise.all([
        getDynamicModelCatalog(settings.ollamaBaseUrl),
        detectAntigravityProStatus(mcpHub.getBuiltinMcpPath(), {
          engine: () => orchestrator.agBot.engineCheck(),
        }),
        getInstallStatus(),
      ]);
      const extras: BootstrapExtras = { modelCatalog, cliAgents, antigravity, install };
      bootstrapExtrasCache = extras;
      broadcast('nimbus:bootstrap:extras', extras);
      return extras;
    })().finally(() => {
      bootstrapExtrasInFlight = null;
    });
    return bootstrapExtrasInFlight;
  };

  ipcMain.handle('nimbus:state:whole', () => wholeState());
  ipcMain.handle('nimbus:live:get', () => orchestrator.liveRuns().map((r) => ({ ...r, trace: slimTrace(r.trace) })));
  ipcMain.handle('nimbus:bootstrap', async () => {
    const settings = store.getState().settings;

    // Not connected yet is for setup to fix (the same agy runs both), never a reason to change the user's engine
    if (settings.provider === 'cli-grok') {
      store.updateSettings({ provider: 'antigravity-pro', model: 'flash_lite' });
    }

    // Kick off slow probes in the background (deduplicated across Studio + Mascot windows)
    if (!bootstrapExtrasCache) {
      void loadBootstrapExtras()
        .then((extras) => {
          if (extras?.antigravity) broadcast('nimbus:antigravity:status', extras.antigravity);
        })
        .catch((err) => console.warn('[bootstrap] background probe failed:', (err as Error).message));
    }

    const defaultCatalog = {
      'antigravity-pro': MODEL_CATALOG['antigravity-pro'],
      xai: MODEL_CATALOG.xai,
      anthropic: MODEL_CATALOG.anthropic,
      openai: MODEL_CATALOG.openai,
      ollama: [],
      local: MODEL_CATALOG.local,
    };

    return {
      wholeState: wholeState(),
      mcp: mcpHub.getSnapshot(),
      agents: AGENT_ROSTER,
      modelCatalog: bootstrapExtrasCache?.modelCatalog ?? defaultCatalog,
      cliAgents: bootstrapExtrasCache?.cliAgents ?? [],
      mascotState: orchestrator.getMascotState(),
      antigravity: bootstrapExtrasCache?.antigravity ?? null,
      install: bootstrapExtrasCache?.install ?? null,
      permissions: getPermissionsStatus(),
      hotkeyStatus,
      gateway: gateway.getInfo(),
      platform: process.platform,
    };
  });

  ipcMain.handle('nimbus:routines:create', (_e: IpcMainInvokeEvent, payload: any) => {
    const r = routines.create({ ...payload, schedule: parseSchedule(payload?.schedule ?? { kind: 'manual' }) });
    stateChanged();
    return r;
  });

  ipcMain.handle('nimbus:routines:update', (_e: IpcMainInvokeEvent, { id, patch }: { id: string; patch: any }) => {
    const r = routines.update(id, patch?.schedule === undefined ? patch : { ...patch, schedule: parseSchedule(patch.schedule) });
    stateChanged();
    return r;
  });

  ipcMain.handle('nimbus:routines:remove', (_e: IpcMainInvokeEvent, id: string) => {
    const ok = routines.remove(id);
    stateChanged();
    return ok;
  });

  ipcMain.handle('nimbus:routines:run', async (_e: IpcMainInvokeEvent, id: string) => {
    const res = await routines.runNow(id, 'studio');
    stateChanged();
    return res;
  });

  ipcMain.handle('nimbus:sign-in:open', async (event: IpcMainInvokeEvent, threadId: string, messageId: string) => {
    requireStudio(event);
    const thread = store.getState().threads.find((item) => item.id === threadId);
    const message = thread?.messages.at(-1);
    const signIn = message?.role === 'assistant' && message.id === messageId ? signInOf(message.orchestration) : null;
    if (!signIn) throw new Error('This sign-in request is no longer active.');
    startSignInPause(store.dataDir, { site: signIn.site, threadId });
    await shell.openExternal(signIn.url);
  });

  // The Vault: Settings sends values in and only ever gets views back (shared/vault.ts)
  const vaultDo = (event: IpcMainInvokeEvent, work: () => unknown) => {
    requireStudio(event);
    try {
      const out = work();
      return Array.isArray(out) ? { ok: true, items: out } : { ok: true, ...(out as object) };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  };
  ipcMain.handle('nimbus:vault:list', (event: IpcMainInvokeEvent) => vaultDo(event, () => vault.list()));
  ipcMain.handle('nimbus:vault:put', (event: IpcMainInvokeEvent, draft: VaultDraft) => vaultDo(event, () => vault.put(draft)));
  ipcMain.handle('nimbus:vault:remove', (event: IpcMainInvokeEvent, id: string) => vaultDo(event, () => vault.remove(String(id))));
  ipcMain.handle('nimbus:vault:import', (event: IpcMainInvokeEvent, text: string) => vaultDo(event, () => vault.importCsv(String(text))));
  // A secure form in the chat: what you type goes into the site it names or the Vault, and nowhere else
  ipcMain.handle('nimbus:vault:form', async (event: IpcMainInvokeEvent, { threadId, messageId, input }: { threadId: string; messageId: string; input: SecureFormInput }) => {
    requireStudio(event);
    const thread = store.getState().threads.find((item) => item.id === threadId);
    const message = thread?.messages.at(-1);
    const request = message?.role === 'assistant' && message.id === messageId ? signInOf(message.orchestration) : null;
    if (!thread || !request) return { ok: false, text: 'This form is no longer active.' };
    startSignInPause(store.dataDir, { site: request.site, threadId });
    try {
      return await vault.submitForm(request, input ?? {}, thread.projectId);
    } catch (err) {
      return { ok: false, text: (err as Error).message };
    }
  });

  ipcMain.handle('nimbus:routines:reconnectMail', async (event: IpcMainInvokeEvent, id: string) => {
    requireStudio(event);
    try {
      await routines.reconnectMail(id);
      await store.saveNow();
    } finally {
      stateChanged();
    }
  });

  ipcMain.handle('nimbus:routines:test', async (_e: IpcMainInvokeEvent, id: string, sample?: unknown) => {
    const input = typeof sample === 'string' ? sample.trim().slice(0, 4000) : '';
    const res = await routines.runNow(id, 'test', input ? `Sample for this test run:\n${input}` : '');
    stateChanged();
    return res;
  });

  ipcMain.handle('nimbus:pr-watch:create', async (_e: IpcMainInvokeEvent, { threadId, url, readiness }: { threadId: string; url: string; readiness: boolean }) => {
    if (!store.getState().threads.some((thread) => thread.id === threadId)) throw new Error('Open a chat to link the watch.');
    if (typeof url !== 'string' || /[\r\n]/.test(url)) throw new Error('Enter the URL of one GitHub pull request.');
    const reply = await orchestrator.prFollowThrough.fromChat(`/${readiness ? 'watch-pr-ready' : 'watch-pr'} ${url}`, threadId);
    stateChanged();
    return reply || '';
  });

  // Skills: workflows the bot learned, stored where Antigravity discovers skills
  // Initiative: the daily "Want me to…?" offers. Nothing runs until the user accepts one.
  ipcMain.handle('nimbus:offers:list', () => initiative.offers('open'));
  ipcMain.handle('nimbus:offers:accept', async (_e: IpcMainInvokeEvent, id: string) => {
    const res = await initiative.accept(String(id));
    stateChanged();
    return res;
  });
  ipcMain.handle('nimbus:offers:dismiss', (_e: IpcMainInvokeEvent, id: string) => {
    const offer = initiative.dismiss(String(id));
    stateChanged();
    return offer;
  });
  ipcMain.handle('nimbus:followups:get', () => ({ on: followThrough.on(), waiting: followThrough.waiting() }));
  ipcMain.handle('nimbus:followups:set', (_e: IpcMainInvokeEvent, on: boolean) => followThrough.setOn(Boolean(on)));
  ipcMain.handle('nimbus:followups:remove', (_e: IpcMainInvokeEvent, id: string) => followThrough.remove(String(id)));
  ipcMain.handle('nimbus:initiative:get', () => ({ settings: initiative.settings(), state: store.getState().initiative ?? null }));
  ipcMain.handle('nimbus:initiative:set', (_e: IpcMainInvokeEvent, patch: unknown) => initiative.setSettings(patch));
  ipcMain.handle('nimbus:initiative:scanNow', () => initiative.scan());
  ipcMain.handle('nimbus:initiative:mute', (_e: IpcMainInvokeEvent, { projectId, muted }: { projectId: string; muted: boolean }) => {
    const project = store.updateProject(String(projectId), { initiativeMuted: Boolean(muted) });
    stateChanged();
    return project;
  });
  const desktopNotifsEnabled = () => store.getState().settings.desktopNotifications === true;

  initiative.on('offers', (made: { title: string }[]) => {
    stateChanged();
    if (desktopNotifsEnabled() && Notification.isSupported()) {
      new Notification({ title: 'Nimbus has an idea', body: made.map((o) => o.title).join(' · ').slice(0, 200), silent: true }).show();
    }
  });

  // Updates from GitHub Releases, like Claude's: a newer version downloads and is checked in the
  // background, the app shows an Update badge, and one restart puts it in place (backend/self-update.ts).
  // Where Nimbus can't replace itself, the verified installer opens instead.
  // Chromium's network stack first, so the system proxy, VPN and certificates apply, as in the browser.
  // Node's own fetch is the second try when Chromium cannot connect at all.
  const updateFetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    try {
      return await net.fetch(input as Parameters<typeof net.fetch>[0], init as Parameters<typeof net.fetch>[1]);
    } catch (err) {
      if (init?.signal?.aborted) throw err;
      return fetch(input, init);
    }
  }) as unknown as typeof fetch;
  const updater = new SelfUpdater({ version: app.getVersion(), dir: path.join(getDataDir(), 'updates'), exePath: app.getPath('exe'), env: { fetch: updateFetch } });
  updater.on('status', (st: UpdateStatus) => {
    broadcast('nimbus:update:status', st);
    if (st.state === 'downloading') return;
    const ready = st.state === 'ready' ? st.latest : null;
    if (ready && ready !== updateReadyVersion && desktopNotifsEnabled() && Notification.isSupported()) {
      const note = new Notification({ title: 'Nimbus update ready', body: `Version ${ready} is downloaded. Relaunch Nimbus to update.`, silent: true });
      note.on('click', () => createStudioWindow());
      note.show();
    }
    updateReadyVersion = ready;
    rebuildTrayMenu?.();
  });
  let restartAnywayUntil = 0;
  restartToUpdate = async () => {
    const busy = orchestrator.runLedger?.activeCount() ?? 0;
    // A job still running asks once; a second press restarts anyway (a stuck job must never block an
    // update). The job goes on by itself when Nimbus opens again.
    if (busy > 0 && Date.now() > restartAnywayUntil) {
      restartAnywayUntil = Date.now() + 60_000;
      return { ok: false, error: `${busy === 1 ? 'A bot is still working' : `${busy} bots are still working`}. Press again to update now: ${busy === 1 ? 'it goes on' : 'they go on'} when Nimbus opens again.` };
    }
    if (updater.status?.state !== 'ready') return { ok: false, error: 'No update is ready yet.' };
    // Hide all windows immediately so the UI responds at once instead of appearing frozen during shutdown.
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.hide();
    }
    // Flush critical state and cap graceful shutdown at 2.5s so a slow MCP server never blocks the update.
    await Promise.race([
      Promise.allSettled([store.saveNow(), orchestrator.agBot.flush()]).then(() => saveAndStop()),
      new Promise<void>((r) => setTimeout(r, 2_500)),
    ]);
    const res = updater.apply();
    if (!res.ok) app.relaunch();
    // Windows installs with no window of its own: say so, or the wait looks like Nimbus never came back
    if (res.ok && process.platform === 'win32' && Notification.isSupported()) {
      new Notification({ title: 'Updating Nimbus', body: 'Nimbus opens again by itself in a moment.', silent: true }).show();
    }
    app.exit(0);
    return res;
  };
  ipcMain.handle('nimbus:update:check', () => updater.check());
  ipcMain.handle('nimbus:update:status', () => updater.status);
  ipcMain.handle('nimbus:update:restart', () => restartToUpdate?.());
  ipcMain.handle('nimbus:update:install', async (): Promise<UpdateInstallResult> => {
    // One press does all of it, like other apps: find, download (the percent shows while it comes
    // down), check, put in place and relaunch. The installer only opens where Nimbus can't replace
    // itself (an app folder it can't write to, a dev run). Problems come back as words, never a throw.
    try {
      const st = updater.status?.state === 'ready' ? updater.status : await updater.check();
      if (st.state === 'ready' && restartToUpdate) {
        const res = (await restartToUpdate()) as { ok: boolean; error?: string };
        if (!res.ok) return { ok: false, error: res.error ?? 'The update could not be put in place.' };
        return { ok: true, version: st.latest, file: '', relaunching: true };
      }
      if (st.state === 'current') return { ok: false, error: `Nimbus ${st.version} is already the latest version.` };
      if (st.state === 'error') return { ok: false, error: st.error };
      if (st.state !== 'available') return { ok: false, error: 'The update is still downloading.' };
      if (updater.canSelfUpdate()) return { ok: false, error: st.error ?? 'The update could not be got ready. Nimbus will try again in a minute.' };
      const { file, version } = await downloadInstaller(path.join(getDataDir(), 'updates-installer'), { fetch: updateFetch }, undefined, (percent) =>
        broadcast('nimbus:update:status', { state: 'downloading', version: st.version, latest: st.latest, page: st.page, checkedAt: st.checkedAt, percent }),
      ).finally(() => updater.status && broadcast('nimbus:update:status', updater.status));
      const err = await shell.openPath(file);
      if (err) return { ok: false, error: `Nimbus ${version} was downloaded and checked, but its installer could not be opened: ${err}` };
      return { ok: true, version, file };
    } catch (err) {
      return { ok: false, error: readableUpdateError(err, 'download') };
    }
  });
  // Like other apps: check on launch, then every 15 minutes, also when you come back to Nimbus or the
  // Mac or PC wakes. Looked at every minute, so a clock that stopped during sleep never skips one.
  setTimeout(() => void updater.check(), 5_000).unref();
  setInterval(() => void updater.checkIfStale(15 * 60 * 1000), 60_000).unref();
  app.on('browser-window-focus', () => void updater.checkIfStale(15 * 60 * 1000));
  app.on('browser-window-focus', () => void followAccount());
  setInterval(() => void followAccount(), 60_000).unref();
  powerMonitor.on('resume', () => setTimeout(() => void updater.checkIfStale(5 * 60 * 1000), 15_000).unref());

  // Dictation: the OS's own (macOS starts it for the focused field; Windows has no such call, so the page shows Win+H)
  ipcMain.handle('nimbus:dictation:start', (e: IpcMainInvokeEvent) => {
    const plan = dictationPlan(process.platform);
    if (plan.kind === 'hint') return { started: false, hint: plan.text };
    BrowserWindow.fromWebContents(e.sender)?.focus();
    Menu.sendActionToFirstResponder('startDictation:');
    return { started: true };
  });

  // In-app prompt box voice input: requests native mic access on macOS and transcribes recorded audio via Gemini when configured.
  ipcMain.handle('nimbus:voice:askMic', async () => {
    if (process.platform === 'darwin') {
      try {
        return await systemPreferences.askForMediaAccess('microphone');
      } catch {
        return false;
      }
    }
    return true;
  });

  // Live dictation into the prompt box (Studio composer and the floating mascot): the page streams
  // 16 kHz PCM while you talk, gets the live draft back, and finishing returns the final transcript.
  const dictation = new DictationHub({
    resolveHelper: () => resolveDictationHelper({ dataDir: getDataDir() }),
    hasKey: () => phoneRemote.voice.hasKey(),
    transcribeWithKey: (wav) => phoneRemote.voice.transcribeAudio(wav, 'audio/wav'),
    send: (owner, ev) => {
      const wc = webContents.fromId(owner);
      if (wc && !wc.isDestroyed()) wc.send('nimbus:voice:event', ev);
    },
  });
  const dictationOwners = new Set<number>();
  ipcMain.handle('nimbus:voice:start', async (e: IpcMainInvokeEvent) => {
    const wc = e.sender;
    if (!dictationOwners.has(wc.id)) {
      dictationOwners.add(wc.id);
      const id = wc.id;
      // A window that closes or reloads mid-sentence must not keep the speech engine running.
      wc.once('destroyed', () => {
        dictationOwners.delete(id);
        dictation.cancelOwner(id);
      });
      wc.on('did-start-loading', () => dictation.cancelOwner(id));
    }
    return dictation.start(wc.id);
  });
  ipcMain.on('nimbus:voice:audio', (_e, id: unknown, chunk: unknown) => {
    if (typeof id !== 'string') return;
    if (chunk instanceof Uint8Array) dictation.audio(id, chunk);
    else if (chunk instanceof ArrayBuffer) dictation.audio(id, new Uint8Array(chunk));
  });
  ipcMain.handle('nimbus:voice:finish', (_e: IpcMainInvokeEvent, id: unknown) =>
    typeof id === 'string' ? dictation.finish(id) : { ok: false, code: 'canceled', message: '' },
  );
  ipcMain.handle('nimbus:voice:cancel', (_e: IpcMainInvokeEvent, id: unknown) => {
    if (typeof id === 'string') dictation.cancel(id);
  });

  // Google Workspace coverage: the free local check, or (opt-in, one fast-model turn) through Antigravity
  // The Google accounts signed in in Nimbus count first: they are how the bot reaches Google (os_google_* tools)
  ipcMain.handle('nimbus:workspace:check', (_e: IpcMainInvokeEvent, opts?: { throughAntigravity?: boolean; projectId?: string }) => {
    const { projects, accountBots } = store.getState();
    const bot = (typeof opts?.projectId === 'string' && projects.find((p) => p.id === opts.projectId)) || null;
    const nimbus = nimbusGoogleFor(googleAccounts.status(), accountBots, bot as (typeof projects)[number] & { disabledIntegrationIds?: string[] });
    if (!opts?.throughAntigravity) return checkWorkspaceLocal({ nimbus });
    const projectId = bot?.id ?? projects[0]?.id;
    if (!projectId) throw new Error('Pick a bot first.');
    return checkWorkspaceThroughAntigravity(ask, projectId, { nimbus });
  });

  // Hand-offs between bots: the record of each, and the on/off and depth settings
  ipcMain.handle('nimbus:handoffs:list', () => orchestrator.handoffs.list());
  ipcMain.handle('nimbus:handoffs:getSettings', () => orchestrator.handoffs.settings());
  ipcMain.handle('nimbus:handoffs:setSettings', (_e: IpcMainInvokeEvent, patch: unknown) => orchestrator.handoffs.setSettings(patch));
  ipcMain.handle('nimbus:jobs:list', () => orchestrator.handoffs.listJobs());

  const requireProject = (projectId: unknown) => {
    if (typeof projectId !== 'string' || !store.getState().projects.some((p) => p.id === projectId)) {
      throw new Error('That bot no longer exists.');
    }
    return projectId;
  };
  ipcMain.handle('nimbus:roadmap:get', async (_e: IpcMainInvokeEvent, projectId: unknown) => {
    const id = requireProject(projectId);
    const { hash, roadmap } = await readRoadmapFile(store.dataDir, id);
    return { hash, roadmap };
  });
  ipcMain.handle('nimbus:roadmap:set', async (_e: IpcMainInvokeEvent, payload: { projectId?: unknown; roadmap?: unknown; expectedHash?: unknown }) => {
    const id = requireProject(payload?.projectId);
    const expectedHash = typeof payload?.expectedHash === 'string' ? payload.expectedHash : '';
    return writeRoadmapFile(store.dataDir, id, payload?.roadmap, expectedHash);
  });

  // Standing permissions: written only from Studio (a control file bots can't change)
  ipcMain.handle('nimbus:standing:get', () => ({ orders: readOrders(store.dataDir), uses: readUses(store.dataDir, 200) }));
  ipcMain.handle('nimbus:standing:set', (_e: IpcMainInvokeEvent, bot: unknown, kind: unknown, perDay: unknown) => {
    if (typeof bot !== 'string' || !bot.trim() || !STANDING_KINDS.includes(kind as StandingKind)) throw new Error('Unknown standing permission.');
    const n = Number(perDay);
    const orders = writeOrders(store.dataDir, setOrder(readOrders(store.dataDir), bot, kind as StandingKind, Number.isFinite(n) ? n : 0));
    return { orders, uses: readUses(store.dataDir, 200) };
  });
  ipcMain.handle('nimbus:autonomous:get', () => readAutonomous(store.dataDir));
  ipcMain.handle('nimbus:autonomous:set', (_e: IpcMainInvokeEvent, enabled: unknown, opts?: { keepRunning?: boolean }) => {
    const next = writeAutonomous(store.dataDir, Boolean(enabled));
    // The Teamwork Stop is a kill switch; turning the guard on in Settings leaves the current job running
    if (!next.enabled && !opts?.keepRunning) orchestrator.cancelActiveRun();
    return next;
  });

  // Memory: the "about me" file every bot reads, and each bot's own file. Bots write them too
  // (os_memory_write); every write is a compare-and-swap on the hash the writer loaded.
  const memoryTarget = (projectId: unknown): MemoryTarget => {
    if (projectId === undefined || projectId === null) return { kind: 'about-me' };
    const project = store.getState().projects.find((p) => p.id === projectId);
    if (!project) throw new Error('That bot no longer exists.');
    return { kind: 'bot', botName: project.name || 'Nimbus' };
  };
  ipcMain.handle('nimbus:memory:get', (_e: IpcMainInvokeEvent, projectId?: string | null) => orchestrator.agBot.getMemory(memoryTarget(projectId)));
  ipcMain.handle(
    'nimbus:memory:set',
    (_e: IpcMainInvokeEvent, { projectId, text, expectedHash }: { projectId?: string | null; text: unknown; expectedHash: unknown }) =>
      orchestrator.agBot.writeMemory(memoryTarget(projectId), text, expectedHash)
  );

  ipcMain.handle('nimbus:skills:list', () => orchestrator.agBot.skills.list());
  ipcMain.handle('nimbus:skills:listDetailed', () => orchestrator.agBot.skills.listDetailed());
  ipcMain.handle('nimbus:skills:versions', (_e: IpcMainInvokeEvent, name: string) => orchestrator.agBot.skills.listVersions(name));
  ipcMain.handle('nimbus:skills:rollback', (_e: IpcMainInvokeEvent, { name, versionId }: { name: string; versionId: string }) =>
    orchestrator.agBot.skills.rollback(name, versionId),
  );
  ipcMain.handle('nimbus:skills:runs', (_e: IpcMainInvokeEvent, name: string) => orchestrator.agBot.skills.listRuns(name));
  ipcMain.handle('nimbus:skills:proposeFix', async (_e: IpcMainInvokeEvent, { skillName, threadId }: { skillName: string; threadId: string }) => {
    try {
      const thread = store.getState().threads.find((t: { id: string }) => t.id === threadId);
      const runs = await orchestrator.agBot.skills.listRuns(skillName, 10);
      const recentFailure = runs.find((r) => r.status === 'failed' || r.status === 'stopped') || null;
      const msgs = (thread?.messages || []).map((m: any) => ({
        role: m.role,
        content: m.content || '',
        steps: Array.isArray(m.orchestration?.steps) ? m.orchestration.steps : [],
      }));
      return await teachRecorder.proposeFixFromThread({ skillName, recentFailure, messages: msgs });
    } catch (err) {
      return { ok: false, error: (err as Error).message || 'Could not propose a skill fix.' };
    }
  });
  ipcMain.handle('nimbus:skills:save', (_e: IpcMainInvokeEvent, skill: any) => orchestrator.agBot.skills.save(skill));
  ipcMain.handle('nimbus:skills:remove', (_e: IpcMainInvokeEvent, name: string) => orchestrator.agBot.skills.remove(name));

  // Teach a Task (record once -> segment -> review -> intent replay)
  ipcMain.handle('nimbus:teach:permissions', async () => {
    if (process.platform === 'darwin') {
      const helper = await checkMacTeachPermissions(getDataDir());
      let micStatus = 'unknown';
      try {
        micStatus = systemPreferences.getMediaAccessStatus('microphone');
      } catch {
        micStatus = 'unknown';
      }
      return {
        platform: 'darwin',
        screenRecording: helper.screenRecording,
        accessibility: helper.accessibility,
        inputMonitoring: helper.inputMonitoring,
        microphone: micStatus === 'granted',
        microphoneStatus: micStatus,
        ready: Boolean(helper.screenRecording && helper.accessibility && helper.inputMonitoring),
      };
    }
    return {
      platform: process.platform,
      screenRecording: true,
      accessibility: true,
      inputMonitoring: true,
      microphone: true,
      microphoneStatus: 'granted',
      ready: true,
    };
  });
  ipcMain.handle('nimbus:teach:status', () => teachRecorder.status());
  ipcMain.handle('nimbus:teach:start', async (_e: IpcMainInvokeEvent, opts: { title?: string; micEnabled?: boolean; lowFpsEnabled?: boolean } = {}) => {
    try {
      const hotkeys = teachOverlay?.getHotkeys() || { stopHotkey: formatAccelLabel('CommandOrControl+Alt+S'), pauseHotkey: formatAccelLabel('CommandOrControl+Alt+P') };
      const status = await teachRecorder.start({
        title: opts?.title,
        micEnabled: opts?.micEnabled,
        lowFpsEnabled: opts?.lowFpsEnabled,
        ignorePid: process.pid,
        ignoreWindowTitle: TEACH_HUD_TITLE,
        stopHotkey: hotkeys.stopHotkey,
        pauseHotkey: hotkeys.pauseHotkey,
      });
      return { ok: true, status };
    } catch (err) {
      return { ok: false, error: (err as Error).message || 'Could not start teaching.' };
    }
  });
  ipcMain.handle('nimbus:teach:pauseToggle', () => teachRecorder.togglePause());
  ipcMain.handle(
    'nimbus:teach:attachAudio',
    async (_e: IpcMainInvokeEvent, payload: { segments?: Array<{ tStart: number; tEnd: number; audioBase64: string; mimeType?: string }> }) => {
      const rawSegs = Array.isArray(payload?.segments) ? payload.segments : [];
      const transcript: TranscriptSegment[] = [];
      for (const seg of rawSegs) {
        if (typeof seg?.audioBase64 !== 'string' || !seg.audioBase64.trim()) continue;
        const bytes = Buffer.from(seg.audioBase64, 'base64');
        const mime = typeof seg.mimeType === 'string' ? seg.mimeType.split(';')[0].trim() : 'audio/wav';
        const text = await transcribeTeachAudioBuffer(bytes, mime);
        if (text) {
          transcript.push({ tStart: Number(seg.tStart) || 0, tEnd: Number(seg.tEnd) || 0, text });
        }
      }
      if (transcript.length) {
        await teachRecorder.attachTranscript(transcript);
      }
      return { ok: true, transcript };
    },
  );
  ipcMain.handle('nimbus:teach:stop', async (_e: IpcMainInvokeEvent, opts: { transcript?: TranscriptSegment[]; fromHud?: boolean } = {}) => {
    if (opts?.fromHud) {
      void requestTeachStopFromHud();
      return { ok: true };
    }
    return performTeachStop(opts?.transcript);
  });
  ipcMain.handle('nimbus:teach:cancel', () => teachRecorder.cancel());
  ipcMain.handle('nimbus:teach:save', (_e: IpcMainInvokeEvent, { draft, deleteRaw, note }: { draft: TeachSkillDraft; deleteRaw?: boolean; note?: string }) =>
    teachRecorder.saveDraft(draft, { deleteRaw, note }),
  );
  ipcMain.handle('nimbus:teach:frame', async (_e: IpcMainInvokeEvent, { sessionId, skillName, filename }: { sessionId?: string; skillName?: string; filename: string }) => {
    if (sessionId) {
      const dataUrl = await teachRecorder.getSessionFrameDataUrl(sessionId, filename);
      if (dataUrl) return dataUrl;
    }
    if (skillName) {
      return orchestrator.agBot.skills.getKeyframeDataUrl(skillName, filename);
    }
    return null;
  });
  ipcMain.handle('nimbus:skills:capture', async (_e: IpcMainInvokeEvent, { threadId, hint }: { threadId: string; hint?: string }) => {
    try {
      const thread = store.getState().threads.find((t: { id: string }) => t.id === threadId);
      const project = store.getState().projects.find((p: { id: string }) => p.id === thread?.projectId);
      const { skill } = await orchestrator.agBot.captureSkill(threadId, { hint, botName: project?.name || 'Nimbus' });
      return { ok: true, skill };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });
  ipcMain.handle('nimbus:skills:promote', async (_e: IpcMainInvokeEvent, { name, title, projectId, schedule: raw }: PromoteSkillPayload) => {
    const schedule = parseSchedule(raw);
    const snapshot = await orchestrator.agBot.skills.snapshot(name);
    if (!snapshot) throw new Error('The skill is no longer available.');
    const r = createSkillRoutine(routines, snapshot, { title, projectId, schedule });
    await store.saveNow();
    stateChanged();
    return r;
  });

  ipcMain.handle('nimbus:routines:suggestion', async (_e: IpcMainInvokeEvent, decision: RoutineSuggestionDecision) => {
    const result = await decideRoutineSuggestion(store, routines, orchestrator.agBot.skills, decision);
    stateChanged();
    return result;
  });

  // Recorded workflow-to-skill drafts
  ipcMain.handle('nimbus:recorder:status', () => orchestrator.recorder.status());
  ipcMain.handle('nimbus:recorder:start', (_e: IpcMainInvokeEvent, title?: string) => orchestrator.recorder.start(title || ''));
  ipcMain.handle('nimbus:recorder:cancel', () => orchestrator.recorder.cancel());
  ipcMain.handle('nimbus:recorder:stop', async (_e: IpcMainInvokeEvent, { title, description, save = true }: { title?: string; description?: string; save?: boolean } = {}) => {
    try {
      const draft = orchestrator.recorder.preview(title, description);
      const skill = save ? await orchestrator.agBot.skills.save(draft) : undefined;
      orchestrator.recorder.cancel();
      return { ok: true, draft, ...(skill ? { skill } : {}) };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });
  ipcMain.handle('nimbus:recorder:draftFromThread', async (_e: IpcMainInvokeEvent, { threadId, title, save = true }: { threadId: string; title?: string; save?: boolean }) => {
    try {
      const thread = store.getState().threads.find((t: { id: string }) => t.id === threadId);
      if (!thread) return { ok: false, error: 'Thread not found.' };
      const steps = (thread.messages || []).flatMap((m: any) => (Array.isArray(m.orchestration?.steps) ? m.orchestration.steps : []));
      const draft = draftSkillFromTraceSteps(steps, { title: title || thread.title || 'Recorded workflow' });
      const skill = save ? await orchestrator.agBot.skills.save(draft) : undefined;
      return { ok: true, draft, ...(skill ? { skill } : {}) };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  // Approval gate: installs Nimbus's PreToolUse hook into Antigravity's hooks.json (only on the user's toggle)
  ipcMain.handle('nimbus:approvalGate:status', async () => ({ ...(await approvalHookStatus()), rules: await orchestrator.getAntigravityApprovalRules() }));
  ipcMain.handle('nimbus:approvalGate:set', async (_e: IpcMainInvokeEvent, enabled: unknown) => {
    try {
      const res = await setApprovalHook(Boolean(enabled), approvalHookOptions());
      store.updateSettings({ approvalGate: res.installed } satisfies HostFlags as SettingsPatch);
      return { ...res, rules: await orchestrator.getAntigravityApprovalRules() };
    } catch (err) {
      return { installed: false, error: (err as Error).message };
    }
  });

  // Device permissions (Files, Shell, Mail, Messages, Computer use). Changed only from Studio, never over HTTP.
  ipcMain.handle('nimbus:devicePermissions:get', async () => permissionsView());
  ipcMain.handle('nimbus:devicePermissions:set', async (_e: IpcMainInvokeEvent, modes: unknown) => {
    try {
      const current = loadPolicy(getDataDir());
      // A corrupt file is replaced only by a full, valid set of modes
      const base = current.source === 'locked' ? DEFAULT_MODES : current.modes;
      const next = { ...base, ...(modes && typeof modes === 'object' ? (modes as Record<string, unknown>) : {}) };
      // Sending for the user without asking is an explicit opt-in, confirmed here in the main process
      const optIns = sendOptIns(current.source === 'locked' ? {} : current.modes, next);
      if (optIns.length) {
        const what = optIns.map((k) => (k === 'mail.send' ? 'send or change email' : 'send messages')).join(' and ');
        const win = BrowserWindow.fromWebContents(_e.sender);
        const opts = {
          type: 'warning' as const,
          buttons: ['Keep asking', 'Send without asking'],
          defaultId: 0,
          cancelId: 0,
          message: `Let your bots ${what} without asking you first?`,
          detail: 'They will send in your name with no approval card. You can switch back to Ask at any time.',
        };
        const { response } = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
        if (response !== 1) return { ...permissionsView(), error: `Kept on Ask: your bots still ask before they ${what}.` };
      }
      savePolicy(getDataDir(), next);
      return permissionsView();
    } catch (err) {
      return { ...permissionsView(), error: (err as Error).message };
    }
  });

  // "Keep working when Nimbus is closed": opt-in macOS login agent running the compiled scripts/nimbus-runner.ts
  ipcMain.handle('nimbus:runner:status', () => backgroundRunnerStatus());
  ipcMain.handle('nimbus:runner:set', async (_e: IpcMainInvokeEvent, enabled: unknown) => {
    const res = await setBackgroundRunner(Boolean(enabled), backgroundRunnerOptions());
    store.updateSettings({ backgroundRunner: Boolean(res.installed) } satisfies HostFlags as SettingsPatch);
    stateChanged();
    return res;
  });

  ipcMain.handle('nimbus:install:status', () => getInstallStatus());
  ipcMain.handle('nimbus:install:run', () => installNativeApp());
  ipcMain.handle('nimbus:permissions:status', () => getPermissionsStatus());
  // The local gateway's token, for Studio to show or copy (Shortcuts and curl read the 0600 token file instead)
  // Phone remote (Telegram and Wi-Fi). Errors come back as text: they are shown to the user as they are
  const remoteResult = async (fn: () => unknown) => {
    try {
      await fn();
      return { ok: true, status: phoneRemote.status() };
    } catch (err) {
      return { ok: false, error: (err as Error).message, status: phoneRemote.status() };
    }
  };
  ipcMain.handle('nimbus:remote:status', () => phoneRemote.status());
  // Each bot's own mascot, drawn by the app window (looks live there), for the phone page
  ipcMain.handle('nimbus:remote:faces', (_e: IpcMainInvokeEvent, faces: unknown) => {
    try {
      return { ok: true, version: phoneRemote.core.setFaces(faces) };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });
  ipcMain.handle('nimbus:remote:telegram', (_e: IpcMainInvokeEvent, input: { token?: unknown; off?: boolean }) =>
    remoteResult(() => (input?.off ? phoneRemote.telegram.disconnect() : phoneRemote.telegram.connect(input?.token))),
  );
  ipcMain.handle('nimbus:remote:imessage', (_e: IpcMainInvokeEvent, input: { on?: boolean }) =>
    remoteResult(() => (input?.on === true ? phoneRemote.imessage.connect() : phoneRemote.imessage.disconnect())),
  );
  ipcMain.handle('nimbus:remote:wifi', (_e: IpcMainInvokeEvent, input: { on?: boolean; rotate?: boolean }) =>
    remoteResult(() => (input?.rotate ? phoneRemote.wifi.rotate() : phoneRemote.wifi.setOn(input?.on === true))),
  );
  ipcMain.handle('nimbus:remote:voice', (_e: IpcMainInvokeEvent, input: { apiKey?: unknown; off?: boolean }) =>
    remoteResult(async () => {
      if (input?.off) phoneRemote.voice.disconnect();
      else await phoneRemote.voice.connect(input?.apiKey);
      await phoneRemote.telegram.syncVoiceMenu();
    }),
  );
  ipcMain.handle('nimbus:gateway:token', () => ({ token: gateway.getToken(), tokenFile: gateway.tokenFile }));
  const openPrivacyWithTccRegistration = async (pane: string): Promise<boolean> => {
    if (process.platform !== 'darwin') return false;
    // Trigger macOS TCC registration first so "Nimbus" immediately appears in the System Settings list!
    if (pane === 'screen') {
      try {
        await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } });
      } catch {
        // Expected when Screen Recording is not yet granted; calling it registers Nimbus in TCC.
      }
    } else if (pane === 'input') {
      await checkMacTeachPermissions(getDataDir(), { requestInput: true }).catch(() => {});
    } else if (pane === 'microphone') {
      try {
        await systemPreferences.askForMediaAccess('microphone');
      } catch {
        // ignore
      }
    } else if (pane === 'disk' || pane === 'automation') {
      // Nothing to ask for here: trying to read Messages, or to use it, is what lists Nimbus there
    } else {
      try {
        systemPreferences.isTrustedAccessibilityClient(true);
      } catch {
        // ignore
      }
    }
    const url =
      pane === 'screen'
        ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
        : pane === 'input'
          ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent'
          : pane === 'microphone'
            ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
            : pane === 'disk'
              ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles'
              : pane === 'automation'
                ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation'
            : 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility';
    await shell.openExternal(url);
    return true;
  };

  ipcMain.handle('nimbus:permissions:open', (_e: IpcMainInvokeEvent, pane: string) =>
    openPrivacyWithTccRegistration(pane)
  );

  // Sanctioned recovery when macOS keeps a stale signature entry after an app update:
  // resets ONLY Nimbus's own bundle ID entry via Apple's `tccutil` CLI, then re-triggers the native prompt.
  ipcMain.handle('nimbus:permissions:reset', async (_e: IpcMainInvokeEvent, pane: string) => {
    if (process.platform !== 'darwin') return false;
    const service =
      pane === 'screen'
        ? 'ScreenCapture'
        : pane === 'input'
          ? 'ListenEvent'
          : pane === 'microphone'
            ? 'Microphone'
            : 'Accessibility';
    for (const bundleId of ['io.github.smtthese.nimbus', 'com.nimbus.orchestrator']) {
      await execFileAsync('tccutil', ['reset', service, bundleId], { timeout: 5000 }).catch(() => {});
    }
    return openPrivacyWithTccRegistration(pane);
  });

  ipcMain.handle('nimbus:app:relaunch', async () => {
    await relaunchApp();
    return true;
  });

  ipcMain.handle('nimbus:hotkeys:update', (_e: IpcMainInvokeEvent, { globalShortcut: gs, studioShortcut: ss, selectionShortcut: sel, showMeShortcut: sm, pointShortcut: pt }: { globalShortcut?: string; studioShortcut?: string; selectionShortcut?: string; showMeShortcut?: string; pointShortcut?: string }) => {
    store.updateSettings({
      ...(gs ? { globalShortcut: gs } : {}),
      ...(ss ? { studioShortcut: ss } : {}),
      // '' switches the selection hotkey off
      ...(typeof sel === 'string' && sel.length <= 60 ? { selectionShortcut: sel } : {}),
      ...(typeof sm === 'string' && sm.length <= 60 ? { showMeShortcut: sm } : {}),
      ...(typeof pt === 'string' && pt.length <= 60 ? { pointShortcut: pt } : {}),
    });
    const status = registerGlobalShortcuts();
    stateChanged();
    return status;
  });

  ipcMain.handle('nimbus:loginItem:set', (_e: IpcMainInvokeEvent, enabled: unknown) => {
    const openAtLogin = Boolean(enabled);
    try {
      if (process.platform === 'win32') {
        const officialExe = getOfficialWindowsExe();
        if (existsSync(officialExe)) {
          app.setLoginItemSettings({ openAtLogin, path: officialExe, args: [] });
        } else {
          app.setLoginItemSettings({ openAtLogin });
        }
      } else {
        app.setLoginItemSettings({ openAtLogin });
      }
    } catch (err) {
      console.warn('[nimbus] setLoginItemSettings warning:', err);
    }
    store.updateSettings({ launchAtLogin: openAtLogin });
    stateChanged();
    return { openAtLogin };
  });

  ipcMain.handle('nimbus:antigravity:status', () => {
    const settings = store.getState().settings;
    return detectAntigravityProStatus(mcpHub.getBuiltinMcpPath(), {
      engine: () => orchestrator.agBot.engineCheck(),
    });
  });

  ipcMain.handle('nimbus:antigravity:bot:status', () => orchestrator.getAntigravityBotStatus());
  ipcMain.handle('nimbus:antigravity:bot:resetThread', async (_e: IpcMainInvokeEvent, threadId: string) => {
    await orchestrator.resetAntigravityThread(threadId);
    return { ok: true };
  });
  ipcMain.handle('nimbus:antigravity:approvalRules:get', () => orchestrator.getAntigravityApprovalRules());
  ipcMain.handle('nimbus:antigravity:approvalRules:set', (_e: IpcMainInvokeEvent, rules: any) => orchestrator.setAntigravityApprovalRules(rules));

  ipcMain.handle('nimbus:antigravity:registerMcp', async () => {
    const res = await registerNimbusMcpInAntigravity(mcpHub.getBuiltinMcpPath());
    const status = await detectAntigravityProStatus(mcpHub.getBuiltinMcpPath(), { engine: () => orchestrator.agBot.engineCheck() });
    return { ...res, status };
  });

  ipcMain.handle('nimbus:antigravity:setMcp', async (_e: IpcMainInvokeEvent, payload: { id?: string; connected?: boolean }) => {
    const id = typeof payload?.id === 'string' ? payload.id : '';
    const connected = Boolean(payload?.connected);
    const result = await setAntigravityMcpConnected(id, connected);
    if (result.ok) {
      await mcpHub.syncAntigravityMcps().catch((err) => console.error('[mcpHub] antigravity sync error:', (err as Error).message));
    }
    const settings = store.getState().settings;
    const status = await detectAntigravityProStatus(mcpHub.getBuiltinMcpPath(), {
      engine: () => orchestrator.agBot.engineCheck(),
    });
    stateChanged();
    return {
      ok: result.ok,
      error: result.ok ? undefined : result.error,
      status,
      snapshot: mcpHub.getSnapshot(),
    };
  });

  // Bots run on Antigravity's engine (agy), a separate download from its app: get it, only when asked
  ipcMain.handle('nimbus:antigravity:installEngine', async () => {
    try {
      await installEngine({ onProgress: (p) => broadcast('nimbus:antigravity:installProgress', p) });
      await orchestrator.agBot.warm();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  // "Connect Antigravity": start Nimbus's own engine, or sign in with Google through it. The
  // Antigravity desktop app is never opened or connected to.
  ipcMain.handle('nimbus:antigravity:launch', async () => {
    const check = await orchestrator.agBot.engineCheck();
    if (check.ready) return { ok: true };
    if (!check.installed) return { ok: false, error: "Antigravity's engine is not installed." };
    try {
      if (check.signedOut) await orchestrator.agBot.signIn();
      else await orchestrator.agBot.warm();
      const after = await orchestrator.agBot.engineCheck();
      return after.ready ? { ok: true } : { ok: false, error: after.error || undefined };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle('nimbus:antigravity:switchAccount', async (event: IpcMainInvokeEvent) => {
    requireStudio(event);
    const res = await orchestrator.agBot.switchAccount().catch((err: Error) => ({ ok: false, error: err.message }));
    accountChanged();
    return res;
  });

  ipcMain.handle('nimbus:antigravity:signOut', async (event: IpcMainInvokeEvent) => {
    requireStudio(event);
    const res = await orchestrator.agBot.signOut().catch((err: Error) => ({ ok: false, error: err.message }));
    accountChanged();
    return res;
  });

  ipcMain.handle('nimbus:settings:update', (_e: IpcMainInvokeEvent, patch: any) => {
    const next = store.updateSettings(patch);
    if (patch && typeof patch === 'object' && 'silentAntigravity' in patch) {
      syncSilentAntigravityConfig(next.silentAntigravity !== false).catch(() => {});
    }
    stateChanged();
    return next;
  });

  // Paste back: only into the app Nimbus read when you pressed the hotkey; the page sends only text.
  ipcMain.handle('nimbus:context:pasteBack', async (_e: IpcMainInvokeEvent, text: unknown) => {
    if (typeof text !== 'string' || !text.trim() || text.length > 20_000) return { ok: false, error: 'There is nothing to paste.' };
    if (!lastPasteTarget) {
      clipboard.writeText(text);
      return { ok: false, error: 'Copied. Paste it where you want it.' };
    }
    const res = await desktopContext.pasteBack(lastPasteTarget, text);
    return { ...res, app: lastPasteTarget.app };
  });
  ipcMain.handle('nimbus:context:copy', (_e: IpcMainInvokeEvent, text: unknown) => {
    if (typeof text !== 'string' || text.length > 5_000_000) return false;
    clipboard.writeText(text);
    return true;
  });
  ipcMain.handle('nimbus:away:get', () => awayRecap);
  ipcMain.handle('nimbus:away:dismiss', () => {
    awayRecap = null;
    broadcast('nimbus:away:recap', null);
    return true;
  });

  ipcMain.handle('nimbus:active:set', (event: IpcMainInvokeEvent, { projectId, threadId }: { projectId?: string; threadId?: string }) => {
    store.setActive(projectId, threadId);
    if (studioWindow?.webContents === event.sender && studioWindow.isFocused()) {
      clearManualUnread(store.getState().activeThreadId);
    }
    return { stateAt: sendState() };
  });

  ipcMain.handle('nimbus:thread:unread', async (event, threadId: unknown, unread: unknown, seenReplyId?: unknown) => {
    if (typeof threadId !== 'string' || typeof unread !== 'boolean' ||
        (seenReplyId !== undefined && typeof seenReplyId !== 'string')) throw new Error('Invalid chat read state.');
    const state = store.getState();
    if (seenReplyId !== undefined) {
      if (threadId !== state.activeThreadId || studioWindow?.webContents !== event.sender || !studioWindow.isFocused()) return false;
      const changed = store.setThreadUnread(threadId, unread, seenReplyId);
      if (changed) stateChanged();
      return changed;
    }
    if (!state.threads.some((thread) => thread.id === threadId)) throw new Error('Chat not found.');
    const changed = store.setThreadUnread(threadId, unread);
    await store.saveNow();
    stateChanged();
    return changed;
  });

  // A new bot says hello in its first chat and asks for a name only when the user hasn't already named it
  const postIntro = async (projectId: string, threadId: string | undefined, { askName = true }: { askName?: boolean } = {}) => {
    const project = store.getState().projects.find((p) => p.id === projectId);
    if (!project || !threadId) return;
    const userName = firstNameOf(await orchestrator.agBot.readAboutMe().catch(() => ''));
    const [hello, ask] = introMessages({ userName, botName: project.name, job: project.description });
    store.appendMessage(threadId, { role: 'assistant', content: hello });
    if (askName) {
      store.appendMessage(threadId, { role: 'assistant', content: ask, orchestration: { intro: 'name' } });
    }
  };

  ipcMain.handle('nimbus:project:create', async (_e: IpcMainInvokeEvent, payload: any) => {
    const res = store.createProject(payload);
    const given = String(payload?.name || '').trim();
    const hasCustomName = Boolean(given && !/^(?:new project|new bot)$/i.test(given));
    await postIntro(res.project.id, res.thread.id, { askName: !hasCustomName }).catch(() => {});
    stateChanged();
    return res;
  });

  ipcMain.handle('nimbus:library:add', async (_e: IpcMainInvokeEvent, { templateId }: { templateId: string }) => {
    const integrations = await discoverAntigravityCustomizations().catch(() => []);
    const added = addBotFromTemplate(templateId, { store, routines, integrations });
    await postIntro(added.project.id, added.thread?.id).catch(() => {});
    stateChanged();
    return { project: added.project, thread: added.thread, routines: added.routines, firstRun: added.template.firstRun };
  });

  // A bot someone shared as a link: checked again here, routines added switched off
  ipcMain.handle('nimbus:library:addFromCard', (_e: IpcMainInvokeEvent, card: unknown) => {
    try {
      const added = addBotFromCard(card, { store, routines });
      stateChanged();
      return { ok: true, project: added.project, thread: added.thread, routines: added.routines };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  // Reports a bot drew: read, open in the browser, save as a page or a PDF, delete
  const reportFileName = (title: string, ext: string) => `${(title || 'Report').replace(/[\\/:*?"<>|\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Report'}.${ext}`;
  ipcMain.handle('nimbus:reports:list', () => orchestrator.reports.list());
  ipcMain.handle('nimbus:reports:get', (_e: IpcMainInvokeEvent, id: string, revision?: number): ReportView | null => {
    const report = orchestrator.reports.get(String(id));
    if (!report) return null;
    const latest = report.revision ?? 1;
    const previous = report.revisions?.find((item) => item.revision === revision);
    const updatedAt = report.updatedAt ?? report.createdAt;
    const allRoutines = routines.list();
    const linked = allRoutines.find((item) => item.reportId === report.id);
    return {
      id: report.id, title: previous?.spec.title ?? report.title, createdAt: report.createdAt,
      updatedAt: previous?.updatedAt ?? updatedAt, revision: previous?.revision ?? latest, latestRevision: latest,
      revisions: [{ revision: latest, updatedAt }, ...(report.revisions ?? []).map(({ revision, updatedAt }) => ({ revision, updatedAt }))],
      html: orchestrator.reports.html(report.id, previous?.revision) || '',
      sharedUrl: report.share?.url || null, sharedRevision: report.share ? report.share.revision ?? 1 : null,
      canShare: reportSharing.available(), routineId: linked?.id ?? null,
      routineOptions: allRoutines
        .filter((item) => report.projectId === item.projectId && (!item.reportId || item.reportId === report.id) && !isReminder(item.schedule))
        .map(({ id, name }) => ({ id, name })),
    };
  });
  ipcMain.handle('nimbus:reports:linkRoutine', async (event: IpcMainInvokeEvent, id: string, routineId: string | null) => {
    requireStudio(event);
    const report = orchestrator.reports.get(String(id));
    if (!report?.projectId) throw new Error('This report has no bot that can refresh it.');
    routines.linkReport(report.id, report.projectId, routineId);
    await store.saveNow();
    stateChanged();
  });
  ipcMain.handle('nimbus:reports:publishRevision', (event: IpcMainInvokeEvent, id: string) => {
    requireStudio(event);
    return reportSharing.publishRevision(String(id));
  });
  ipcMain.handle('nimbus:reports:share', (_e: IpcMainInvokeEvent, id: string) => reportSharing.share(String(id)));
  ipcMain.handle('nimbus:reports:unshare', (_e: IpcMainInvokeEvent, id: string) => reportSharing.unshare(String(id)));
  ipcMain.handle('nimbus:reports:openInBrowser', async (_e: IpcMainInvokeEvent, id: string) => {
    const file = orchestrator.reports.htmlPath(String(id));
    if (!file) return { ok: false, error: 'This report is gone.' };
    const error = await shell.openPath(file);
    return error ? { ok: false, error } : { ok: true };
  });
  ipcMain.handle('nimbus:reports:save', async (e: IpcMainInvokeEvent, { id, format }: { id: string; format: 'html' | 'pdf' }) => {
    const report = orchestrator.reports.get(String(id));
    const file = orchestrator.reports.htmlPath(String(id));
    if (!report || !file) return { ok: false, error: 'This report is gone.' };
    const ext = format === 'pdf' ? 'pdf' : 'html';
    const owner = BrowserWindow.fromWebContents(e.sender) || undefined;
    const options = {
      title: format === 'pdf' ? 'Save report as PDF' : 'Save report as a web page',
      defaultPath: path.join(app.getPath('documents'), reportFileName(report.title, ext)),
      filters: [format === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'Web page', extensions: ['html'] }],
    };
    const choice = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options);
    if (choice.canceled || !choice.filePath) return { ok: false, canceled: true };
    if (format !== 'pdf') {
      fs.copyFileSync(file, choice.filePath);
      return { ok: true, path: choice.filePath };
    }
    const printer = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      await printer.loadFile(file);
      const pdf = await printer.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 } });
      fs.writeFileSync(choice.filePath, pdf);
      return { ok: true, path: choice.filePath };
    } finally {
      printer.destroy();
    }
  });
  ipcMain.handle('nimbus:reports:showInFolder', (_e: IpcMainInvokeEvent, filePath: string) => {
    if (typeof filePath === 'string' && filePath) shell.showItemInFolder(filePath);
  });
  ipcMain.handle('nimbus:reports:remove', (_e: IpcMainInvokeEvent, id: string) => orchestrator.reports.remove(String(id)));

  ipcMain.handle('nimbus:library:addTeam', async (_e: IpcMainInvokeEvent, { teamId }: { teamId: string }) => {
    const integrations = await discoverAntigravityCustomizations().catch(() => []);
    const team = addTeamFromTemplate(String(teamId), { store, routines, integrations });
    // In single-stream mode, reuse the lead bot's canonical primary thread; otherwise start a fresh thread
    const singleStream = store.getState().settings.singleStreamMode !== false;
    const thread =
      team.lead.thread ||
      (singleStream
        ? store.getOrCreatePrimaryThread(team.lead.project.id, { activate: true })
        : store.createThread(team.lead.project.id, 'Team kickoff'));
    stateChanged();
    return { projectId: team.lead.project.id, threadId: thread?.id || null, added: team.added, reused: team.reused, firstRun: team.firstRun };
  });

  ipcMain.handle('nimbus:project:update', (_e: IpcMainInvokeEvent, { projectId, patch }: { projectId: string; patch: any }) => {
    const res = store.updateProject(projectId, patch);
    stateChanged();
    return res;
  });

  ipcMain.handle('nimbus:bots:setApps', (_e: IpcMainInvokeEvent, raw: unknown) => {
    const { botIds, apps, on } = cleanAppRequest(raw);
    if (!botIds.length || !apps.length) return { ok: false, changed: 0, error: 'Choose at least one app and one bot.' };
    const changed = store.setAppsForBots(botIds, apps, on);
    stateChanged();
    return { ok: true, changed };
  });

  ipcMain.handle('nimbus:project:delete', (_e: IpcMainInvokeEvent, projectId: string) => {
    const ok = store.deleteProject(projectId);
    if (ok) void orchestrator.forgetBotMemoryState(projectId).catch(() => {});
    stateChanged();
    return ok;
  });

  ipcMain.handle('nimbus:thread:create', (_e: IpcMainInvokeEvent, { projectId, title }: { projectId: string; title?: string }) => {
    const res = store.createThread(projectId, title);
    stateChanged();
    return res;
  });

  ipcMain.handle('nimbus:thread:primary', (_e: IpcMainInvokeEvent, projectId: string) => {
    const res = store.getOrCreatePrimaryThread(projectId, { activate: true });
    stateChanged();
    return res;
  });

  ipcMain.handle('nimbus:thread:newTopic', async (_e: IpcMainInvokeEvent, { projectId, topicTitle }: { projectId: string; topicTitle?: string }) => {
    const res = await orchestrator.startNewTopic(projectId, topicTitle);
    stateChanged();
    return res;
  });

  ipcMain.handle('nimbus:thread:compact', async (_e: IpcMainInvokeEvent, threadId: string) => {
    const res = await orchestrator.compactThread(threadId, 'manual');
    stateChanged();
    return res;
  });

  ipcMain.handle('nimbus:team:rename', async (_e: IpcMainInvokeEvent, threadId: string, name: string) => {
    const ok = orchestrator.teams.renameByUser(String(threadId ?? ''), String(name ?? ''));
    if (ok) stateChanged();
    return ok;
  });

  ipcMain.handle('nimbus:topics:list', async (_e: IpcMainInvokeEvent, projectId: string) => {
    return orchestrator.listBotTopics(projectId);
  });

  ipcMain.handle('nimbus:memoryBank:list', async (_e: IpcMainInvokeEvent, projectId: string) => {
    return orchestrator.listBotMemories(projectId);
  });

  ipcMain.handle(
    'nimbus:memoryBank:add',
    async (_e: IpcMainInvokeEvent, { projectId, text, inclusion, site }: { projectId: string; text: string; inclusion?: 'essential' | 'searchable'; site?: string | null }) => {
      const entry = await orchestrator.addBotMemory(projectId, text, { inclusion, site });
      stateChanged();
      return entry;
    },
  );

  ipcMain.handle(
    'nimbus:memoryBank:update',
    async (
      _e: IpcMainInvokeEvent,
      { projectId, memoryId, patch }: { projectId: string; memoryId: string; patch: { text?: string; inclusion?: 'essential' | 'searchable'; site?: string | null; expectedRevision?: number } },
    ) => {
      const entry = await orchestrator.updateBotMemory(projectId, memoryId, patch);
      stateChanged();
      return entry;
    },
  );

  ipcMain.handle(
    'nimbus:memoryBank:setInclusion',
    async (
      _e: IpcMainInvokeEvent,
      { projectId, memoryId, inclusion, expectedRevision }: { projectId: string; memoryId: string; inclusion: 'essential' | 'searchable'; expectedRevision?: number },
    ) => {
      const entry = await orchestrator.setBotMemoryInclusion(projectId, memoryId, inclusion, expectedRevision);
      stateChanged();
      return entry;
    },
  );

  ipcMain.handle('nimbus:memoryBank:delete', async (_e: IpcMainInvokeEvent, { projectId, memoryId }: { projectId: string; memoryId: string }) => {
    const ok = await orchestrator.deleteBotMemory(projectId, memoryId);
    stateChanged();
    return ok;
  });

  ipcMain.handle('nimbus:memoryBank:clear', async (_e: IpcMainInvokeEvent, projectId: string) => {
    const count = await orchestrator.clearBotMemories(projectId);
    stateChanged();
    return count;
  });

  ipcMain.handle('nimbus:memoryBank:search', async (_e: IpcMainInvokeEvent, { projectId, query }: { projectId: string; query: string }) => {
    return orchestrator.searchBotMemories(projectId, query);
  });

  ipcMain.handle('nimbus:memoryBank:review', async (_e: IpcMainInvokeEvent, projectId: string) => {
    const res = await orchestrator.runMemoryReview(projectId);
    stateChanged();
    return res;
  });

  ipcMain.handle('nimbus:thread:delete', (_e: IpcMainInvokeEvent, threadId: string) => {
    const ok = store.deleteThread(threadId);
    stateChanged();
    return ok;
  });

  ipcMain.handle('nimbus:orchestrator:run', async (_e: IpcMainInvokeEvent, payload: any) => {
    const result = await orchestrator.runPrompt(payload);
    stateChanged();
    return result;
  });

  ipcMain.handle('nimbus:thread:fork', (_e: IpcMainInvokeEvent, threadId: string, messageId: string) => {
    if (typeof threadId !== 'string' || typeof messageId !== 'string') throw new Error('Choose a chat and message to branch.');
    const newThreadId = store.forkThread(threadId, messageId);
    stateChanged();
    return newThreadId;
  });

  ipcMain.handle('nimbus:orchestrator:cancel', (_e: IpcMainInvokeEvent, threadId?: string) => orchestrator.cancelActiveRun(threadId));

  ipcMain.handle('nimbus:message:react', (_e: IpcMainInvokeEvent, threadId: unknown, messageId: unknown, reaction: unknown) => {
    if (typeof threadId !== 'string' || typeof messageId !== 'string' || (reaction !== null && !isReaction(reaction))) throw new Error('Choose a reply and a reaction.');
    const msg = store.setReaction(threadId, messageId, reaction);
    stateChanged();
    return msg;
  });

  ipcMain.handle('nimbus:message:undoRewrite', (_e: IpcMainInvokeEvent, threadId: string, messageId: string) => {
    const msg = store.undoMessageRewrite(threadId, messageId);
    stateChanged();
    return msg;
  });

  ipcMain.handle('nimbus:mcp:snapshot', () => mcpHub.getSnapshot());

  // Another account of an app you already connected: the same server again, with its own sign-in
  ipcMain.handle('nimbus:mcp:addAccount', async (_e: IpcMainInvokeEvent, { serverId, account }: { serverId: string; account: string }) => {
    const label = String(account || '').trim().slice(0, 60);
    const base = store.getState().mcpServers.find((s) => s.id === serverId);
    if (!base || base.builtin || base.transport !== 'http' || !base.url) return { ok: false, error: 'Only apps that sign in on the web can have more accounts.' };
    if (!label) return { ok: false, error: 'Name the account, e.g. "work".' };
    const taken = store.getState().mcpServers.some((s) => s.url === base.url && (s.account || '').toLowerCase() === label.toLowerCase());
    if (taken) return { ok: false, error: `${base.name} already has an account called "${label}".` };
    const rootName = base.account ? base.name.replace(/\s*\([^)]*\)\s*$/, '') : base.name;
    const rec = store.upsertMcpServer({
      name: `${rootName} (${label})`,
      transport: 'http',
      url: base.url,
      headers: Object.fromEntries(Object.entries(base.headers || {}).filter(([k]) => !/^(authorization|x-api-key|api-key)$/i.test(k))),
      enabled: true,
      account: label,
      description: base.description,
    });
    stateChanged();
    const res = await mcpHub.signInServer(rec.id, (url) => shell.openExternal(url.toString()));
    bringAppToFront();
    return { ...res, serverId: rec.id, snapshot: mcpHub.getSnapshot() };
  });

  // Which bots each signed-in account is for: { "google:<email>" | "mcp:<server>": bot ids }
  ipcMain.handle('nimbus:accounts:bots', () => store.getState().accountBots || {});
  ipcMain.handle('nimbus:accounts:setBots', (_e: IpcMainInvokeEvent, { key, botIds }: { key?: unknown; botIds?: unknown } = {}) => {
    if (typeof key !== 'string' || !/^(google|mcp):.{1,200}$/.test(key)) throw new Error('Choose an account.');
    store.setAccountBots(key, Array.isArray(botIds) ? botIds.map(String) : null);
    stateChanged();
    return store.getState().accountBots || {};
  });

  ipcMain.handle('nimbus:google:status', () => googleAccounts.status());
  ipcMain.handle('nimbus:google:signIn', async (_e: IpcMainInvokeEvent, { apps, email }: { apps?: unknown; email?: unknown } = {}) => {
    const res = await googleAccounts.signIn(Array.isArray(apps) ? apps.map(String) : [], typeof email === 'string' ? email : undefined);
    bringAppToFront();
    return { ...res, status: googleAccounts.status() };
  });
  // Saved accounts that cannot be opened are set aside (kept, not deleted) so signing in again works
  ipcMain.handle('nimbus:google:startOver', () => {
    googleAccounts.startOver();
    return googleAccounts.status();
  });
  ipcMain.handle('nimbus:google:remove', async (_e: IpcMainInvokeEvent, email: unknown) => {
    await googleAccounts.remove(String(email || ''));
    return googleAccounts.status();
  });

  ipcMain.handle('nimbus:mcp:add', async (_e: IpcMainInvokeEvent, config: any) => {
    // A pasted token goes with Nimbus's sign-ins (mcp-auth.json, 0600), never into the server config.
    const { token, ...serverConfig } = config || {};
    const rec = store.upsertMcpServer(serverConfig);
    if (typeof token === 'string' && token.trim() && rec.transport === 'http' && rec.url) mcpHub.vault.setBearer(accountUrl(rec), token);
    if (rec.enabled) await mcpHub.connectServer(rec);
    stateChanged();
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:remove', async (_e: IpcMainInvokeEvent, serverId: string) => {
    // An extra account's sign-in goes with it; nothing else of it stays on disk
    const gone = store.getState().mcpServers.find((s) => s.id === serverId);
    if (gone?.account && gone.url) mcpHub.vault.forget(accountUrl(gone));
    if (gone?.setup?.length) mcpHub.vault.setValues(serverId, {});
    await mcpHub.disconnectServer(serverId);
    store.removeMcpServer(serverId);
    stateChanged();
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:toggle', async (_e: IpcMainInvokeEvent, { serverId, enabled }: { serverId: string; enabled: boolean }) => {
    const server = store.getState().mcpServers.find((s: { id: string }) => s.id === serverId);
    if (!server) return mcpHub.getSnapshot();
    server.enabled = enabled;
    store.scheduleSave();
    if (enabled) await mcpHub.connectServer(server);
    else await mcpHub.disconnectServer(serverId);
    stateChanged();
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:reconnect', async (_e: IpcMainInvokeEvent, serverId: string) => {
    const server = store.getState().mcpServers.find((s: { id: string }) => s.id === serverId);
    if (server && server.enabled) await mcpHub.connectServer(server);
    return mcpHub.getSnapshot();
  });

  // Sign-ins for HTTP servers, done in Nimbus: a browser sign-in or a pasted token.
  ipcMain.handle('nimbus:mcp:signIn', async (_e: IpcMainInvokeEvent, serverId: string) => {
    const res = await mcpHub.signInServer(String(serverId), (url) => shell.openExternal(url.toString()));
    // A sign-in turns the server on: the app's lists see that too
    stateChanged();
    if (res.ok) bringAppToFront();
    return { ...res, snapshot: mcpHub.getSnapshot() };
  });

  ipcMain.handle('nimbus:mcp:cancelSignIn', (_e: IpcMainInvokeEvent, serverId: unknown) => mcpHub.cancelSignIn(String(serverId)));

  ipcMain.handle('nimbus:mcp:setToken', async (_e: IpcMainInvokeEvent, { serverId, token }: { serverId: string; token: string }) => {
    const res = await mcpHub.setServerToken(String(serverId), typeof token === 'string' ? token : '');
    stateChanged();
    return { ...res, snapshot: mcpHub.getSnapshot() };
  });

  // ChatGPT: the user's own ChatGPT plan, signed in through ChatGPT's browser sign-in (Codex keeps the session)
  ipcMain.handle('nimbus:chatgpt:status', async () => chatgptStatus(await findCodexBinary()));
  ipcMain.handle('nimbus:chatgpt:signIn', async () => {
    const bin = await findCodexBinary();
    if (!bin) return { ok: false, error: 'Get the ChatGPT app first.', account: null };
    const res = await chatgptSignIn(bin);
    chatgptUsageCache = null; // it may be another account now
    const account = await chatgptStatus(bin);
    const ok = res.ok && account.signedIn;
    if (ok) {
      // Signing in is choosing ChatGPT: bots run on it right away, with Auto routing
      store.updateSettings({ provider: 'cli-codex', model: 'auto' });
      stateChanged();
      bringAppToFront();
    }
    return { ok, ...(ok ? {} : { error: res.error || 'Sign-in did not finish.' }), account };
  });
  // ChatGPT's session and weekly limits, live from Codex; at most one read a minute
  let chatgptUsageCache: { at: number; value: Awaited<ReturnType<typeof chatgptUsage>> } | null = null;
  ipcMain.handle('nimbus:chatgpt:usage', async () => {
    if (chatgptUsageCache && Date.now() - chatgptUsageCache.at < 60_000) return chatgptUsageCache.value;
    const bin = await findCodexBinary();
    const value = bin ? await chatgptUsage(bin) : null;
    chatgptUsageCache = { at: Date.now(), value };
    return value;
  });
  ipcMain.handle('nimbus:chatgpt:signOut', async () => {
    const bin = await findCodexBinary();
    if (bin) await chatgptSignOut(bin);
    chatgptUsageCache = null;
    return chatgptStatus(bin);
  });

  // What a connector needs before it can start (its own address, a key): saved on this computer, then connected
  ipcMain.handle('nimbus:mcp:setValues', async (_e: IpcMainInvokeEvent, { serverId, values }: { serverId: string; values: Record<string, string> }) => {
    const res = await mcpHub.setServerValues(String(serverId), values && typeof values === 'object' ? values : {});
    stateChanged();
    broadcast('nimbus:connectors:updated', undefined);
    return { ...res, snapshot: mcpHub.getSnapshot() };
  });

  ipcMain.handle('nimbus:mcp:signOut', async (_e: IpcMainInvokeEvent, serverId: string) => {
    await mcpHub.signOutServer(String(serverId));
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:callTool', async (_e: IpcMainInvokeEvent, { serverId, toolName, args }: { serverId: string; toolName: string; args?: Record<string, unknown> }) => {
    return mcpHub.callTool(serverId, toolName, args || {}, { agentName: 'Direct Inspector' });
  });

  ipcMain.handle('nimbus:mcp:import', async (_e: IpcMainInvokeEvent, source: any) => {
    const res = await mcpHub.importFromExternalConfig(source);
    stateChanged();
    return { ...res, snapshot: mcpHub.getSnapshot() };
  });

  ipcMain.handle('nimbus:mcp:approve', (_e: IpcMainInvokeEvent, { approvalId, decision }: { approvalId: string; decision: any }) => {
    return mcpHub.resolveApproval(approvalId, decision);
  });

  ipcMain.handle('nimbus:window:toggleMascot', (_e: IpcMainInvokeEvent, visible?: boolean) => toggleMascotVisibility(visible));

  ipcMain.handle('nimbus:window:openStudio', () => {
    createStudioWindow();
    return true;
  });

  // Dock / taskbar and menu bar / tray icons follow the active bot's customized mascot.
  ipcMain.on('nimbus:appIcon:set', (e: IpcMainEvent, icons: unknown) => {
    if (!studioWindow || studioWindow.isDestroyed() || e.sender !== studioWindow.webContents) return;
    const next = parseAppIcons(icons);
    applyAppIcons(next);
    void saveAppIcons(next).catch((err) => console.warn('[nimbus] could not keep the app icon:', (err as Error).message));
  });

  // Studio caption buttons (Windows/Linux overlay) and window background follow the in-app theme.
  ipcMain.on('nimbus:titleBar:theme', (e: IpcMainEvent, theme: unknown) => {
    if (process.platform === 'darwin') return;
    if (!studioWindow || studioWindow.isDestroyed() || e.sender !== studioWindow.webContents) return;
    const c = studioChrome(theme === 'dark');
    studioWindow.setBackgroundColor(c.bg);
    try {
      studioWindow.setTitleBarOverlay(c.overlay);
    } catch {
      /* overlay not enabled on this platform */
    }
  });

  // The page asks for click-through; over the cloud the window stays interactive so a file dragged
  // from Finder or Explorer can land on it (a click-through window never sees drags)
  mascotPageIgnores = true;
  interface MascotDragState {
    timer: NodeJS.Timeout;
    startCursor: Electron.Point;
    startWin: { x: number; y: number };
    moved: boolean;
    startedAt: number;
  }
  let mascotDrag: MascotDragState | null = null;

  const applyMascotIgnore = () => {
    if (!mascotWindow || mascotWindow.isDestroyed()) return;
    if (mascotDrag) {
      setMascotIgnoreMouse(false);
      return;
    }
    if (!mascotWindow.isVisible()) return;
    const over = cursorOverCloud(mascotWindow.getBounds(), mascotCloudRect, screen.getCursorScreenPoint());
    setMascotIgnoreMouse(effectiveIgnore(mascotPageIgnores, over));
  };
  setInterval(() => {
    if (mascotPageIgnores && !mascotDrag) applyMascotIgnore();
  }, 120).unref();
  ipcMain.on('nimbus:mascot:ignoreMouse', (_e: IpcMainEvent, ignore: unknown) => {
    mascotPageIgnores = Boolean(ignore);
    applyMascotIgnore();
  });

  // Main-process drag for the floating cloud. Main follows the real cursor, so the cloud stays under the
  // pointer however fast it moves, with no IPC per step. The window keeps its size and only moves; the
  // cloud is kept on the work area of the display under it. On release it stays exactly where it was dropped.
  const stopMascotDrag = (): { moved: boolean } => {
    if (!mascotDrag) return { moved: false };
    clearInterval(mascotDrag.timer);
    const { moved } = mascotDrag;
    mascotDrag = null;
    return { moved };
  };

  ipcMain.on('nimbus:mascot:dragStart', (e: IpcMainEvent) => {
    stopMascotDrag();
    if (!mascotWindow || mascotWindow.isDestroyed() || e.sender !== mascotWindow.webContents) return;
    mascotPressedAt = Date.now();
    setMascotIgnoreMouse(false);
    const [wx, wy] = mascotWindow.getPosition() as [number, number];
    const drag: MascotDragState = {
      startCursor: screen.getCursorScreenPoint(),
      startWin: { x: wx, y: wy },
      moved: false,
      startedAt: Date.now(),
      // ~120 Hz: at least one move per display frame on 60-120 Hz screens.
      timer: setInterval(() => {
        if (!mascotWindow || mascotWindow.isDestroyed() || Date.now() - drag.startedAt > 30_000) {
          stopMascotDrag();
          return;
        }
        const p = screen.getCursorScreenPoint();
        const dx = p.x - drag.startCursor.x;
        const dy = p.y - drag.startCursor.y;
        if (!drag.moved && Math.hypot(dx, dy) <= 3) return; // a click, not a drag (yet)
        drag.moved = true;
        const target = clampMascotPos(drag.startWin.x + dx, drag.startWin.y + dy);
        const [cx, cy] = mascotWindow.getPosition();
        if (cx !== target.x || cy !== target.y) setMascotWinPos(mascotWindow, target.x, target.y);
      }, 8),
    };
    mascotDrag = drag;
  });
  ipcMain.handle('nimbus:mascot:dragEnd', () => stopMascotDrag());

  // The renderer reports where the cloud sits inside its window, so the on-screen clamp protects the cloud itself.
  ipcMain.on('nimbus:mascot:cloudRect', (e: IpcMainEvent, rect: { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | undefined) => {
    if (!mascotWindow || mascotWindow.isDestroyed() || e.sender !== mascotWindow.webContents || mascotDrag) return;
    const n = (v: unknown) => Number(v);
    const w = n(rect?.width), h = n(rect?.height), x = n(rect?.x), y = n(rect?.y);
    if (![w, h, x, y].every(Number.isFinite) || w < 8 || h < 8) return;
    const cw = Math.min(w, MASCOT_WIN_SIZE.width), ch = Math.min(h, MASCOT_WIN_SIZE.height);
    mascotCloudRect = {
      x: Math.round(Math.min(Math.max(x, 0), MASCOT_WIN_SIZE.width - cw)),
      y: Math.round(Math.min(Math.max(y, 0), MASCOT_WIN_SIZE.height - ch)),
      width: Math.round(cw),
      height: Math.round(ch),
    };
    reclampMascotWindow();
  });

  // Monitor unplugged, added, or rescaled: bring the cloud back onto a visible work area.
  for (const ev of ['display-removed', 'display-added', 'display-metrics-changed'] as const) {
    screen.on(ev as 'display-added', () => setTimeout(() => {
      if (!mascotDrag) reclampMascotWindow();
    }, 100));
  }

  ipcMain.on('nimbus:mascot:moveBy', (_e: IpcMainEvent, payload: { dx?: unknown; dy?: unknown } | undefined) => {
    // A bad drag step (NaN, missing, or a jump across monitors) must be skipped, never crash the main process.
    const dx = Number(payload?.dx);
    const dy = Number(payload?.dy);
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    if (!mascotWindow || mascotWindow.isDestroyed()) return;
    const [cx, cy] = mascotWindow.getPosition() as [number, number];
    const x = Math.round(cx + dx);
    const y = Math.round(cy + dy);
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return;
    placeMascotWindow(mascotWindow, x, y);
  });

  ipcMain.handle('nimbus:files:keepAttached', (_e: IpcMainInvokeEvent, file: unknown) => (typeof file === 'string' && path.isAbsolute(file) ? keepAttached(path.join(store.dataDir, 'attached'), file) : file));

  // Point and ask: Studio gets the picture back for its own message, the ask bar opens again with it
  ipcMain.handle('nimbus:point', (_e: IpcMainInvokeEvent, into: unknown) => (into === 'studio' ? pointOnce() : pointAndAsk()));

  // An image pasted into the chat: saved in Nimbus data and attached like a dropped file
  ipcMain.handle('nimbus:files:savePasted', (_e: IpcMainInvokeEvent, type: unknown, bytes: unknown) => {
    try {
      return { ok: true, ...savePastedImage(path.join(store.dataDir, 'pasted'), type, bytes) };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });
  registerFilePreviews();
  ipcMain.handle('nimbus:files:imagePreview', (_e: IpcMainInvokeEvent, file: unknown) => imagePreview(file));
  // Only web and mail links: a link in a reply must never open a file or another app
  ipcMain.handle('nimbus:openExternal', (_e: IpcMainInvokeEvent, url: unknown) => (isWebLink(url) ? shell.openExternal(url) : undefined));
}

mcpHub.on('status', (snap: unknown) => broadcast('nimbus:mcp:status', snap));
// GitHub's sign-in code: on the clipboard, so it is only pasted on GitHub's page, and shown in Nimbus
mcpHub.on('deviceCode', (info: { serverId: string; code: string; url: string }) => {
  clipboard.writeText(info.code);
  broadcast('nimbus:mcp:deviceCode', info);
});
mcpHub.on('approval:request', (req: unknown) => {
  broadcast('nimbus:approval:request', req);
  if (mascotWindow && !mascotWindow.isDestroyed() && mascotWindow.isVisible()) {
    mascotWindow.webContents.send('nimbus:mascot:toggleHud', { open: true });
  }
});
// An approval card nobody answered: say so, rather than the job quietly going nowhere
mcpHub.on('approval:expired', ({ toolName, minutes }: { toolName: string; minutes: number }) => {
  if (Notification.isSupported()) new Notification({ title: 'Approval expired', body: `No answer within ${minutes} min, so ${toolName} was not run. Ask again when you're back.`, silent: true }).show();
});
// ---- Finished jobs while you are away: a count on the Dock icon and next to the menu-bar cloud ----
let doneWhileAway = 0;
let windowsBadgeDot: Electron.NativeImage | null = null;

/** True when any Nimbus window (Studio, mascot, HUD) has focus: then you are not away. */
function nimbusFocused(): boolean {
  return BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isFocused());
}

/** A small red dot for the Windows taskbar button (Windows has no numbered app badge). */
function redDot(): Electron.NativeImage {
  if (windowsBadgeDot) return windowsBadgeDot;
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      const a = d <= 6.5 ? 255 : d <= 7.5 ? Math.round(255 * (7.5 - d)) : 0;
      const i = (y * size + x) * 4;
      buf[i] = 48; buf[i + 1] = 59; buf[i + 2] = 255; buf[i + 3] = a; // BGRA
    }
  }
  windowsBadgeDot = nativeImage.createFromBitmap(buf, { width: size, height: size });
  return windowsBadgeDot;
}

function showDoneBadge(): void {
  const label = badgeLabel(doneWhileAway);
  try {
    if (process.platform === 'darwin') app.dock?.setBadge(label);
    else app.setBadgeCount(doneWhileAway);
    if (tray && !tray.isDestroyed()) {
      if (process.platform === 'darwin') tray.setTitle(label ? ` ${label}` : '');
      tray.setToolTip(label ? `Nimbus Bot · ${label} finished while you were away` : 'Nimbus Bot');
    }
    if (process.platform === 'win32' && studioWindow && !studioWindow.isDestroyed()) {
      studioWindow.setOverlayIcon(label ? redDot() : null, label ? `${label} finished` : '');
      if (label) studioWindow.flashFrame(true);
    }
  } catch {
    /* the badge is a courtesy; never break a run over it */
  }
}

function countDoneWhileAway(): void {
  if (nimbusFocused()) return;
  doneWhileAway += 1;
  showDoneBadge();
}

/** Coming back to any Nimbus window clears the count. */
app.on('browser-window-focus', () => {
  if (process.platform === 'win32') studioWindow?.flashFrame(false);
  if (!doneWhileAway) return;
  doneWhileAway = 0;
  showDoneBadge();
});

function clearManualUnread(threadId: string): void {
  const thread = store.getState().threads.find((item) => item.id === threadId);
  if (thread?.unread?.kind === 'manual') store.setThreadUnread(threadId, false);
}

function openThread(threadId: string): void {
  store.setActive(undefined, threadId);
  clearManualUnread(threadId);
  stateChanged();
  bringAppToFront();
}

function alertDone(threadId: string, alert: { title: string; body: string }): void {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: alert.title, body: alert.body, silent: false });
  n.on('click', () => openThread(threadId));
  n.show();
}

/** The name of the bot that owns a chat, for the alert title. */
function botNameFor(threadId: string): string {
  const state = store.getState();
  const thread = state.threads.find((t) => t.id === threadId);
  return state.projects.find((p) => p.id === thread?.projectId)?.name || 'Nimbus';
}

/** Whether a finished turn really finished, rather than waiting on you or still going in the background. */
function turnFinished(msg: unknown): boolean {
  const trace = (msg as { orchestration?: { cancelled?: boolean; antigravity?: { pending?: boolean; approval?: unknown; question?: unknown; signIn?: unknown; failed?: boolean } } } | null)?.orchestration;
  const ag = trace?.antigravity;
  return Boolean(msg) && !trace?.cancelled && !ag?.pending && !ag?.approval && !ag?.question && !ag?.signIn && !ag?.failed;
}

orchestrator.on('orchestrator:event', (ev: OrchestratorEvent) => {
  sendRunEvent(ev);
  const threadId = typeof ev.threadId === 'string' ? ev.threadId : '';
  const run = (ev.trace as { source?: string } | undefined)?.source;
  // A bot working for another bot is not your alert: the bot you asked tells you
  if (threadId && !nimbusFocused() && run !== 'handoff' && run !== 'team' && !(ev.assistantMsg as { handoff?: { relay?: string } } | null)?.handoff?.relay) {
    if (ev.type === 'run_complete' && turnFinished(ev.assistantMsg)) {
      countDoneWhileAway();
      const reply = (ev.assistantMsg as { content?: string } | null)?.content;
      alertDone(threadId, doneAlert({ botName: botNameFor(threadId), reply }));
    } else if (ev.type === 'run_error') {
      countDoneWhileAway();
      alertDone(threadId, doneAlert({ botName: botNameFor(threadId), failed: true }));
    } else if (ev.type === 'proactive_message' && ev.assistantMsg) {
      countDoneWhileAway(); // its alert, if any, comes through bot:notify
    }
  }
  // Routine / gateway runs and proactive "work landed" messages must show up live too
  if (ev.type === 'proactive_message' || ev.type === 'handoff_told' || ev.type === 'team_message' || ev.type === 'run_complete' || ev.type === 'run_error') {
    stateChanged();
  }
});
orchestrator.on('mascot:state', (ms: unknown) => broadcast('nimbus:mascot:state', ms));
orchestrator.on('antigravity:usage', (u: unknown) => broadcast('nimbus:antigravity:usage', u));

// Proactive follow-up: when background work lands, deliver quietly inside Nimbus by default.
// Only pops an OS banner if the user explicitly turned on "OS notification banners" in Settings.
orchestrator.on('bot:notify', ({ threadId, title, body, reminder, alarm, done }: BotNotifyEvent) => {
  const state = store.getState();
  // A background job that finished while you are away always gets its alert
  if (done && !nimbusFocused()) {
    alertDone(threadId, doneAlert({ botName: title, reply: body }));
    return;
  }
  if (alarm) {
    void ringAlarm({
      title,
      body,
      onSnooze: () => routines.snooze(alarm.routineId),
      // Windows: its own alarm toast, which loops the sound until Snooze or Dismiss
      showWindowsToast: (toastXml) => {
        const n = new Notification({ title, body, toastXml });
        n.on('click', () => openThread(threadId));
        n.show();
      },
    });
    // The Mac also keeps a banner in Notification Centre; Windows already has its toast
    if (process.platform !== 'darwin' || !Notification.isSupported()) return;
  }
  if (state.settings.desktopNotifications !== true && !reminder) return;
  const studioFocused = Boolean(studioWindow && !studioWindow.isDestroyed() && studioWindow.isFocused());
  const idleSeconds = powerMonitor.getSystemIdleTime();
  if (!reminder && studioFocused && state.activeThreadId === threadId && idleSeconds < 60) return;
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: !reminder });
  n.on('click', () => openThread(threadId));
  n.show();
});

let stopDrivingOverlay: (() => void) | null = null;

// Windows groups the taskbar button, pins and notifications under this id (the installer's appId).
app.setName('Nimbus');
if (process.platform === 'win32') app.setAppUserModelId('io.github.smtthese.nimbus');

// A second launch focuses the app that is already open, instead of a second iconless copy.
const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    bringAppToFront();
    const studio = studioWindow && !studioWindow.isDestroyed() ? studioWindow : null;
    if (studio) {
      if (studio.isMinimized()) studio.restore();
      studio.show();
      studio.focus();
    }
  });
}

registerMediaScheme();
app.whenReady().then(async () => {
  if (!primaryInstance) return;
  // Allow Nimbus's own windows to use the microphone when the user clicks Voice in the prompt box.
  session.defaultSession.setPermissionCheckHandler((_wc, permission, _origin, details) => {
    if (permission === 'media') {
      const mt = details?.mediaType;
      return !mt || mt === 'audio' || mt === 'unknown';
    }
    return false;
  });
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
    if (permission === 'media') {
      const types = (details as { mediaTypes?: string[] })?.mediaTypes;
      const audioOnly = !types || types.length === 0 || types.every((t) => t === 'audio');
      callback(audioOnly);
      return;
    }
    callback(false);
  });
  // A real app in the Dock, with your bot's icon from the first moment. Without one the packaged app uses its
  // bundle icon; run from source, use the mascot too.
  if (process.platform === 'darwin' && app.dock) {
    void app.dock.show();
    const dockIcon = savedAppIcons()?.dock ?? (app.isPackaged ? null : nativeImage.createFromPath(APP_ICON_PATH));
    if (dockIcon && !dockIcon.isEmpty()) app.dock.setIcon(dockIcon);
  }
  // The runner may have just saved a watch outcome. Take over before loading shared state.
  runnerLock = await takeOverLock(getDataDir(), 'app');
  if (!runnerLock.ok) console.warn('[nimbus] could not take the runner lock; holder:', runnerLock.holder);
  await store.load();
  await orchestrator.messageQueue.load();
  giveBotsTheirPlaybooks(store);
  if (store.recovery) {
    // Say so plainly: the damaged file was set aside, never overwritten, so it can still be recovered
    const r = store.recovery;
    const body =
      r.source === 'backup'
        ? `Nimbus could not read its saved chats and bots (${r.problem}), so it opened the last good copy. The damaged file is kept next to it as nimbus-state.json.damaged-*.`
        : `Nimbus could not read its saved chats and bots (${r.problem}) and found no good copy, so it started empty. The damaged file is kept as nimbus-state.json.damaged-* in ${store.dataDir}.`;
    app.whenReady().then(() => dialog.showMessageBox({ type: 'warning', message: 'Nimbus recovered its saved data', detail: body, buttons: ['OK'] })).catch(() => {});
  }
  noteAutonomousDefault('ready');
  registerIpc();
  canOpenStudio = true;
  // A chat run cut off when Nimbus last stopped (crash, force quit, restart): its thread says so, and the job goes on once everything is up
  orchestrator.reportInterruptedRuns(Boolean(runnerLock?.ok));
  await orchestrator.reportRecoveredFollowUps();
  const studio = createStudioWindow();
  createSystemTray();
  registerGlobalShortcuts();

  // Defer second Chromium renderer (mascot) and heavy child-process spawns until Studio has painted
  // its first frame, preventing startup CPU/disk contention on Windows laptops.
  let deferredBootStarted = false;
  const startDeferredBoot = () => {
    if (deferredBootStarted || isQuitting) return;
    deferredBootStarted = true;

    if (store.getState().settings.mascotVisible !== false) {
      createMascotWindow();
    }

    // agy-fast in Antigravity's plugins, run by this Nimbus (a dev run leaves the installed app's copy alone)
    if (app.isPackaged || process.env.NIMBUS_AGY_FAST_DIR) {
      void ensureAgyFast({ enabled: store.getState().settings.agyFast !== false, runtime: { execPath: process.execPath, electron: Boolean(process.versions.electron) } })
        .then((st) => console.log(`[agy-fast] ${st}`))
        .catch((err: Error) => console.warn('[agy-fast] not set up:', err.message));
    }

    // A gate installed by an older Nimbus only watched shell commands: upgrade it so permissions cover every tool.
    // Never overwrite the user's global ~/.gemini/config/hooks.json when running against a temporary test data dir.
    if (process.env.NIMBUS_ANTIGRAVITY_HOOKS_FILE || !isTempDataDir(getDataDir())) {
      approvalHookStatus()
        .then((st) => (st.installed && st.outdated ? setApprovalHook(true, approvalHookOptions()) : null))
        .catch((err) => console.warn('[nimbus] approval hook upgrade skipped:', (err as Error).message));
    }

    if (!isTempDataDir(getDataDir())) {
      repairBackgroundRunner().catch((err) => console.warn('[nimbus] background runner repair skipped:', (err as Error).message));
    }

    // Boot local HTTP+SSE Gateway & 24/7 Routine Scheduler
    gateway.start().catch((err) => console.warn('[gateway] start warning:', err));
    phoneRemote.start().catch((err) => console.warn('[remote] start warning:', (err as Error).message));
    if (runnerLock?.ok) orchestrator.resumeInterruptedRuns(); // jobs the last close cut off
    orchestrator.handoffs.reconcile(); // hand-offs cut off when the last host stopped
    if (runnerLock?.ok) orchestrator.teams.resume(); // team jobs go on where they were
    routines.start();
    initiative.start();
    followThrough.start();
    startDesktopWatch();
    if (runnerLock?.ok) orchestrator.prFollowThrough.start();

    // Bots run by Antigravity reach OS/Google tools and Nimbus MCP servers through nimbus-os-control + nimbus-hub.
    // Register before warming `agy` so the engine sees both MCP servers on this launch.
    const mcpReady = ensureNimbusHubInAntigravity(mcpHub.getBuiltinMcpPath())
      .then((r) => { if (r.changed) console.log('[mcpHub] Nimbus MCP servers registered in', r.configPath); })
      .catch((err) => console.warn('[mcpHub] could not register Nimbus MCP servers:', (err as Error).message));

    // Keep Antigravity's CLI notification flag synced with Nimbus's Silent Antigravity Mode (default ON).
    if (store.getState().settings.silentAntigravity !== false) {
      syncSilentAntigravityConfig(true).catch(() => {});
    }

    // Boot built-in OS MCP, saved servers, then every Antigravity MCP that is enabled on this machine.
    mcpHub.connectAllEnabled()
      .catch((err) => console.error('[mcpHub] connect error:', err))
      .then(() => mcpHub.syncAntigravityMcps())
      .catch((err) => console.error('[mcpHub] antigravity sync error:', (err as Error).message));

    // Always-on inbox: deliver Antigravity Bot results that land after a turn (subagents, schedules, slow jobs)
    orchestrator.agBot.startInbox();
    // Antigravity's agent, started now and kept running: the first message is answered at once, no app needed
    void mcpReady.finally(() => void orchestrator.agBot.warm());
  };

  if (process.platform === 'win32') {
    studio.once('ready-to-show', () => setTimeout(startDeferredBoot, 300));
    setTimeout(startDeferredBoot, 1500).unref();
  } else {
    startDeferredBoot();
  }

  // After sleep: catch up on due routines, the daily scan and results that landed meanwhile
  powerMonitor.on('resume', () => {
    setTimeout(() => {
      routines._tick();
      initiative.tick().catch(() => {});
      if (runnerLock?.ok) orchestrator.prFollowThrough.tick().catch(() => {});
      orchestrator.agBot.checkInbox().catch(() => {});
      mcpHub.retryNow();
    }, 5000);
  });

  // "Nimbus is driving" frame and the take-over key while the bot clicks or types
  stopDrivingOverlay = startDrivingOverlay({
    dataDir: getDataDir(),
    cancelRun: () => orchestrator.cancelActiveRun(),
    notify: (title, body) => {
      if (store.getState().settings.desktopNotifications === true && Notification.isSupported()) {
        new Notification({ title, body, silent: true }).show();
      }
    },
    formatAccel: formatAccelLabel,
  });

  // Floating "Teach a Task" recording HUD
  teachOverlay = createTeachOverlay({
    preloadPath: PRELOAD_PATH,
    onPauseToggle: () => { void teachRecorder.togglePause(); },
    onStop: () => { void requestTeachStopFromHud(); },
    onCancel: () => { void teachRecorder.cancel(); },
    formatAccel: formatAccelLabel,
  });
  teachRecorder.on('status', (st) => {
    teachOverlay?.update(st);
    broadcast('nimbus:teach:status', st);
  });
});

app.on('activate', () => {
  if (canOpenStudio) createStudioWindow();
});

// Cmd+Tab (or Spotlight, or the app switcher) to Nimbus: bring Studio forward, opening it if it is closed.
// macOS only sends 'activate' for a Dock click, so switching apps used to land on nothing. And with Studio
// full screen, macOS would not switch to its Space, because the cloud is already on the current desktop
// (shared/app-activation.ts). A click on the floating cloud, or its open prompt, keeps the focus there.
app.on('did-become-active', () => {
  setTimeout(() => {
    if (isQuitting || !canOpenStudio) return;
    const w = studioWindow && !studioWindow.isDestroyed() ? studioWindow : null;
    const studio: StudioState = !w ? 'none' : w.isMinimized() ? 'minimized' : w.isVisible() ? 'shown' : 'hidden';
    const action = activationAction({
      studio,
      cloudUsed: cloudJustClicked() || Date.now() - mascotSummonedAt < 1500,
      cloudUnderPointer: Boolean(mascotWindow && !mascotWindow.isDestroyed() && mascotWindow.isVisible() && !mascotPageIgnores),
    });
    if (action === 'nothing') return;
    const bringStudioForward = () => {
      if (isQuitting) return;
      if (process.platform === 'darwin') app.focus({ steal: true });
      const shown = createStudioWindow();
      if (shown.isMinimized()) shown.restore();
      shown.moveTop();
      shown.focus();
    };
    const cloud = mascotWindow && !mascotWindow.isDestroyed() ? mascotWindow : null;
    if (process.platform === 'darwin' && cloud && w && shouldUnpinCloud({ action, studioFullScreen: w.isFullScreen(), cloudShown: cloud.isVisible(), cloudUnpinned })) {
      // A cloud pinned to every Space keeps macOS from switching to Studio's full-screen Space
      cloudUnpinned = true;
      cloud.setVisibleOnAllWorkspaces(false, { skipTransformProcessType: true });
      setTimeout(bringStudioForward, UNPIN_SETTLE_MS);
      return;
    }
    bringStudioForward();
  }, 120);
});

// macOS: after Studio closes, Nimbus used to stay the active app with no window. Picking it in Cmd+Tab
// then did nothing (an app that is already active is not activated again). So hand the focus back to
// the app underneath, keep the cloud and any other open Nimbus window on screen, and the next Cmd+Tab
// to Nimbus activates it and opens Studio.
let appActive = false;
app.on('did-resign-active', () => {
  appActive = false;
  // Back in the background for a moment: put the cloud on every desktop again (shared/app-activation.ts)
  if (cloudUnpinned) {
    setTimeout(() => {
      if (!shouldRepinCloud({ cloudUnpinned, appActive })) return;
      cloudUnpinned = false;
      if (mascotWindow && !mascotWindow.isDestroyed()) pinCloudToAllDesktops(mascotWindow);
    }, REPIN_AFTER_MS).unref?.();
  }
});
app.on('did-become-active', () => {
  appActive = true;
});
function hideStudioAndStepAside(): void {
  if (!studioWindow || studioWindow.isDestroyed()) return;
  // Read before hiding: once Studio hides, macOS hands key focus to the cloud.
  const stepAside = process.platform === 'darwin' && !isQuitting && appActive && studioWindow.isFocused();
  studioWindow.hide();
  if (stepAside) stepAsideKeepingCloud();
}

/** Hand the focus to the app underneath without taking the cloud (or any other open Nimbus window) off screen. */
function stepAsideKeepingCloud(): void {
  const keep = BrowserWindow.getAllWindows().filter((w) => w !== studioWindow && !w.isDestroyed() && w.isVisible() && !w.isMinimized());
  app.hide();
  // macOS finishes hiding a little later, and how much later varies, so watch for a while and put each
  // one back as soon as it is hidden (showing them straight away just gets them hidden again).
  const started = Date.now();
  const watch = setInterval(() => {
    for (const w of keep) if (!w.isDestroyed() && !w.isVisible()) w.showInactive();
    if (Date.now() - started > 2000) clearInterval(watch);
  }, 30);
}

/** A click on the cloud or its panel just made Nimbus active (not Cmd+Tab). The cloud's window is far bigger
 *  than the cloud, so the cursor merely resting inside it says nothing: only a real press counts. */
let mascotPressedAt = 0;
/** When ⌘I (or the menu) last called up the cloud's prompt: that activation belongs to the cloud. */
let mascotSummonedAt = 0;
/** The cloud is unpinned from every Space while ⌘-Tab brings back a full-screen Studio (shared/app-activation.ts). */
let cloudUnpinned = false;

/**
 * On every desktop, but not in full-screen Spaces. A normal app (one with a Dock icon) that owns a window in
 * every full-screen Space keeps macOS from leaving its own full-screen Space: ⌘-Tab to another app gave that
 * app the keyboard while the screen stayed on Nimbus. Only background apps (no Dock icon) can float over
 * full screen, and Nimbus is a real app.
 */
function pinCloudToAllDesktops(win: BrowserWindow): void {
  if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true });
}
function cloudJustClicked(): boolean {
  if (!mascotWindow || mascotWindow.isDestroyed() || !mascotWindow.isVisible()) return false;
  if (Date.now() - mascotPressedAt < 1000) return true;
  return cursorOverCloud(mascotWindow.getBounds(), mascotCloudRect, screen.getCursorScreenPoint());
}

// Electron does not wait for an async before-quit, so the saves used to be cut off when the app
// exited. Hold the quit, save everything (each step on its own, at most 8 s in all), then exit.
let shutdown: Promise<void> | null = null;
function saveAndStop(): Promise<void> {
  shutdown ??= (async () => {
    isQuitting = true;
    orchestrator.beginShutdown(); // jobs cut off from here on are picked up when Nimbus opens again
    const { failed } = await runShutdown([
      { name: 'teach', run: () => { teachOverlay?.destroy(); return teachRecorder.cancel(); } },
      { name: 'overlay', run: () => stopDrivingOverlay?.() },
      { name: 'desktop', run: () => desktopContext.stop() },
      { name: 'showMe', run: () => showMe.stop() },
      { name: 'shortcuts', run: () => globalShortcut.unregisterAll() },
      { name: 'routines', run: () => routines.stop() },
      { name: 'initiative', run: () => initiative.stop() },
      { name: 'follow-through', run: () => followThrough.stop() },
      { name: 'PR watches', run: () => orchestrator.prFollowThrough.stop() },
      { name: 'bots', run: () => orchestrator.agBot.stopAll() },
      { name: 'bot state', run: () => orchestrator.agBot.flush() },
      { name: 'chats', run: () => store.saveNow() },
      { name: 'gateway', run: () => gateway.stop() },
      { name: 'phone', run: () => phoneRemote.stop() },
      { name: 'servers', run: () => mcpHub.shutdown() },
      { name: 'lock', run: () => runnerLock?.release() },
    ]);
    if (failed.length) console.warn('[quit] not finished:', failed.join(', '));
  })();
  return shutdown;
}

app.on('will-quit', () => {
  desktopContext.stop();
  showMe.stop();
});

// Quitting while a bot is mid-job pauses the job until Nimbus opens again, so ask first.
// The computer shutting down never asks.
let quitAsking = false;
let systemShuttingDown = false;
app.on('before-quit', (event) => {
  if (shutdown) return; // already saved (or saving): let this quit through
  event.preventDefault();
  const busy = orchestrator.runLedger?.activeCount() ?? 0;
  if (busy > 0 && !systemShuttingDown) {
    if (quitAsking) return;
    quitAsking = true;
    void dialog
      .showMessageBox({
        type: 'question',
        buttons: ['Keep working', 'Quit anyway'],
        defaultId: 0,
        cancelId: 0,
        message: busy === 1 ? 'A bot is still working on a job.' : `Bots are still working on ${busy} jobs.`,
        detail: busy === 1 ? 'If you quit now, it goes on when you open Nimbus again.' : 'If you quit now, they go on when you open Nimbus again.',
      })
      .then(({ response }) => {
        quitAsking = false;
        if (response === 1) void saveAndStop().finally(() => app.quit());
      })
      .catch(() => {
        quitAsking = false;
      });
    return;
  }
  void saveAndStop().finally(() => app.quit());
});

// macOS and Linux: the computer is shutting down or restarting
powerMonitor.on('shutdown', () => {
  systemShuttingDown = true;
  void saveAndStop();
});
