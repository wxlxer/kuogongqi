import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const TEAL = [13, 122, 106, 255];
const WHITE = [244, 255, 252, 255];
const VIEW = 512;

const segments = [];
function seg(ax, ay, bx, by, width) {
  segments.push({ ax, ay, bx, by, r: width / 2 });
}
function arc(cx, cy, rx, ry, width, steps = 64) {
  let prev = null;
  for (let i = 0; i <= steps; i += 1) {
    const t = Math.PI * (i / steps);
    const point = [cx + rx * Math.cos(t), cy - ry * Math.sin(t)];
    if (prev) seg(prev[0], prev[1], point[0], point[1], width);
    prev = point;
  }
}
function poly(points, width) {
  for (let i = 1; i < points.length; i += 1) {
    seg(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1], width);
  }
}

// Upper arch with a midline expansion screw and tooth ticks (matches BrandMark).
arc(256, 312, 136, 152, 36);
poly([[256, 208], [256, 336]], 20);
poly([[216, 240], [256, 208], [296, 240]], 20);
poly([[216, 296], [256, 336], [296, 296]], 20);
for (const x of [152, 204, 256, 308, 360]) {
  poly([[x, 360], [x, 400]], 24);
}

function insideRounded(x, y, radius) {
  const qx = Math.max(Math.abs(x - VIEW / 2) - (VIEW / 2 - radius), 0);
  const qy = Math.max(Math.abs(y - VIEW / 2) - (VIEW / 2 - radius), 0);
  return Math.hypot(qx, qy) <= radius;
}

function inGlyph(x, y) {
  for (const s of segments) {
    const abx = s.bx - s.ax;
    const aby = s.by - s.ay;
    const lengthSq = abx * abx + aby * aby;
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * abx + (y - s.ay) * aby) / lengthSq));
    const dx = x - (s.ax + t * abx);
    const dy = y - (s.ay + t * aby);
    if (dx * dx + dy * dy <= s.r * s.r) return true;
  }
  return false;
}

function render(size, { rounded }) {
  const ss = 3;
  const n = size * ss;
  const step = VIEW / n;
  const out = Buffer.alloc(size * size * 4);
  const sums = new Float64Array(size * size * 4);

  for (let y = 0; y < n; y += 1) {
    const py = (y + 0.5) * step;
    for (let x = 0; x < n; x += 1) {
      const px = (x + 0.5) * step;
      let color = null;
      if (inGlyph(px, py)) color = WHITE;
      else if (!rounded || insideRounded(px, py, 112)) color = TEAL;
      if (!color) continue;
      const target = (Math.floor(y / ss) * size + Math.floor(x / ss)) * 4;
      sums[target] += color[0];
      sums[target + 1] += color[1];
      sums[target + 2] += color[2];
      sums[target + 3] += color[3];
    }
  }

  const samples = ss * ss;
  for (let i = 0; i < size * size; i += 1) {
    const a = sums[i * 4 + 3] / (255 * samples);
    out[i * 4] = Math.round(sums[i * 4] / (a * samples || 1));
    out[i * 4 + 1] = Math.round(sums[i * 4 + 1] / (a * samples || 1));
    out[i * 4 + 2] = Math.round(sums[i * 4 + 2] / (a * samples || 1));
    out[i * 4 + 3] = Math.round(a * 255);
  }
  return out;
}

const CRC_TABLE = new Uint32Array(256).map((_, index) => {
  let c = index;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/icon-512.png", png(512, render(512, { rounded: true })));
writeFileSync("public/icons/icon-192.png", png(192, render(192, { rounded: true })));
writeFileSync("public/icons/icon-maskable-512.png", png(512, render(512, { rounded: false })));
console.log("icons written");
