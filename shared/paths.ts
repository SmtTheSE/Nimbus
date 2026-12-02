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
