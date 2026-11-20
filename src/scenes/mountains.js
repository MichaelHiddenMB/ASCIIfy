// The winter scene's scenery: a bay. Snowy mountains along the far shore, and big mountains
// on both sides that come down to the water, wrapping around it, with pines along the shore.
//
// THE BAY. The shoreline isn't one straight line: in the middle of the screen the water reaches
// all the way back to the far shore, and toward each side the shore sweeps down and toward
// you, so the side mountains stand in the water's edge in the foreground. Each column of the
// screen remembers where its water starts (`shore`). The two sides are a little different
// each time, so the bay isn't perfectly symmetrical.
//
// THE SHAPE. Each range is a skyline: for every column across the screen, how high the
// mountains reach there. It comes from "ridged" noise: ordinary noise (smooth random hills,
// see noise.js) folded over at its middle value, so its rounded tops turn into sharp creases.
// Stacking a few layers of that, each finer than the last, gives jagged peaks with smaller
// bumps along their ridges. The far range is taller and paler (seen through more air); the
// near range is lower, darker and closer. Both dip a little in the middle of the screen, so
// the clock sits over a valley instead of on top of a peak. The side mountains are nearest of
// all: the biggest, with the most contrast and no haze, forested low down.
//
// THE LIGHT. The light comes from the upper left. A slope that rises toward the right faces
// left, into the light, so its snow is bright; a slope falling to the right is in shadow.
// We tell which by comparing the skyline a little to the left and a little to the right of a
// cell. Deeper down the mountain we compare points further apart, so the shading follows the
// big shapes of the mountain rather than every small bump on its ridge. Streaks of noise then
// carve gullies and ribs of bare rock into the snow.
//
// It's all worked out once per window size and kept: for each cell, what it is (sky, far
// range, near range or forest), its colors and its character. Every frame the scene draws
// the land as solid cells, adding a little light from the sky to the snow (see drawLand).
import { clamp, hash3, smoothstep } from '../engine/math.js';
import { noise1, noise2 } from '../engine/noise.js';

export const SKY = 0, FAR = 1, NEAR = 2, FOREST = 3, BANK = 4, SIDE = 5;

// Colors, as [red, green, blue].
const FAR_LIT = [118, 134, 166], FAR_SHADE = [48, 60, 92], FAR_ROCK = [34, 40, 58];
const NEAR_LIT = [138, 152, 180], NEAR_SHADE = [44, 54, 80], NEAR_ROCK = [22, 26, 36];
const SIDE_LIT = [136, 150, 178], SIDE_SHADE = [40, 48, 72], SIDE_ROCK = [26, 30, 42];
const PINE = [9, 18, 20], PINE_INK = [34, 62, 56], PINE_SNOW = [96, 118, 140];
const BANK_FILL = [84, 98, 124], BANK_INK = [150, 166, 192];
const HAZE = [24, 36, 60]; // the color of the air low down between the ranges

const pack = (r, g, b) => (clamp(Math.round(r), 0, 255) << 16) | (clamp(Math.round(g), 0, 255) << 8) | clamp(Math.round(b), 0, 255);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const code = (s) => s.charCodeAt(0);

// Ridged noise: sharp peaks instead of round hills (see the note at the top). 0..1.
function ridged(x, seed) {
  let sum = 0, amp = 1, freq = 1, norm = 0;
  for (let o = 0; o < 4; o++) {
    const n = 1 - Math.abs(2 * noise1(x * freq, seed + o * 13) - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

// Builds the scenery for a window of cols x rows cells. `hr` is the far shore's row: the first
// row of water in the middle of the bay. Returns the per-cell arrays (see the note at the top)
// and `shore`, the first row of water in each column.
export function buildLand({ cols, rows, cw, ch, hr, W, H, seed }) {
  const n = cols * rows;
  const kind = new Uint8Array(n);
  const fill = new Uint32Array(n); // the block's color
  const ink = new Uint32Array(n); // the character's color
  const glyph = new Uint16Array(n);
  const snow = new Float32Array(n); // how much light from the sky this cell catches (0..1)
  const cells = [];
  const yh = hr * ch; // the shoreline, in pixels

  // The middle of the screen sits a little lower (see the note at the top).
  const dip = (x, k) => 1 - k * Math.exp(-(((x / W - 0.5) / 0.2) ** 2));
  const farScale = Math.max(W * 0.2, 240), nearScale = Math.max(W * 0.11, 150);
  // The top of each range at x, as a y position in pixels.
  const farTop = (x) => yh - H * (0.08 + 0.27 * ridged(x / farScale, seed)) * dip(x, 0.55);
  const nearTop = (x) => yh - H * (0.03 + 0.11 * ridged(x / nearScale, seed + 50)) * dip(x, 0.4);

  // The bay (see THE BAY above). `side(x)` is 0 over open water in the middle, rising to 1
  // where the shore reaches the bottom of the screen; each side starts and climbs differently.
  const left = { start: 0.2 + 0.07 * hash3(1, 2, seed), width: 0.17 + 0.07 * hash3(3, 4, seed) };
  const right = { start: 0.2 + 0.07 * hash3(5, 6, seed), width: 0.17 + 0.07 * hash3(7, 8, seed) };
  const side = (x) => {
    const u = x / W, b = u < 0.5 ? left : right;
    return clamp((Math.abs(u - 0.5) - b.start) / b.width, 0, 1);
  };
  // The shoreline: sweeping down toward the bottom at the sides, with small coves along it.
  const shoreY = (x) => {
    const s = side(x);
    return yh + (H - yh + ch * 2) * s ** 1.5 + (noise1(x / (cw * 10), seed + 70) - 0.5) * ch * 3 * s;
  };
  const sideScale = Math.max(W * 0.09, 120);
  // The side mountains' tops: tallest at the edges of the screen. They always reach above the
  // far shore, so nothing behind them shows through below it.
  const sideTop = (x) => {
    const s = side(x);
    if (s <= 0) return Infinity;
    return Math.min(yh - ch, shoreY(x) - H * (0.03 + 0.55 * s ** 1.1) * (0.7 + 0.45 * ridged(x / sideScale, seed + 80)));
  };
  const shore = new Int16Array(cols);
  for (let c = 0; c < cols; c++) shore[c] = clamp(Math.round(shoreY((c + 0.5) * cw) / ch), hr, rows);

  // The forest: a row of pines along the shore, thicker in some places than others, with a
  // few gaps where the snowy bank meets the water.
  const forestRows = new Int8Array(cols);
  for (let c = 0; c < cols; c++) {
    const thick = noise1(c * 0.045, seed + 90);
    if (thick < 0.3) continue; // a gap
    forestRows[c] = 1 + Math.round(smoothstep(0.3, 0.8, thick) * 2 + hash3(c, 0, seed) * 1.4);
  }

  for (let c = 0; c < cols; c++) {
    const x = (c + 0.5) * cw;
    const tops = [farTop(x), nearTop(x), sideTop(x)];
    const sy = shore[c] * ch; // where this column's water starts, in pixels
    for (let r = 0; r < shore[c]; r++) {
      const i = r * cols + c;
      const y = (r + 0.5) * ch;
      const fromShore = shore[c] - 1 - r; // rows above the water: 0 is the row touching it
      let what = SKY, top = 0, range = -1;
      if (fromShore < forestRows[c]) what = FOREST;
      else if (fromShore === 0) what = BANK;
      else if (y >= tops[2]) (what = SIDE), (range = 2);
      else if (y >= tops[1]) (what = NEAR), (range = 1);
      else if (y >= tops[0]) (what = FAR), (range = 0);
      if (what === SKY) continue;
      kind[i] = what;
      cells.push(i);
      const h = hash3(c, r, seed + 7);

      if (what === FOREST) {
        // Each column of forest is a pine: a pointed top, then branches down to the water.
        const isTop = fromShore === forestRows[c] - 1;
        fill[i] = pack(...PINE);
        glyph[i] = code(isTop ? '^' : h < 0.5 ? 'A' : '^');
        ink[i] = pack(...(isTop && h < 0.35 ? PINE_SNOW : PINE_INK)); // a little snow on some tips
        snow[i] = isTop ? 0.25 : 0.08;
        continue;
      }
      if (what === BANK) {
        fill[i] = pack(...BANK_FILL);
        glyph[i] = code(h < 0.6 ? '_' : '.');
        ink[i] = pack(...BANK_INK);
        snow[i] = 0.9;
        continue;
      }

      const ridge = [farTop, nearTop, sideTop][range];
      top = tops[range];
      const depth = y - top; // how far below the ridge, in pixels
      // Which way the mountain faces here (see THE LIGHT above): > 0 faces the light.
      const w = cw * 1.5 + depth * 0.7;
      const facing = (ridge(x - w) - ridge(x + w)) / (2 * w);
      // Gullies: streaks that run down and slightly across the face.
      const slant = (depth / ch) * 0.22 * Math.sign(facing || 1); // streaks lean down the slope
      const gully = noise2(x / (cw * 3.2) + slant, depth / (ch * 9), seed + 20 + range);
      const light = clamp(0.5 + facing * 1.6 + (gully - 0.5) * 0.35, 0, 1);
      const steep = Math.abs(facing);
      // Ribs of bare rock: noise stretched tall and thin, so it runs down the face in streaks.
      const rocky = noise2(x / (cw * 1.4) + slant, depth / (ch * 6), seed + 30 + range) > (range === 2 ? 0.8 : 0.74) - steep * 0.2 && depth > ch;
      // The near range and the side mountains are forested below a tree line, which wavers along
      // the range.
      const treeLine = H * (0.035 + 0.03 * noise1(x / (cw * 9), seed + 60));
      if (range > 0 && (range === 1 ? yh : sy) - y < treeLine && depth > ch) {
        kind[i] = FOREST;
        fill[i] = pack(...mix(PINE, range === 1 ? NEAR_SHADE : SIDE_SHADE, 0.25 + light * 0.2));
        glyph[i] = code(h < 0.55 ? '^' : h < 0.8 ? 'A' : ' ');
        ink[i] = pack(...(h < 0.12 ? PINE_SNOW : PINE_INK));
        snow[i] = 0.1;
        continue;
      }
      const [LIT, SHADE, ROCK] = [[FAR_LIT, FAR_SHADE, FAR_ROCK], [NEAR_LIT, NEAR_SHADE, NEAR_ROCK], [SIDE_LIT, SIDE_SHADE, SIDE_ROCK]][range];
      let color = rocky ? mix(ROCK, SHADE, 0.3 + light * 0.4) : mix(SHADE, LIT, light);
      // Low down, the far range fades into the cold haze over the lake.
      const haze = range === 0 ? 0.3 + 0.35 * smoothstep(yh - H * 0.12, yh, y) : range === 1 ? 0.1 * smoothstep(yh - H * 0.05, yh, y) : 0;
      color = mix(color, HAZE, haze);
      fill[i] = pack(...color);
      snow[i] = rocky ? 0.15 : 0.45 + light * 0.55;

      // The character: the ridge line along the top, rough marks on rock, sparse dots on lit
      // snow, and hatching (lines running down the slope) on snow in shadow.
      let g, k;
      if (depth < ch) {
        const local = (ridge(x - cw) - ridge(x + cw)) / (2 * cw);
        g = local > 0.3 ? '/' : local < -0.3 ? '\\' : ridge(x) <= Math.min(ridge(x - cw), ridge(x + cw)) ? '^' : '-';
        k = 1.25;
      } else if (rocky) {
        g = h < 0.5 ? '#' : h < 0.8 ? '%' : ' ';
        k = 1.5;
      } else if (light > 0.55) {
        g = h < 0.14 ? '.' : h < 0.2 ? "'" : ' ';
        k = 0.82;
      } else {
        g = h < 0.55 ? (facing < 0 ? '\\' : '/') : h < 0.7 ? ':' : ' ';
        k = 1.3;
      }
      glyph[i] = code(g);
      ink[i] = pack(...scale(color, k));
    }
  }
  return { cols, rows, hr, shore, kind, fill, ink, glyph, snow, cells: Int32Array.from(cells) };
}

// Draws the land as solid cells. `glow` (optional) is light from the sky per column, as
// [r, g, b] triples: snow catches it and takes on its color.
export function drawLand(land, pen, glow = null) {
  if (!land || land.cols !== pen.cols || land.rows !== pen.rows) return;
  const { cols, fill, ink, glyph, snow, cells } = land;
  for (const i of cells) {
    if (!glow) {
      pen.cell(i, glyph[i], ink[i], fill[i]);
      continue;
    }
    const c = (i % cols) * 3, s = snow[i];
    pen.cell(i, glyph[i], add(ink[i], glow, c, s), add(fill[i], glow, c, s));
  }
}

// A packed color plus some of the glow at column offset c.
function add(color, glow, c, s) {
  return pack((color >>> 16) + glow[c] * s, ((color >>> 8) & 255) + glow[c + 1] * s, (color & 255) + glow[c + 2] * s);
}
