import { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, screen, shell, nativeImage } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NimbusStore } from '../backend/store.mjs';
import { McpHub } from '../backend/mcp-hub.mjs';
import { NimbusOrchestrator, AGENT_ROSTER } from '../backend/orchestrator.mjs';
import { getDynamicModelCatalog } from '../backend/llm-providers.mjs';
import { detectAntigravityProStatus, registerNimbusMcpInAntigravity } from '../backend/antigravity-pro.mjs';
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

const store = new NimbusStore();
const mcpHub = new McpHub(store);
const orchestrator = new NimbusOrchestrator(store, mcpHub);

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
        label: `Quick Command (${process.platform === 'darwin' ? '⌘⇧Space' : 'Ctrl+Shift+Space'})`,
        click: () => summonMascotHud(),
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

function summonMascotHud() {
  if (!mascotWindow || mascotWindow.isDestroyed()) {
    createMascotWindow();
  }
  mascotWindow.show();
  mascotWindow.focus();
  mascotWindow.webContents.send('nimbus:mascot:toggleHud', { open: true });
}

function registerIpc() {
  ipcMain.handle('nimbus:bootstrap', async () => {
    const settings = store.getState().settings;
    const [modelCatalog, antigravity] = await Promise.all([
      getDynamicModelCatalog(settings.ollamaBaseUrl),
      detectAntigravityProStatus(mcpHub.getBuiltinMcpPath(), {
        lsAddress: settings.antigravityLsAddress,
        csrfToken: settings.antigravityCsrfToken,
      }),
    ]);
    return {
      state: store.getState(),
      mcp: mcpHub.getSnapshot(),
      agents: AGENT_ROSTER,
      modelCatalog,
      mascotState: orchestrator.getMascotState(),
      antigravity,
      platform: process.platform,
    };
  });

  ipcMain.handle('nimbus:antigravity:status', () => {
    const settings = store.getState().settings;
    return detectAntigravityProStatus(mcpHub.getBuiltinMcpPath(), {
      lsAddress: settings.antigravityLsAddress,
      csrfToken: settings.antigravityCsrfToken,
    });
  });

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
orchestrator.on('orchestrator:event', (ev) => broadcast('nimbus:orchestrator:event', ev));
orchestrator.on('mascot:state', (ms) => broadcast('nimbus:mascot:state', ms));

app.whenReady().then(async () => {
  await store.load();
  registerIpc();
  createStudioWindow();
  if (store.getState().settings.mascotVisible !== false) {
    createMascotWindow();
  }
  createSystemTray();

  const shortcut = store.getState().settings.globalShortcut || 'CommandOrControl+Shift+Space';
  try {
    globalShortcut.register(shortcut, () => summonMascotHud());
  } catch (err) {
    console.warn('[nimbus] globalShortcut registration failed:', err);
  }

  // Boot built-in cross-platform OS MCP + all enabled external MCP servers
  mcpHub.connectAllEnabled().catch((err) => console.error('[mcpHub] connect error:', err));
});

app.on('activate', () => {
  createStudioWindow();
});

app.on('before-quit', async () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  await store.saveNow().catch(() => {});
  await mcpHub.shutdown().catch(() => {});
});
