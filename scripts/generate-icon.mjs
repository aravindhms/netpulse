import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawNetPulseIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const setPixel = (x, y, r, g, b, a = 255) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= size || iy < 0 || iy >= size) return;
    const idx = (iy * size + ix) * 4;
    rgba[idx] = r;
    rgba[idx + 1] = g;
    rgba[idx + 2] = b;
    rgba[idx + 3] = a;
  };

  // Rounded dark obsidian square + subtle cyan border
  const margin = Math.max(1, Math.round(size * 0.06));
  const radius = Math.max(3, Math.round(size * 0.18));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.max(margin + radius - x, 0, x - (size - 1 - margin - radius));
      const dy = Math.max(margin + radius - y, 0, y - (size - 1 - margin - radius));
      const dist = Math.hypot(dx, dy);
      if (dist <= radius) {
        if (dist >= radius - Math.max(1.2, size * 0.03)) {
          setPixel(x, y, 34, 211, 238, 190);
        } else {
          setPixel(x, y, 10, 14, 20, 255);
        }
      }
    }
  }

  // Oscilloscope pulse waveform in cyan
  const pts = [
    [0.14, 0.52],
    [0.3, 0.52],
    [0.4, 0.25],
    [0.52, 0.78],
    [0.64, 0.36],
    [0.73, 0.52],
    [0.86, 0.52],
  ].map(([px, py]) => [px * size, py * size]);

  const thickness = Math.max(1.4, size * 0.055);
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 2);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = x1 + (x2 - x1) * t;
      const cy = y1 + (y2 - y1) * t;
      for (let oy = -Math.ceil(thickness); oy <= Math.ceil(thickness); oy++) {
        for (let ox = -Math.ceil(thickness); ox <= Math.ceil(thickness); ox++) {
          if (ox * ox + oy * oy <= thickness * thickness) {
            setPixel(cx + ox, cy + oy, 34, 211, 238, 255);
          }
        }
      }
    }
  }

  return encodePng(size, size, rgba);
}

// Wrap PNG inside a standard ICO container (modern Windows Vista+ supports PNG-compressed ICO entries)
function buildIcoFromPngs(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(entries.length, 4);

  const dir = Buffer.alloc(entries.length * 16);
  let offset = 6 + dir.length;

  entries.forEach(({ size, png }, i) => {
    const base = i * 16;
    dir[base] = size >= 256 ? 0 : size;
    dir[base + 1] = size >= 256 ? 0 : size;
    dir[base + 2] = 0;
    dir[base + 3] = 0;
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += png.length;
  });

  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

const outDir = path.resolve('build');
fs.mkdirSync(outDir, { recursive: true });

const png512 = drawNetPulseIcon(512);
const png256 = drawNetPulseIcon(256);
const png64 = drawNetPulseIcon(64);
const png32 = drawNetPulseIcon(32);
const png16 = drawNetPulseIcon(16);

fs.writeFileSync(path.join(outDir, 'icon.png'), png512);
fs.writeFileSync(
  path.join(outDir, 'icon.ico'),
  buildIcoFromPngs([
    { size: 16, png: png16 },
    { size: 32, png: png32 },
    { size: 64, png: png64 },
    { size: 256, png: png256 },
  ])
);
console.log('Generated build/icon.png and build/icon.ico');
