import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Tiny JSON-lines logger for the bot. One line per event, rotated at 2 MB (keeps one old file).
 * Never logs prompt or reply text, only ids, timings, kinds and token counts.
 */
export class BotLogger {
  constructor(filePath) {
    this.filePath = filePath;
    this._ready = false;
  }

  _write(level, msg, data) {
    try {
      if (!this._ready) {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        this._ready = true;
      }
      try {
        if (fs.statSync(this.filePath).size > MAX_BYTES) fs.renameSync(this.filePath, `${this.filePath}.1`);
      } catch {
        // no file yet
      }
      fs.appendFileSync(this.filePath, JSON.stringify({ t: new Date().toISOString(), level, msg, ...data }) + '\n');
    } catch {
      // logging must never break the bot
    }
    if (level !== 'info' && process.env.NIMBUS_BOT_DEBUG !== '0') console.warn(`[antigravity-bot] ${msg}`, data || '');
  }

  info(msg, data = {}) {
    this._write('info', msg, data);
  }

  warn(msg, data = {}) {
    this._write('warn', msg, data);
  }

  error(msg, data = {}) {
    this._write('error', msg, data);
  }
}
