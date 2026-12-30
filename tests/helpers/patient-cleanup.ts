import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

/**
 * Loaded before every test file (npm run test:bot). A store or a bot may still be saving when a test
 * deletes its temporary folder, which then fails with ENOTEMPTY on a slow computer: deleting tries again
 * for a moment instead.
 */
const patient = <T extends object | undefined>(options: T) => ({ maxRetries: 10, retryDelay: 50, ...options });

const rm = fs.promises.rm;
fs.promises.rm = (target, options) => rm(target, patient(options));
const rmSync = fs.rmSync;
fs.rmSync = (target, options) => rmSync(target, patient(options));
syncBuiltinESMExports();
