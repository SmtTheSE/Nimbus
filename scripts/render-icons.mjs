// Renders assets/tray.svg and build/icon.svg to the PNGs Nimbus loads at runtime.
// Run with: ./node_modules/.bin/electron scripts/render-icons.mjs
import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const jobs = [
  ['assets/tray.svg', 'assets/tray.png', 18], ['assets/tray.svg', 'assets/tray@2x.png', 36],
  ['assets/tray.svg', 'assets/tray-win.png', 16], ['assets/tray.svg', 'assets/tray-win@2x.png', 32],
  ['build/icon.svg', 'assets/icon.png', 512], ['assets/tray.svg', 'assets/favicon.png', 180],
];

app.dock?.hide();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  for (const [src, out, size] of jobs) {
    const svg = readFileSync(path.join(root, src), 'utf8');
    const dataUrl = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${size};
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, ${size}, ${size}); resolve(c.toDataURL('image/png')); };
      img.onerror = () => reject(new Error('could not load ${src}'));
      img.src = 'data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}';
    })`);
    writeFileSync(path.join(root, out), Buffer.from(dataUrl.split(',')[1], 'base64'));
    console.log('wrote', out, size);
  }
  app.quit();
});
