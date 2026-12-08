#!/usr/bin/env node
/**
 * Builds the macOS live dictation helper (native/mac-dictation.swift) into dist-node/bin/nimbus-dictation,
 * one universal binary for Apple Silicon and Intel, so the app ships it ready to run and nobody needs
 * Xcode to use voice. Skipped off macOS (Windows uses its built-in speech engine through PowerShell),
 * and skipped when the source has not changed since the last build.
 *
 * Without swiftc (a Mac with no Xcode tools) the build goes on and Nimbus compiles the helper on first
 * use if it can. Set NIMBUS_REQUIRE_DICTATION_HELPER=1 to make that a hard error (release builds).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'native', 'mac-dictation.swift');
const outDir = path.join(root, 'dist-node', 'bin');
const out = path.join(outDir, 'nimbus-dictation');
const stamp = `${out}.sha256`;
const required = process.env.NIMBUS_REQUIRE_DICTATION_HELPER === '1';

if (process.platform !== 'darwin') process.exit(0);

const hash = crypto.createHash('sha256').update(fs.readFileSync(src)).digest('hex');
if (fs.existsSync(out) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === hash) process.exit(0);

fs.mkdirSync(outDir, { recursive: true });
const slices = [];
try {
  for (const arch of ['arm64', 'x86_64']) {
    const slice = `${out}.${arch}.tmp`;
    execFileSync('/usr/bin/swiftc', ['-swift-version', '5', '-O', '-target', `${arch}-apple-macos11`, src, '-o', slice], {
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: 180_000,
    });
    slices.push(slice);
  }
  execFileSync('/usr/bin/lipo', ['-create', ...slices, '-output', out]);
  fs.chmodSync(out, 0o755);
  fs.writeFileSync(stamp, `${hash}\n`);
  console.log('  • built dist-node/bin/nimbus-dictation (macOS live dictation)');
} catch (err) {
  fs.rmSync(out, { force: true });
  const why = err instanceof Error ? (err.stderr ? String(err.stderr).trim() : err.message) : String(err);
  if (required) {
    console.error(`Could not build the macOS dictation helper:\n${why}`);
    process.exit(1);
  }
  console.warn(`  • skipped the macOS dictation helper (no Swift compiler?): ${why.split('\n')[0]}`);
} finally {
  for (const s of slices) fs.rmSync(s, { force: true });
}
