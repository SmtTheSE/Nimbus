import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import type { Sealer } from './google-accounts.ts';

/**
 * The key that seals Nimbus's saved accounts (Google accounts, the vault) on a Mac.
 *
 * Electron's safeStorage keeps its key in the login keychain, locked to the exact build that made it.
 * Nimbus is not signed with an Apple team, so every update is a new build to the keychain: macOS asks
 * again, and until someone answers, every saved Google account looks gone. Nimbus's own key is kept in
 * the login keychain by macOS's `security` tool instead, which reads it back for any Nimbus build
 * without asking. Data sealed the old way is still opened with safeStorage once, then sealed again with
 * this key. Windows and Linux keep safeStorage: there the key belongs to the user, not to one build.
 */

const SERVICE = 'Nimbus Data Key';
const ACCOUNT = 'nimbus';
const PREFIX = Buffer.from('nk1');
const SECURITY = '/usr/bin/security';
/** What `security` answers when the key was never made (errSecItemNotFound). */
const NOT_FOUND = 44;

export interface KeyStore {
  get(): string | null;
  set(hex: string): boolean;
}

type Run = (cmd: string, args: string[], input?: string) => { status: number | null; stdout: string };

const defaultRun: Run = (cmd, args, input) => {
  const r = spawnSync(cmd, args, { input, encoding: 'utf8', timeout: 15_000 });
  return { status: r.status, stdout: String(r.stdout || '') };
};

/** The login keychain through `security`. The key goes in on stdin, never on a command line. */
export function macKeyStore(run: Run = defaultRun): KeyStore {
  return {
    get() {
      const r = run(SECURITY, ['find-generic-password', '-s', SERVICE, '-a', ACCOUNT, '-w']);
      // A locked keychain is not a missing key: making a new one would replace the key and lose every saved account
      if (r.status !== 0 && r.status !== NOT_FOUND) throw new Error('The keychain could not be read.');
      const hex = r.status === 0 ? r.stdout.trim() : '';
      return /^[0-9a-f]{64}$/.test(hex) ? hex : null;
    },
    set(hex) {
      const r = run(SECURITY, ['-i'], `add-generic-password -U -s "${SERVICE}" -a ${ACCOUNT} -l "${SERVICE}" -w "${hex}"\n`);
      return r.status === 0;
    },
  };
}

/** Nimbus's key, made the first time. Null when the keychain does not keep it; throws when it cannot be read now. */
export function dataKey(store: KeyStore): Buffer | null {
  const have = store.get();
  if (have) return Buffer.from(have, 'hex');
  const hex = crypto.randomBytes(32).toString('hex');
  // Read back: a key that was not really kept would seal data nobody can open again
  if (!store.set(hex) || store.get() !== hex) return null;
  return Buffer.from(hex, 'hex');
}

/** AES-256-GCM with Nimbus's key: "nk1", 12-byte nonce, 16-byte tag, then the text. */
export function keySealer(key: Buffer): Sealer {
  return {
    encrypt(text) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
      return Buffer.concat([PREFIX, iv, c.getAuthTag(), body]);
    },
    decrypt(data) {
      if (!isKeySealed(data)) throw new Error('Not sealed with the Nimbus key.');
      const d = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(3, 15));
      d.setAuthTag(data.subarray(15, 31));
      return Buffer.concat([d.update(data.subarray(31)), d.final()]).toString('utf8');
    },
  };
}

export const isKeySealed = (data: Buffer) => data.length > 31 && data.subarray(0, 3).equals(PREFIX);

export interface LayeredSealer extends Sealer {
  /** True when this data was sealed the old way and should be sealed again with Nimbus's key. */
  stale(data: Buffer): boolean;
}

/**
 * Seals with Nimbus's key when there is one, and opens both kinds: data sealed by safeStorage before
 * (`legacy`) still opens, so nothing saved is lost on the way over.
 */
export function layeredSealer(key: Sealer | null, legacy: Sealer | null): LayeredSealer | null {
  if (!key && !legacy) return null;
  return {
    encrypt: (text) => (key ? key.encrypt(text) : legacy!.encrypt(text)),
    decrypt(data) {
      if (isKeySealed(data)) {
        if (!key) throw new Error('Nimbus could not read its key from the keychain.');
        return key.decrypt(data);
      }
      if (!legacy) throw new Error('The system keychain is not available.');
      return legacy.decrypt(data);
    },
    stale: (data) => Boolean(key) && !isKeySealed(data),
  };
}
