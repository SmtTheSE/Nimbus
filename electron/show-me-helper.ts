/**
 * macOS helper for Show me: a second, Dock-less Nimbus process that only draws the guide and its
 * step card. Clicking a window activates its app, and macOS then switches to the Space where that
 * app's other windows are, so a card in the main process would pull you out of a full-screen app.
 * This process has no other windows, so a click on the card stays where you are.
 *
 * Started by electron/show-me-overlay.ts with --nimbus-showme-helper; talks JSON lines over stdio.
 */
import path from 'node:path';
import readline from 'node:readline';
import { app } from 'electron';
import { createGuideWindows, type GuideWindows } from './show-me-windows.ts';

app.setPath('userData', path.join(app.getPath('temp'), 'nimbus-show-me-helper'));
const send = (m: Record<string, unknown>) => {
  try {
    process.stdout.write(`${JSON.stringify(m)}\n`);
  } catch {
    /* the app is gone; stdin closing quits us */
  }
};

let windows: GuideWindows | null = null;
// Keep running with no windows between guides; the app ends it
app.on('window-all-closed', () => {});

void app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock?.hide();
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('close', () => app.quit());
  rl.on('line', (line) => {
    let m: Record<string, any>;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    if (m.t === 'open') {
      windows?.close();
      const id = m.id;
      windows = createGuideWindows({
        face: String(m.face || ''),
        bounds: m.bounds,
        area: m.area,
        onAction: (action) => send({ t: 'action', id, action }),
        onReady: () => send({ t: 'ready', id }),
      });
    } else if (m.t === 'guide') windows?.guide(m.step);
    else if (m.t === 'hideGuide') windows?.hideGuide();
    else if (m.t === 'card') windows?.card(m.state, m.target ?? null);
    else if (m.t === 'close') {
      windows?.close();
      windows = null;
    }
  });
  send({ t: 'hello' });
});
