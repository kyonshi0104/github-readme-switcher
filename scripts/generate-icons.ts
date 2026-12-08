import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const iconsDir = resolve(__dirname, '..', 'public', 'icons');

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function generateIconPng(size: number): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(size * (1 + size * 4));
  const radius = size * 0.22;
  const pad = size * 0.06;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const px = x + 0.5;
      const py = y + 0.5;

      // Rounded rect mask
      const minB = pad;
      const maxB = size - pad;
      const cx = Math.max(minB + radius, Math.min(maxB - radius, px));
      const cy = Math.max(minB + radius, Math.min(maxB - radius, py));
      const dist = Math.hypot(px - cx, py - cy);

      if (px < minB || px > maxB || py < minB || py > maxB || dist > radius) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Primer dark slate background (#24292f) with subtle blue accent badge & book glyph
      let r = 0x24;
      let g = 0x29;
      let b = 0x2f;

      const nx = px / size;
      const ny = py / size;

      // Book spine + pages motif in crisp white (#ffffff) and Primer blue (#2f81f7)
      const inBook = nx >= 0.24 && nx <= 0.76 && ny >= 0.22 && ny <= 0.78;
      const inInner = nx >= 0.31 && nx <= 0.69 && ny >= 0.29 && ny <= 0.71;
      const inLines =
        inInner &&
        nx >= 0.37 &&
        nx <= 0.63 &&
        ((ny >= 0.37 && ny <= 0.43) || (ny >= 0.49 && ny <= 0.55) || (ny >= 0.61 && ny <= 0.66));
      const inBadge = Math.hypot(nx - 0.73, ny - 0.73) <= 0.17;

      if (inBadge) {
        r = 0x2f;
        g = 0x81;
        b = 0xf7;
      } else if (inLines) {
        r = 0x24;
        g = 0x29;
        b = 0x2f;
      } else if (inBook) {
        r = 0xf6;
        g = 0xf8;
        b = 0xfa;
      }

      const alpha = dist > radius - 0.8 ? Math.max(0, Math.min(255, Math.round((radius - dist + 0.4) * 255))) : 255;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = alpha;
    }
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(iconsDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(resolve(iconsDir, `icon-${size}.png`), generateIconPng(size));
}
console.log('Generated extension icons in public/icons/');
