import fs from 'node:fs';
import path from 'node:path';
import type { RemoteSession } from './core.ts';
import { renameRetryingSync } from '../durable-file.ts';

/** What the phone remote keeps between launches. Holds secrets, so the file is 0600 and never logged. */
/** One message to the phone: text (with Approve/Deny when asked; `pause` waits a moment first), or a file sent as a document. */
export type OutboxItem = { text: string; askApproval: boolean; foldAt?: number; pause?: boolean; doc?: undefined } | { doc: string; name: string; caption?: string; photo?: boolean };

export interface RemoteConfig {
  telegram?: {
    token: string;
    /** The one chat that may control Nimbus, set when it sends the pairing code. */
    chatId?: number;
    chatName?: string;
    code?: string;
    session?: RemoteSession;
    /** Messages not yet delivered to the phone, kept so a restart or a failed send loses none. */
    outbox?: OutboxItem[];
  };
  imessage?: {
    /** The iMessage addresses signed in on this Mac when pairing began: where the code is texted, and how your own chat is recognised. */
    addresses: string[];
    /** The newest message already looked at. */
    last: number;
    code?: string;
    codeUntil?: number;
    /** The one chat that may control Nimbus, set when it texts the pairing code. */
    chat?: string;
    handle?: string;
    /** You text yourself: the phone and this Mac use the same Apple Account. */
    self?: boolean;
    session?: RemoteSession;
    outbox?: OutboxItem[];
    /** The step this phone was last asked to allow, and the number its yes must carry in your own chat. */
    asked?: { what: string; code: string };
  };
  wifi?: {
    on: boolean;
    /** 32 random bytes, hex: in the QR code's #fragment, sent back as a Bearer token. */
    key: string;
    port?: number;
    session?: RemoteSession;
  };
  voice?: {
    /** User's Google AI Studio API key (free tier). Kept in 0600 config, never logged or sent to the phone. */
    apiKey: string;
    /** Random relay room id carried in the Telegram Mini App URL. */
    relayId: string;
    /** 256-bit random secret proving this computer owns the relay room; only its hash goes to Cloudflare. */
    relaySecret: string;
    /** True once the relay secret hash has been registered with the Worker. */
    relayRegistered?: boolean;
  };
}

export class RemoteConfigFile {
  readonly file: string;
  private cache: RemoteConfig | null = null;
  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'remote-phone.json');
  }

  read(): RemoteConfig {
    if (this.cache) return this.cache;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.cache = raw && typeof raw === 'object' ? (raw as RemoteConfig) : {};
    } catch {
      this.cache = {};
    }
    return this.cache;
  }

  update(fn: (c: RemoteConfig) => RemoteConfig): RemoteConfig {
    const next = fn(this.read());
    this.cache = next;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameRetryingSync(tmp, this.file);
    try {
      fs.chmodSync(this.file, 0o600);
    } catch {
      /* Windows */
    }
    return next;
  }
}
