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
} from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NimbusStore } from '../backend/store.ts';
import { McpHub } from '../backend/mcp-hub.ts';
import { NimbusOrchestrator, AGENT_ROSTER } from '../backend/orchestrator.ts';
import { getDynamicModelCatalog } from '../backend/llm-providers.ts';
import { detectAntigravityProStatus, discoverAntigravityCustomizations, registerNimbusMcpInAntigravity } from '../backend/antigravity-pro.ts';
import { addBotFromTemplate } from '../backend/bot-library.ts';
import { launchAntigravityApp } from '../backend/antigravity-bot/ls-client.ts';
import { getInstallStatus, installNativeApp } from '../backend/installer.ts';
import { RoutineScheduler, routinePromptForSkill } from '../backend/routines.ts';
import { parseSchedule } from '../shared/schedule.ts';
import { checkForUpdate, downloadInstaller, type UpdateStatus } from '../backend/updates.ts';
import { dictationPlan } from '../shared/dictation.ts';
import { cursorOverCloud, effectiveIgnore } from '../shared/mascot-hit.ts';
import { antigravityAsk } from '../backend/ask.ts';
import { checkWorkspaceLocal, checkWorkspaceThroughAntigravity } from '../backend/workspace-check.ts';
import { defaultMailSource } from '../backend/mail-source.ts';
import { Initiative } from '../backend/initiative.ts';
import { NimbusGatewayServer } from '../backend/gateway-server.ts';
import { takeOverLock } from '../backend/runner-lock.ts';
import { readFile } from 'node:fs/promises';
import { backgroundRunnerStatus, setBackgroundRunner } from '../backend/background-runner.ts';
import { approvalHookStatus, setApprovalHook } from '../backend/antigravity-bot/approval-hook-install.ts';
import type { MemoryTarget } from '../backend/antigravity-bot/bot.ts';
import { getDataDir } from '../backend/store.ts';
import type { SettingsPatch } from '../backend/store.ts';
import { startDrivingOverlay } from './driving-overlay.ts';
import { compiledScript, projectRoot } from '../shared/paths.ts';
import { CATEGORIES, DEFAULT_MODES, loadPolicy, readAudit, savePolicy, sendOptIns } from '../mcp-server/permissions.mjs';

type WindowMode = 'studio' | 'mascot';
type SafetyMode = 'smart' | 'auto' | 'strict';

interface HotkeyBinding {
  accelerator: string;
  registered: boolean;
}

export interface HotkeyStatus {
  globalShortcut: HotkeyBinding;
  studioShortcut: HotkeyBinding;
}

export interface PermissionsStatus {
  platform: NodeJS.Platform;
  accessibility: boolean;
  screenRecording: boolean;
  screenRecordingStatus: string;
}

/** Fired by the orchestrator when background work lands and the user should hear about it. */
interface BotNotifyEvent {
  threadId: string;
  title: string;
  body: string;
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
let tray: Tray | null = null;
let isQuitting = false;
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

/** If Nimbus moved (an update, or the dev bundle renamed to Nimbus.app), point the login agent at where it is now. */
async function repairBackgroundRunner(): Promise<void> {
  const st = await backgroundRunnerStatus();
  if (!st.installed || !st.plist) return;
  const plist = await readFile(st.plist, 'utf8');
  if (plist.includes(process.execPath)) return;
  await setBackgroundRunner(true, backgroundRunnerOptions());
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
    return {
      platform: 'darwin',
      accessibility,
      screenRecording: screenRecording === 'granted',
      screenRecordingStatus: screenRecording,
    };
  }
  return {
    platform: process.platform,
    accessibility: true,
    screenRecording: true,
    screenRecordingStatus: 'granted',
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
    mascotReg = globalShortcut.register(mascotAccel, () => summonNimbusAll());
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

  // Always keep Option+Space / Alt+Space as a zero-conflict backup if primary didn't register
  if (!mascotReg) {
    try {
      mascotReg = globalShortcut.register('Alt+Space', () => summonNimbusAll());
      if (mascotReg) {
        hotkeyStatus = {
          globalShortcut: { accelerator: 'Alt+Space', registered: true },
          studioShortcut: { accelerator: studioAccel, registered: studioReg },
        };
        return hotkeyStatus;
      }
    } catch {
      // ignore
    }
  }

  hotkeyStatus = {
    globalShortcut: { accelerator: mascotAccel, registered: mascotReg },
    studioShortcut: { accelerator: studioAccel, registered: studioReg },
  };
  return hotkeyStatus;
}

function bringAppToFront(): void {
  if (process.platform === 'darwin') {
    app.show();
    app.focus({ steal: true });
  }
}

function summonNimbusAll(): void {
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
  mascotWindow!.setIgnoreMouseEvents(false);
  mascotWindow!.show();
  mascotWindow!.webContents.send('nimbus:mascot:toggleHud', { open: true });
}

function toggleStudioWindow(): void {
  if (studioWindow && !studioWindow.isDestroyed() && studioWindow.isVisible() && studioWindow.isFocused()) {
    studioWindow.hide();
    return;
  }
  bringAppToFront();
  const studio = createStudioWindow();
  if (studio.isMinimized()) studio.restore();
  studio.show();
  studio.focus();
}

const store = new NimbusStore();
const mcpHub = new McpHub(store);
const orchestrator = new NimbusOrchestrator(store, mcpHub);
const ask = antigravityAsk(orchestrator.agBot, () => store.getState().projects);
const routines = new RoutineScheduler(store, orchestrator, {
  mail: defaultMailSource(ask),
  approvalGateOn: async () => (await approvalHookStatus()).installed,
});
const initiative = new Initiative({
  store,
  ask,
  startRun: ({ prompt, projectId, threadId }) => orchestrator.runPrompt({ prompt, projectId, threadId, source: 'studio' }),
});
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
});
const gateway = new NimbusGatewayServer({ store, mcpHub, orchestrator, routines });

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

/** Fixed size of the transparent mascot window when expanded (HUD / hover tag / whisper). Moves use
 *  setBounds with explicit size so Windows DPI scaling never drifts window dimensions. */
const MASCOT_WIN_SIZE = { width: 420, height: 520 } as const;
/** Compact window size while dragging: wraps just the 92x92 cloud + 12px padding so macOS AppKit's
 *  menu-bar top-edge clamp never blocks dragging the mascot into the top half of any display. */
const MASCOT_CLOUD_PAD = 12;
const MASCOT_CLOUD_SIZE = 92;
const MASCOT_COMPACT_SIZE = {
  width: MASCOT_CLOUD_SIZE + MASCOT_CLOUD_PAD * 2,
  height: MASCOT_CLOUD_SIZE + MASCOT_CLOUD_PAD * 2,
} as const;
/** Where the cloud sits inside the transparent window (window coords). The renderer reports it, because the
 *  cloud moves between corners for pop-up edge detection. Default: bottom-right, 92x92, 12px inset. */
let mascotCloudRect = {
  x: MASCOT_WIN_SIZE.width - MASCOT_CLOUD_PAD - MASCOT_CLOUD_SIZE,
  y: MASCOT_WIN_SIZE.height - MASCOT_CLOUD_PAD - MASCOT_CLOUD_SIZE,
  width: MASCOT_CLOUD_SIZE,
  height: MASCOT_CLOUD_SIZE,
};
const MASCOT_EDGE_MARGIN = 8;
const MASCOT_SNAP_THRESHOLD = 24;

function setMascotWinBounds(win: BrowserWindow, bounds: Electron.Rectangle): void {
  try {
    const cur = win.getBounds();
    const resizing = cur.width !== bounds.width || cur.height !== bounds.height;
    if (resizing) win.setResizable(true);
    win.setBounds(bounds);
    if (resizing) win.setResizable(false);
  } catch { /* skip */ }
}

/** Keep the compact 116x116 drag window fully inside the display workArea under the cursor. */
function clampCompactPos(x: number, y: number, cursor?: Electron.Point): { x: number; y: number } {
  const probe = cursor ?? {
    x: Math.round(x + MASCOT_COMPACT_SIZE.width / 2),
    y: Math.round(y + MASCOT_COMPACT_SIZE.height / 2),
  };
  const wa = screen.getDisplayNearestPoint(probe).workArea;
  const minX = wa.x;
  const maxX = Math.max(minX, wa.x + wa.width - MASCOT_COMPACT_SIZE.width);
  const minY = wa.y;
  const maxY = Math.max(minY, wa.y + wa.height - MASCOT_COMPACT_SIZE.height);
  return {
    x: Math.round(Math.min(Math.max(x, minX), maxX)),
    y: Math.round(Math.min(Math.max(y, minY), maxY)),
  };
}

/** Keep the cloud itself (not the whole transparent window) fully inside the work area of the display it is on. */
function clampMascotPos(x: number, y: number): { x: number; y: number } {
  const r = mascotCloudRect;
  const centre = { x: Math.round(x + r.x + r.width / 2), y: Math.round(y + r.y + r.height / 2) };
  const wa = screen.getDisplayNearestPoint(centre).workArea;
  // On macOS, AppKit clamps win.y >= wa.y (menu bar); never ask for y < wa.y.
  const minX = wa.x + MASCOT_EDGE_MARGIN - r.x;
  const maxX = wa.x + wa.width - MASCOT_EDGE_MARGIN - r.x - r.width;
  const rawMinY = wa.y + MASCOT_EDGE_MARGIN - r.y;
  const minY = process.platform === 'darwin' ? Math.max(wa.y, rawMinY) : rawMinY;
  const maxY = wa.y + wa.height - MASCOT_EDGE_MARGIN - r.y - r.height;
  return {
    x: Math.round(Math.min(Math.max(x, minX), Math.max(minX, maxX))),
    y: Math.round(Math.min(Math.max(y, minY), Math.max(minY, maxY))),
  };
}

function placeMascotWindow(win: BrowserWindow, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const p = clampMascotPos(x, y);
  setMascotWinBounds(win, { x: p.x, y: p.y, width: MASCOT_WIN_SIZE.width, height: MASCOT_WIN_SIZE.height });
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
    ...(isMac ? {} : { icon: APP_ICON_PATH }),
    backgroundColor: chrome.bg,
    show: false,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 14, y: 16 } }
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

  studioWindow.on('close', (e) => {
    // Keep Nimbus alive in Tray + Floating Cloud Mascot until explicit Quit
    if (!isQuitting) {
      e.preventDefault();
      studioWindow!.hide();
    }
  });

  return studioWindow;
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

  mascotWindow = new BrowserWindow({
    width: winW,
    height: winH,
    x: x + width - winW - 18,
    y: y + height - winH - 18,
    // Empty title: Windows shows a frameless window's title as a hover tooltip over the mascot.
    title: '',
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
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
    mascotWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    mascotWindow.setAlwaysOnTop(true, 'floating', 1);
  } else {
    mascotWindow.setAlwaysOnTop(true, 'screen-saver');
  }

  // Transparent background clicks pass through to underlying macOS/Windows apps
  mascotWindow.setIgnoreMouseEvents(true, { forward: true });

  // Keep the page's <title> from becoming the window title (and that tooltip).
  mascotWindow.on('page-title-updated', (event) => event.preventDefault());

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
  tray = new Tray(nativeImage.createFromPath(path.join(ASSETS_DIR, file)));
  tray.setToolTip('Nimbus — Floating Cloud Mascot & OS MCP Orchestrator');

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
    broadcast('nimbus:state:updated', store.getState());
    rebuildMenu();
  }

  tray.on('double-click', () => createStudioWindow());
  mcpHub.on('status', rebuildMenu);
  rebuildMenu();
}

function toggleMascotVisibility(explicit?: boolean): boolean {
  if (!mascotWindow || mascotWindow.isDestroyed()) {
    createMascotWindow();
  }
  const target = typeof explicit === 'boolean' ? explicit : !mascotWindow!.isVisible();
  if (target) mascotWindow!.showInactive();
  else mascotWindow!.hide();
  store.updateSettings({ mascotVisible: target });
  broadcast('nimbus:state:updated', store.getState());
  return target;
}

function summonMascotHud(toggle = false): void {
  bringAppToFront();
  if (!mascotWindow || mascotWindow.isDestroyed()) {
    createMascotWindow();
  }
  mascotWindow!.setIgnoreMouseEvents(false);
  mascotWindow!.show();
  mascotWindow!.focus();
  mascotWindow!.webContents.send('nimbus:mascot:toggleHud', toggle ? {} : { open: true });
}

function registerIpc(): void {
  ipcMain.handle('nimbus:bootstrap', async () => {
    const settings = store.getState().settings;
    const [{ catalog: modelCatalog, cliAgents }, antigravity, install] = await Promise.all([
      getDynamicModelCatalog(settings.ollamaBaseUrl),
      detectAntigravityProStatus(mcpHub.getBuiltinMcpPath(), {
        lsAddress: settings.antigravityLsAddress,
        csrfToken: settings.antigravityCsrfToken,
      }),
      getInstallStatus(),
    ]);

    // Keep Antigravity Pro (fast flash_lite) as the primary engine; only auto-switch to `agy` if Antigravity CLI is installed
    const agyInstalled = cliAgents.some((c: { id: string; installed: boolean }) => c.id === 'cli-agy' && c.installed);
    if (agyInstalled && settings.provider === 'antigravity-pro' && !antigravity.conversationServiceReady) {
      store.updateSettings({ provider: 'cli-agy', model: 'default' });
    }
    if (settings.provider === 'cli-grok') {
      store.updateSettings({ provider: 'antigravity-pro', model: 'flash_lite' });
    }

    return {
      state: store.getState(),
      mcp: mcpHub.getSnapshot(),
      agents: AGENT_ROSTER,
      modelCatalog,
      cliAgents,
      mascotState: orchestrator.getMascotState(),
      antigravity,
      install,
      permissions: getPermissionsStatus(),
      hotkeyStatus,
      gateway: gateway.getInfo(),
      platform: process.platform,
    };
  });

  ipcMain.handle('nimbus:routines:create', (_e: IpcMainInvokeEvent, payload: any) => {
    const r = routines.create({ ...payload, schedule: parseSchedule(payload?.schedule ?? { kind: 'manual' }) });
    broadcast('nimbus:state:updated', store.getState());
    return r;
  });

  ipcMain.handle('nimbus:routines:update', (_e: IpcMainInvokeEvent, { id, patch }: { id: string; patch: any }) => {
    const r = routines.update(id, patch?.schedule === undefined ? patch : { ...patch, schedule: parseSchedule(patch.schedule) });
    broadcast('nimbus:state:updated', store.getState());
    return r;
  });

  ipcMain.handle('nimbus:routines:remove', (_e: IpcMainInvokeEvent, id: string) => {
    const ok = routines.remove(id);
    broadcast('nimbus:state:updated', store.getState());
    return ok;
  });

  ipcMain.handle('nimbus:routines:run', async (_e: IpcMainInvokeEvent, id: string) => {
    const res = await routines.runNow(id, 'studio');
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  ipcMain.handle('nimbus:routines:test', async (_e: IpcMainInvokeEvent, id: string) => {
    const res = await routines.runNow(id, 'test');
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  // Skills: workflows the bot learned, stored where Antigravity discovers skills
  // Initiative: the daily "Want me to…?" offers. Nothing runs until the user accepts one.
  ipcMain.handle('nimbus:offers:list', () => initiative.offers('open'));
  ipcMain.handle('nimbus:offers:accept', async (_e: IpcMainInvokeEvent, id: string) => {
    const res = await initiative.accept(String(id));
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });
  ipcMain.handle('nimbus:offers:dismiss', (_e: IpcMainInvokeEvent, id: string) => {
    const offer = initiative.dismiss(String(id));
    broadcast('nimbus:state:updated', store.getState());
    return offer;
  });
  ipcMain.handle('nimbus:initiative:get', () => ({ settings: initiative.settings(), state: store.getState().initiative ?? null }));
  ipcMain.handle('nimbus:initiative:set', (_e: IpcMainInvokeEvent, patch: unknown) => initiative.setSettings(patch));
  ipcMain.handle('nimbus:initiative:scanNow', () => initiative.scan());
  ipcMain.handle('nimbus:initiative:mute', (_e: IpcMainInvokeEvent, { projectId, muted }: { projectId: string; muted: boolean }) => {
    const project = store.updateProject(String(projectId), { initiativeMuted: Boolean(muted) });
    broadcast('nimbus:state:updated', store.getState());
    return project;
  });
  initiative.on('offers', (made: { title: string }[]) => {
    broadcast('nimbus:state:updated', store.getState());
    if (Notification.isSupported()) new Notification({ title: 'Nimbus has an idea', body: made.map((o) => o.title).join(' · ').slice(0, 200), silent: true }).show();
  });

  // Updates from GitHub Releases: a daily check, and a download that is opened only after its checksum matches.
  // Unsigned builds update by opening the verified installer; the OS installer replaces the app.
  let updateStatus: UpdateStatus | null = null;
  const runUpdateCheck = async (notify: boolean) => {
    const before = updateStatus;
    updateStatus = await checkForUpdate(app.getVersion());
    if (notify && updateStatus.state === 'available' && !(before?.state === 'available' && before.latest === updateStatus.latest) && Notification.isSupported()) {
      new Notification({ title: 'Nimbus update available', body: `Version ${updateStatus.latest} is ready to download.`, silent: true }).show();
    }
    return updateStatus;
  };
  ipcMain.handle('nimbus:update:check', () => runUpdateCheck(false));
  ipcMain.handle('nimbus:update:install', async () => {
    const { file, version } = await downloadInstaller(path.join(getDataDir(), 'updates'));
    const err = await shell.openPath(file);
    if (err) throw new Error(`The update ${version} was downloaded and checked, but could not be opened: ${err}`);
    return { version, file };
  });
  setTimeout(() => void runUpdateCheck(true), 30_000).unref();
  setInterval(() => void runUpdateCheck(true), 24 * 60 * 60 * 1000).unref();

  // Dictation: the OS's own (macOS starts it for the focused field; Windows has no such call, so the page shows Win+H)
  ipcMain.handle('nimbus:dictation:start', (e: IpcMainInvokeEvent) => {
    const plan = dictationPlan(process.platform);
    if (plan.kind === 'hint') return { started: false, hint: plan.text };
    BrowserWindow.fromWebContents(e.sender)?.focus();
    Menu.sendActionToFirstResponder('startDictation:');
    return { started: true };
  });

  // Google Workspace coverage: the free local check, or (opt-in, one fast-model turn) through Antigravity
  ipcMain.handle('nimbus:workspace:check', (_e: IpcMainInvokeEvent, opts?: { throughAntigravity?: boolean; projectId?: string }) => {
    if (!opts?.throughAntigravity) return checkWorkspaceLocal();
    const projectId = typeof opts.projectId === 'string' ? opts.projectId : store.getState().projects[0]?.id;
    if (!projectId || !store.getState().projects.some((p) => p.id === projectId)) throw new Error('Pick a bot first.');
    return checkWorkspaceThroughAntigravity(ask, projectId);
  });

  // Hand-offs between bots: the record of each, and the on/off and depth settings
  ipcMain.handle('nimbus:handoffs:list', () => orchestrator.handoffs.list());
  ipcMain.handle('nimbus:handoffs:getSettings', () => orchestrator.handoffs.settings());
  ipcMain.handle('nimbus:handoffs:setSettings', (_e: IpcMainInvokeEvent, patch: unknown) => orchestrator.handoffs.setSettings(patch));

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
  ipcMain.handle('nimbus:skills:save', (_e: IpcMainInvokeEvent, skill: any) => orchestrator.agBot.skills.save(skill));
  ipcMain.handle('nimbus:skills:remove', (_e: IpcMainInvokeEvent, name: string) => orchestrator.agBot.skills.remove(name));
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
  ipcMain.handle('nimbus:skills:promote', (_e: IpcMainInvokeEvent, { name, title, projectId, schedule: raw }: PromoteSkillPayload) => {
    const schedule = parseSchedule(raw);
    const r = routines.create({
      name: title || name.replace(/^nimbus-/, '').replace(/-/g, ' '),
      prompt: routinePromptForSkill(name),
      projectId,
      schedule,
      skill: name,
      enabled: schedule.kind !== 'manual',
    });
    broadcast('nimbus:state:updated', store.getState());
    return r;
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
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  ipcMain.handle('nimbus:install:status', () => getInstallStatus());
  ipcMain.handle('nimbus:install:run', () => installNativeApp());
  ipcMain.handle('nimbus:permissions:status', () => getPermissionsStatus());
  // The local gateway's token, for Studio to show or copy (Shortcuts and curl read the 0600 token file instead)
  ipcMain.handle('nimbus:gateway:token', () => ({ token: gateway.getToken(), tokenFile: gateway.tokenFile }));
  ipcMain.handle('nimbus:permissions:open', (_e: IpcMainInvokeEvent, pane: string) => {
    if (process.platform === 'darwin') {
      const url =
        pane === 'screen'
          ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
          : 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility';
      return shell.openExternal(url);
    }
    return false;
  });

  ipcMain.handle('nimbus:hotkeys:update', (_e: IpcMainInvokeEvent, { globalShortcut: gs, studioShortcut: ss }: { globalShortcut?: string; studioShortcut?: string }) => {
    store.updateSettings({
      ...(gs ? { globalShortcut: gs } : {}),
      ...(ss ? { studioShortcut: ss } : {}),
    });
    const status = registerGlobalShortcuts();
    broadcast('nimbus:state:updated', store.getState());
    return status;
  });

  ipcMain.handle('nimbus:loginItem:set', (_e: IpcMainInvokeEvent, enabled: unknown) => {
    try {
      app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    } catch (err) {
      console.warn('[nimbus] setLoginItemSettings warning:', err);
    }
    store.updateSettings({ launchAtLogin: Boolean(enabled) });
    broadcast('nimbus:state:updated', store.getState());
    return { openAtLogin: Boolean(enabled) };
  });

  ipcMain.handle('nimbus:antigravity:status', () => {
    const settings = store.getState().settings;
    return detectAntigravityProStatus(mcpHub.getBuiltinMcpPath(), {
      lsAddress: settings.antigravityLsAddress,
      csrfToken: settings.antigravityCsrfToken,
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
    const status = await detectAntigravityProStatus(mcpHub.getBuiltinMcpPath());
    return { ...res, status };
  });

  ipcMain.handle('nimbus:antigravity:launch', async () => {
    const launched = await launchAntigravityApp();
    return { ok: launched };
  });

  ipcMain.handle('nimbus:settings:update', (_e: IpcMainInvokeEvent, patch: any) => {
    const next = store.updateSettings(patch);
    broadcast('nimbus:state:updated', store.getState());
    return next;
  });

  ipcMain.handle('nimbus:active:set', (_e: IpcMainInvokeEvent, { projectId, threadId }: { projectId?: string; threadId?: string }) => {
    store.setActive(projectId, threadId);
    broadcast('nimbus:state:updated', store.getState());
    return store.getState();
  });

  ipcMain.handle('nimbus:project:create', (_e: IpcMainInvokeEvent, payload: any) => {
    const res = store.createProject(payload);
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  ipcMain.handle('nimbus:library:add', async (_e: IpcMainInvokeEvent, { templateId }: { templateId: string }) => {
    const integrations = await discoverAntigravityCustomizations().catch(() => []);
    const added = addBotFromTemplate(templateId, { store, routines, integrations });
    broadcast('nimbus:state:updated', store.getState());
    return { project: added.project, thread: added.thread, routines: added.routines, firstRun: added.template.firstRun };
  });

  ipcMain.handle('nimbus:project:update', (_e: IpcMainInvokeEvent, { projectId, patch }: { projectId: string; patch: any }) => {
    const res = store.updateProject(projectId, patch);
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  ipcMain.handle('nimbus:project:delete', (_e: IpcMainInvokeEvent, projectId: string) => {
    const ok = store.deleteProject(projectId);
    broadcast('nimbus:state:updated', store.getState());
    return ok;
  });

  ipcMain.handle('nimbus:thread:create', (_e: IpcMainInvokeEvent, { projectId, title }: { projectId: string; title?: string }) => {
    const res = store.createThread(projectId, title);
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  ipcMain.handle('nimbus:thread:delete', (_e: IpcMainInvokeEvent, threadId: string) => {
    const ok = store.deleteThread(threadId);
    broadcast('nimbus:state:updated', store.getState());
    return ok;
  });

  ipcMain.handle('nimbus:orchestrator:run', async (_e: IpcMainInvokeEvent, payload: any) => {
    const result = await orchestrator.runPrompt(payload);
    broadcast('nimbus:state:updated', store.getState());
    return result;
  });

  ipcMain.handle('nimbus:orchestrator:cancel', () => orchestrator.cancelActiveRun());

  ipcMain.handle('nimbus:mcp:snapshot', () => mcpHub.getSnapshot());

  ipcMain.handle('nimbus:mcp:add', async (_e: IpcMainInvokeEvent, config: any) => {
    const rec = store.upsertMcpServer(config);
    if (rec.enabled) await mcpHub.connectServer(rec);
    broadcast('nimbus:state:updated', store.getState());
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:remove', async (_e: IpcMainInvokeEvent, serverId: string) => {
    await mcpHub.disconnectServer(serverId);
    store.removeMcpServer(serverId);
    broadcast('nimbus:state:updated', store.getState());
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:toggle', async (_e: IpcMainInvokeEvent, { serverId, enabled }: { serverId: string; enabled: boolean }) => {
    const server = store.getState().mcpServers.find((s: { id: string }) => s.id === serverId);
    if (!server) return mcpHub.getSnapshot();
    server.enabled = enabled;
    store.scheduleSave();
    if (enabled) await mcpHub.connectServer(server);
    else await mcpHub.disconnectServer(serverId);
    broadcast('nimbus:state:updated', store.getState());
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:reconnect', async (_e: IpcMainInvokeEvent, serverId: string) => {
    const server = store.getState().mcpServers.find((s: { id: string }) => s.id === serverId);
    if (server && server.enabled) await mcpHub.connectServer(server);
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:callTool', async (_e: IpcMainInvokeEvent, { serverId, toolName, args }: { serverId: string; toolName: string; args?: Record<string, unknown> }) => {
    return mcpHub.callTool(serverId, toolName, args || {}, { agentName: 'Direct Inspector' });
  });

  ipcMain.handle('nimbus:mcp:import', async (_e: IpcMainInvokeEvent, source: any) => {
    const res = await mcpHub.importFromExternalConfig(source);
    broadcast('nimbus:state:updated', store.getState());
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
    applyAppIcons(parseAppIcons(icons));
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
  let mascotPageIgnores = true;
  interface MascotDragState {
    timer: NodeJS.Timeout;
    startCursor: Electron.Point;
    startCloudScreen: { x: number; y: number };
    moved: boolean;
    compact: boolean;
    startedAt: number;
  }
  type MascotDragEndResult = { moved: boolean; anchor?: { h: 'left' | 'right'; v: 'top' | 'bottom' } };
  let mascotDrag: MascotDragState | null = null;

  const applyMascotIgnore = () => {
    if (!mascotWindow || mascotWindow.isDestroyed()) return;
    if (mascotDrag) {
      mascotWindow.setIgnoreMouseEvents(false);
      return;
    }
    const over = cursorOverCloud(mascotWindow.getBounds(), mascotCloudRect, screen.getCursorScreenPoint());
    mascotWindow.setIgnoreMouseEvents(effectiveIgnore(mascotPageIgnores, over), { forward: true });
  };
  setInterval(() => {
    if (mascotPageIgnores && !mascotDrag) applyMascotIgnore();
  }, 120).unref();
  ipcMain.on('nimbus:mascot:ignoreMouse', (_e: IpcMainEvent, ignore: unknown) => {
    mascotPageIgnores = Boolean(ignore);
    applyMascotIgnore();
  });

  // Main-process drag for the floating cloud: once the pointer moves past 3px, temporarily shrinks to a
  // compact 116x116 window around the cloud so it can glide smoothly to every pixel of every display
  // (including the top half of macOS screens where AppKit blocks y < menuBarHeight), then waits for
  // the renderer to commit the new corner anchor before expanding back to 420x520 (zero drop flash).
  let pendingMascotExpand: {
    x: number;
    y: number;
    timer: NodeJS.Timeout;
  } | null = null;

  const commitMascotExpand = (): boolean => {
    if (!pendingMascotExpand) return false;
    const { x, y, timer } = pendingMascotExpand;
    clearTimeout(timer);
    pendingMascotExpand = null;
    if (!mascotWindow || mascotWindow.isDestroyed() || mascotDrag) return false;
    placeMascotWindow(mascotWindow, x, y);
    return true;
  };

  const cancelPendingMascotExpand = () => {
    if (!pendingMascotExpand) return;
    clearTimeout(pendingMascotExpand.timer);
    pendingMascotExpand = null;
  };

  const stopMascotDrag = (): MascotDragEndResult => {
    if (!mascotDrag) return { moved: false };
    clearInterval(mascotDrag.timer);
    const { moved, compact } = mascotDrag;
    mascotDrag = null;
    if (!compact || !mascotWindow || mascotWindow.isDestroyed()) return { moved };

    const [endX, endY] = mascotWindow.getPosition() as [number, number];
    let cloudX = endX + MASCOT_CLOUD_PAD;
    let cloudY = endY + MASCOT_CLOUD_PAD;

    const wa = screen.getDisplayNearestPoint({
      x: Math.round(cloudX + MASCOT_CLOUD_SIZE / 2),
      y: Math.round(cloudY + MASCOT_CLOUD_SIZE / 2),
    }).workArea;

    // Gentle edge-snap if dropped within 24px of any workArea edge
    const distLeft = cloudX - wa.x;
    const distRight = wa.x + wa.width - (cloudX + MASCOT_CLOUD_SIZE);
    const distTop = cloudY - wa.y;
    const distBottom = wa.y + wa.height - (cloudY + MASCOT_CLOUD_SIZE);
    if (distLeft <= MASCOT_SNAP_THRESHOLD && distLeft <= distRight) {
      cloudX = wa.x + MASCOT_CLOUD_PAD;
    } else if (distRight <= MASCOT_SNAP_THRESHOLD) {
      cloudX = wa.x + wa.width - MASCOT_CLOUD_PAD - MASCOT_CLOUD_SIZE;
    }
    if (distTop <= MASCOT_SNAP_THRESHOLD && distTop <= distBottom) {
      cloudY = wa.y + MASCOT_CLOUD_PAD;
    } else if (distBottom <= MASCOT_SNAP_THRESHOLD) {
      cloudY = wa.y + wa.height - MASCOT_CLOUD_PAD - MASCOT_CLOUD_SIZE;
    }

    // Move compact window to the snapped cloud position immediately (zero resize)
    const snappedCompact = clampCompactPos(cloudX - MASCOT_CLOUD_PAD, cloudY - MASCOT_CLOUD_PAD);
    cloudX = snappedCompact.x + MASCOT_CLOUD_PAD;
    cloudY = snappedCompact.y + MASCOT_CLOUD_PAD;
    if (process.platform === 'darwin') {
      mascotWindow.setPosition(snappedCompact.x, snappedCompact.y);
    } else {
      setMascotWinBounds(mascotWindow, {
        x: snappedCompact.x,
        y: snappedCompact.y,
        width: MASCOT_COMPACT_SIZE.width,
        height: MASCOT_COMPACT_SIZE.height,
      });
    }

    const rightOffsetX = MASCOT_WIN_SIZE.width - MASCOT_CLOUD_PAD - MASCOT_CLOUD_SIZE;
    const bottomOffsetY = MASCOT_WIN_SIZE.height - MASCOT_CLOUD_PAD - MASCOT_CLOUD_SIZE;
    const h: 'left' | 'right' = cloudX - wa.x < rightOffsetX ? 'left' : 'right';
    const v: 'top' | 'bottom' = cloudY - wa.y < bottomOffsetY ? 'top' : 'bottom';
    const newCloudX = h === 'left' ? MASCOT_CLOUD_PAD : rightOffsetX;
    const newCloudY = v === 'top' ? MASCOT_CLOUD_PAD : bottomOffsetY;

    mascotCloudRect = { x: newCloudX, y: newCloudY, width: MASCOT_CLOUD_SIZE, height: MASCOT_CLOUD_SIZE };
    const nextWinX = Math.round(cloudX - newCloudX);
    const nextWinY = Math.round(cloudY - newCloudY);
    mascotWindow.webContents.send('nimbus:mascot:anchor', { h, v });

    // Defer expanding back to 420x520 until renderer commits the new anchor (with a 120ms safety fallback)
    cancelPendingMascotExpand();
    pendingMascotExpand = {
      x: nextWinX,
      y: nextWinY,
      timer: setTimeout(() => { commitMascotExpand(); }, 120),
    };
    return { moved, anchor: { h, v } };
  };

  ipcMain.on('nimbus:mascot:dragStart', (e: IpcMainEvent) => {
    stopMascotDrag();
    cancelPendingMascotExpand();
    if (!mascotWindow || mascotWindow.isDestroyed() || e.sender !== mascotWindow.webContents) return;
    mascotWindow.setIgnoreMouseEvents(false);
    const startCursor = screen.getCursorScreenPoint();
    const startWin = mascotWindow.getPosition() as [number, number];
    const startBounds = mascotWindow.getBounds();
    const alreadyCompact =
      startBounds.width === MASCOT_COMPACT_SIZE.width && startBounds.height === MASCOT_COMPACT_SIZE.height;
    const startCloudScreen = {
      x: startWin[0] + (alreadyCompact ? MASCOT_CLOUD_PAD : mascotCloudRect.x),
      y: startWin[1] + (alreadyCompact ? MASCOT_CLOUD_PAD : mascotCloudRect.y),
    };
    const drag: MascotDragState = {
      startCursor,
      startCloudScreen,
      moved: false,
      compact: alreadyCompact,
      startedAt: Date.now(),
      timer: setInterval(() => {
        if (!mascotWindow || mascotWindow.isDestroyed() || Date.now() - drag.startedAt > 30_000) {
          stopMascotDrag();
          return;
        }
        const p = screen.getCursorScreenPoint();
        const dx = p.x - startCursor.x;
        const dy = p.y - startCursor.y;
        if (!drag.moved && Math.hypot(dx, dy) <= 3) return; // a click, not a drag (yet)
        drag.moved = true;
        const rawX = Math.round(startCloudScreen.x - MASCOT_CLOUD_PAD + dx);
        const rawY = Math.round(startCloudScreen.y - MASCOT_CLOUD_PAD + dy);
        if (!Number.isSafeInteger(rawX) || !Number.isSafeInteger(rawY)) return;
        const target = clampCompactPos(rawX, rawY, p);
        if (!drag.compact) {
          drag.compact = true;
          mascotCloudRect = { x: MASCOT_CLOUD_PAD, y: MASCOT_CLOUD_PAD, width: MASCOT_CLOUD_SIZE, height: MASCOT_CLOUD_SIZE };
          setMascotWinBounds(mascotWindow, {
            x: target.x,
            y: target.y,
            width: MASCOT_COMPACT_SIZE.width,
            height: MASCOT_COMPACT_SIZE.height,
          });
          return;
        }
        const [cx, cy] = mascotWindow.getPosition();
        if (cx === target.x && cy === target.y) return;
        if (process.platform === 'darwin') {
          mascotWindow.setPosition(target.x, target.y);
        } else {
          setMascotWinBounds(mascotWindow, {
            x: target.x,
            y: target.y,
            width: MASCOT_COMPACT_SIZE.width,
            height: MASCOT_COMPACT_SIZE.height,
          });
        }
      }, 8),
    };
    mascotDrag = drag;
  });
  ipcMain.handle('nimbus:mascot:dragEnd', () => stopMascotDrag());
  ipcMain.handle('nimbus:mascot:commitExpand', () => commitMascotExpand());

  // The renderer reports where the cloud sits inside its window, so the on-screen clamp protects the cloud itself.
  ipcMain.on('nimbus:mascot:cloudRect', (e: IpcMainEvent, rect: { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | undefined) => {
    if (!mascotWindow || mascotWindow.isDestroyed() || e.sender !== mascotWindow.webContents || mascotDrag || pendingMascotExpand) return;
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
      if (!mascotDrag && !pendingMascotExpand) reclampMascotWindow();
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

  ipcMain.handle('nimbus:openExternal', (_e: IpcMainInvokeEvent, url: string) => shell.openExternal(url));
}

mcpHub.on('status', (snap: unknown) => broadcast('nimbus:mcp:status', snap));
mcpHub.on('approval:request', (req: unknown) => {
  broadcast('nimbus:approval:request', req);
  if (mascotWindow && !mascotWindow.isDestroyed() && mascotWindow.isVisible()) {
    mascotWindow.webContents.send('nimbus:mascot:toggleHud', { open: true });
  }
});
orchestrator.on('orchestrator:event', (ev: OrchestratorEvent) => {
  broadcast('nimbus:orchestrator:event', ev);
  // Routine / gateway runs and proactive "work landed" messages must show up live too
  if (ev.type === 'proactive_message' || ev.type === 'run_complete' || ev.type === 'run_error') {
    broadcast('nimbus:state:updated', store.getState());
  }
});
orchestrator.on('mascot:state', (ms: unknown) => broadcast('nimbus:mascot:state', ms));
orchestrator.on('antigravity:usage', (u: unknown) => broadcast('nimbus:antigravity:usage', u));

// Proactive follow-up: when background work lands, ping the user like a colleague would.
// Presence-aware: skip the OS notification if the user is already looking at that thread in Studio.
orchestrator.on('bot:notify', ({ threadId, title, body }: BotNotifyEvent) => {
  const state = store.getState();
  const studioFocused = Boolean(studioWindow && !studioWindow.isDestroyed() && studioWindow.isFocused());
  const idleSeconds = powerMonitor.getSystemIdleTime();
  if (studioFocused && state.activeThreadId === threadId && idleSeconds < 60) return;
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: true });
  n.on('click', () => {
    store.setActive(undefined, threadId);
    broadcast('nimbus:state:updated', store.getState());
    bringAppToFront();
  });
  n.show();
});

let stopDrivingOverlay: (() => void) | null = null;

// Windows groups the taskbar button, pins and notifications under this id (the installer's appId).
if (process.platform === 'win32') app.setAppUserModelId('io.github.smtthese.nimbus');

app.whenReady().then(async () => {
  // A real app in the Dock. The packaged app uses its bundle icon; run from source, use the mascot too.
  if (process.platform === 'darwin' && app.dock) {
    void app.dock.show();
    const dockIcon = nativeImage.createFromPath(APP_ICON_PATH);
    if (!app.isPackaged && !dockIcon.isEmpty()) app.dock.setIcon(dockIcon);
  }
  await store.load();
  registerIpc();
  createStudioWindow();
  if (store.getState().settings.mascotVisible !== false) {
    createMascotWindow();
  }
  createSystemTray();

  registerGlobalShortcuts();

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

  // One host runs routines and the bot inbox: take over from the background runner if it is active
  runnerLock = await takeOverLock(getDataDir(), 'app');
  if (!runnerLock.ok) console.warn('[nimbus] could not take the runner lock; holder:', runnerLock.holder);

  // Boot local HTTP+SSE Gateway & 24/7 Routine Scheduler
  gateway.start().catch((err) => console.warn('[gateway] start warning:', err));
  orchestrator.handoffs.reconcile(); // hand-offs cut off when the last host stopped
  routines.start();
  initiative.start();

  // After sleep: catch up on due routines, the daily scan and results that landed meanwhile
  powerMonitor.on('resume', () => {
    setTimeout(() => {
      routines._tick();
      initiative.tick().catch(() => {});
      orchestrator.agBot.checkInbox().catch(() => {});
    }, 5000);
  });

  // Boot built-in cross-platform OS MCP + all enabled external MCP servers
  mcpHub.connectAllEnabled().catch((err) => console.error('[mcpHub] connect error:', err));

  // Always-on inbox: deliver Antigravity Bot results that land after a turn (subagents, schedules, slow jobs)
  orchestrator.agBot.startInbox();

  // "Nimbus is driving" frame and the take-over key while the bot clicks or types
  stopDrivingOverlay = startDrivingOverlay({
    dataDir: getDataDir(),
    cancelRun: () => orchestrator.cancelActiveRun(),
    notify: (title, body) => {
      if (Notification.isSupported()) new Notification({ title, body, silent: true }).show();
    },
    formatAccel: formatAccelLabel,
  });
});

app.on('activate', () => {
  createStudioWindow();
});

app.on('before-quit', async () => {
  isQuitting = true;
  stopDrivingOverlay?.();
  globalShortcut.unregisterAll();
  routines.stop();
  initiative.stop();
  orchestrator.agBot.stopAll();
  await orchestrator.agBot.flush().catch(() => {});
  await gateway.stop().catch(() => {});
  await store.saveNow().catch(() => {});
  await mcpHub.shutdown().catch(() => {});
  runnerLock?.release();
});
