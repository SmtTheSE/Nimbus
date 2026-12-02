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
} from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NimbusStore } from '../backend/store.mjs';
import { McpHub } from '../backend/mcp-hub.mjs';
import { NimbusOrchestrator, AGENT_ROSTER } from '../backend/orchestrator.mjs';
import { getDynamicModelCatalog } from '../backend/llm-providers.mjs';
import { detectAntigravityProStatus, registerNimbusMcpInAntigravity } from '../backend/antigravity-pro.mjs';
import { getInstallStatus, installNativeApp } from '../backend/installer.mjs';
import { RoutineScheduler, routinePromptForSkill } from '../backend/routines.mjs';
import { NimbusGatewayServer } from '../backend/gateway-server.mjs';
import { takeOverLock } from '../backend/runner-lock.mjs';
import { backgroundRunnerStatus, setBackgroundRunner } from '../backend/background-runner.mjs';
import { approvalHookStatus, setApprovalHook } from '../backend/antigravity-bot/approval-hook-install.mjs';
import { getDataDir } from '../backend/store.mjs';
import { createCloudTrayPngBuffer } from './tray-icon.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IS_DEV = process.env.ELECTRON_DEV === '1';
const DEV_URL = 'http://localhost:5177';
const DIST_INDEX = path.resolve(__dirname, '..', 'dist', 'index.html');
const PRELOAD_PATH = path.resolve(__dirname, 'preload.mjs');

let studioWindow = null;
let mascotWindow = null;
let tray = null;
let isQuitting = false;
let hotkeyStatus = {
  globalShortcut: { accelerator: 'CommandOrControl+I', registered: false },
  studioShortcut: { accelerator: 'CommandOrControl+Shift+I', registered: false },
};

function formatAccelLabel(accel) {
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

function getPermissionsStatus() {
  if (process.platform === 'darwin') {
    let accessibility = false;
    let screenRecording = 'unknown';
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

function registerGlobalShortcuts() {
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

function bringAppToFront() {
  if (process.platform === 'darwin') {
    app.show();
    app.focus({ steal: true });
  }
}

function summonNimbusAll() {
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
  mascotWindow.setIgnoreMouseEvents(false);
  mascotWindow.show();
  mascotWindow.webContents.send('nimbus:mascot:toggleHud', { open: true });
}

function toggleStudioWindow() {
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
const routines = new RoutineScheduler(store, orchestrator);
let runnerLock = null;
// Keep the Mac awake while a routine runs, so a scheduled job is not cut off halfway
let routineBlocker = null;
routines.on('updated', (list) => {
  const running = list.some((r) => r.history?.[0]?.status === 'running');
  if (running && routineBlocker === null) routineBlocker = powerSaveBlocker.start('prevent-app-suspension');
  if (!running && routineBlocker !== null) {
    powerSaveBlocker.stop(routineBlocker);
    routineBlocker = null;
  }
});
const gateway = new NimbusGatewayServer({ store, mcpHub, orchestrator, routines });

function broadcast(channel, payload) {
  for (const win of [studioWindow, mascotWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

function loadAppUrl(win, mode) {
  if (IS_DEV) {
    win.loadURL(`${DEV_URL}/?mode=${mode}`);
  } else {
    win.loadFile(DIST_INDEX, { query: { mode } });
  }
}

function createStudioWindow() {
  if (studioWindow && !studioWindow.isDestroyed()) {
    studioWindow.show();
    studioWindow.focus();
    return studioWindow;
  }

  const isMac = process.platform === 'darwin';
  studioWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1020,
    minHeight: 660,
    title: 'Nimbus',
    backgroundColor: '#ffffff',
    show: false,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 14, y: 16 } }
      : {
          titleBarOverlay: {
            color: '#ffffff',
            symbolColor: '#18181b',
            height: 44,
          },
        }),
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  loadAppUrl(studioWindow, 'studio');
  studioWindow.once('ready-to-show', () => studioWindow.show());

  studioWindow.on('close', (e) => {
    // Keep Nimbus alive in Tray + Floating Cloud Mascot until explicit Quit
    if (!isQuitting) {
      e.preventDefault();
      studioWindow.hide();
    }
  });

  return studioWindow;
}

function createMascotWindow() {
  if (mascotWindow && !mascotWindow.isDestroyed()) {
    mascotWindow.show();
    return mascotWindow;
  }

  const display = screen.getPrimaryDisplay();
  const { x, y, width, height } = display.workArea;
  const winW = 420;
  const winH = 520;

  mascotWindow = new BrowserWindow({
    width: winW,
    height: winH,
    x: x + width - winW - 18,
    y: y + height - winH - 18,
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

  loadAppUrl(mascotWindow, 'mascot');
  return mascotWindow;
}

function createSystemTray() {
  const pngBuf = createCloudTrayPngBuffer();
  let icon = nativeImage.createFromBuffer(pngBuf).resize({ width: 18, height: 18 });
  if (process.platform === 'darwin') {
    icon.setTemplateImage(true);
  }
  tray = new Tray(icon);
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
    tray.setContextMenu(menu);
  };

  function updateSafety(mode) {
    store.updateSettings({ safetyMode: mode });
    broadcast('nimbus:state:updated', store.getState());
    rebuildMenu();
  }

  tray.on('double-click', () => createStudioWindow());
  mcpHub.on('status', rebuildMenu);
  rebuildMenu();
}

function toggleMascotVisibility(explicit) {
  if (!mascotWindow || mascotWindow.isDestroyed()) {
    createMascotWindow();
  }
  const target = typeof explicit === 'boolean' ? explicit : !mascotWindow.isVisible();
  if (target) mascotWindow.showInactive();
  else mascotWindow.hide();
  store.updateSettings({ mascotVisible: target });
  broadcast('nimbus:state:updated', store.getState());
  return target;
}

function summonMascotHud(toggle = false) {
  bringAppToFront();
  if (!mascotWindow || mascotWindow.isDestroyed()) {
    createMascotWindow();
  }
  mascotWindow.setIgnoreMouseEvents(false);
  mascotWindow.show();
  mascotWindow.focus();
  mascotWindow.webContents.send('nimbus:mascot:toggleHud', toggle ? {} : { open: true });
}

function registerIpc() {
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
    const agyInstalled = cliAgents.some((c) => c.id === 'cli-agy' && c.installed);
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

  ipcMain.handle('nimbus:routines:create', (_e, payload) => {
    const r = routines.create(payload);
    broadcast('nimbus:state:updated', store.getState());
    return r;
  });

  ipcMain.handle('nimbus:routines:update', (_e, { id, patch }) => {
    const r = routines.update(id, patch);
    broadcast('nimbus:state:updated', store.getState());
    return r;
  });

  ipcMain.handle('nimbus:routines:remove', (_e, id) => {
    const ok = routines.remove(id);
    broadcast('nimbus:state:updated', store.getState());
    return ok;
  });

  ipcMain.handle('nimbus:routines:run', async (_e, id) => {
    const res = await routines.runNow(id, 'studio');
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  ipcMain.handle('nimbus:routines:test', async (_e, id) => {
    const res = await routines.runNow(id, 'test');
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  // Skills: workflows the bot learned, stored where Antigravity discovers skills
  ipcMain.handle('nimbus:skills:list', () => orchestrator.agBot.skills.list());
  ipcMain.handle('nimbus:skills:save', (_e, skill) => orchestrator.agBot.skills.save(skill));
  ipcMain.handle('nimbus:skills:remove', (_e, name) => orchestrator.agBot.skills.remove(name));
  ipcMain.handle('nimbus:skills:capture', async (_e, { threadId, hint }) => {
    try {
      const thread = store.getState().threads.find((t) => t.id === threadId);
      const project = store.getState().projects.find((p) => p.id === thread?.projectId);
      const { skill } = await orchestrator.agBot.captureSkill(threadId, { hint, botName: project?.name || 'Nimbus' });
      return { ok: true, skill };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('nimbus:skills:promote', (_e, { name, title, projectId, intervalMinutes = 0, dailyAt = '' }) => {
    const r = routines.create({
      name: title || name.replace(/^nimbus-/, '').replace(/-/g, ' '),
      prompt: routinePromptForSkill(name),
      projectId,
      intervalMinutes,
      dailyAt,
      skill: name,
      enabled: Boolean(intervalMinutes || dailyAt),
    });
    broadcast('nimbus:state:updated', store.getState());
    return r;
  });

  // Approval gate: installs Nimbus's PreToolUse hook into Antigravity's hooks.json (only on the user's toggle)
  ipcMain.handle('nimbus:approvalGate:status', async () => ({ ...(await approvalHookStatus()), rules: await orchestrator.getAntigravityApprovalRules() }));
  ipcMain.handle('nimbus:approvalGate:set', async (_e, enabled) => {
    try {
      const res = await setApprovalHook(Boolean(enabled), {
        nodePath: process.execPath,
        env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {},
        script: path.join(__dirname, '..', 'scripts', 'approval-hook.mjs'),
        dataDir: getDataDir(),
      });
      store.updateSettings({ approvalGate: res.installed });
      return { ...res, rules: await orchestrator.getAntigravityApprovalRules() };
    } catch (err) {
      return { installed: false, error: err.message };
    }
  });

  // "Keep working when Nimbus is closed": opt-in macOS login agent running scripts/nimbus-runner.mjs
  ipcMain.handle('nimbus:runner:status', () => backgroundRunnerStatus());
  ipcMain.handle('nimbus:runner:set', async (_e, enabled) => {
    const res = await setBackgroundRunner(Boolean(enabled), {
      nodePath: process.execPath,
      env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {},
      runnerScript: path.join(__dirname, '..', 'scripts', 'nimbus-runner.mjs'),
      dataDir: getDataDir(),
      logDir: path.join(getDataDir(), 'logs'),
    });
    store.updateSettings({ backgroundRunner: Boolean(res.installed) });
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  ipcMain.handle('nimbus:install:status', () => getInstallStatus());
  ipcMain.handle('nimbus:install:run', () => installNativeApp());
  ipcMain.handle('nimbus:permissions:status', () => getPermissionsStatus());
  ipcMain.handle('nimbus:permissions:open', (_e, pane) => {
    if (process.platform === 'darwin') {
      const url =
        pane === 'screen'
          ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
          : 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility';
      return shell.openExternal(url);
    }
    return false;
  });

  ipcMain.handle('nimbus:hotkeys:update', (_e, { globalShortcut: gs, studioShortcut: ss }) => {
    store.updateSettings({
      ...(gs ? { globalShortcut: gs } : {}),
      ...(ss ? { studioShortcut: ss } : {}),
    });
    const status = registerGlobalShortcuts();
    broadcast('nimbus:state:updated', store.getState());
    return status;
  });

  ipcMain.handle('nimbus:loginItem:set', (_e, enabled) => {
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
  ipcMain.handle('nimbus:antigravity:bot:resetThread', async (_e, threadId) => {
    await orchestrator.resetAntigravityThread(threadId);
    return { ok: true };
  });
  ipcMain.handle('nimbus:antigravity:approvalRules:get', () => orchestrator.getAntigravityApprovalRules());
  ipcMain.handle('nimbus:antigravity:approvalRules:set', (_e, rules) => orchestrator.setAntigravityApprovalRules(rules));

  ipcMain.handle('nimbus:antigravity:registerMcp', async () => {
    const res = await registerNimbusMcpInAntigravity(mcpHub.getBuiltinMcpPath());
    const status = await detectAntigravityProStatus(mcpHub.getBuiltinMcpPath());
    return { ...res, status };
  });

  ipcMain.handle('nimbus:settings:update', (_e, patch) => {
    const next = store.updateSettings(patch);
    broadcast('nimbus:state:updated', store.getState());
    return next;
  });

  ipcMain.handle('nimbus:active:set', (_e, { projectId, threadId }) => {
    store.setActive(projectId, threadId);
    broadcast('nimbus:state:updated', store.getState());
    return store.getState();
  });

  ipcMain.handle('nimbus:project:create', (_e, payload) => {
    const res = store.createProject(payload);
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  ipcMain.handle('nimbus:project:update', (_e, { projectId, patch }) => {
    const res = store.updateProject(projectId, patch);
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  ipcMain.handle('nimbus:project:delete', (_e, projectId) => {
    const ok = store.deleteProject(projectId);
    broadcast('nimbus:state:updated', store.getState());
    return ok;
  });

  ipcMain.handle('nimbus:thread:create', (_e, { projectId, title }) => {
    const res = store.createThread(projectId, title);
    broadcast('nimbus:state:updated', store.getState());
    return res;
  });

  ipcMain.handle('nimbus:thread:delete', (_e, threadId) => {
    const ok = store.deleteThread(threadId);
    broadcast('nimbus:state:updated', store.getState());
    return ok;
  });

  ipcMain.handle('nimbus:orchestrator:run', async (_e, payload) => {
    const result = await orchestrator.runPrompt(payload);
    broadcast('nimbus:state:updated', store.getState());
    return result;
  });

  ipcMain.handle('nimbus:orchestrator:cancel', () => orchestrator.cancelActiveRun());

  ipcMain.handle('nimbus:mcp:snapshot', () => mcpHub.getSnapshot());

  ipcMain.handle('nimbus:mcp:add', async (_e, config) => {
    const rec = store.upsertMcpServer(config);
    if (rec.enabled) await mcpHub.connectServer(rec);
    broadcast('nimbus:state:updated', store.getState());
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:remove', async (_e, serverId) => {
    await mcpHub.disconnectServer(serverId);
    store.removeMcpServer(serverId);
    broadcast('nimbus:state:updated', store.getState());
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:toggle', async (_e, { serverId, enabled }) => {
    const server = store.getState().mcpServers.find((s) => s.id === serverId);
    if (!server) return mcpHub.getSnapshot();
    server.enabled = enabled;
    store.scheduleSave();
    if (enabled) await mcpHub.connectServer(server);
    else await mcpHub.disconnectServer(serverId);
    broadcast('nimbus:state:updated', store.getState());
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:reconnect', async (_e, serverId) => {
    const server = store.getState().mcpServers.find((s) => s.id === serverId);
    if (server && server.enabled) await mcpHub.connectServer(server);
    return mcpHub.getSnapshot();
  });

  ipcMain.handle('nimbus:mcp:callTool', async (_e, { serverId, toolName, args }) => {
    return mcpHub.callTool(serverId, toolName, args || {}, { agentName: 'Direct Inspector' });
  });

  ipcMain.handle('nimbus:mcp:import', async (_e, source) => {
    const res = await mcpHub.importFromExternalConfig(source);
    broadcast('nimbus:state:updated', store.getState());
    return { ...res, snapshot: mcpHub.getSnapshot() };
  });

  ipcMain.handle('nimbus:mcp:approve', (_e, { approvalId, decision }) => {
    return mcpHub.resolveApproval(approvalId, decision);
  });

  ipcMain.handle('nimbus:window:toggleMascot', (_e, visible) => toggleMascotVisibility(visible));

  ipcMain.handle('nimbus:window:openStudio', () => {
    createStudioWindow();
    return true;
  });

  ipcMain.on('nimbus:mascot:ignoreMouse', (_e, ignore) => {
    if (mascotWindow && !mascotWindow.isDestroyed()) {
      mascotWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
    }
  });

  ipcMain.on('nimbus:mascot:moveBy', (_e, { dx, dy }) => {
    if (mascotWindow && !mascotWindow.isDestroyed()) {
      const [cx, cy] = mascotWindow.getPosition();
      mascotWindow.setPosition(Math.round(cx + dx), Math.round(cy + dy));
    }
  });

  ipcMain.handle('nimbus:openExternal', (_e, url) => shell.openExternal(url));
}

mcpHub.on('status', (snap) => broadcast('nimbus:mcp:status', snap));
mcpHub.on('approval:request', (req) => {
  broadcast('nimbus:approval:request', req);
  if (mascotWindow && !mascotWindow.isDestroyed() && mascotWindow.isVisible()) {
    mascotWindow.webContents.send('nimbus:mascot:toggleHud', { open: true });
  }
});
orchestrator.on('orchestrator:event', (ev) => {
  broadcast('nimbus:orchestrator:event', ev);
  // Routine / gateway runs and proactive "work landed" messages must show up live too
  if (ev.type === 'proactive_message' || ev.type === 'run_complete' || ev.type === 'run_error') {
    broadcast('nimbus:state:updated', store.getState());
  }
});
orchestrator.on('mascot:state', (ms) => broadcast('nimbus:mascot:state', ms));
orchestrator.on('antigravity:usage', (u) => broadcast('nimbus:antigravity:usage', u));

// Proactive follow-up: when background work lands, ping the user like a colleague would.
// Presence-aware: skip the OS notification if the user is already looking at that thread in Studio.
orchestrator.on('bot:notify', ({ threadId, title, body }) => {
  const state = store.getState();
  const studioFocused = Boolean(studioWindow && !studioWindow.isDestroyed() && studioWindow.isFocused());
  const idleSeconds = powerMonitor.getSystemIdleTime();
  if (studioFocused && state.activeThreadId === threadId && idleSeconds < 60) return;
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: false });
  n.on('click', () => {
    store.setActive(undefined, threadId);
    broadcast('nimbus:state:updated', store.getState());
    bringAppToFront();
  });
  n.show();
});

app.whenReady().then(async () => {
  await store.load();
  registerIpc();
  createStudioWindow();
  if (store.getState().settings.mascotVisible !== false) {
    createMascotWindow();
  }
  createSystemTray();

  registerGlobalShortcuts();

  // One host runs routines and the bot inbox: take over from the background runner if it is active
  runnerLock = await takeOverLock(getDataDir(), 'app');
  if (!runnerLock.ok) console.warn('[nimbus] could not take the runner lock; holder:', runnerLock.holder);

  // Boot local HTTP+SSE Gateway & 24/7 Routine Scheduler
  gateway.start().catch((err) => console.warn('[gateway] start warning:', err));
  routines.start();

  // After sleep: catch up on due routines and results that landed meanwhile
  powerMonitor.on('resume', () => {
    setTimeout(() => {
      routines._tick();
      orchestrator.agBot.checkInbox().catch(() => {});
    }, 5000);
  });

  // Boot built-in cross-platform OS MCP + all enabled external MCP servers
  mcpHub.connectAllEnabled().catch((err) => console.error('[mcpHub] connect error:', err));

  // Always-on inbox: deliver Antigravity Bot results that land after a turn (subagents, schedules, slow jobs)
  orchestrator.agBot.startInbox();
});

app.on('activate', () => {
  createStudioWindow();
});

app.on('before-quit', async () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  routines.stop();
  orchestrator.agBot.stopAll();
  await orchestrator.agBot.flush().catch(() => {});
  await gateway.stop().catch(() => {});
  await store.saveNow().catch(() => {});
  await mcpHub.shutdown().catch(() => {});
  runnerLock?.release();
});
