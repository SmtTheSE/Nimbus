import zlib from 'node:zlib';

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Procedurally renders a crisp 32x32 cloud PNG buffer for macOS Menu Bar & Windows System Tray.
 */
export function createCloudTrayPngBuffer(): Buffer {
  const size = 32;
  const rgba = Buffer.alloc(size * size * 4, 0);

  const circles = [
    { cx: 11.5, cy: 17.5, r: 5.8 },
    { cx: 17.5, cy: 13.5, r: 6.8 },
    { cx: 23.0, cy: 17.8, r: 5.0 },
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let inside = false;
      for (const c of circles) {
        const dx = x + 0.5 - c.cx;
        const dy = y + 0.5 - c.cy;
        if (dx * dx + dy * dy <= c.r * c.r) {
          inside = true;
          break;
        }
      }
      // Flat cloud base pill
      if (!inside && y >= 17 && y <= 23 && x >= 10 && x <= 23) {
        inside = true;
      }

      if (inside) {
        const idx = (y * size + x) * 4;
        // Soft sky-cyan gradient for Windows; macOS template image uses alpha channel
        rgba[idx] = 56;
        rgba[idx + 1] = 189;
        rgba[idx + 2] = 248;
        rgba[idx + 3] = 255;
      }
    }
  }

  // Raw PNG scanlines with filter byte 0
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
