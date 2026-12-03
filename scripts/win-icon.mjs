// Packs build/icon.png into build/icon.ico (PNG images inside an ICO container).
// electron-builder uses it for the Windows Start menu, taskbar and Installed apps icon.
// Run after scripts/make-icon.mjs: node scripts/win-icon.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SIZES = [16, 24, 32, 48, 64, 128, 256];

/** ICO directory plus one PNG payload per size. Sizes of 256 are stored as 0, per the ICO spec. */
export function pngsToIco(pngs) {
  const count = pngs.length;
  const headerLen = 6 + count * 16;
  const dir = Buffer.alloc(6);
  dir.writeUInt16LE(0, 0);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(count, 4);
  const entries = [];
  let offset = headerLen;
  for (const { size, buf } of pngs) {
    const entry = Buffer.alloc(16);
    const dim = size >= 256 ? 0 : size;
    entry.writeUInt8(dim, 0);
    entry.writeUInt8(dim, 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(buf.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += buf.length;
  }
  return Buffer.concat([dir, ...entries, ...pngs.map((p) => p.buf)]);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const src = path.join(root, 'build', 'icon.png');
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'nimbus-ico-'));
  try {
    const pngs = SIZES.map((size) => {
      const out = path.join(tmp, `${size}.png`);
      execFileSync('sips', ['-z', String(size), String(size), src, '--out', out], { stdio: 'ignore' });
      return { size, buf: readFileSync(out) };
    });
    const ico = pngsToIco(pngs);
    const dest = path.join(root, 'build', 'icon.ico');
    writeFileSync(dest, ico);
    console.log(`wrote ${dest} (${ico.length} bytes)`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
