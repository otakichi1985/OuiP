"use strict";
// 決定論的 SVG アイコン（renderer/app-icon.svg）と、Windows/Electron 向けの PNG / ICO バイナリ生成。
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const zlib: typeof import("node:zlib") = require("node:zlib");

const SVG_PATH = path.join(__dirname, "..", "renderer", "app-icon.svg");

function svg(): string {
  return fs.readFileSync(SVG_PATH, "utf8");
}

function hexRgba(hex: string, alpha = 255): [number, number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

function blendPixel(buf: number[], idx: number, color: number[], cov: number): void {
  if (cov <= 0) return;
  const a = Math.min(1, Math.max(0, cov)) * (color[3]! / 255);
  const inv = 1 - a;
  const dstA = buf[idx + 3]! / 255;
  const outA = a + dstA * inv;
  if (outA <= 0) return;
  for (let c = 0; c < 3; c++) {
    const num = color[c]! * a + buf[idx + c]! * dstA * inv;
    buf[idx + c] = Math.round(num / outA);
  }
  buf[idx + 3] = Math.round(outA * 255);
}

function sdRoundRect(px: number, py: number, x: number, y: number, w: number, h: number, r: number): number {
  const cx = x + w / 2, cy = y + h / 2;
  const hx = w / 2 - r, hy = h / 2 - r;
  const dx = Math.abs(px - cx) - hx;
  const dy = Math.abs(py - cy) - hy;
  const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return out + inside - r;
}

function sdSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax, vy = by - ay;
  const wx = px - ax, wy = py - ay;
  const len2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2));
  return Math.hypot(wx - vx * t, wy - vy * t);
}

function sampleColor(ux: number, uy: number): number[] {
  let col = [0, 0, 0, 0];
  const mix = (c: number[], a = 1): void => {
    const out = col.slice();
    blendPixel(out, 0, c, a);
    col = out;
  };
  const bgStroke = hexRgba("#2b3340");
  const bgFill = hexRgba("#15181d");
  const fg = hexRgba("#e4e6ec");
  const accent = hexRgba("#5fd0bb");
  const halfW = 1.8;

  const dOuter = sdRoundRect(ux, uy, 2, 2, 60, 60, 15);
  if (dOuter <= 0) {
    mix(bgStroke);
    if (sdRoundRect(ux, uy, 4, 4, 56, 56, 13) <= 0) mix(bgFill);
  }

  // O
  if (Math.abs(Math.hypot(ux - 15.4, uy - 33.4) - 5.6) <= halfW) mix(fg);

  // u (accent)
  const dU = Math.min(
    sdSegment(ux, uy, 26.5, 28.5, 26.5, 35.5),
    sdSegment(ux, uy, 33.5, 28.5, 33.5, 35.5),
    uy >= 35.5 ? Math.abs(Math.hypot(ux - 30.0, uy - 35.5) - 3.5) : 99
  );
  if (dU <= halfW) mix(accent);

  // i (accent)
  if (sdSegment(ux, uy, 39.0, 28.5, 39.0, 39.0) <= halfW || Math.hypot(ux - 39.0, uy - 22.0) <= 2.1) {
    mix(accent);
  }

  // P
  const dP = Math.min(
    sdSegment(ux, uy, 44.5, 22.0, 44.5, 43.0),
    sdSegment(ux, uy, 44.5, 22.0, 49.2, 22.0),
    sdSegment(ux, uy, 44.5, 32.0, 49.2, 32.0),
    ux >= 49.2 ? Math.abs(Math.hypot(ux - 49.2, uy - 27.0) - 5.0) : 99
  );
  if (dP <= halfW) mix(fg);

  return col;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crcBuf]);
}

function pngBuffer(size = 256): Buffer {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const offsets = [0.25, 0.75];
  for (let y = 0; y < size; y++) {
    const rowOff = y * (size * 4 + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (const oy of offsets) {
        for (const ox of offsets) {
          const [sr, sg, sb, sa] = sampleColor(((x + ox) / size) * 64, ((y + oy) / size) * 64) as [number, number, number, number];
          const wf = sa / 255;
          r += sr * wf;
          g += sg * wf;
          b += sb * wf;
          a += sa;
        }
      }
      const p = rowOff + 1 + x * 4;
      const alpha = Math.round(a / 4);
      const sumW = a / 255;
      if (alpha > 0 && sumW > 0) {
        raw[p] = Math.round(r / sumW);
        raw[p + 1] = Math.round(g / sumW);
        raw[p + 2] = Math.round(b / sumW);
      }
      raw[p + 3] = alpha;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// Windows の exe・ショートカット・タスクバーで使う大きさ。小さい表示でもぼやけないよう、大きさごとに描く。
const ICO_SIZES = Object.freeze([16, 20, 24, 32, 40, 48, 64, 128, 256]);

// size に数を渡すとその大きさ1枚、配列を渡すと複数の大きさを持つ ICO を作る（中身は PNG）。
function icoBuffer(size: number | readonly number[] = ICO_SIZES): Buffer {
  const sizes: number[] = Array.isArray(size) ? size : [size as number];
  const pngs = sizes.map((s) => pngBuffer(s));
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((s, i) => {
    const e = 6 + i * 16;
    header[e] = s >= 256 ? 0 : s;
    header[e + 1] = s >= 256 ? 0 : s;
    header[e + 2] = 0;
    header[e + 3] = 0;
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(pngs[i]!.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += pngs[i]!.length;
  });
  return Buffer.concat([header, ...pngs]);
}

module.exports = { svg, pngBuffer, icoBuffer, ICO_SIZES }
export type AppIconModuleApi = {
  svg: typeof svg;
  pngBuffer: typeof pngBuffer;
  icoBuffer: typeof icoBuffer;
  ICO_SIZES: typeof ICO_SIZES;
};
;
