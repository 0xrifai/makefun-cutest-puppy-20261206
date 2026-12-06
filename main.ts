// Draw the Cutest Puppy — a procedural puppy portrait, drawn entirely with code.
// No external assets, no network, no file reads. Writes one PNG to /output/entry.png.
//
// Concept: a soft cartoon puppy with an oversized head, floppy brown ears, huge
// glossy eyes, a tiny pink tongue and a little red bow, on a warm peach
// background with a striped ball at its paws.

import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;

// ---------------------------------------------------------------------------
// Tiny software rasterizer over an RGBA buffer.
// ---------------------------------------------------------------------------

const buf = Buffer.alloc(W * H * 4);

type RGBA = [number, number, number, number]; // r, g, b, alpha 0..255

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function setPx(x: number, y: number, c: RGBA): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
  const o = (iy * W + ix) * 4;
  const a = c[3] / 255;
  if (a >= 1) {
    buf[o] = c[0];
    buf[o + 1] = c[1];
    buf[o + 2] = c[2];
    buf[o + 3] = 255;
  } else if (a > 0) {
    buf[o] = Math.round(c[0] * a + buf[o] * (1 - a));
    buf[o + 1] = Math.round(c[1] * a + buf[o + 1] * (1 - a));
    buf[o + 2] = Math.round(c[2] * a + buf[o + 2] * (1 - a));
    buf[o + 3] = 255;
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mix(c1: RGBA, c2: RGBA, t: number): RGBA {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t)),
    Math.round(lerp(c1[3], c2[3], t)),
  ];
}

function fillRect(x0: number, y0: number, x1: number, y1: number, c: RGBA): void {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, Math.ceil(x1)); x++) {
      setPx(x, y, c);
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGBA): void {
  const r2 = r * r;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r2) setPx(x, y, c);
    }
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGBA): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) setPx(x, y, c);
    }
  }
}

// Ellipse rotated by `deg` degrees (clockwise, screen coords).
function fillEllipseRot(
  cx: number, cy: number, rx: number, ry: number, deg: number, c: RGBA,
): void {
  const th = (deg * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  const R = Math.max(rx, ry);
  for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) {
    for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      if (u * u + v * v <= 1) setPx(x, y, c);
    }
  }
}

// Scanline polygon fill (convex or concave, even-odd).
function fillPoly(points: Array<[number, number]>, c: RGBA): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of points) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(x1 + ((y + 0.5 - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.floor(xs[k]); x <= Math.ceil(xs[k + 1]); x++) {
        setPx(x, y, c);
      }
    }
  }
}

// Thick line by stamping circles along the segment.
function thickLine(
  x0: number, y0: number, x1: number, y1: number, w: number, c: RGBA,
): void {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) + 1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    fillCircle(lerp(x0, x1, t), lerp(y0, y1, t), w / 2, c);
  }
}

// Quadratic bezier stroke, stamped as circles.
function quadStroke(
  x0: number, y0: number, cx: number, cy: number,
  x1: number, y1: number, w: number, c: RGBA,
): void {
  const steps = 48;
  let px = x0;
  let py = y0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    thickLine(px, py, x, y, w, c);
    px = x;
    py = y;
  }
}

// ---------------------------------------------------------------------------
// Minimal PNG encoder: raw RGBA scanlines (filter 0) + zlib deflate.
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  const crc = crc32(Buffer.concat([Buffer.from(type, "ascii"), data]));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function encodePng(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0; // filter: none
    buf.copy(raw, y * (1 + W * 4) + 1, y * W * 4, (y + 1) * W * 4);
  }
  const idat = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Palette.
// ---------------------------------------------------------------------------

const BG_TOP: RGBA = [255, 233, 210, 255];
const BG_BOTTOM: RGBA = [255, 205, 178, 255];
const CREAM: RGBA = [255, 243, 226, 255]; // main fur
const CREAM_SHADE: RGBA = [246, 224, 196, 255]; // soft shading on fur
const TAN: RGBA = [233, 184, 114, 255]; // patch over one eye
const EAR: RGBA = [169, 116, 63, 255]; // floppy ears
const EAR_INNER: RGBA = [205, 150, 92, 255];
const EYE_DARK: RGBA = [58, 42, 30, 255];
const NOSE: RGBA = [122, 64, 48, 255];
const MOUTH: RGBA = [96, 58, 44, 255];
const TONGUE: RGBA = [242, 140, 158, 255];
const TONGUE_DARK: RGBA = [226, 110, 132, 255];
const BLUSH: RGBA = [255, 168, 158, 110];
const BOW: RGBA = [228, 87, 75, 255];
const BOW_DARK: RGBA = [196, 62, 52, 255];
const BALL_BLUE: RGBA = [127, 184, 232, 255];
const BALL_CREAM: RGBA = [255, 248, 236, 255];
const WHITE: RGBA = [255, 255, 255, 255];
const HEART: RGBA = [255, 150, 168, 120];

// ---------------------------------------------------------------------------
// Background: warm vertical gradient, faint polka dots, little hearts.
// ---------------------------------------------------------------------------

function drawBackground(): void {
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const c = mix(BG_TOP, BG_BOTTOM, t);
    fillRect(0, y, W, y + 1, c);
  }
  // Faint polka dots.
  for (let gy = 0; gy < 7; gy++) {
    for (let gx = 0; gx < 7; gx++) {
      const x = 70 + gx * 148 + (gy % 2 === 0 ? 0 : 74);
      const y = 60 + gy * 148;
      fillCircle(x, y, 9, [255, 255, 255, 42]);
    }
  }
  drawHeart(118, 128, 26);
  drawHeart(906, 118, 22);
  drawHeart(140, 872, 20);
  drawHeart(928, 748, 24);
  drawHeart(512, 92, 18);
}

// A small heart from two circles and a triangle.
function drawHeart(cx: number, cy: number, s: number): void {
  fillCircle(cx - s * 0.42, cy - s * 0.18, s * 0.5, HEART);
  fillCircle(cx + s * 0.42, cy - s * 0.18, s * 0.5, HEART);
  fillPoly(
    [
      [cx - s * 0.88, cy - s * 0.05],
      [cx + s * 0.88, cy - s * 0.05],
      [cx, cy + s * 0.95],
    ],
    HEART,
  );
}

// ---------------------------------------------------------------------------
// The puppy.
// ---------------------------------------------------------------------------

function drawShadow(): void {
  fillEllipse(512, 952, 300, 42, [120, 70, 40, 36]);
}

function drawBall(): void {
  const cx = 838;
  const cy = 872;
  const r = 56;
  fillCircle(cx, cy, r, BALL_BLUE);
  // Cream band across the middle, clipped to the disc.
  for (let y = Math.floor(cy - 16); y <= Math.ceil(cy + 16); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) setPx(x, y, BALL_CREAM);
    }
  }
  // Outline + highlight.
  for (let a = 0; a < Math.PI * 2; a += 0.01) {
    const x = cx + Math.cos(a) * (r - 1);
    const y = cy + Math.sin(a) * (r - 1);
    fillCircle(x, y, 3, [90, 130, 175, 255]);
  }
  fillEllipse(cx - 20, cy - 24, 16, 10, [255, 255, 255, 150]);
}

function drawBodyAndPaws(): void {
  // Body: a soft cream mound under the head.
  fillEllipse(512, 838, 215, 128, CREAM);
  // Belly patch.
  fillEllipse(512, 872, 130, 78, [255, 250, 240, 255]);
  // Front paws: two little ovals with toe lines.
  for (const px of [428, 596]) {
    fillEllipse(px, 916, 62, 42, CREAM);
    thickLine(px - 20, 906, px - 20, 934, 4, [214, 182, 148, 255]);
    thickLine(px + 20, 906, px + 20, 934, 4, [214, 182, 148, 255]);
  }
}

function drawEars(): void {
  // Big floppy ears hanging down both sides of the head.
  fillEllipseRot(296, 500, 92, 178, -16, EAR);
  fillEllipseRot(728, 500, 92, 178, 16, EAR);
  // Inner ear, lighter, visible on the lower half.
  fillEllipseRot(306, 540, 46, 108, -14, EAR_INNER);
  fillEllipseRot(718, 540, 46, 108, 14, EAR_INNER);
}

function drawHead(): void {
  fillEllipse(512, 480, 238, 216, CREAM);
  // Tan patch over the left eye.
  fillEllipse(428, 408, 108, 92, TAN);
}

function drawEye(cx: number, cy: number): void {
  // Big glossy eye: dark disc, white sparkle highlights, tiny lashes.
  fillCircle(cx, cy, 46, EYE_DARK);
  fillCircle(cx - 15, cy - 16, 15, WHITE);
  fillCircle(cx + 13, cy + 14, 7, [255, 255, 255, 220]);
  // Lashes: three short strokes fanning up from the eye.
  thickLine(cx - 26, cy - 38, cx - 38, cy - 56, 5, EYE_DARK);
  thickLine(cx - 6, cy - 44, cx - 10, cy - 64, 5, EYE_DARK);
  thickLine(cx + 16, cy - 40, cx + 26, cy - 58, 5, EYE_DARK);
}

function drawFace(): void {
  drawEye(425, 452);
  drawEye(599, 452);
  // Blush cheeks.
  fillEllipse(356, 566, 46, 28, BLUSH);
  fillEllipse(668, 566, 46, 28, BLUSH);
  // Nose: a soft rounded triangle.
  fillPoly(
    [
      [478, 540],
      [546, 540],
      [512, 578],
    ],
    NOSE,
  );
  fillEllipse(512, 548, 34, 16, NOSE);
  fillEllipse(500, 542, 10, 6, [255, 255, 255, 130]);
  // Mouth: two little curves meeting under the nose.
  quadStroke(512, 580, 496, 606, 470, 604, 6, MOUTH);
  quadStroke(512, 580, 528, 606, 554, 604, 6, MOUTH);
  // Tongue peeking out, pink and round.
  fillEllipse(512, 636, 34, 40, TONGUE);
  fillEllipse(512, 624, 30, 26, TONGUE);
  thickLine(512, 612, 512, 668, 4, TONGUE_DARK);
}

function drawBow(): void {
  // Little red bow perched on the right ear.
  const cx = 700;
  const cy = 306;
  fillPoly(
    [
      [cx - 8, cy],
      [cx - 66, cy - 34],
      [cx - 66, cy + 34],
    ],
    BOW,
  );
  fillPoly(
    [
      [cx + 8, cy],
      [cx + 66, cy - 34],
      [cx + 66, cy + 34],
    ],
    BOW,
  );
  fillPoly(
    [
      [cx - 8, cy],
      [cx - 66, cy - 34],
      [cx - 66, cy + 34],
    ],
    BOW_DARK,
  );
  fillCircle(cx, cy, 17, BOW_DARK);
  fillCircle(cx, cy, 12, BOW);
}

// ---------------------------------------------------------------------------
// Compose the scene and write the PNG.
// ---------------------------------------------------------------------------

function main(): void {
  drawBackground();
  drawShadow();
  drawBall();
  drawBodyAndPaws();
  drawEars();
  drawHead();
  drawFace();
  drawBow();

  mkdirSync("/output", { recursive: true });
  writeFileSync("/output/entry.png", encodePng());
}

main();
