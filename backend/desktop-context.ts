/**
 * Reads what is in front of you when you call Nimbus from another app, on macOS and Windows:
 * the front app, its window title, the browser page and (selection hotkey only) the highlighted text.
 * Also lists running apps for the "when I open an app" trigger, and pastes a result back.
 *
 * macOS: short JXA scripts through osascript (NSWorkspace for the app, System Events for the window
 * title and keystrokes, the browser's own scripting for the page). Windows: one long-lived PowerShell
 * helper (user32 through Add-Type, compiled once), so a hotkey press costs a line on stdin, not a
 * PowerShell start-up. The rules for what is kept live in shared/desktop-context.ts.
 */
import path from 'node:path';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import {
  isConsoleApp,
  isNimbusApp,
  isPasswordApp,
  sanitizeContext,
  type DesktopContext,
} from '../shared/desktop-context.ts';

/** Where a paste goes back to. Kept in the main process; the page never picks the target. */
export interface PasteTarget {
  app: string;
  pid?: number;
  hwnd?: string;
  at: number;
}

export interface CaptureResult {
  context: DesktopContext | null;
  target: PasteTarget | null;
}

/** The part of Electron's clipboard the selection read needs (a fake in tests). */
export interface ClipboardLike {
  availableFormats(): string[];
  readText(): string;
  readHTML(): string;
  readRTF(): string;
  readImage(): { isEmpty(): boolean };
  writeText(text: string): void;
  write(data: { text?: string; html?: string; rtf?: string }): void;
  writeImage(image: unknown): void;
  clear(): void;
}

type Saved = { text: string; html: string; rtf: string; image: unknown | null; empty: boolean };

function saveClipboard(cb: ClipboardLike): Saved {
  const formats = cb.availableFormats();
  const text = cb.readText();
  const html = formats.some((f) => f.includes('html')) ? cb.readHTML() : '';
  const rtf = formats.some((f) => f.includes('rtf')) ? cb.readRTF() : '';
  const img = cb.readImage();
  const image = img && !img.isEmpty() ? img : null;
  return { text, html, rtf, image, empty: formats.length === 0 };
}

function restoreClipboard(cb: ClipboardLike, s: Saved): void {
  if (s.empty) return cb.clear();
  if (s.image && !s.text && !s.html) return cb.writeImage(s.image);
  cb.write({ ...(s.text ? { text: s.text } : {}), ...(s.html ? { html: s.html } : {}), ...(s.rtf ? { rtf: s.rtf } : {}) });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Copies the highlighted text through the clipboard and puts your clipboard back as it was.
 * A sentinel goes on the clipboard first, so "nothing was selected" (the copy changed nothing)
 * reads as no selection rather than as whatever you had copied before.
 */
export async function copySelectionVia(
  cb: ClipboardLike,
  sendCopy: () => Promise<boolean>,
  { waitMs = 700, stepMs = 30, sentinel = `⁣nimbus-${Date.now()}-${Math.random().toString(36).slice(2)}` } = {},
): Promise<string> {
  const saved = saveClipboard(cb);
  cb.writeText(sentinel);
  let text = '';
  try {
    const sent = await sendCopy();
    if (sent) {
      for (let waited = 0; waited <= waitMs; waited += stepMs) {
        const now = cb.readText();
        if (now !== sentinel) {
          text = now;
          break;
        }
        await sleep(stepMs);
      }
    }
  } finally {
    restoreClipboard(cb, saved);
  }
  return text;
}

// ---------------------------------------------------------------------------------------------
// macOS

const MAC_FRONT = `
ObjC.import('AppKit');
function run() {
  var front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  var out = { app: ObjC.unwrap(front.localizedName) || '', bundle: ObjC.unwrap(front.bundleIdentifier) || '', pid: front.processIdentifier };
  try {
    var p = Application('System Events').processes.whose({ unixId: out.pid })[0];
    out.windowTitle = p.windows[0].name();
  } catch (e) {}
  try {
    if (out.bundle === 'com.apple.Safari' || out.bundle === 'com.apple.SafariTechnologyPreview') out.url = Application(out.bundle).documents[0].url();
    else if (/^(com\\.google\\.Chrome|com\\.brave\\.Browser|com\\.microsoft\\.edgemac|company\\.thebrowser\\.Browser|com\\.vivaldi\\.Vivaldi|com\\.operasoftware\\.Opera)/.test(out.bundle)) out.url = Application(out.bundle).windows[0].activeTab.url();
  } catch (e) {}
  return JSON.stringify(out);
}`;

/** Waits (up to ~0.8 s) for you to let go of the hotkey's modifiers, then presses ⌘C or ⌘V. */
const macKeystroke = (key: 'c' | 'v', pid?: number) => `
ObjC.import('AppKit');
function run() {
  ${pid ? `var a = $.NSRunningApplication.runningApplicationWithProcessIdentifier(${Math.trunc(pid)}); if (a) { a.activateWithOptions(2); delay(0.2); }` : ''}
  var t = 0;
  while (($.NSEvent.modifierFlags & (0x20000 | 0x40000 | 0x80000 | 0x100000)) && t < 40) { delay(0.02); t++; }
  Application('System Events').keystroke('${key}', { using: 'command down' });
  return 'ok';
}`;

const MAC_APPS = `
ObjC.import('AppKit');
function run() {
  var a = $.NSWorkspace.sharedWorkspace.runningApplications; var out = [];
  for (var i = 0; i < a.count; i++) { var x = a.objectAtIndex(i); if (x.activationPolicy == 0) out.push(ObjC.unwrap(x.localizedName)); }
  return JSON.stringify(out);
}`;

function osascript(script: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script], { timeout: timeoutMs, maxBuffer: 1 << 20 }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout).trim());
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Windows: one helper, one JSON line per command

const WIN_HELPER = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public static class NimbusFg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int k);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static bool AnyModifierDown() {
    foreach (int k in new int[] { 0x10, 0x11, 0x12, 0x5B, 0x5C }) { if ((GetAsyncKeyState(k) & 0x8000) != 0) return true; }
    return false;
  }
  public static void CtrlKey(byte vk) {
    keybd_event(0x11, 0, 0, UIntPtr.Zero); keybd_event(vk, 0, 0, UIntPtr.Zero);
    keybd_event(vk, 0, 2, UIntPtr.Zero); keybd_event(0x11, 0, 2, UIntPtr.Zero);
  }
}
"@
function Say($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
Say @{ ready = $true }
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $parts = $line.Split(' ', 2)
  try {
    switch ($parts[0]) {
      'front' {
        $h = [NimbusFg]::GetForegroundWindow()
        $sb = New-Object System.Text.StringBuilder 512
        [void][NimbusFg]::GetWindowText($h, $sb, 512)
        $procId = [uint32]0
        [void][NimbusFg]::GetWindowThreadProcessId($h, [ref]$procId)
        $p = Get-Process -Id $procId
        Say @{ ok = $true; app = $p.ProcessName; windowTitle = $sb.ToString(); pid = [int]$procId; hwnd = [string]$h.ToInt64() }
      }
      'copy' {
        $t = 0; while ($t -lt 40 -and [NimbusFg]::AnyModifierDown()) { Start-Sleep -Milliseconds 20; $t++ }
        [NimbusFg]::CtrlKey(0x43)
        Say @{ ok = $true }
      }
      'paste' {
        $h = [IntPtr][int64]$parts[1]
        [void][NimbusFg]::SetForegroundWindow($h)
        Start-Sleep -Milliseconds 150
        $t = 0; while ($t -lt 40 -and [NimbusFg]::AnyModifierDown()) { Start-Sleep -Milliseconds 20; $t++ }
        [NimbusFg]::CtrlKey(0x56)
        Say @{ ok = $true }
      }
      'apps' {
        $names = @(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { $_.ProcessName } | Sort-Object -Unique)
        Say @{ ok = $true; apps = $names }
      }
      default { Say @{ ok = $false } }
    }
  } catch { Say @{ ok = $false } }
}
`;

class WindowsHelper {
  private child: ChildProcess | null = null;
  private buf = '';
  private queue: { resolve: (v: Record<string, unknown> | null) => void; timer: NodeJS.Timeout }[] = [];
  private ready: Promise<boolean> | null = null;

  private start(): Promise<boolean> {
    if (this.ready) return this.ready;
    const root = process.env.SystemRoot;
    const ps = root ? path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell.exe';
    const encoded = Buffer.from(WIN_HELPER, 'utf16le').toString('base64');
    this.ready = new Promise<boolean>((resolve) => {
      let child: ChildProcess;
      try {
        child = spawn(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      } catch {
        this.ready = null;
        return resolve(false);
      }
      this.child = child;
      const failTimer = setTimeout(() => resolve(false), 15000);
      child.stdout!.setEncoding('utf8');
      child.stdout!.on('data', (chunk: string) => {
        this.buf += chunk;
        let nl: number;
        while ((nl = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, nl).trim();
          this.buf = this.buf.slice(nl + 1);
          if (!line) continue;
          let msg: Record<string, unknown> | null = null;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (msg && msg.ready === true) {
            clearTimeout(failTimer);
            resolve(true);
            continue;
          }
          const next = this.queue.shift();
          if (next) {
            clearTimeout(next.timer);
            next.resolve(msg);
          }
        }
      });
      const gone = () => {
        clearTimeout(failTimer);
        resolve(false);
        this.child = null;
        this.ready = null;
        this.buf = '';
        for (const q of this.queue.splice(0)) {
          clearTimeout(q.timer);
          q.resolve(null);
        }
      };
      child.on('exit', gone);
      child.on('error', gone);
    });
    return this.ready;
  }

  /** Starts the helper ahead of the first hotkey press (PowerShell and Add-Type take a second or two). */
  warm(): void {
    void this.start();
  }

  async send(line: string, timeoutMs: number): Promise<Record<string, unknown> | null> {
    if (!(await this.start()) || !this.child?.stdin) return null;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        const i = this.queue.findIndex((q) => q.timer === timer);
        if (i >= 0) this.queue.splice(i, 1);
        // A late answer would now line up with the wrong question: start over.
        this.stop();
        resolve(null);
      }, timeoutMs);
      this.queue.push({ resolve, timer });
      this.child!.stdin!.write(`${line}\n`);
    });
  }

  stop(): void {
    try {
      this.child?.kill();
    } catch {
      /* already gone */
    }
    this.child = null;
    this.ready = null;
  }
}

// ---------------------------------------------------------------------------------------------

export interface DesktopContextReader {
  /** What is in front now. `selection` also copies the highlighted text (never in a password app or a Windows console). */
  capture(opts: { selection: boolean; timeoutMs: number }): Promise<CaptureResult>;
  /** Puts `text` on the clipboard, brings `target` back to the front and pastes. The text stays on the clipboard. */
  pasteBack(target: PasteTarget, text: string): Promise<{ ok: boolean; error?: string }>;
  /** Names of the apps with a window (Dock apps on macOS), for the app-opened trigger. */
  runningApps(): Promise<string[] | null>;
  warm(): void;
  stop(): void;
}

const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

export function createDesktopContextReader(clipboard: ClipboardLike, platform = process.platform): DesktopContextReader {
  const win = platform === 'win32' ? new WindowsHelper() : null;

  const front = async (timeoutMs: number): Promise<(Partial<DesktopContext> & { pid?: number; hwnd?: string }) | null> => {
    if (platform === 'darwin') {
      const raw = await withTimeout(osascript(MAC_FRONT, timeoutMs), timeoutMs, '');
      try {
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    }
    if (win) {
      const msg = await win.send('front', timeoutMs);
      if (!msg || msg.ok !== true) return null;
      return { app: String(msg.app || ''), windowTitle: String(msg.windowTitle || ''), pid: Number(msg.pid) || undefined, hwnd: typeof msg.hwnd === 'string' ? msg.hwnd : undefined };
    }
    return null;
  };

  const sendCopy = async (): Promise<boolean> => {
    if (platform === 'darwin') return (await withTimeout(osascript(macKeystroke('c'), 1500), 1500, '')) === 'ok';
    if (win) return (await win.send('copy', 1500))?.ok === true;
    return false;
  };

  return {
    async capture({ selection, timeoutMs }) {
      const raw = await front(timeoutMs);
      if (!raw?.app || isNimbusApp(raw.app)) return { context: null, target: null };
      let selectedText = '';
      if (selection && !isPasswordApp(raw.app) && !isConsoleApp(raw.app, platform)) {
        selectedText = await copySelectionVia(clipboard, sendCopy);
      }
      const context = sanitizeContext({ ...raw, selectedText, selection, capturedAt: new Date().toISOString() });
      const target: PasteTarget = { app: raw.app, ...(raw.pid ? { pid: raw.pid } : {}), ...(raw.hwnd ? { hwnd: raw.hwnd } : {}), at: Date.now() };
      return { context, target };
    },

    async pasteBack(target, text) {
      if (!text.trim()) return { ok: false, error: 'There is nothing to paste.' };
      if (isPasswordApp(target.app)) return { ok: false, error: `Nimbus never types into ${target.app}.` };
      if (isConsoleApp(target.app, platform)) return { ok: false, error: 'Copied. Paste it into the console yourself.' };
      if (Date.now() - target.at > 15 * 60_000) return { ok: false, error: `It has been a while since you left ${target.app}. Copied instead; paste it yourself.` };
      clipboard.writeText(text);
      if (platform === 'darwin') {
        if (!target.pid) return { ok: false, error: 'Copied. Paste it yourself.' };
        const res = await withTimeout(osascript(macKeystroke('v', target.pid), 3000), 3000, '');
        return res === 'ok' ? { ok: true } : { ok: false, error: 'Copied. Nimbus could not paste (it needs Accessibility in System Settings → Privacy & Security). Paste it yourself.' };
      }
      if (win && target.hwnd && /^\d+$/.test(target.hwnd)) {
        const res = await win.send(`paste ${target.hwnd}`, 3000);
        return res?.ok === true ? { ok: true } : { ok: false, error: 'Copied. Nimbus could not paste. Paste it yourself.' };
      }
      return { ok: false, error: 'Copied. Paste it yourself.' };
    },

    async runningApps() {
      if (platform === 'darwin') {
        const raw = await withTimeout(osascript(MAC_APPS, 4000), 4000, '');
        try {
          const list = raw ? JSON.parse(raw) : null;
          return Array.isArray(list) ? list.map(String) : null;
        } catch {
          return null;
        }
      }
      if (win) {
        const msg = await win.send('apps', 5000);
        return msg?.ok === true && Array.isArray(msg.apps) ? msg.apps.map(String) : null;
      }
      return null;
    },

    warm() {
      win?.warm();
    },

    stop() {
      win?.stop();
    },
  };
}
