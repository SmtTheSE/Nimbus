/**
 * Reads what is under the pointer for Point and ask: the windows on screen, front to back, and the thing
 * at one spot as its app describes it. One helper process while pointing (osascript on macOS, PowerShell on
 * Windows), one JSON line each way. It only reads. Without Accessibility on macOS whole windows still work.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import type { ScreenThing, ScreenWindow } from '../shared/point.ts';

export const MAC_PROBE = `
ObjC.import('AppKit'); ObjC.import('CoreGraphics'); ObjC.import('ApplicationServices');
ObjC.bindFunction('AXUIElementCreateApplication', ['id', ['int']]);
ObjC.bindFunction('AXUIElementSetMessagingTimeout', ['int', ['id', 'float']]);
ObjC.bindFunction('AXUIElementCopyElementAtPosition', ['int', ['id', 'float', 'float', 'id *']]);
ObjC.bindFunction('AXUIElementCopyAttributeValue', ['int', ['id', 'id', 'id *']]);
ObjC.bindFunction('CFCopyDescription', ['id', ['id']]);
ObjC.bindFunction('CGWindowListCopyWindowInfo', ['id', ['uint32', 'uint32']]);
function say(o) { $.NSFileHandle.fileHandleWithStandardOutput.writeData($(JSON.stringify(o) + '\\n').dataUsingEncoding(4)); }
function attr(el, name) { var r = Ref(); return $.AXUIElementCopyAttributeValue(el, $(name), r) === 0 ? r[0] : null; }
function str(el, name) { var v = attr(el, name); if (!v) return ''; try { var s = ObjC.unwrap(v); return typeof s === 'string' ? s : ''; } catch (e) { return ''; } }
function frame(el) {
  var v = attr(el, 'AXFrame'); if (!v) return null;
  var m = /x:(-?[\\d.]+) y:(-?[\\d.]+) w:([\\d.]+) h:([\\d.]+)/.exec(ObjC.unwrap($.CFCopyDescription(v)) || '');
  return m ? { x: +m[1], y: +m[2], width: +m[3], height: +m[4] } : null;
}
function windows() {
  var list = ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1 | 16, 0)) || []; var out = [];
  for (var i = 0; i < list.length; i++) {
    var w = list[i]; var b = w.kCGWindowBounds;
    if (w.kCGWindowLayer !== 0 || !b || w.kCGWindowAlpha === 0) continue;
    out.push({ pid: w.kCGWindowOwnerPID, id: String(w.kCGWindowNumber), app: w.kCGWindowOwnerName || '', title: w.kCGWindowName || '', rect: { x: b.X, y: b.Y, width: b.Width, height: b.Height } });
  }
  return out;
}
function at(pid, x, y) {
  var app = $.AXUIElementCreateApplication(pid); $.AXUIElementSetMessagingTimeout(app, 0.35);
  var r = Ref(); if ($.AXUIElementCopyElementAtPosition(app, x, y, r) !== 0) return [];
  var el = r[0]; var out = [];
  for (var i = 0; el && i < 12; i++) {
    var role = str(el, 'AXRole'); if (role === 'AXWindow' || role === 'AXApplication') break;
    var f = frame(el); var secret = str(el, 'AXSubrole') === 'AXSecureTextField';
    if (f) out.push({ rect: f, secret: secret, text: secret ? '' : (str(el, 'AXValue') || str(el, 'AXTitle') || str(el, 'AXDescription')).slice(0, 6000) });
    el = attr(el, 'AXParent');
  }
  return out;
}
function appPath(pid) { var a = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid); try { return ObjC.unwrap(a.bundleURL.path) || ''; } catch (e) { return ''; } }
function run() {
  var input = $.NSFileHandle.fileHandleWithStandardInput; var buf = '';
  say({ ready: true });
  while (true) {
    var d = input.availableData; if (d.length === 0 || d.length == 0) return;
    buf += ObjC.unwrap($.NSString.alloc.initWithDataEncoding(d, 4)) || '';
    var nl;
    while ((nl = buf.indexOf('\\n')) >= 0) {
      var q; var line = buf.slice(0, nl); buf = buf.slice(nl + 1);
      try {
        q = JSON.parse(line);
        if (q.t === 'windows') say({ n: q.n, v: windows() });
        else if (q.t === 'at') say({ n: q.n, v: at(q.pid, q.x, q.y) });
        else if (q.t === 'path') say({ n: q.n, v: appPath(q.pid) });
        else say({ n: q.n, v: null });
      } catch (e) { say({ n: q ? q.n : 0, v: null }); }
    }
  }
}`;

/** Physical pixels here: electron/point.ts turns them into screen points. */
export const WIN_PROBE = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
Add-Type @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class NimbusPt {
  public delegate bool Cb(IntPtr h, IntPtr p);
  public struct R { public int L, T, Ri, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool EnumWindows(Cb c, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out R r, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  public static List<object[]> All() {
    var l = new List<object[]>();
    EnumWindows((h, p) => {
      int cloaked; R r; uint pid;
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return true;
      var s = new StringBuilder(512); GetWindowText(h, s, 512);
      if (s.Length == 0) return true;
      GetWindowThreadProcessId(h, out pid);
      l.Add(new object[] { (int)pid, h.ToInt64().ToString(), s.ToString(), r.L, r.T, r.Ri - r.L, r.B - r.T });
      return true;
    }, IntPtr.Zero);
    return l;
  }
}
"@
[void][NimbusPt]::SetProcessDpiAwarenessContext([IntPtr](-4))
function Say($o) { [Console]::Out.WriteLine((ConvertTo-Json -InputObject $o -Compress -Depth 6)); [Console]::Out.Flush() }
function Find($id, $x, $y) {
  $el = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr][int64]$id)
  $walk = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $out = @(); $deep = 0; $until = [DateTime]::UtcNow.AddMilliseconds(350)
  while ($el -and $deep -lt 14) {
    $next = $null; $c = $walk.GetFirstChild($el)
    while ($c -and [DateTime]::UtcNow -lt $until) {
      $r = $c.Current.BoundingRectangle
      if (-not $r.IsEmpty -and $r.Contains($x, $y)) { $next = $c; break }
      $c = $walk.GetNextSibling($c)
    }
    if (-not $next) { break }
    $i = $next.Current; $r = $i.BoundingRectangle; $text = ''
    if (-not $i.IsPassword) { $text = [string]$i.Name; $v = $null; if ($next.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$v) -and $v.Current.Value) { $text = [string]$v.Current.Value } }
    if ($text.Length -gt 6000) { $text = $text.Substring(0, 6000) }
    $out = @(@{ rect = @{ x = $r.X; y = $r.Y; width = $r.Width; height = $r.Height }; secret = [bool]$i.IsPassword; text = $text }) + $out
    $el = $next; $deep++
  }
  return ,$out
}
Say @{ ready = $true }
while ($true) {
  $line = [Console]::In.ReadLine(); if ($line -eq $null) { break }
  $q = $null
  try {
    $q = $line | ConvertFrom-Json
    if ($q.t -eq 'windows') {
      $v = @(); foreach ($w in [NimbusPt]::All()) { $p = Get-Process -Id $w[0]; $v += @{ pid = $w[0]; id = $w[1]; title = $w[2]; app = [string]$p.ProcessName; rect = @{ x = $w[3]; y = $w[4]; width = $w[5]; height = $w[6] } } }
      Say @{ n = $q.n; v = $v }
    }
    elseif ($q.t -eq 'at') { $f = Find $q.id $q.x $q.y; Say @{ n = $q.n; v = @($f) } }
    elseif ($q.t -eq 'path') { Say @{ n = $q.n; v = [string](Get-Process -Id $q.pid).Path } }
    else { Say @{ n = $q.n; v = $null } }
  } catch { Say @{ n = $q.n; v = $null } }
}
`;

export interface PointProbe {
  windows(): Promise<ScreenWindow[]>;
  at(window: ScreenWindow, x: number, y: number): Promise<ScreenThing[]>;
  appPath(pid: number): Promise<string>;
  stop(): void;
}

const isRect = (r: unknown): boolean => Boolean(r) && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite((r as Record<string, unknown>)[k]));

export function createPointProbe(platform: NodeJS.Platform = process.platform): PointProbe | null {
  let child: ChildProcess;
  try {
    if (platform === 'darwin') child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', MAC_PROBE], { stdio: ['pipe', 'pipe', 'ignore'] });
    else if (platform === 'win32') {
      const ps = process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell.exe';
      child = spawn(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(WIN_PROBE, 'utf16le').toString('base64')], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    } else return null;
  } catch {
    return null;
  }
  let n = 0;
  let gone = false;
  let buf = '';
  const waiting = new Map<number, (v: unknown) => void>();
  const end = (): void => {
    gone = true;
    for (const done of waiting.values()) done(null);
    waiting.clear();
  };
  child.on('error', end);
  child.on('exit', end);
  child.stdin!.on('error', end);
  child.stdout!.setEncoding('utf8');
  child.stdout!.on('data', (chunk: string) => {
    buf += chunk;
    for (let nl = buf.indexOf('\n'); nl >= 0; nl = buf.indexOf('\n')) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      try {
        const m = JSON.parse(line) as { n?: number; v?: unknown };
        if (m.n) waiting.get(m.n)?.(m.v);
      } catch {
        /* not one of ours */
      }
    }
  });
  const ask = (q: Record<string, unknown>, ms: number): Promise<unknown> =>
    new Promise((resolve) => {
      if (gone) return resolve(null);
      const id = ++n;
      const done = (v: unknown): void => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve(v);
      };
      const timer = setTimeout(() => done(null), ms);
      waiting.set(id, done);
      child.stdin!.write(`${JSON.stringify({ ...q, n: id })}\n`);
    });
  return {
    // The first answer also waits for the helper to start: a few seconds on Windows
    windows: async () => ((await ask({ t: 'windows' }, 8000)) as ScreenWindow[] | null ?? []).filter((w) => w && isRect(w.rect) && typeof w.app === 'string'),
    at: async (w, x, y) => ((await ask({ t: 'at', pid: w.pid, id: w.id, x, y }, 900)) as ScreenThing[] | null ?? []).filter((t) => t && isRect(t.rect)),
    appPath: async (pid) => String((await ask({ t: 'path', pid }, 1500)) ?? ''),
    stop: () => {
      child.kill();
      end();
    },
  };
}
