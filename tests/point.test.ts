// Point and ask: what a hover would take, what is never pictured, and what the overlay page may say.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_POINT_SHORTCUT, POINT_SHORTCUTS, cropFor, isDrag, pictureName, pointAction, pointContext, pointPage, showsPassword, targetAt, windowAt, type ScreenWindow } from '../shared/point.ts';
import { SHOW_ME_SHORTCUTS } from '../shared/show-me.ts';
import { WIN_PROBE, createPointProbe } from '../backend/point-probe.ts';

const win = (app: string, x: number, y: number, width: number, height: number, pid = 1): ScreenWindow => ({ pid, id: app, app, title: `${app} window`, rect: { x, y, width, height } });
const r = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

test('the front window counts; Nimbus and slivers are looked through', () => {
  const all = [win('Nimbus', 0, 0, 500, 500, 9), win('Bar', 0, 0, 500, 20), win('Safari', 0, 0, 400, 400), win('Mail', 0, 0, 1000, 800)];
  assert.equal(windowAt(all, 10, 10)?.app, 'Safari');
  assert.equal(windowAt(all, 600, 600)?.app, 'Mail');
  assert.equal(windowAt(all, 2000, 10), null);
  assert.equal(windowAt(all, 10, 10, [1]), null);
});

test('the smallest thing that means something is taken, else the window', () => {
  const w = win('Safari', 100, 100, 800, 600);
  const chain = [{ rect: r(300, 300, 4, 4), text: 'dot' }, { rect: r(280, 280, 200, 60), text: ' Buy now ' }, { rect: r(100, 100, 800, 590) }];
  assert.deepEqual(targetAt(w, chain, 301, 301), { window: w, rect: r(280, 280, 200, 60), whole: false, text: 'Buy now' });
  assert.equal(targetAt(w, [chain[2]], 301, 301).whole, true);
  assert.equal(targetAt(w, [], 301, 301).whole, true, 'without Accessibility the window still works');
  assert.deepEqual(targetAt(w, [{ rect: r(0, 200, 300, 100) }], 150, 250).rect, r(100, 200, 200, 100), 'cut to its window');
});

test('passwords are never pictured', () => {
  const vault = win('1Password', 0, 0, 300, 300);
  assert.equal(targetAt(vault, [], 10, 10).blocked, 'password');
  assert.equal(targetAt(win('Safari', 0, 0, 800, 600), [{ rect: r(10, 10, 200, 30), secret: true }], 20, 20).blocked, 'password');
  assert.equal(showsPassword([vault, win('Mail', 0, 0, 1000, 800)], r(200, 200, 400, 400)), true);
  assert.equal(showsPassword([win('Mail', 0, 0, 1000, 800), vault], r(200, 200, 400, 400)), false, 'covered by another window');
  assert.equal(showsPassword([vault], r(400, 400, 100, 100)), false);
  assert.equal(pointContext(vault, 'secret')?.selectedText, undefined);
});

test('crops stay on their display, also on a second one', () => {
  assert.deepEqual(cropFor(r(1500, 50, 200, 100), r(1440, 0, 1920, 1080)), r(60, 50, 200, 100));
  assert.deepEqual(cropFor(r(1400, 50, 200, 100), r(1440, 0, 1920, 1080)), r(0, 50, 160, 100));
  assert.equal(cropFor(r(0, 0, 100, 100), r(1440, 0, 1920, 1080)), null);
  assert.equal(isDrag(r(0, 0, 3, 40)), false);
  assert.equal(isDrag(r(0, 0, 40, 40)), true);
});

test('the overlay page can only say three things', () => {
  assert.deepEqual(pointAction('nimbus-point:click?12,30'), { kind: 'click', x: 12, y: 30 });
  assert.deepEqual(pointAction('nimbus-point:box?1,2,30,40'), { kind: 'box', rect: r(1, 2, 30, 40) });
  assert.deepEqual(pointAction('nimbus-point:cancel'), { kind: 'cancel' });
  for (const bad of ['https://x.com', 'nimbus-point:click', 'nimbus-point:click?1', 'nimbus-point:box?1,2', 'nimbus-point:click?1,-', 'nimbus-point:run?1,2']) assert.equal(pointAction(bad), null, bad);
  assert.doesNotMatch(pointPage('red;}</style><script>'), /red;/);
  assert.doesNotMatch(pointPage('#ff5a8a'), /innerHTML/, 'window titles are text, never markup');
});

test('names that work as files, and keys nothing else uses', () => {
  assert.equal(pictureName('Safari', 'A/B: "C" [1], x?'), 'Safari - A B C 1 x');
  assert.equal(pictureName('', '...'), 'Screen');
  assert.ok(!POINT_SHORTCUTS.some((k) => (SHOW_ME_SHORTCUTS as readonly string[]).includes(k)));
  assert.notEqual(DEFAULT_POINT_SHORTCUT, 'Control+Alt+P', 'pauses teaching on Windows');
});

test('the Windows helper fits on a command line', () => assert.ok(Buffer.from(WIN_PROBE, 'utf16le').toString('base64').length < 32_000));

test('the screen reader starts and answers', { skip: !['darwin', 'win32'].includes(process.platform) }, async () => {
  const probe = createPointProbe()!;
  try {
    const windows = await probe.windows();
    assert.ok(Array.isArray(windows));
    for (const w of windows) assert.ok(w.app && w.rect.width >= 0);
    assert.match(await probe.appPath(process.pid), process.platform === 'win32' ? /\.exe$/i : /^$|\//);
  } finally {
    probe.stop();
  }
});

test('it is offered in the ask bar, Studio, the tray and Settings', () => {
  const read = (f: string) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(read('src/components/FloatingMascotApp.tsx'), /pointAtScreen\?\.\('bar'\)/);
  assert.match(read('src/components/Composer.tsx'), /Point at the screen/);
  assert.match(read('electron/main.ts'), /Point at Something/);
  assert.match(read('src/components/settings/DesktopRows.tsx'), /pointShortcut: value/);
});
