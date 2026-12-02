import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 2 * 1024 * 1024;

export type LogLevel = 'info' | 'warn' | 'error';
export type LogData = Record<string, unknown>;

/**
 * Tiny JSON-lines logger for the bot. One line per event, rotated at 2 MB (keeps one old file).
 * Never logs prompt or reply text, only ids, timings, kinds and token counts.
 */
export class BotLogger {
  filePath: string;
  private _ready: boolean;

  constructor(filePath: string) {
    this.filePath = filePath;
    this._ready = false;
  }

  private _write(level: LogLevel, msg: string, data: LogData): void {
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

  info(msg: string, data: LogData = {}): void {
    this._write('info', msg, data);
  }

  warn(msg: string, data: LogData = {}): void {
    this._write('warn', msg, data);
  }

  error(msg: string, data: LogData = {}): void {
    this._write('error', msg, data);
  }
}
