import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DWELL_MS, GuideProgress, MAX_STEPS, ShowMeError, doItPrompt, overlayPage, parseShowMe, plainCloudSvg, toPoints } from '../shared/show-me.ts';

test('parseShowMe accepts clean steps and fills the title', () => {
  const r = parseShowMe({ steps: [{ x: 100.4, y: 50, label: '  Click   Share ', hint: 'top right' }] });
  assert.equal(r.title, 'Click Share');
  assert.equal(r.space, 'screenshot');
  assert.deepEqual(r.steps[0], { x: 100, y: 50, label: 'Click Share', hint: 'top right' });
});

test('parseShowMe refuses empty, too many, off-screen or unlabeled steps', () => {
  assert.throws(() => parseShowMe({ steps: [] }), ShowMeError);
  assert.throws(() => parseShowMe({ steps: Array.from({ length: MAX_STEPS + 1 }, () => ({ x: 1, y: 1, label: 'a' })) }), /at most/);
  assert.throws(() => parseShowMe({ steps: [{ x: -4, y: 1, label: 'a' }] }), /x and y/);
  assert.throws(() => parseShowMe({ steps: [{ x: 1, y: 1, label: '  ' }] }), /label/);
});

test('labels lose markup and control characters and are cut short', () => {
  const r = parseShowMe({ steps: [{ x: 1, y: 1, label: `<img src=x onerror=alert(1)>Go\u0007${'x'.repeat(200)}` }] });
  assert.ok(!/[<>\u0007]/.test(r.steps[0].label));
  assert.ok(r.steps[0].label.length <= 80);
});

test('screenshot pixels become points by the display scale', () => {
  assert.deepEqual(toPoints({ x: 400, y: 300, label: 'a' }, 'screenshot', 2), { x: 200, y: 150 });
  assert.deepEqual(toPoints({ x: 400, y: 300, label: 'a' }, 'points', 2), { x: 400, y: 300 });
});

test('a step counts once the pointer rests on it and moves on, not on a pass-over', () => {
  const g = new GuideProgress(2);
  const t = { x: 100, y: 100 };
  assert.equal(g.pointer({ x: 102, y: 101 }, t, 0), false);
  assert.equal(g.pointer({ x: 300, y: 300 }, t, DWELL_MS - 100), false, 'too quick: just passing');
  assert.equal(g.index, 0);
  g.pointer({ x: 100, y: 100 }, t, 1000);
  g.pointer({ x: 101, y: 100 }, t, 1000 + DWELL_MS);
  assert.equal(g.pointer({ x: 400, y: 400 }, t, 1000 + DWELL_MS + 50), true);
  assert.equal(g.index, 1);
  g.back();
  assert.equal(g.index, 0);
  g.next();
  g.next();
  assert.equal(g.finished, true);
});

test('Do it for me hands the remaining steps to the bot', () => {
  const r = parseShowMe({ title: 'Share it', steps: [{ x: 1, y: 1, label: 'Open File' }, { x: 2, y: 2, label: 'Click Share', hint: 'blue' }] });
  const p = doItPrompt(r, 1);
  assert.match(p, /Share it/);
  assert.match(p, /1\. Click Share \(blue\)/);
  assert.ok(!p.includes('Open File'));
  assert.match(p, /fresh screenshot/);
});

test('the overlay page is locked down and respects reduced motion', () => {
  const html = overlayPage(plainCloudSvg('#ff0000'));
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.match(html, /prefers-reduced-motion: reduce/);
  assert.ok(!/transition:[^;}]*\b(left|top|width|height)\b/.test(html), 'only transform/opacity animate');
  assert.match(plainCloudSvg('red;x'), /#3186ff/, 'bad colours fall back');
});

test('the bot is told about os_show_me and it needs no approval', () => {
  const mcp = readFileSync('mcp-server/os-control-mcp.mjs', 'utf8');
  assert.match(mcp, /'os_show_me'/);
  assert.match(readFileSync('mcp-server/tool-risk.mjs', 'utf8'), /'os_show_me'/);
  assert.match(readFileSync('backend/antigravity-bot/approvals.ts', 'utf8'), /HARMLESS_NIMBUS_TOOLS[^\n]*'os_show_me'/);
  assert.match(readFileSync('backend/antigravity-bot/persona.ts', 'utf8'), /os_show_me/);
});

test('"show me" and "where is" questions get the Show me note, other messages do not', async () => {
  const { asksToBeShown, SHOW_ME_TOOL_NOTE } = await import('../shared/show-me.ts');
  for (const t of ['show me how to turn night shift in system setting', "where's the share button", 'How do I turn on Night Shift?', 'where is dark mode in settings']) assert.ok(asksToBeShown(t), t);
  for (const t of ['write a poem about rain', 'remind me at 5pm', 'summarize this doc']) assert.ok(!asksToBeShown(t), t);
  assert.match(SHOW_ME_TOOL_NOTE, /os_show_me/);
  assert.match(readFileSync('backend/orchestrator.ts', 'utf8'), /asksToBeShown\(prompt\)\) effectivePrompt = `\$\{effectivePrompt\}/);
});

test('Show me windows are macOS panels drawn by a Dock-less helper, so they work over full-screen apps', () => {
  const win = readFileSync('electron/show-me-windows.ts', 'utf8');
  assert.match(win, /process\.platform === 'darwin' \? \{ type: 'panel' \}/);
  assert.match(win, /visibleOnFullScreen: true/);
  assert.match(win, /focusable: false/);
  const helper = readFileSync('electron/show-me-helper.ts', 'utf8');
  assert.match(helper, /app\.dock\?\.hide\(\)/);
  const host = readFileSync('electron/show-me-overlay.ts', 'utf8');
  assert.match(host, /process\.platform === 'darwin' \? createHelperHost\(\) : null/);
  assert.match(host, /if \(!c\) return createGuideWindows\(opts\)/, 'falls back to in-process windows');
  const entry = readFileSync('electron/entry.ts', 'utf8');
  assert.match(entry, /--nimbus-showme-helper/);
  assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).main, 'dist-node/electron/entry.js');
});

test('the step card only reacts to its own four links', async () => {
  const { cardAction } = await import('../shared/show-me.ts');
  assert.equal(cardAction('nimbus-showme://next'), 'next');
  assert.equal(cardAction('nimbus-showme://do/'), 'do');
  assert.equal(cardAction('nimbus-showme://rm-rf'), null);
  assert.equal(cardAction('https://evil.example/next'), null);
});

test('the step card sits bottom-right, and moves left when the spot is under it', async () => {
  const { cardPosition, CARD_WIDTH } = await import('../shared/show-me.ts');
  const area = { x: 0, y: 25, width: 1440, height: 875 };
  const r = cardPosition(area, 130, { x: 300, y: 200 });
  assert.deepEqual(r, { x: 1440 - CARD_WIDTH - 20, y: 25 + 875 - 130 - 20 });
  assert.equal(cardPosition(area, 130, { x: 1300, y: 860 }).x, 20);
});

test('the card page is locked down, themed and calm', async () => {
  const { cardPage } = await import('../shared/show-me.ts');
  const html = cardPage();
  assert.match(html, /default-src 'none'/);
  assert.match(html, /prefers-color-scheme: dark/);
  assert.match(html, /prefers-reduced-motion: reduce/);
  for (const a of ['next', 'back', 'stop', 'do']) assert.match(html, new RegExp(`href="nimbus-showme://${a}"`));
  assert.ok(!/innerHTML = s\.(label|hint|title)/.test(html), 'bot text is set with textContent');
});

test('the Show me key has its own default and turns what you type into a request to point', async () => {
  const { DEFAULT_SHOW_ME_SHORTCUT, SHOW_ME_SHORTCUTS, showMePrompt } = await import('../shared/show-me.ts');
  assert.equal(DEFAULT_SHOW_ME_SHORTCUT, 'Control+Alt+H');
  assert.ok(!SHOW_ME_SHORTCUTS.some((k) => /CommandOrControl\+I$/.test(k)), 'never ⌘I');
  assert.equal(showMePrompt('how to turn on Night Shift'), 'Show me how to turn on Night Shift');
  assert.equal(showMePrompt('where the share button is'), 'Show me where the share button is');
  assert.equal(showMePrompt('Show me dark mode'), 'Show me dark mode');
  assert.equal(showMePrompt('   '), '');
  const main = readFileSync('electron/main.ts', 'utf8');
  assert.match(main, /globalShortcut\.register\(showMeAccel, \(\) => void summonWithContext\(false, 'showme'\)\)/);
  assert.match(readFileSync('src/components/FloatingMascotApp.tsx', 'utf8'), /showMeMode && !action \? showMePrompt\(trimmed\)/);
});
