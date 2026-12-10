/** Reads a zip without unpacking it to disk. Sizes are capped, so a hostile file can't fill memory. */
import fs from 'node:fs/promises';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const inflate = promisify(zlib.inflateRaw) as (buf: Buffer, opts: zlib.ZlibOptions) => Promise<Buffer>;

const MAX_DIRECTORY = 16 * 1024 * 1024;
const MAX_ENTRY = 32 * 1024 * 1024;
const MAX_TOTAL = 96 * 1024 * 1024;

interface Entry {
  name: string;
  size: number;
  packed: number;
  method: number;
  at: number;
  locked: boolean;
}

export interface ZipFile {
  entries: Map<string, Entry>;
  read(name: string): Promise<Buffer | null>;
  text(name: string): Promise<string | null>;
  close(): Promise<void>;
}

export async function openZip(file: string): Promise<ZipFile> {
  const handle = await fs.open(file, 'r');
  const at = async (position: number, length: number): Promise<Buffer> => {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buf, 0, length, position);
    return buf.subarray(0, bytesRead);
  };
  try {
    const { size } = await handle.stat();
    const tailAt = Math.max(0, size - 65_557);
    const tail = await at(tailAt, size - tailAt);
    const end = tail.lastIndexOf(Buffer.from('504b0506', 'hex'));
    if (end < 0 || end + 22 > tail.length) throw new Error('Not a zip');
    const dirSize = tail.readUInt32LE(end + 12);
    if (dirSize > MAX_DIRECTORY) throw new Error('Too many files');
    const dir = await at(tail.readUInt32LE(end + 16), dirSize);
    const entries = new Map<string, Entry>();
    for (let p = 0; p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50; ) {
      const nameLen = dir.readUInt16LE(p + 28);
      const name = dir.toString('utf8', p + 46, p + 46 + nameLen);
      entries.set(name, { name, locked: Boolean(dir.readUInt16LE(p + 8) & 1), method: dir.readUInt16LE(p + 10), packed: dir.readUInt32LE(p + 20), size: dir.readUInt32LE(p + 24), at: dir.readUInt32LE(p + 42) });
      p += 46 + nameLen + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
    }
    let left = MAX_TOTAL;
    const read = async (name: string): Promise<Buffer | null> => {
      const e = entries.get(name);
      if (!e || e.locked || e.size > MAX_ENTRY || e.packed > MAX_ENTRY || e.size > left) return null;
      const head = await at(e.at, 30);
      if (head.length < 30 || head.readUInt32LE(0) !== 0x04034b50) return null;
      const body = await at(e.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), e.packed);
      const out = e.method === 0 ? body : e.method === 8 ? await inflate(body, { maxOutputLength: MAX_ENTRY }).catch(() => null) : null;
      left -= out?.length ?? 0;
      return out;
    };
    return { entries, read, text: async (name) => (await read(name))?.toString('utf8') ?? null, close: () => handle.close() };
  } catch (err) {
    await handle.close();
    throw err;
  }
}
