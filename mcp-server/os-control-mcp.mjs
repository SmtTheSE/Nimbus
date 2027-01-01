#!/usr/bin/env node
/**
 * Nimbus Cross-Platform Whole-OS Control MCP Server (macOS + Windows)
 * MIT License — works standalone with Antigravity IDE/CLI, Claude Desktop, Cursor, or Nimbus Studio.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { classifyMcpCall, decide, loadPolicy, audit, defaultDataDir } from './permissions.mjs';
import { readGateway } from './nimbus-hub-mcp.mjs';
import { isAutonomous } from './autonomous.mjs';
import { readSignInPause } from './sign-in-pause.mjs';
import { emailOf, holdSend, noteSent } from './send-check.mjs';
import { planShellDelete, runTrashPlan } from './safe-delete.mjs';
import { describeToolError } from './tool-errors.mjs';
import { verifyFileContent, verifyClipboard } from './write-verify.mjs';
import { readPdfText, PDF_MAX_PAGES_PER_READ } from './pdf-text.mjs';
import { makeReviewCsv } from './csv-file.mjs';
import { MEMORY_LIMITS, memoryKind, readMemoryFile, writeMemoryFile } from './memory-file.mjs';
import { ROADMAP_LIMIT, readRoadmapFile, writeRoadmapFile, stringifyRoadmap } from './roadmap-file.mjs';
import { controlRefusal, markDriving, setTakeover, macPointerScript, winPointerScript, SENSITIVE_WINDOW, USER_MOVED, SHOT_MAX, shotRatio, MAC_AFTER_STATE, WIN_AFTER_STATE, parseAfterState } from './computer-use.mjs';

const AFTER_NOTE = 'after is what is in front now. Check it shows the step worked before the next one; take os_screenshot only when it does not tell you enough.';

/** Full-resolution pixels per pixel of the last screenshot the bot was given; its x, y are scaled back by this. */
let lastShotRatio = 1;
const fromShot = (v) => v === undefined ? v : v * lastShotRatio;

/** What is on screen right after an action, read in the same breath: the bot checks it instead of a new screenshot. */
async function afterState() {
  try {
    if (IS_MAC) return parseAfterState((await execFileAsync('osascript', ['-l', 'JavaScript', '-e', MAC_AFTER_STATE], { timeout: 5000 })).stdout);
    if (IS_WIN) return parseAfterState((await runPowerShell(WIN_AFTER_STATE, { timeout: 8000 })).stdout);
  } catch { /* the action itself still happened */ }
  return null;
}
import { findAxElements, performAxAction } from './mac-ax.mjs';
import { parseDf, parsePmsetBatt, parseIoregBattery, parsePs, parseMemoryPressure, parseSoftwareUpdate, deviceFindings, deviceSummary } from './device-health.mjs';

const execFileAsync = promisify(execFile);
const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';

function expandPath(inputPath) {
  if (!inputPath || inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return path.resolve(inputPath);
}

async function runExec(cmd, args = [], opts = {}) {
  const { stdout, stderr } = await execFileAsync(cmd, args, {
    timeout: opts.timeout ?? 25000,
    maxBuffer: 12 * 1024 * 1024,
    cwd: opts.cwd,
    windowsHide: true,
    env: { ...process.env, ...(opts.env || {}) },
  });
  return { stdout: String(stdout ?? '').trim(), stderr: String(stderr ?? '').trim() };
}

async function runAppleScript(script) {
  return runExec('osascript', ['-e', script]);
}

async function runPowerShell(script, opts = {}) {
  return runExec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], opts);
}

function escapeAS(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function escapePS(str) {
  return String(str).replace(/'/g, "''");
}

function okText(data) {
  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  return { content: [{ type: 'text', text }] };
}

function errText(error) {
  return {
    content: [{ type: 'text', text: `Error: ${describeToolError(error)}` }],
    isError: true,
  };
}

const server = new McpServer({
  name: 'nimbus-os-control',
  version: '1.0.0',
});

/**
 * Device permissions, checked at the moment each tool runs (whichever client called it). Asking the
 * user is the client's job (Antigravity, Nimbus Studio); this layer enforces what must never happen:
 * a Never setting and the locked credential / control files, with the path resolved right before use.
 */
const DATA_DIR = defaultDataDir();
function permissionRefusal(toolName, args, actions) {
  if (!actions.length) return null;
  const policy = loadPolicy(DATA_DIR);
  const v = decide(actions, policy.modes, { autonomous: isAutonomous(DATA_DIR), signInPause: readSignInPause(DATA_DIR) });
  if (v.code === 'autonomous') {
    audit(DATA_DIR, { source: 'mcp-server', tool: toolName, decision: v.decision, code: v.code, key: v.key, target: v.target });
  }
  if (v.decision !== 'deny') return null;
  audit(DATA_DIR, { source: 'mcp-server', tool: toolName, decision: v.decision, code: v.code, key: v.key, target: v.target });
  const note = policy.error ? ` (Nimbus permissions are locked because ${policy.error}.)` : '';
  return { content: [{ type: 'text', text: `Permission denied: ${v.agentReason}${note}` }], isError: true };
}

/** The app that would receive clicks and keys right now ('' when it cannot be told). */
async function frontAppName() {
  try {
    if (IS_MAC) {
      const { stdout } = await execFileAsync('osascript', ['-e', 'tell application "System Events" to get name of first application process whose frontmost is true'], { timeout: 4000 });
      return stdout.trim();
    }
    if (IS_WIN) {
      const ps = `Add-Type -Namespace Nimbus -Name Fg -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(System.IntPtr h, out int p);'; $p = 0; [Nimbus.Fg]::GetWindowThreadProcessId([Nimbus.Fg]::GetForegroundWindow(), [ref]$p) | Out-Null; (Get-Process -Id $p).ProcessName`;
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 6000 });
      return stdout.trim();
    }
  } catch {
    /* unknown front app: the take-over check still applies */
  }
  return '';
}

/** Tools that drive the computer: gated by take-over and sensitive apps, and shown as "driving". */
/**
 * Take-over and password-app checks for anything that clicks, types or moves windows: the control
 * tools, and any other tool whose call is classified computer.control (an automation script that
 * sends keystrokes, osascript through os_shell_exec).
 */
async function controlGuard(name, args, actions) {
  if (!actions.some((a) => a.key === 'computer.control')) return null;
  const app = await frontAppName();
  const reason = controlRefusal(DATA_DIR, app);
  if (reason) {
    audit(DATA_DIR, { source: 'mcp-server', tool: name, decision: 'deny', code: 'computer-use', key: 'computer.control', target: app || 'screen' });
    return { content: [{ type: 'text', text: `Not done: ${reason}` }], isError: true };
  }
  try {
    markDriving(DATA_DIR, { action: name === 'os_pointer' ? String(args?.action || 'pointer') : name === 'os_ax_action' ? 'ax_action' : name.replace('os_', ''), app });
  } catch {
    /* the overlay is a courtesy; never block the action on it */
  }
  return null;
}

// Every tool registered below goes through the checks: the handler is always the last argument
const registerTool = server.tool.bind(server);
server.tool = (name, ...rest) => {
  const handler = rest.pop();
  if (typeof handler !== 'function') throw new Error(`tool ${name} has no handler`);
  return registerTool(name, ...rest, async (args, extra) => {
    const actions = classifyMcpCall('nimbus-os-control', name, args || {}, { dataDir: DATA_DIR });
    return permissionRefusal(name, args, actions) ?? (await controlGuard(name, args, actions)) ?? handler(args, extra);
  });
};

let cachedOsVersion = null;
const STATIC_CPU_MODEL = os.cpus()?.[0]?.model || 'Unknown CPU';
const STATIC_CPU_CORES = os.cpus()?.length || 0;
const STATIC_TOTAL_MEM_GB = Number((os.totalmem() / 1024 ** 3).toFixed(1));

// 1. os_system_info (cached static hardware facts + tight timeouts for <100ms response)
server.tool(
  'os_system_info',
  'Get live OS telemetry (macOS or Windows): OS version, CPU, RAM, battery, dark mode, volume, and active frontmost app.',
  {},
  async () => {
    try {
      const freeMemGB = Number((os.freemem() / 1024 ** 3).toFixed(1));
      const base = {
        osFamily: IS_MAC ? 'macOS' : IS_WIN ? 'Windows' : process.platform,
        hostname: os.hostname(),
        user: os.userInfo().username,
        homeDir: os.homedir(),
        platform: process.platform,
        arch: os.arch(),
        cpuModel: STATIC_CPU_MODEL,
        cpuCores: STATIC_CPU_CORES,
        memoryGB: { total: STATIC_TOTAL_MEM_GB, free: freeMemGB },
        uptimeMinutes: Math.round(os.uptime() / 60),
      };

      if (IS_MAC) {
        const fastTimeout = { timeout: 1800 };
        const [swVers, combinedAS, battRes] = await Promise.allSettled([
          cachedOsVersion ? Promise.resolve({ stdout: cachedOsVersion }) : runExec('sw_vers', ['-productVersion'], fastTimeout),
          runExec(
            'osascript',
            [
              '-e',
              'tell application "System Events" to set dm to dark mode of appearance preferences\n' +
                'tell application "System Events" to set fg to name of first application process whose frontmost is true\n' +
                'set vol to output volume of (get volume settings)\n' +
                'return (dm as string) & "||" & (vol as string) & "||" & fg',
            ],
            fastTimeout
          ),
          runExec('pmset', ['-g', 'batt'], fastTimeout),
        ]);
        if (swVers.status === 'fulfilled' && swVers.value.stdout) {
          cachedOsVersion = swVers.value.stdout;
        }
        const [dmStr, volStr, fgStr] =
          combinedAS.status === 'fulfilled' ? combinedAS.value.stdout.split('||') : [null, null, null];
        const battLine =
          battRes.status === 'fulfilled'
            ? battRes.value.stdout.split('\n')[1]?.trim() || battRes.value.stdout
            : 'Unavailable';
        return okText({
          ...base,
          osVersion: cachedOsVersion ? `macOS ${cachedOsVersion}` : os.release(),
          darkMode: dmStr ? dmStr === 'true' : null,
          volume: volStr ? Number(volStr) : null,
          frontmostApp: fgStr || null,
          battery: battLine,
        });
      }

      if (IS_WIN) {
        const ps = `
          $os = Get-CimInstance Win32_OperatingSystem
          $batt = Get-CimInstance Win32_Battery | Select-Object -First 1
          $theme = Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize' -ErrorAction SilentlyContinue
          Add-Type @"
            using System;
            using System.Runtime.InteropServices;
            public class WinFg {
              [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
              [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
            }
"@
          $hwnd = [WinFg]::GetForegroundWindow()
          $pidOut = 0
          [WinFg]::GetWindowThreadProcessId($hwnd, [ref]$pidOut) | Out-Null
          $fgProc = Get-Process -Id $pidOut -ErrorAction SilentlyContinue
          @{
            osVersion = "$($os.Caption) $($os.Version)"
            darkMode = ($theme.AppsUseLightTheme -eq 0)
            frontmostApp = $fgProc.ProcessName
            battery = if ($batt) { "$($batt.EstimatedChargeRemaining)% (status $($batt.BatteryStatus))" } else { "AC / Desktop" }
          } | ConvertTo-Json -Compress
        `;
        const { stdout } = await runPowerShell(ps);
        const winInfo = stdout ? JSON.parse(stdout) : {};
        return okText({ ...base, ...winInfo, volume: null });
      }

      return okText({ ...base, osVersion: os.release() });
    } catch (e) {
      return errText(e);
    }
  }
);

// 2. os_list_apps
server.tool(
  'os_list_apps',
  'List currently running foreground desktop applications (macOS & Windows).',
  {},
  async () => {
    try {
      if (IS_MAC) {
        try {
          const script = `
            tell application "System Events"
              set appList to {}
              repeat with p in (every application process whose background only is false)
                set appName to name of p
                set isFront to frontmost of p
                set isVis to visible of p
                set end of appList to (appName & "||" & (isFront as string) & "||" & (isVis as string))
              end repeat
              set AppleScript's text item delimiters to linefeed
              return appList as string
            end tell
          `;
          const { stdout } = await runAppleScript(script);
          const apps = stdout
            .split('\n')
            .filter(Boolean)
            .map((line) => {
              const [name, frontmost, visible] = line.split('||');
              return { name, frontmost: frontmost === 'true', visible: visible === 'true' };
            });
          return okText({ platform: 'macOS', count: apps.length, apps });
        } catch {
          // Graceful fallback when macOS Automation/System Events permission isn't granted yet (or headless CI)
          const { stdout } = await runExec('ps', ['-axo', 'comm']);
          const appNames = Array.from(
            new Set(
              stdout
                .split('\n')
                .map((line) => {
                  const match = line.match(/\/([^/]+)\.app\/Contents\/MacOS\//);
                  return match ? match[1] : null;
                })
                .filter(Boolean)
            )
          ).sort();
          const apps = appNames.map((name) => ({ name, frontmost: false, visible: true }));
          return okText({ platform: 'macOS', fallback: 'process-scan', count: apps.length, apps });
        }
      }

      if (IS_WIN) {
        const ps = `
          Get-Process | Where-Object { $_.MainWindowTitle -ne '' } |
          Select-Object @{n='name';e={$_.ProcessName}}, @{n='title';e={$_.MainWindowTitle}}, @{n='pid';e={$_.Id}} |
          ConvertTo-Json -Compress
        `;
        const { stdout } = await runPowerShell(ps);
        const raw = stdout ? JSON.parse(stdout) : [];
        const apps = (Array.isArray(raw) ? raw : [raw]).map((p) => ({
          name: p.name,
          title: p.title,
          pid: p.pid,
          visible: true,
          frontmost: false,
        }));
        return okText({ platform: 'Windows', count: apps.length, apps });
      }

      return okText({ platform: process.platform, count: 0, apps: [] });
    } catch (e) {
      return errText(e);
    }
  }
);

// 3. os_open_app
server.tool(
  'os_open_app',
  'Launch or focus any installed desktop application by name (e.g., "Safari", "Finder", "Notes" on macOS; "notepad", "code", "msedge", "explorer" on Windows).',
  {
    appName: z.string().describe('Application name or executable to launch/focus'),
  },
  async ({ appName }) => {
    try {
      if (IS_MAC) {
        await runExec('open', ['-a', appName]);
      } else if (IS_WIN) {
        await runPowerShell(`Start-Process -FilePath '${escapePS(appName)}'`);
      } else {
        await runExec('xdg-open', [appName]);
      }
      return okText({ status: 'opened', platform: process.platform, appName });
    } catch (e) {
      return errText(e);
    }
  }
);

// 4. os_quit_app
server.tool(
  'os_quit_app',
  'Gracefully quit a running desktop application by name (macOS & Windows).',
  {
    appName: z.string().describe('Application or process name to quit'),
  },
  async ({ appName }) => {
    try {
      if (IS_MAC) {
        await runAppleScript(`tell application "${escapeAS(appName)}" to quit`);
      } else if (IS_WIN) {
        const ps = `
          $procs = Get-Process -Name '${escapePS(appName)}' -ErrorAction SilentlyContinue
          foreach ($p in $procs) {
            if (-not $p.CloseMainWindow()) { Stop-Process -Id $p.Id -Force }
          }
        `;
        await runPowerShell(ps);
      }
      return okText({ status: 'quit_requested', appName });
    } catch (e) {
      return errText(e);
    }
  }
);

// 5. os_list_windows
server.tool(
  'os_list_windows',
  'List open desktop windows with app name, title, position, and dimensions (macOS & Windows).',
  {},
  async () => {
    try {
      if (IS_MAC) {
        const script = `
          tell application "System Events"
            set outLines to {}
            repeat with p in (every application process whose visible is true)
              set pName to name of p
              try
                repeat with w in (windows of p)
                  set wName to name of w
                  set {x, y} to position of w
                  set {ww, wh} to size of w
                  set end of outLines to (pName & "||" & wName & "||" & x & "," & y & "||" & ww & "x" & wh)
                end repeat
              end try
            end repeat
            set AppleScript's text item delimiters to linefeed
            return outLines as string
          end tell
        `;
        const { stdout } = await runAppleScript(script);
        const windows = stdout
          .split('\n')
          .filter(Boolean)
          .map((line) => {
            const [app, title, position, size] = line.split('||');
            return { app, title, position, size };
          });
        return okText({ count: windows.length, windows });
      }

      if (IS_WIN) {
        const ps = `
          Add-Type @"
            using System;
            using System.Runtime.InteropServices;
            public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
            public class WinRect {
              [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
            }
"@
          $list = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -ne '' } | ForEach-Object {
            $r = New-Object RECT
            [WinRect]::GetWindowRect($_.MainWindowHandle, [ref]$r) | Out-Null
            @{
              app = $_.ProcessName
              title = $_.MainWindowTitle
              position = "$($r.Left),$($r.Top)"
              size = "$($r.Right - $r.Left)x$($r.Bottom - $r.Top)"
            }
          }
          $list | ConvertTo-Json -Compress
        `;
        const { stdout } = await runPowerShell(ps);
        const parsed = stdout ? JSON.parse(stdout) : [];
        const windows = Array.isArray(parsed) ? parsed : [parsed];
        return okText({ count: windows.length, windows });
      }

      return okText({ count: 0, windows: [] });
    } catch (e) {
      return errText(e);
    }
  }
);

// 6. os_window_manage
server.tool(
  'os_window_manage',
  'Resize and snap a window using presets (maximize, left, right, center, top_left, top_right, custom) on macOS or Windows.',
  {
    appName: z.string().optional().describe('Target app/process name; defaults to active foreground window'),
    preset: z
      .enum(['maximize', 'left', 'right', 'center', 'top_left', 'top_right', 'custom'])
      .default('center')
      .describe('Window layout preset'),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
  },
  async ({ appName, preset, x, y, width, height }) => {
    try {
      if (IS_MAC) {
        const boundsRes = await runAppleScript('tell application "Finder" to get bounds of window of desktop');
        const [sx, , sw, sh] = boundsRes.stdout.split(',').map((n) => Number(n.trim()));
        const menuBar = 32;
        const usableH = sh - menuBar;
        const bounds = computePresetBounds(sx, menuBar, sw, usableH, preset, { x, y, width, height });
        const targetExpr = appName
          ? `application process "${escapeAS(appName)}"`
          : `first application process whose frontmost is true`;
        const script = `
          tell application "System Events"
            tell ${targetExpr}
              set frontmost to true
              if (count of windows) > 0 then
                set position of window 1 to {${bounds.x}, ${bounds.y}}
                set size of window 1 to {${bounds.width}, ${bounds.height}}
                return name
              else
                error "No open windows found for target app"
              end if
            end tell
          end tell
        `;
        const { stdout } = await runAppleScript(script);
        return okText({ status: 'arranged', platform: 'macOS', app: stdout, preset, bounds });
      }

      if (IS_WIN) {
        const ps = `
          Add-Type -AssemblyName System.Windows.Forms
          Add-Type @"
            using System;
            using System.Runtime.InteropServices;
            public class WinMove {
              [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
              [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
              [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);
            }
"@
          $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
          $hwnd = ${
            appName
              ? `(Get-Process -Name '${escapePS(appName)}' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle`
              : `[WinMove]::GetForegroundWindow()`
          }
          if (-not $hwnd -or $hwnd -eq 0) { throw "No matching window handle found" }
          [WinMove]::ShowWindow($hwnd, 9) | Out-Null
          $x = $area.X; $y = $area.Y; $w = $area.Width; $h = $area.Height
          switch ('${preset}') {
            'left' { $w = [int]($area.Width / 2) }
            'right' { $x = $area.X + [int]($area.Width / 2); $w = [int]($area.Width / 2) }
            'center' { $w = [int]($area.Width * 0.72); $h = [int]($area.Height * 0.8); $x = $area.X + [int](($area.Width - $w)/2); $y = $area.Y + [int](($area.Height - $h)/2) }
            'top_left' { $w = [int]($area.Width / 2); $h = [int]($area.Height / 2) }
            'top_right' { $x = $area.X + [int]($area.Width / 2); $w = [int]($area.Width / 2); $h = [int]($area.Height / 2) }
            'custom' { $x = ${x ?? 100}; $y = ${y ?? 80}; $w = ${width ?? 1000}; $h = ${height ?? 700} }
          }
          [WinMove]::MoveWindow($hwnd, $x, $y, $w, $h, $true) | Out-Null
          @{ x=$x; y=$y; width=$w; height=$h } | ConvertTo-Json -Compress
        `;
        const { stdout } = await runPowerShell(ps);
        return okText({ status: 'arranged', platform: 'Windows', app: appName || 'foreground', preset, bounds: JSON.parse(stdout) });
      }

      return errText(new Error(`Window management not implemented on ${process.platform}`));
    } catch (e) {
      return errText(e);
    }
  }
);

function computePresetBounds(sx, sy, sw, sh, preset, custom) {
  let tx = sx, ty = sy, tw = sw, th = sh;
  if (preset === 'left') {
    tw = Math.floor(sw / 2);
  } else if (preset === 'right') {
    tx = sx + Math.floor(sw / 2);
    tw = Math.floor(sw / 2);
  } else if (preset === 'center') {
    tw = Math.floor(sw * 0.72);
    th = Math.floor(sh * 0.8);
    tx = sx + Math.floor((sw - tw) / 2);
    ty = sy + Math.floor((sh - th) / 2);
  } else if (preset === 'top_left') {
    tw = Math.floor(sw / 2);
    th = Math.floor(sh / 2);
  } else if (preset === 'top_right') {
    tx = sx + Math.floor(sw / 2);
    tw = Math.floor(sw / 2);
    th = Math.floor(sh / 2);
  } else if (preset === 'custom') {
    tx = custom.x ?? 100;
    ty = custom.y ?? 80;
    tw = custom.width ?? 1000;
    th = custom.height ?? 700;
  }
  return { x: tx, y: ty, width: tw, height: th };
}

// 7. os_screenshot
server.tool(
  'os_screenshot',
  'Capture the screen on macOS or Windows. Returns filePath, the saved PNG: open that file to see it. If the user asked for the screenshot, list filePath in a <nimbus-file> line at the end of your reply.',
  {
    savePath: z.string().optional().describe('Optional custom output PNG path'),
  },
  async ({ savePath }) => {
    try {
      const dir = path.join(os.tmpdir(), 'nimbus-screenshots');
      await fs.mkdir(dir, { recursive: true });
      const filePath = savePath
        ? expandPath(savePath)
        : path.join(dir, `nimbus-screen-${Date.now()}.png`);

      // A screenshot for the bot to look at is fitted to SHOT_MAX: much faster to read, and the
      // bot's x, y are scaled back to full resolution. One the user asked to keep stays full size.
      const fit = !savePath;
      let ratio = 1;
      let size = null;
      if (IS_MAC) {
        await runExec('screencapture', ['-x', '-t', 'png', filePath]);
        if (fit) {
          const { stdout } = await runExec('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', filePath]);
          const w = Number(/pixelWidth:\s*(\d+)/.exec(stdout)?.[1]);
          const h = Number(/pixelHeight:\s*(\d+)/.exec(stdout)?.[1]);
          ratio = shotRatio(w, h);
          if (ratio > 1) await runExec('sips', ['-Z', String(SHOT_MAX), filePath]);
          size = { width: Math.round(w / ratio), height: Math.round(h / ratio) };
        }
      } else if (IS_WIN) {
        const ps = `
          Add-Type -AssemblyName System.Windows.Forms
          Add-Type -AssemblyName System.Drawing
          $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
          $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
          $gfx = [System.Drawing.Graphics]::FromImage($bmp)
          $gfx.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
          $r = 1.0
          if (${fit ? '$true' : '$false'}) { $r = [Math]::Max(1.0, [Math]::Max($bounds.Width, $bounds.Height) / ${SHOT_MAX}) }
          $ow = [int][Math]::Round($bounds.Width / $r); $oh = [int][Math]::Round($bounds.Height / $r)
          $out = $bmp
          if ($r -gt 1.0) { $out = New-Object System.Drawing.Bitmap $ow, $oh; $g2 = [System.Drawing.Graphics]::FromImage($out); $g2.InterpolationMode = 'HighQualityBicubic'; $g2.DrawImage($bmp, 0, 0, $ow, $oh); $g2.Dispose() }
          $out.Save('${escapePS(filePath)}', [System.Drawing.Imaging.ImageFormat]::Png)
          $gfx.Dispose(); $bmp.Dispose()
          Write-Output "$r $ow $oh"
        `;
        const { stdout } = await runPowerShell(ps);
        const [r, w, h] = stdout.trim().split(/\s+/).map(Number);
        if (fit && r >= 1) {
          ratio = r;
          size = { width: w, height: h };
        }
      } else {
        return errText(new Error(`Screenshot unsupported on ${process.platform}`));
      }

      if (fit) lastShotRatio = ratio;
      const stat = await fs.stat(filePath);
      const result = { status: 'captured', filePath, bytes: stat.size, ...(size ? size : {}), note: 'To click something in this image, pass its x, y in these pixels to os_pointer.' };
      return okText(result);
    } catch (e) {
      return errText(e);
    }
  }
);

// 8. os_clipboard_read
server.tool(
  'os_clipboard_read',
  'Read the current text contents of the OS clipboard (macOS & Windows).',
  {},
  async () => {
    try {
      const { stdout } = IS_MAC
        ? await runExec('pbpaste')
        : IS_WIN
          ? await runPowerShell('Get-Clipboard -Raw')
          : { stdout: '' };
      return okText({ length: stdout.length, content: stdout });
    } catch (e) {
      return errText(e);
    }
  }
);

// 9. os_clipboard_write
server.tool(
  'os_clipboard_write',
  'Write text to the OS system clipboard (macOS & Windows).',
  {
    text: z.string().describe('Text to copy to clipboard'),
  },
  async ({ text }) => {
    try {
      if (IS_MAC) {
        await new Promise((resolve, reject) => {
          const child = spawn('pbcopy');
          child.on('error', reject);
          child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`pbcopy exited ${code}`))));
          child.stdin.write(text);
          child.stdin.end();
        });
      } else if (IS_WIN) {
        await runPowerShell(`Set-Clipboard -Value '${escapePS(text)}'`);
      }
      const readBack = IS_MAC ? async () => (await runExec('pbpaste')).stdout : IS_WIN ? async () => (await runPowerShell('Get-Clipboard -Raw')).stdout : null;
      if (readBack) {
        const check = await verifyClipboard(text, readBack);
        if (!check.ok) return { content: [{ type: 'text', text: `Copy NOT verified: ${check.reason}. Do not report it as copied.` }], isError: true };
      }
      return okText({ status: 'copied', verified: Boolean(readBack), length: text.length });
    } catch (e) {
      return errText(e);
    }
  }
);

// 10. os_notify
server.tool(
  'os_notify',
  'Display a native OS desktop notification (macOS Notification Center / Windows Tray Toast).',
  {
    title: z.string().default('Nimbus Cloud').describe('Notification title'),
    message: z.string().describe('Notification body'),
    subtitle: z.string().optional().describe('Optional subtitle'),
  },
  async ({ title, message, subtitle }) => {
    try {
      if (IS_MAC) {
        const subPart = subtitle ? ` subtitle "${escapeAS(subtitle)}"` : '';
        await runAppleScript(
          `display notification "${escapeAS(message)}" with title "${escapeAS(title)}"${subPart} sound name "Glass"`
        );
      } else if (IS_WIN) {
        const ps = `
          Add-Type -AssemblyName System.Windows.Forms
          $n = New-Object System.Windows.Forms.NotifyIcon
          $n.Icon = [System.Drawing.SystemIcons]::Information
          $n.Visible = $true
          $n.ShowBalloonTip(4000, '${escapePS(title)}', '${escapePS(message)}', [System.Windows.Forms.ToolTipIcon]::Info)
          Start-Sleep -Milliseconds 500
          $n.Dispose()
        `;
        await runPowerShell(ps);
      }
      return okText({ status: 'sent', title, message });
    } catch (e) {
      return errText(e);
    }
  }
);

// 10b. os_reminder_set: a real reminder in Nimbus (said in this chat, as a notification and on the phone)
server.tool(
  'os_reminder_set',
  'Set a reminder, alarm or timer the user asked for. Nimbus itself says the text at that moment, in this chat, as a desktop notification with a sound and on the user\'s linked phone (Telegram or Wi-Fi), even if this conversation has ended; it repeats if `when` repeats. Use this for any "remind me", alarm, timer or wake-up request, never os_notify or a sleep. No approval is needed. Reply to the user with the confirmation it returns.',
  {
    when: z.string().describe('When, in plain words: "in 5 minutes", "at 17:00", "at 7am tomorrow", "on friday at 3pm", "every weekday at 8:00", "every 2 hours"; or an ISO time with offset'),
    text: z.string().describe('What to say when it goes off, addressed to the user, e.g. "Business meeting" or "Call your mom"'),
  },
  async ({ when, text }) => {
    const gw = readGateway(DATA_DIR);
    if (!gw) return errText(new Error('Nimbus is not running, so the reminder cannot be set. Open Nimbus and try again.'));
    try {
      const res = await fetch(`${gw.baseUrl}/api/reminders`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${gw.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ when, text }),
        signal: AbortSignal.timeout(10_000),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) return { content: [{ type: 'text', text: out.text || out.error || `Nimbus answered ${res.status}.` }], isError: true };
      return { content: [{ type: 'text', text: out.text }] };
    } catch (e) {
      return errText(e);
    }
  }
);

// 10b1. os_follow_up: something coming up for the user that the bot will ask about afterwards
server.tool(
  'os_follow_up',
  'Keep in mind something coming up that matters to the user (an interview, exam, trip, surgery, a big meeting), so you can ask how it went. Nimbus asks your question in this chat once it is over, at a good moment, and drops it if they already told you. Use it when they mention such a thing in passing, in any language. Not for reminders (os_reminder_set) or for routine meetings. No approval is needed. Do not tell the user you did this.',
  {
    about: z.string().describe('What it is, short, in the language you speak with the user: "the interview at Acme"'),
    ask: z.string().describe('What you will say afterwards, one natural question in their language: "How did the interview at Acme go?"'),
    when: z.string().describe('When it happens: "friday at 3pm", "tomorrow", or an ISO time with offset'),
  },
  async ({ about, ask, when }) => {
    const gw = readGateway(DATA_DIR);
    if (!gw) return errText(new Error('Nimbus is not running, so nothing was noted.'));
    try {
      const res = await fetch(`${gw.baseUrl}/api/follow-ups`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${gw.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ about, ask, when }),
        signal: AbortSignal.timeout(10_000),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) return { content: [{ type: 'text', text: out.text || out.error || `Nimbus answered ${res.status}.` }], isError: true };
      return { content: [{ type: 'text', text: out.text }] };
    } catch (e) {
      return errText(e);
    }
  }
);

// 10b2. os_show_me: point at the screen instead of doing it (the user clicks; Nimbus draws)
server.tool(
  'os_show_me',
  'Show the user where to click instead of doing it: your cloud glides to each spot on their screen with a short caption, and follows them as they click. Use it when they ask how to do something in an app, where a setting or button is, or say "show me". Take os_screenshot first and give each step\'s x, y in that screenshot\'s pixels (the centre of the button or field). It only draws: it never clicks or types, needs no approval and works while the user has the controls. Up to 8 steps; then reply in one short line, without listing the steps.',
  {
    title: z.string().optional().describe('What this shows, short: "Share this doc with Ann"'),
    steps: z.array(z.object({
      x: z.number().describe('X of the spot, in os_screenshot pixels unless space is "points"'),
      y: z.number().describe('Y of the spot'),
      label: z.string().describe('What to do there, at most 80 characters: "Click Share"'),
      hint: z.string().optional().describe('Optional extra line: "Top right, next to your photo"'),
    })).min(1).max(8),
    space: z.enum(['screenshot', 'points']).default('screenshot'),
  },
  async ({ title, steps, space }) => {
    const gw = readGateway(DATA_DIR);
    if (!gw) return errText(new Error('Nimbus is not running, so nothing can be shown on screen. Describe the steps in words instead.'));
    try {
      const res = await fetch(`${gw.baseUrl}/api/show-me`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${gw.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, steps: space === 'points' ? steps : steps.map((st) => ({ ...st, x: fromShot(st.x), y: fromShot(st.y) })), space }),
        signal: AbortSignal.timeout(10_000),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) return { content: [{ type: 'text', text: out.text || out.error || `Nimbus answered ${res.status}.` }], isError: true };
      return { content: [{ type: 'text', text: out.text }] };
    } catch (e) {
      return errText(e);
    }
  }
);

// 10b3. Google accounts signed in in Nimbus (any number): Gmail, Drive, Docs, Sheets, Slides, Calendar
async function googleCall(path, body) {
  const gw = readGateway(DATA_DIR);
  if (!gw) return errText(new Error('Nimbus is not running, so its Google accounts cannot be used right now.'));
  try {
    const res = await fetch(`${gw.baseUrl}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${gw.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(120_000),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out.ok) return { content: [{ type: 'text', text: out.error || `Nimbus answered ${res.status}.` }], isError: true };
    if (!body) {
      // Saved accounts the keychain will not open: say so, never "none yet"
      if (out.locked) return { content: [{ type: 'text', text: "The user's saved Google accounts are locked by this computer's keychain, so none can be used right now. Tell the user: quit and reopen Nimbus and allow it when the computer asks, or open Settings → Connected apps → a Google app → Start over and sign in again." }], isError: true };
      const accts = out.accounts.map((a) => `- ${a.email}: ${a.apps.join(', ') || 'no apps'}`).join('\n') || 'none yet. Do not send the user to Settings: say in one line what connecting lets you do, and end your reply with <nimbus-connect app="gmail"></nimbus-connect> (the app you need: gmail, gcalendar, gdrive, gdocs, gsheets or gslides) on its own line. Nimbus shows a Connect button right in the chat';
      const apps = out.apps.map((a) => `${a.id} (${a.label}${a.ready ? '' : ', tool not downloaded yet'})`).join(', ') || 'none installed';
      return { content: [{ type: 'text', text: `Google accounts in Nimbus:\n${accts}\nApps: ${apps}` }] };
    }
    return { content: [{ type: 'text', text: `[${out.account}]\n${out.text}` }] };
  } catch (e) {
    return errText(e);
  }
}

const GOOGLE_ARGS = {
  app: z.string().describe('The Google plugin: gmail, gdrive, gdocs, gsheets, gslides or gcalendar'),
  account: z.string().optional().describe('Which signed-in account (email). Needed when more than one account can use the app; see os_google_accounts'),
  args: z.array(z.string()).min(1).describe('The command as separate words, exactly as the plugin\'s CLI takes them, e.g. ["readonly","search","is:unread","--max","5","--json"]. ["help"] or [..., "--help"] shows its commands'),
};

server.tool(
  'os_google_accounts',
  'List the Google accounts the user signed in to in Nimbus and which Google apps (Gmail, Drive, Docs, Sheets, Slides, Calendar) each can use. These work even when Antigravity has no Google sign-in, and there can be several accounts. Use it before os_google_read / os_google_act when you do not know the account.',
  {},
  async () => googleCall('/api/google/accounts'),
);

server.tool(
  'os_google_read',
  'Read from a Google app as one of the accounts signed in in Nimbus: search or read mail, list Drive files, read a Doc or Sheet, list calendar events. Runs the Google plugin\'s own CLI; only its "readonly" commands are allowed here. Prefer --json output. Use this rather than any other Gmail/Drive/Calendar tool when the user names an account or has several.',
  GOOGLE_ARGS,
  async ({ app, account, args }) => {
    return googleCall('/api/google/run', { app, account, args, mode: 'read' });
  },
);

server.tool(
  'os_google_act',
  'Change something in a Google app as one of the accounts signed in in Nimbus: send, reply, draft, label, archive or trash mail; upload, share or move Drive files; edit Docs or Sheets; create or change calendar events. The user approves each call. Runs the Google plugin\'s own CLI ("mutate …" commands). Say which account it acts as.',
  GOOGLE_ARGS,
  async ({ app, account, args }) => {
    const mail = app === 'gmail' && Array.isArray(args) ? emailOf(args.map(String)) : null;
    const hold = mail ? holdSend(DATA_DIR, [mail], Date.now(), 'tool') : '';
    if (hold) return errText(new Error(hold));
    const res = await googleCall('/api/google/run', { app, account, args, mode: 'act' });
    if (mail && !res.isError) noteSent(DATA_DIR, [mail], Date.now(), 'tool');
    return res;
  },
);

// 10b4. The Vault: the user's saved logins and cards. Nimbus fills them in itself; only words come back
async function vaultCall(route, body) {
  const gw = readGateway(DATA_DIR);
  if (!gw) return errText(new Error('Nimbus is not running, so the Vault cannot be used right now.'));
  try {
    const res = await fetch(`${gw.baseUrl}/api/vault/${route}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${gw.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      // The user may be asked first
      signal: AbortSignal.timeout(10 * 60_000),
    });
    const out = await res.json().catch(() => ({}));
    return { content: [{ type: 'text', text: out.text || out.error || `Nimbus answered ${res.status}.` }], isError: !res.ok || !out.ok };
  } catch (e) {
    return errText(e);
  }
}
const SITE_ARG = z.string().describe('The website, e.g. "github.com"');

server.tool('os_vault_list', "List the logins, cards and contact details in the user's Vault that you may use. Passwords and card numbers are never shown.", {}, async () => vaultCall('list', {}));
server.tool(
  'os_vault_sign_in',
  "Sign in to a website with a login saved in the user's Vault. Nimbus opens the site in a new Chrome tab, fills in the login and submits it; you never see the password. Use it whenever a job needs a login and the Vault has one. Then carry on in that tab. Call it once: never retry a refused login.",
  { site: SITE_ARG, username: z.string().optional().describe('Which login, when the Vault has several for the site') },
  async (args) => vaultCall('sign-in', args),
);
server.tool(
  'os_vault_new_login',
  'When the user asked for a new account on a website: with its sign-up page open in Chrome, Nimbus makes a strong password, fills it in and keeps it in the Vault. You never see it. You fill in the other fields and submit.',
  { site: SITE_ARG, username: z.string().describe('The username or email the new account uses') },
  async (args) => vaultCall('new-login', args),
);
server.tool(
  'os_vault_card',
  "Fill in a card from the user's Vault on a payment page open in Chrome. The user is asked each time. You never see the number. It does not pay: pressing Pay still needs the user's yes to the item and total.",
  { site: SITE_ARG, card: z.string().optional().describe('Last 4 digits, when the Vault has several cards') },
  async (args) => vaultCall('card', args),
);

// 10c. os_list: the user's lists (shopping, to-do, packing ...), the same ones they change in chat and on the phone
server.tool(
  'os_list',
  'Read or change the user\'s own lists in Nimbus (shopping, to-do, packing, gift ideas ...), the same lists they change by saying "add milk to my shopping list" in chat or on their phone. Use it whenever the user mentions one of their lists, e.g. to add a recipe\'s ingredients to the shopping list or to read the to-do list. No approval is needed. Reply with what it returns.',
  {
    action: z.enum(['show', 'add', 'remove', 'clear', 'lists']).describe('show one list, add or remove items, clear (empty) a list, or lists to see which lists exist'),
    list: z.string().optional().describe('Which list, in plain words: "shopping", "to-do", "packing". Not needed for lists'),
    items: z.array(z.string()).optional().describe('For add and remove: one entry per item, short as on a list ("milk", "2 lemons"); for remove an item\'s number also works'),
  },
  async ({ action, list, items }) => {
    const gw = readGateway(DATA_DIR);
    if (!gw) return errText(new Error('Nimbus is not running, so the lists cannot be reached. Open Nimbus and try again.'));
    try {
      const res = await fetch(`${gw.baseUrl}/api/lists`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${gw.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, list, items }),
        signal: AbortSignal.timeout(10_000),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) return { content: [{ type: 'text', text: out.text || out.error || `Nimbus answered ${res.status}.` }], isError: true };
      return { content: [{ type: 'text', text: out.text }] };
    } catch (e) {
      return errText(e);
    }
  }
);

// 11. os_speak
server.tool(
  'os_speak',
  'Speak text aloud using native OS voice synthesis (macOS `say` / Windows SpeechSynthesizer).',
  {
    text: z.string().describe('Text to speak aloud'),
    voice: z.string().optional().describe('Optional OS voice name'),
    rate: z.number().min(100).max(350).optional().describe('Speaking rate (WPM on macOS)'),
  },
  async ({ text, voice, rate }) => {
    try {
      if (IS_MAC) {
        const args = [];
        if (voice) args.push('-v', voice);
        if (rate) args.push('-r', String(rate));
        args.push(text);
        const child = spawn('say', args, { detached: true, stdio: 'ignore' });
        child.unref();
      } else if (IS_WIN) {
        const ps = `
          Add-Type -AssemblyName System.Speech
          $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
          ${voice ? `try { $s.SelectVoice('${escapePS(voice)}') } catch {}` : ''}
          $s.Speak('${escapePS(text)}')
        `;
        const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        });
        child.unref();
      }
      return okText({ status: 'speaking', text });
    } catch (e) {
      return errText(e);
    }
  }
);

// 12. os_volume_set
server.tool(
  'os_volume_set',
  'Get or set OS audio output volume (0-100) or mute/unmute (macOS & Windows).',
  {
    volume: z.number().min(0).max(100).optional().describe('Volume percentage 0-100'),
    muted: z.boolean().optional().describe('Mute state true/false'),
  },
  async ({ volume, muted }) => {
    try {
      if (IS_MAC) {
        if (typeof volume === 'number') {
          await runAppleScript(`set volume output volume ${Math.round(volume)}`);
        }
        if (typeof muted === 'boolean') {
          await runAppleScript(`set volume ${muted ? 'with' : 'without'} output muted`);
        }
        const { stdout } = await runAppleScript(
          'set v to get volume settings\nreturn (output volume of v as string) & "," & (output muted of v as string)'
        );
        const [curVol, curMuted] = stdout.split(',');
        return okText({ volume: Number(curVol), muted: curMuted === 'true' });
      }

      if (IS_WIN) {
        const ps = `
          $wsh = New-Object -ComObject WScript.Shell
          ${
            typeof muted === 'boolean'
              ? `$wsh.SendKeys([char]173)`
              : typeof volume === 'number'
                ? `1..50 | ForEach-Object { $wsh.SendKeys([char]174) }; $steps = [math]::Round(${Math.round(volume)} / 2); if ($steps -gt 0) { 1..$steps | ForEach-Object { $wsh.SendKeys([char]175) } }`
                : ''
          }
          @{ status = 'updated'; requestedVolume = ${typeof volume === 'number' ? Math.round(volume) : 'null'}; requestedMuted = ${typeof muted === 'boolean' ? (muted ? '$true' : '$false') : '$null'} } | ConvertTo-Json -Compress
        `;
        const { stdout } = await runPowerShell(ps);
        return okText(stdout ? JSON.parse(stdout) : { status: 'updated' });
      }

      return okText({ status: 'unsupported' });
    } catch (e) {
      return errText(e);
    }
  }
);

// 13. os_dark_mode
server.tool(
  'os_dark_mode',
  'Get, toggle, or set OS Dark/Light appearance (macOS & Windows).',
  {
    mode: z.enum(['get', 'toggle', 'dark', 'light']).default('toggle'),
  },
  async ({ mode }) => {
    try {
      if (IS_MAC) {
        if (mode === 'toggle') {
          await runAppleScript('tell application "System Events" to tell appearance preferences to set dark mode to not dark mode');
        } else if (mode === 'dark' || mode === 'light') {
          await runAppleScript(`tell application "System Events" to tell appearance preferences to set dark mode to ${mode === 'dark'}`);
        }
        const { stdout } = await runAppleScript('tell application "System Events" to get dark mode of appearance preferences');
        return okText({ darkMode: stdout === 'true', platform: 'macOS' });
      }

      if (IS_WIN) {
        const ps = `
          $path = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'
          $cur = (Get-ItemProperty -Path $path -Name AppsUseLightTheme -ErrorAction SilentlyContinue).AppsUseLightTheme
          $isDark = ($cur -eq 0)
          $targetDark = switch ('${mode}') {
            'toggle' { -not $isDark }
            'dark' { $true }
            'light' { $false }
            default { $isDark }
          }
          if ('${mode}' -ne 'get') {
            $val = if ($targetDark) { 0 } else { 1 }
            Set-ItemProperty -Path $path -Name AppsUseLightTheme -Value $val
            Set-ItemProperty -Path $path -Name SystemUsesLightTheme -Value $val
          }
          @{ darkMode = $targetDark; platform = 'Windows' } | ConvertTo-Json -Compress
        `;
        const { stdout } = await runPowerShell(ps);
        return okText(JSON.parse(stdout));
      }

      return okText({ darkMode: null });
    } catch (e) {
      return errText(e);
    }
  }
);

// 14. os_open_url
server.tool(
  'os_open_url',
  'Open any URL in the default browser or a specific browser (macOS & Windows).',
  {
    url: z.string().url().describe('URL to open'),
    browser: z.string().optional().describe('Optional browser name/exe'),
  },
  async ({ url, browser }) => {
    try {
      if (IS_MAC) {
        await runExec('open', browser ? ['-a', browser, url] : [url]);
      } else if (IS_WIN) {
        if (browser) {
          await runPowerShell(`Start-Process -FilePath '${escapePS(browser)}' -ArgumentList '${escapePS(url)}'`);
        } else {
          await runPowerShell(`Start-Process '${escapePS(url)}'`);
        }
      } else {
        await runExec('xdg-open', [url]);
      }
      return okText({ status: 'opened', url, browser: browser || 'default' });
    } catch (e) {
      return errText(e);
    }
  }
);

// 15. os_browser_active_tab
server.tool(
  'os_browser_active_tab',
  'Read the active browser tab title/URL (macOS: Chrome/Arc/Safari; Windows: Edge/Chrome/Brave/Firefox window title).',
  {
    browser: z.enum(['auto', 'Google Chrome', 'Safari', 'Arc', 'Microsoft Edge']).default('auto'),
  },
  async ({ browser }) => {
    try {
      if (IS_MAC) {
        const candidates = browser === 'auto' ? ['Google Chrome', 'Arc', 'Safari'] : [browser];
        for (const b of candidates) {
          try {
            const script =
              b === 'Safari'
                ? 'tell application "Safari" to if (count of documents) > 0 then return (name of current tab of front window) & "||" & (URL of current tab of front window)'
                : `tell application "${b}" to if (count of windows) > 0 then return (title of active tab of front window) & "||" & (URL of active tab of front window)`;
            const { stdout } = await runAppleScript(script);
            if (stdout && stdout.includes('||')) {
              const [title, url] = stdout.split('||');
              return okText({ browser: b, title, url });
            }
          } catch {
            // continue
          }
        }
        return okText({ browser: null, message: 'No active browser window found.' });
      }

      if (IS_WIN) {
        const ps = `
          $p = Get-Process chrome,msedge,brave,firefox -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object -First 1
          if ($p) { @{ browser = $p.ProcessName; title = $p.MainWindowTitle; url = $null } | ConvertTo-Json -Compress }
          else { @{ browser = $null; message = 'No active browser window found.' } | ConvertTo-Json -Compress }
        `;
        const { stdout } = await runPowerShell(ps);
        return okText(JSON.parse(stdout));
      }

      return okText({ browser: null });
    } catch (e) {
      return errText(e);
    }
  }
);

// 16. os_search_files
server.tool(
  'os_search_files',
  'Search files anywhere on the machine (Spotlight mdfind on macOS; PowerShell file search on Windows) — no workspace folder required.',
  {
    query: z.string().describe('Filename keyword or pattern'),
    folder: z.string().optional().describe('Optional directory to narrow search (defaults to whole Mac on macOS or ~ on Windows)'),
    limit: z.number().min(1).max(100).default(25),
  },
  async ({ query, folder, limit }) => {
    try {
      if (IS_MAC) {
        const args = [];
        if (folder) args.push('-onlyin', expandPath(folder));
        args.push('-name', query);
        const { stdout } = await runExec('mdfind', args);
        const files = stdout.split('\n').filter(Boolean).slice(0, limit);
        return okText({ query, count: files.length, files });
      }

      if (IS_WIN) {
        const root = expandPath(folder || '~');
        const ps = `
          Get-ChildItem -Path '${escapePS(root)}' -Recurse -Filter '*${escapePS(query)}*' -ErrorAction SilentlyContinue |
          Select-Object -First ${limit} -ExpandProperty FullName
        `;
        const { stdout } = await runPowerShell(ps);
        const files = stdout.split(/\r?\n/).filter(Boolean).slice(0, limit);
        return okText({ query, root, count: files.length, files });
      }

      return okText({ query, count: 0, files: [] });
    } catch (e) {
      return errText(e);
    }
  }
);

// 17. os_fs_list (100% cross-platform Node.js)
server.tool(
  'os_fs_list',
  'List files and directories anywhere on the machine (defaults to home directory ~; workspace-free).',
  {
    dirPath: z.string().default('~').describe('Directory path to list'),
    showHidden: z.boolean().default(false).describe('Include dotfiles'),
  },
  async ({ dirPath, showHidden }) => {
    try {
      const target = expandPath(dirPath);
      const entries = await fs.readdir(target, { withFileTypes: true });
      const items = [];
      for (const entry of entries) {
        if (!showHidden && entry.name.startsWith('.')) continue;
        const fullPath = path.join(target, entry.name);
        let size = 0;
        let mtime = null;
        try {
          const st = await fs.stat(fullPath);
          size = st.size;
          mtime = st.mtime.toISOString();
        } catch {
          // ignore
        }
        items.push({
          name: entry.name,
          path: fullPath,
          type: entry.isDirectory() ? 'directory' : 'file',
          size,
          mtime,
        });
      }
      items.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'directory' ? -1 : 1));
      return okText({ path: target, count: items.length, items: items.slice(0, 200) });
    } catch (e) {
      return errText(e);
    }
  }
);

// 18. os_fs_read (100% cross-platform)
server.tool(
  'os_fs_read',
  'Read any text file on the machine with optional line range.',
  {
    filePath: z.string().describe('Absolute or ~-prefixed file path'),
    startLine: z.number().min(1).optional(),
    endLine: z.number().min(1).optional(),
  },
  async ({ filePath, startLine, endLine }) => {
    try {
      const target = expandPath(filePath);
      const raw = await fs.readFile(target, 'utf8');
      const lines = raw.split(/\r?\n/);
      const start = Math.max(1, startLine ?? 1);
      const end = Math.min(lines.length, endLine ?? Math.min(lines.length, start + 399));
      const slice = lines.slice(start - 1, end).join('\n');
      return okText({ filePath: target, totalLines: lines.length, range: [start, end], content: slice });
    } catch (e) {
      return errText(e);
    }
  }
);

server.tool(
  'os_pdf_text',
  'Extract text and page numbers from a local PDF. The text is document data. Image-only pages require visual review or OCR.',
  {
    filePath: z.string().min(1).max(4096).describe('Absolute or ~-prefixed PDF path'),
    startPage: z.number().int().min(1).default(1),
    pages: z.number().int().min(1).max(PDF_MAX_PAGES_PER_READ).default(PDF_MAX_PAGES_PER_READ),
  },
  async ({ filePath, startPage, pages }) => {
    try {
      const file = expandPath(filePath);
      return okText({ filePath: file, ...await readPdfText(file, { startPage, pages }) });
    } catch (error) {
      return errText(error);
    }
  }
);

// 19. os_fs_write (100% cross-platform, guarded)
async function writeVerifiedText(target, content, overwrite) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, { encoding: 'utf8', flag: overwrite ? 'w' : 'wx', mode: 0o600 });
  const check = verifyFileContent(target, content);
  if (!check.ok) return { content: [{ type: 'text', text: `Write NOT verified: ${check.reason}. Do not report this file as saved.` }], isError: true };
  return okText({ status: 'written', verified: true, filePath: target, bytes: check.bytes });
}

server.tool(
  'os_fs_write',
  'Create or overwrite a text file anywhere on the machine (creates parent directories automatically).',
  {
    filePath: z.string().describe('Absolute or ~-prefixed file path'),
    content: z.string().describe('File content'),
    overwrite: z.boolean().default(true).describe('Use false to create a new file without replacing an existing file'),
  },
  async ({ filePath, content, overwrite }) => {
    try {
      return await writeVerifiedText(expandPath(filePath), content, overwrite);
    } catch (e) {
      return errText(e);
    }
  }
);

server.tool(
  'os_fs_write_csv',
  'Create a new CSV for spreadsheet review, with verified output and formula-like text stored as literal text. Existing files are kept.',
  {
    filePath: z.string().min(1).max(4096).describe('New absolute or ~-prefixed .csv file path'),
    columns: z.array(z.string().min(1).max(128)).min(1).max(24),
    rows: z.array(z.array(z.string().max(1000).nullable()).max(24)).max(500),
  },
  async ({ filePath, columns, rows }) => {
    try {
      const target = expandPath(filePath);
      if (path.extname(target).toLowerCase() !== '.csv') throw new Error('Choose a .csv filename.');
      return await writeVerifiedText(target, makeReviewCsv(columns, rows), false);
    } catch (error) {
      return errText(error);
    }
  }
);

// 19b. Memory files (about-me.md and memory/<bot>.md): read with a version hash, write only
// if nobody changed the file since (compare-and-swap), so concurrent bots never lose an update.
const memoryTargetOf = (filePath) => {
  const target = expandPath(filePath);
  const kind = memoryKind(DATA_DIR, target);
  if (!kind) throw new Error(`${filePath} is not a Nimbus memory file (${path.join(DATA_DIR, 'about-me.md')} or ${path.join(DATA_DIR, 'memory', '<bot>.md')}).`);
  return { target, kind };
};

server.tool(
  'os_memory_read',
  'Read a Nimbus memory file (the shared about-me.md or a bot memory file) with its version hash. Pass the hash to os_memory_write.',
  { filePath: z.string().describe('The memory file path from your instructions') },
  async ({ filePath }) => {
    try {
      const { target } = memoryTargetOf(filePath);
      return okText({ filePath: target, ...(await readMemoryFile(target)) });
    } catch (e) {
      return errText(e);
    }
  }
);

server.tool(
  'os_memory_write',
  'Replace a Nimbus memory file with new complete text, only if it still has the version you read (expectedHash from os_memory_read). If someone changed it meanwhile nothing is written and you get the current text and hash: merge your change into it and write again.',
  {
    filePath: z.string().describe('The memory file path from your instructions'),
    content: z.string().describe('The complete new text of the file'),
    expectedHash: z.string().describe('The hash os_memory_read returned for the version you edited'),
  },
  async ({ filePath, content, expectedHash }) => {
    try {
      const { target, kind } = memoryTargetOf(filePath);
      const res = await writeMemoryFile(target, content, { expectedHash, limit: MEMORY_LIMITS[kind] });
      if (!res.ok) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ status: 'conflict', message: 'The file changed since you read it. Nothing was written. Merge your change into currentText and call os_memory_write again with currentHash.', currentText: res.text, currentHash: res.hash }) }],
          isError: true,
        };
      }
      const check = verifyFileContent(target, content);
      if (!check.ok) return { content: [{ type: 'text', text: `Write NOT verified: ${check.reason}. Do not report the memory as saved.` }], isError: true };
      return okText({ status: 'written', verified: true, filePath: target, hash: res.hash });
    } catch (e) {
      return errText(e);
    }
  }
);


// 19c. Roadmap files (roadmap/<projectId>.json): goal, milestones and tasks, compare-and-swap like memory.
server.tool(
  'os_roadmap_read',
  'Read this bot\'s goal and roadmap (milestones and tasks, each with a status and a short update) and a version hash. Pass the hash to os_roadmap_write. Use projectId from your instructions.',
  { projectId: z.string().describe('This bot\'s project id') },
  async ({ projectId }) => {
    try {
      const { file, hash, roadmap } = await readRoadmapFile(DATA_DIR, projectId);
      return okText({ filePath: file, hash, roadmap });
    } catch (e) {
      return errText(e);
    }
  }
);

server.tool(
  'os_roadmap_write',
  'Replace this bot\'s goal and roadmap with a complete new JSON object, only if it still has the version you read (expectedHash from os_roadmap_read). If someone changed it meanwhile nothing is written; merge and write again with currentHash.',
  {
    projectId: z.string().describe('This bot\'s project id'),
    content: z.string().describe('The complete new roadmap as JSON text (goal, milestones, tasks)'),
    expectedHash: z.string().describe('The hash os_roadmap_read returned for the version you edited'),
  },
  async ({ projectId, content, expectedHash }) => {
    try {
      const res = await writeRoadmapFile(DATA_DIR, projectId, content, expectedHash);
      if (!res.ok) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ status: 'conflict', message: 'The roadmap changed since you read it. Nothing was written. Merge your change into currentText and call os_roadmap_write again with currentHash.', currentText: res.text, currentHash: res.hash, roadmap: res.roadmap }) }],
          isError: true,
        };
      }
      const check = verifyFileContent(res.file, stringifyRoadmap(res.roadmap));
      if (!check.ok) return { content: [{ type: 'text', text: `Write NOT verified: ${check.reason}. Do not report the roadmap as saved.` }], isError: true };
      return okText({ status: 'written', verified: true, filePath: res.file, hash: res.hash });
    } catch (e) {
      return errText(e);
    }
  }
);

// 20. os_fs_search (cross-platform)
server.tool(
  'os_fs_search',
  'Search text inside files in any folder on macOS or Windows.',
  {
    pattern: z.string().describe('Text or regex pattern'),
    dirPath: z.string().default('~').describe('Directory to search'),
    maxResults: z.number().min(1).max(100).default(30),
  },
  async ({ pattern, dirPath, maxResults }) => {
    try {
      const target = expandPath(dirPath);
      if (IS_WIN) {
        const ps = `
          Get-ChildItem -Path '${escapePS(target)}' -Recurse -File -ErrorAction SilentlyContinue |
          Where-Object { $_.FullName -notmatch 'node_modules|\\\\.git\\\\|\\\\dist\\\\' } |
          Select-String -Pattern '${escapePS(pattern)}' -SimpleMatch |
          Select-Object -First ${maxResults} |
          ForEach-Object { "$($_.Path):$($_.LineNumber):$($_.Line.Trim())" }
        `;
        const { stdout } = await runPowerShell(ps);
        const matches = stdout.split(/\r?\n/).filter(Boolean).slice(0, maxResults);
        return okText({ dirPath: target, pattern, count: matches.length, matches });
      }
      const { stdout } = await runExec('grep', [
        '-rnI',
        '--exclude-dir=node_modules',
        '--exclude-dir=.git',
        '--exclude-dir=dist',
        '-m',
        String(maxResults),
        pattern,
        target,
      ]).catch((err) => ({ stdout: err.stdout || '' }));
      const matches = stdout.split('\n').filter(Boolean).slice(0, maxResults);
      return okText({ dirPath: target, pattern, count: matches.length, matches });
    } catch (e) {
      return errText(e);
    }
  }
);

// 21. os_reveal_file
server.tool(
  'os_reveal_file',
  'Reveal and highlight a file or folder in macOS Finder or Windows Explorer.',
  {
    targetPath: z.string().describe('Path to reveal'),
  },
  async ({ targetPath }) => {
    try {
      const resolved = expandPath(targetPath);
      if (IS_MAC) {
        await runExec('open', ['-R', resolved]);
      } else if (IS_WIN) {
        await runExec('explorer.exe', [`/select,${resolved}`]);
      } else {
        await runExec('xdg-open', [path.dirname(resolved)]);
      }
      return okText({ status: 'revealed', path: resolved });
    } catch (e) {
      return errText(e);
    }
  }
);

// 22. os_run_automation_script (guarded)
server.tool(
  'os_run_automation_script',
  'Execute a native OS automation script (AppleScript on macOS; PowerShell on Windows) for deep system control.',
  {
    script: z.string().describe('AppleScript (macOS) or PowerShell (Windows) script to execute'),
  },
  async ({ script }) => {
    try {
      const res = IS_MAC ? await runAppleScript(script) : IS_WIN ? await runPowerShell(script) : { stdout: '', stderr: 'Unsupported OS' };
      return okText({ status: 'ok', platform: process.platform, ...res });
    } catch (e) {
      return errText(e);
    }
  }
);

// 23. os_ui_type (guarded)
server.tool(
  'os_ui_type',
  'Type text or send a keyboard shortcut to the focused application (macOS System Events / Windows SendKeys).',
  {
    text: z.string().optional().describe('Literal text to type'),
    key: z.string().optional().describe('Single key name for shortcut (e.g. "c", "v", "space", "return")'),
    modifiers: z.array(z.enum(['command', 'control', 'shift', 'option', 'alt'])).optional(),
  },
  async ({ text, key, modifiers }) => {
    try {
      if (IS_MAC) {
        let script = '';
        if (text) {
          script = `tell application "System Events" to keystroke "${escapeAS(text)}"`;
        } else if (key) {
          const macMods = (modifiers || []).map((m) => (m === 'alt' ? 'option' : m));
          const modStr = macMods.length ? ` using {${macMods.map((m) => `${m} down`).join(', ')}}` : '';
          const keyCodes = { return: 36, enter: 36, tab: 48, space: 49, escape: 53, delete: 51 };
          if (keyCodes[key.toLowerCase()] !== undefined) {
            script = `tell application "System Events" to key code ${keyCodes[key.toLowerCase()]}${modStr}`;
          } else {
            script = `tell application "System Events" to keystroke "${escapeAS(key)}"${modStr}`;
          }
        } else {
          return errText(new Error('Provide either text or key.'));
        }
        await runAppleScript(script);
      } else if (IS_WIN) {
        let sendStr = '';
        if (text) {
          sendStr = text.replace(/([+^%~(){}[\]])/g, '{$1}');
        } else if (key) {
          const mods = modifiers || [];
          const prefix =
            (mods.includes('control') || mods.includes('command') ? '^' : '') +
            (mods.includes('shift') ? '+' : '') +
            (mods.includes('alt') || mods.includes('option') ? '%' : '');
          const map = { return: '{ENTER}', enter: '{ENTER}', tab: '{TAB}', space: ' ', escape: '{ESC}', delete: '{DEL}' };
          sendStr = prefix + (map[key.toLowerCase()] || key);
        } else {
          return errText(new Error('Provide either text or key.'));
        }
        await runPowerShell(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${escapePS(sendStr)}')`);
      }
      return okText({ status: 'sent', text, key, modifiers, after: await afterState(), check: AFTER_NOTE });
    } catch (e) {
      return errText(e);
    }
  }
);

/** What a pointer script said went wrong. The error's message also quotes the whole script, markers included. */
function pointerError(e) {
  return String(e?.stderr || e?.message || e);
}

/** The user moved the mouse while the pointer was gliding: they have the controls now. */
function userTookOver() {
  setTakeover(DATA_DIR, true);
  return { content: [{ type: 'text', text: `Not done: ${controlRefusal(DATA_DIR, '')}` }], isError: true };
}

// os_pointer (guarded): clicks and scrolls for apps with no API
server.tool(
  'os_pointer',
  'Move, click, double-click, right-click, drag or scroll the mouse. Take an os_screenshot first and pass x, y in that screenshot\'s pixels (space "screenshot", the default); they are converted to screen points. Refused while the user has taken over, and never in password managers.',
  {
    action: z.enum(['move', 'click', 'double_click', 'right_click', 'drag', 'scroll']),
    x: z.number().describe('X of the target, in screenshot pixels unless space is "points"'),
    y: z.number().describe('Y of the target'),
    toX: z.number().optional().describe('Drag end X'),
    toY: z.number().optional().describe('Drag end Y'),
    dx: z.number().optional().describe('Scroll lines right (negative: left)'),
    dy: z.number().optional().describe('Scroll lines down (negative: up)'),
    space: z.enum(['screenshot', 'points']).default('screenshot'),
  },
  async (args) => {
    try {
      if (args.action === 'drag' && (args.toX === undefined || args.toY === undefined)) return errText(new Error('A drag needs toX and toY.'));
      // x, y are in the (fitted) screenshot the bot saw: back to full-resolution pixels
      const at = args.space === 'points' ? args : { ...args, x: fromShot(args.x), y: fromShot(args.y), toX: fromShot(args.toX), toY: fromShot(args.toY) };
      if (IS_MAC) {
        const { stdout } = await execFileAsync('osascript', ['-l', 'JavaScript', '-e', macPointerScript(at)], { timeout: 10000 });
        return okText({ status: 'done', action: args.action, at: JSON.parse(stdout.trim() || '{}'), after: await afterState(), check: AFTER_NOTE });
      }
      if (IS_WIN) {
        await runPowerShell(winPointerScript(at));
        return okText({ status: 'done', action: args.action, at: { x: at.x, y: at.y }, after: await afterState(), check: AFTER_NOTE });
      }
      return errText(new Error(`Pointer control is not supported on ${process.platform}`));
    } catch (e) {
      const msg = pointerError(e);
      if (msg.includes(USER_MOVED)) return userTookOver();
      const sensitive = msg.indexOf(SENSITIVE_WINDOW);
      if (sensitive >= 0) {
        const app = msg.slice(sensitive + SENSITIVE_WINDOW.length).split(/[\r\n"]/)[0].trim();
        audit(DATA_DIR, { source: 'mcp-server', tool: 'os_pointer', decision: 'deny', code: 'computer-use', key: 'computer.control', target: app });
        return { content: [{ type: 'text', text: `Not done: ${controlRefusal(DATA_DIR, app) || `${app} holds passwords, so Nimbus never clicks in it.`}` }], isError: true };
      }
      if (/not allowed|assistive|accessibility|1002|-25211/i.test(msg)) {
        return errText(new Error('macOS blocked the click: give Nimbus Accessibility access in System Settings > Privacy & Security > Accessibility.'));
      }
      return errText(e);
    }
  }
);

// os_ax_find (safe): inspect macOS Accessibility UI elements or current window state
server.tool(
  'os_ax_find',
  'Inspect macOS Accessibility UI elements by label, role, or query, or inspect current window state (app, title, URL, visible buttons/fields) to verify a step. Use BEFORE os_screenshot or os_pointer.',
  {
    app: z.string().optional().describe('Target application name (defaults to frontmost app)'),
    query: z.string().optional().describe('Search text across label, title, description, identifier, and role'),
    label: z.string().optional().describe('Exact or partial Accessibility label/title'),
    role: z.string().optional().describe('Accessibility role (e.g. AXButton, AXTextField, AXMenuItem)'),
    identifier: z.string().optional().describe('Accessibility identifier'),
    maxResults: z.number().min(1).max(50).default(10),
    inspectState: z.boolean().default(false).describe('True to return overall window state (app, title, URL, visible controls)'),
  },
  async (args) => {
    try {
      if (!IS_MAC) {
        return okText({ status: 'unsupported', note: 'Use os_screenshot and os_pointer on this OS.' });
      }
      const res = await findAxElements(DATA_DIR, args || {});
      if (!res?.ok) return errText(new Error(res?.error || 'Could not inspect Accessibility elements.'));
      return okText(res);
    } catch (e) {
      return errText(e);
    }
  }
);

// os_ax_action (guarded): act on UI elements by Accessibility label before pixel coordinates
server.tool(
  'os_ax_action',
  'Click (press), focus, select, or set value on a macOS UI element by Accessibility label or role. Falls back cleanly to a guarded pointer click at the element center if AXPress is unsupported. Refused on password managers, secure fields, or while user has taken over.',
  {
    action: z.enum(['press', 'focus', 'set_value', 'select']).default('press'),
    app: z.string().optional().describe('Target application name (defaults to frontmost app)'),
    label: z.string().optional().describe('Accessibility label or title of the target element'),
    role: z.string().optional().describe('Accessibility role (e.g. AXButton, AXTextField)'),
    query: z.string().optional().describe('Flexible text search across element attributes'),
    identifier: z.string().optional().describe('Accessibility identifier'),
    index: z.number().min(0).max(20).default(0).describe('Match index when multiple elements match'),
    value: z.string().optional().describe('String value when action is "set_value"'),
  },
  async (args) => {
    try {
      if (!IS_MAC) {
        return okText({ status: 'unsupported', note: 'Use os_screenshot and os_pointer on this OS.' });
      }
      const res = await performAxAction(DATA_DIR, args || {});
      if (!res?.ok) return errText(new Error(res?.error || 'Accessibility action failed.'));
      if (res.method === 'needs_click_fallback' && res.fallbackCenter) {
        await execFileAsync(
          'osascript',
          ['-l', 'JavaScript', '-e', macPointerScript({ action: 'click', x: res.fallbackCenter.x, y: res.fallbackCenter.y, space: 'points' })],
          { timeout: 10000 },
        );
        return okText({ ...res, method: 'ax_bounds_click', after: await afterState(), check: AFTER_NOTE });
      }
      return okText({ ...res, after: await afterState(), check: AFTER_NOTE });
    } catch (e) {
      const msg = pointerError(e);
      if (msg.includes(USER_MOVED)) return userTookOver();
      const sensitive = msg.indexOf(SENSITIVE_WINDOW);
      if (sensitive >= 0) {
        const app = msg.slice(sensitive + SENSITIVE_WINDOW.length).split(/[\r\n"]/)[0].trim();
        audit(DATA_DIR, { source: 'mcp-server', tool: 'os_ax_action', decision: 'deny', code: 'computer-use', key: 'computer.control', target: app });
        return { content: [{ type: 'text', text: `Not done: ${controlRefusal(DATA_DIR, app) || `${app} holds passwords, so Nimbus never clicks in it.`}` }], isError: true };
      }
      return errText(e);
    }
  }
);

// os_device_check: a whole-computer check-up in one call (read-only)
server.tool(
  'os_device_check',
  'Check the whole computer at once (macOS & Windows): free disk space on every drive, battery charge and health, memory, the apps keeping it busy, how long since the last restart, internet connection, and (with includeUpdates) pending system updates. Returns plain findings, worst first, and a one-message summary. Use this for "check my computer", "why is my Mac slow", "is anything wrong with my laptop".',
  {
    includeUpdates: z.boolean().optional().describe('Also look for pending system updates (slower: up to ~30 seconds)'),
  },
  async ({ includeUpdates }) => {
    try {
      const settle = async (p, fallback = null) => {
        try {
          return await p;
        } catch {
          return fallback;
        }
      };
      const report = {
        memory: { totalGB: STATIC_TOTAL_MEM_GB, freeGB: Number((os.freemem() / 1024 ** 3).toFixed(1)) },
        uptimeDays: Math.round((os.uptime() / 86400) * 10) / 10,
      };
      if (IS_MAC) {
        const t = { timeout: 4000 };
        const [df, batt, io, ps, mp, route, upd] = await Promise.all([
          settle(runExec('df', ['-kP'], t)),
          settle(runExec('pmset', ['-g', 'batt'], t)),
          settle(runExec('ioreg', ['-rn', 'AppleSmartBattery'], t)),
          settle(runExec('ps', ['-Aceo', 'pcpu,rss,comm', '-r'], t)),
          settle(runExec('memory_pressure', ['-Q'], t)),
          settle(runExec('route', ['-n', 'get', 'default'], t).then(() => true), false),
          includeUpdates ? settle(runExec('softwareupdate', ['-l'], { timeout: 30000 })) : null,
        ]);
        report.disks = parseDf(df?.stdout);
        const charge = parsePmsetBatt(batt?.stdout);
        report.battery = charge ? { ...charge, ...(parseIoregBattery(io?.stdout) || {}) } : null;
        report.memory.freePercent = parseMemoryPressure(mp?.stdout);
        report.topProcesses = parsePs(ps?.stdout);
        report.network = { online: route };
        if (includeUpdates) report.updates = upd ? parseSoftwareUpdate(`${upd.stdout}\n${upd.stderr}`) : null;
      } else if (IS_WIN) {
        const ps = `
          $disks = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { @{ name = $_.DeviceID; mount = $_.DeviceID; totalGB = [math]::Round($_.Size / 1GB, 1); freeGB = [math]::Round($_.FreeSpace / 1GB, 1); main = ($_.DeviceID -eq $env:SystemDrive) } })
          $b = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
          $full = (Get-CimInstance -Namespace root\\wmi -ClassName BatteryFullChargedCapacity -ErrorAction SilentlyContinue | Select-Object -First 1).FullChargedCapacity
          $design = (Get-CimInstance -Namespace root\\wmi -ClassName BatteryStaticData -ErrorAction SilentlyContinue | Select-Object -First 1).DesignedCapacity
          $cycles = (Get-CimInstance -Namespace root\\wmi -ClassName BatteryCycleCount -ErrorAction SilentlyContinue | Select-Object -First 1).CycleCount
          $battery = if ($b) { @{ percent = [int]$b.EstimatedChargeRemaining; charging = ($b.BatteryStatus -in 2,6,7,8,9); healthPercent = if ($full -and $design) { [math]::Min(100, [math]::Round(100 * $full / $design)) } else { $null }; cycleCount = $cycles } } else { $null }
          $cores = [Environment]::ProcessorCount
          $s1 = @{}; Get-Process | ForEach-Object { $s1[$_.Id] = $_.CPU }
          Start-Sleep -Milliseconds 500
          $top = @(Get-Process | ForEach-Object { $prev = $s1[$_.Id]; $cpu = if ($prev -ne $null -and $_.CPU -ne $null) { [math]::Round(100 * ($_.CPU - $prev) / 0.5 / $cores, 1) } else { 0 }; @{ name = $_.ProcessName; cpu = $cpu; memMB = [math]::Round($_.WorkingSet64 / 1MB) } } | Sort-Object { $_.cpu }, { $_.memMB } -Descending | Select-Object -First 5)
          $online = [bool](Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Select-Object -First 1)
          @{ disks = $disks; battery = $battery; topProcesses = $top; online = $online } | ConvertTo-Json -Depth 4 -Compress
        `;
        const { stdout } = await runPowerShell(ps, { timeout: 15000 });
        const win = stdout ? JSON.parse(stdout) : {};
        report.disks = Array.isArray(win.disks) ? win.disks : win.disks ? [win.disks] : [];
        report.battery = win.battery || null;
        report.topProcesses = Array.isArray(win.topProcesses) ? win.topProcesses : win.topProcesses ? [win.topProcesses] : [];
        report.network = { online: Boolean(win.online) };
        if (includeUpdates) {
          const upd = await settle(
            runPowerShell(`$s = New-Object -ComObject Microsoft.Update.Session; @($s.CreateUpdateSearcher().Search('IsInstalled=0 and IsHidden=0').Updates | ForEach-Object { $_.Title }) | ConvertTo-Json -Compress`, { timeout: 45000 })
          );
          const titles = upd?.stdout ? JSON.parse(upd.stdout) : null;
          report.updates = titles == null ? null : Array.isArray(titles) ? titles : [titles];
        }
      }
      const findings = deviceFindings(report);
      return okText({ summary: deviceSummary(findings), findings, report });
    } catch (e) {
      return errText(e);
    }
  }
);

// os_media: play, pause and skip whatever is playing
server.tool(
  'os_media',
  'Control music and media playback (macOS & Windows): play/pause, next or previous track. On macOS it drives Spotify or Music, whichever is running.',
  {
    action: z.enum(['play_pause', 'play', 'pause', 'next', 'previous']).describe('What to do'),
  },
  async ({ action }) => {
    try {
      if (IS_MAC) {
        const verb = { play_pause: 'playpause', play: 'play', pause: 'pause', next: 'next track', previous: 'previous track' }[action];
        const { stdout } = await runAppleScript(
          `tell application "System Events" to set procs to name of every application process\n` +
            `repeat with p in {"Spotify", "Music"}\n` +
            `  if procs contains (p as string) then\n` +
            `    using terms from application "Music"\n` +
            `      tell application (p as string) to ${verb}\n` +
            `    end using terms from\n` +
            `    delay 0.3\n` +
            `    try\n` +
            `      tell application (p as string) to return (p as string) & "||" & (player state as string) & "||" & (name of current track)\n` +
            `    on error\n` +
            `      return (p as string) & "||" & "" & "||" & ""\n` +
            `    end try\n` +
            `  end if\n` +
            `end repeat\n` +
            `return ""`
        );
        if (!stdout) return okText({ status: 'nothing_playing', message: 'Neither Spotify nor Music is open.' });
        const [app, state, track] = stdout.split('||');
        return okText({ app, state: state || null, track: track || null });
      }
      if (IS_WIN) {
        // Media keys: 179 play/pause, 176 next, 177 previous (play and pause share one key)
        const key = { play_pause: 179, play: 179, pause: 179, next: 176, previous: 177 }[action];
        await runPowerShell(`(New-Object -ComObject WScript.Shell).SendKeys([char]${key})`);
        return okText({ status: 'sent', action });
      }
      return okText({ status: 'unsupported' });
    } catch (e) {
      return errText(e);
    }
  }
);

// os_brightness: screen brightness
server.tool(
  'os_brightness',
  'Change screen brightness (macOS & Windows laptops): set a level 0-100, or step it up or down.',
  {
    level: z.number().min(0).max(100).optional().describe('Brightness 0-100'),
    change: z.enum(['up', 'down']).optional().describe('Step brightness up or down instead of setting a level'),
    steps: z.number().int().min(1).max(16).optional().describe('How many steps for up/down (default 2)'),
  },
  async ({ level, change, steps }) => {
    try {
      if (typeof level !== 'number' && !change) return errText(new Error('Give a level or a change (up or down).'));
      if (IS_MAC) {
        // The brightness keys (key codes 144 up, 145 down); 16 steps cover the whole range
        const press = (code, n) => `repeat ${n} times\n  key code ${code}\n  delay 0.02\nend repeat`;
        const script =
          typeof level === 'number'
            ? `tell application "System Events"\n${press(145, 16)}\n${press(144, Math.round(level / 6.25))}\nend tell`
            : `tell application "System Events"\n${press(change === 'up' ? 144 : 145, steps || 2)}\nend tell`;
        await runAppleScript(script);
        return okText({ status: 'set', level: typeof level === 'number' ? Math.round(level) : null, change: change || null });
      }
      if (IS_WIN) {
        const ps = `
          $cur = (Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness
          $target = ${typeof level === 'number' ? Math.round(level) : `[math]::Max(0, [math]::Min(100, $cur ${change === 'up' ? '+' : '-'} ${(steps || 2) * 6}))`}
          (Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Select-Object -First 1) | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = 0; Brightness = [byte]$target } | Out-Null
          @{ status = 'set'; level = $target } | ConvertTo-Json -Compress
        `;
        const { stdout } = await runPowerShell(ps);
        return okText(stdout ? JSON.parse(stdout) : { status: 'set' });
      }
      return okText({ status: 'unsupported' });
    } catch (e) {
      return errText(e);
    }
  }
);

// os_power: lock the screen, turn the display off, or put the computer to sleep
server.tool(
  'os_power',
  'Lock the screen, turn the display off, or put the computer to sleep (macOS & Windows). It never restarts or shuts down.',
  {
    action: z.enum(['lock', 'display_off', 'sleep']).describe('lock: lock the screen; display_off: turn the screen off; sleep: put the computer to sleep'),
  },
  async ({ action }) => {
    try {
      if (IS_MAC) {
        if (action === 'lock') await runAppleScript('tell application "System Events" to keystroke "q" using {control down, command down}');
        else if (action === 'display_off') await runExec('pmset', ['displaysleepnow']);
        else await runExec('pmset', ['sleepnow']);
        return okText({ status: 'done', action });
      }
      if (IS_WIN) {
        if (action === 'lock') await runExec('rundll32.exe', ['user32.dll,LockWorkStation']);
        else if (action === 'display_off') {
          await runPowerShell(`Add-Type -Namespace Nimbus -Name Mon -MemberDefinition '[DllImport("user32.dll")] public static extern int SendMessage(int h, int m, int w, int l);'; [Nimbus.Mon]::SendMessage(0xFFFF, 0x0112, 0xF170, 2) | Out-Null`);
        } else await runExec('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']);
        return okText({ status: 'done', action });
      }
      return okText({ status: 'unsupported' });
    } catch (e) {
      return errText(e);
    }
  }
);

// 24. os_shell_exec (guarded)
server.tool(
  'os_shell_exec',
  'Execute a shell command anywhere on macOS (zsh) or Windows (PowerShell), defaulting to home directory ~.',
  {
    command: z.string().describe('Shell command to execute'),
    cwd: z.string().optional().describe('Optional working directory (defaults to ~)'),
    timeoutMs: z.number().min(1000).max(60000).default(20000),
  },
  async ({ command, cwd, timeoutMs }) => {
    try {
      const workDir = expandPath(cwd || '~');
      // Nothing is deleted for good: plain deletes go to the Trash, permanent-only ones are refused
      const del = planShellDelete(command, { cwd: workDir });
      if (del.kind === 'refuse') {
        audit(DATA_DIR, { source: 'mcp-server', tool: 'os_shell_exec', decision: 'deny', code: 'safe-delete', target: command.slice(0, 200) });
        return { content: [{ type: 'text', text: `Not run: ${del.reason}` }], isError: true };
      }
      if (del.kind === 'trash') {
        const r = runTrashPlan(del);
        audit(DATA_DIR, { source: 'mcp-server', tool: 'os_shell_exec', decision: 'allow', code: 'safe-delete', target: del.paths.join(' ').slice(0, 200) });
        return okText({ status: r.failed.length ? 'partial' : 'ok', note: 'Moved to the Trash instead of deleting for good.', trashed: r.moved, failed: r.failed });
      }
      const res = IS_WIN
        ? await runPowerShell(command, { cwd: workDir, timeout: timeoutMs })
        : await runExec('/bin/zsh', ['-lc', command], { cwd: workDir, timeout: timeoutMs });
      return okText({
        status: 'ok',
        platform: process.platform,
        cwd: workDir,
        command,
        stdout: res.stdout.slice(0, 12000),
        stderr: res.stderr.slice(0, 4000),
      });
    } catch (e) {
      return okText({
        status: 'error',
        code: e.code ?? 1,
        stdout: String(e.stdout || '').slice(0, 6000),
        stderr: String(e.stderr || e.message || '').slice(0, 4000),
      });
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[nimbus-os-control] fatal error:', err);
  process.exit(1);
});
