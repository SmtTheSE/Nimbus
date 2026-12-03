import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The repository root, found by walking up to package.json. Works the same whether this file
 * runs from source (shared/paths.ts) or compiled (dist-node/shared/paths.js).
 */
export function projectRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (fs.existsSync(path.join(dir, 'package.json')) && path.basename(dir) !== 'dist-node') return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('Nimbus: could not find the project root (package.json)');
    dir = up;
  }
}

/** Compiled JS of a script, for processes that cannot run TypeScript (Antigravity hook, launchd runner, Electron's Node). */
export function compiledScript(name: string): string {
  return path.join(projectRoot(), 'dist-node', 'scripts', `${name}.js`);
}

/** True inside an installed build (the downloaded app), which ships no Electron dev install and no Node. */
export function isPackagedApp(): boolean {
  return !!process.versions.electron && !fs.existsSync(path.join(projectRoot(), 'node_modules', 'electron'));
}

/**
 * How to run one of Nimbus's Node scripts (the OS tools server) as a separate process. An installed
 * build runs its own Electron binary as Node, since users need not have Node; a source checkout uses
 * the `node` on PATH, as before.
 */
export function nodeRuntime(): { command: string; env: Record<string, string> } {
  return isPackagedApp() ? { command: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } } : { command: 'node', env: {} };
}
