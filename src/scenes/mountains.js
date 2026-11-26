// The winter scene's scenery: a mountain lake in a valley, seen from the side. From back to
// front:
//   - a bright, snowy massif in the distance, framed in the middle of the valley, with low,
//     hazy peaks either side of it
//   - two steep, dark slopes, one from each side of the screen, coming down to the water in
//     a V, forested along their feet, with faint snow in their gullies
//   - a thin line of trees along the far shore, with mist lying over it and over the foot of
//     the distant mountains
//   - a few tall pines standing in front of everything at the edges of the screen
// The shoreline is flat across the middle, and toward the edges of the screen the feet of the
// slopes come forward into the lake, so the land wraps around the water. `shore` holds the
// first row of water in each column.
//
// THE SHAPES. Each layer is a skyline: for every column across the screen, how high it reaches.
// The mountains' skylines come from "ridged" noise: ordinary noise (smooth random hills, see
// noise.js) folded over at its middle value, so its rounded tops turn into sharp creases.
// Stacking a few layers of that, each finer than the last, gives jagged peaks with smaller
// bumps along their ridges. The massif's height is shaped by a bell curve, so it's tall in the
// middle of the valley and low at its sides; each slope's height falls from the edge of the
// screen to where it meets the water.
//
// THE LIGHT. The light comes from the upper left. A slope that rises toward the right faces
// left, into the light, so its snow is bright; a slope falling to the right is in shadow.
// We tell which by comparing the skyline a little to the left and a little to the right of a
// cell. Deeper down the mountain we compare points further apart, so the shading follows the
// big shapes of the mountain rather than every small bump on its ridge.
//
// It's all worked out once per window size and kept: for each cell, what it is, its colors and
// its character. Every frame the scene draws the land as solid cells, adding a little light
// from the sky to the snow (see drawLand). Most cells have no character at all, so the big
// shapes read cleanly.
import { clamp, hash3, smoothstep } from '../engine/math.js';
import { noise1, noise2 } from '../engine/noise.js';

export const SKY = 0, FAR = 1, SLOPE = 2, FOREST = 3, PINE = 4;

// Colors, as [red, green, blue].
const SNOW_LIT = [190, 204, 232], SNOW_SHADE = [66, 86, 134], SNOW_ROCK = [46, 58, 92];
const SLOPE_LIT = [56, 70, 102], SLOPE_SHADE = [22, 30, 50], SLOPE_SNOW = [92, 108, 142];
const FOREST_FILL = [11, 19, 30], FOREST_INK = [34, 54, 68], FOREST_TIP = [62, 84, 110];
const PINE_FILL = [5, 9, 16], PINE_INK = [24, 38, 50];
const HAZE = [40, 56, 92]; // the air between here and the far mountains
const MIST = [118, 138, 176];

const pack = (r, g, b) => (clamp(Math.round(r), 0, 255) << 16) | (clamp(Math.round(g), 0, 255) << 8) | clamp(Math.round(b), 0, 255);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const code = (s) => s.charCodeAt(0);
const BLANK = 32; // a space: a solid block with no character on it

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

// Builds the scenery for a window of cols x rows cells. `hr` is the shoreline's row: the first
// row of water. Returns the per-cell arrays (see the note at the top) and `shore`.
export function buildLand({ cols, rows, cw, ch, hr, W, H, seed }) {
  const n = cols * rows;
  const kind = new Uint8Array(n);
  const fill = new Uint32Array(n); // the block's color
  const ink = new Uint32Array(n); // the character's color
  const glyph = new Uint16Array(n);
  const snow = new Float32Array(n); // how much light from the sky this cell catches (0..1)
  const cells = [];
  const yh = hr * ch; // the shoreline, in pixels
  const r01 = (k) => hash3(k, 17, seed); // a repeatable random number for this seed

  // Where the valley opens (a little off the middle, differently each time), how far each
  // slope reaches toward it, and how tall each slope is at the edge of the screen.
  const mid = 0.5 + (r01(1) - 0.5) * 0.12;
  // The big peak stands in the valley, a little to one side of its middle. The slopes run in
  // until they're nearly under it, so their ridges meet its flanks partway up instead of
  // dipping down to the water first; below where they meet, they cover the peak's foot.
  const peak = mid + (r01(6) - 0.5) * 0.08;
  const leftEnd = peak - 0.015 - 0.02 * r01(2), rightEnd = peak + 0.015 + 0.02 * r01(3);
  const leftTall = 0.5 + 0.08 * r01(4), rightTall = 0.44 + 0.1 * r01(5);
  // How far along a slope we are: 0 at the screen's edge, 1 where it meets the water (and in
  // the gap between the slopes).
  const along = (u) => (u < leftEnd ? Math.max(0, u) / leftEnd : u > rightEnd ? Math.max(0, 1 - u) / (1 - rightEnd) : 1);
  // The shoreline, in pixels. Out in the middle it's at the horizon row, but toward the edges
  // of the screen the feet of the slopes come forward into the lake, so the land curves
  // around the water instead of stopping at one straight line.
  const reach = H * 0.13;
  const shoreY = (x) => yh + reach * (1 - along(x / W)) ** 1.3;

  // The distant mountains: one big pyramid of a peak in the valley (a little to one side of its
  // middle), with smaller jagged peaks around it, and low ones elsewhere.
  const farTop = (x) => {
    const u = x / W;
    const pyramid = Math.max(0, 1 - Math.abs(u - peak) / 0.17) ** 1.15;
    const bell = Math.exp(-(((u - mid) / 0.16) ** 2));
    return yh - H * (0.06 + 0.05 * ridged(x / Math.max(W * 0.08, 110), seed + 5)
      + 0.31 * pyramid * (0.8 + 0.3 * ridged(x / Math.max(W * 0.04, 60), seed))
      + 0.13 * bell * ridged(x / Math.max(W * 0.06, 80), seed + 3) ** 1.5);
  };
  // The slopes: high at the screen's edges, falling to the water at leftEnd / rightEnd, with a
  // rough, ridged edge and a slight bulge (a shoulder) partway down.
  const slopeScale = Math.max(W * 0.1, 140);
  const slopeTop = (x) => {
    const u = x / W;
    if (u >= leftEnd && u <= rightEnd) return Infinity;
    const a = along(u), tall = u < leftEnd ? leftTall : rightTall;
    const fall = (1 - a) * (1 + 0.25 * Math.sin(Math.PI * a)); // 1 at the edge, 0 at the water
    return shoreY(x) - H * tall * fall * (0.85 + 0.3 * ridged(x / slopeScale, seed + 40)) - ch * 0.5;
  };
  // How far up the slopes the forest reaches: high near the screen's edges, low at the water.
  const forestTop = (x) => {
    const a = along(x / W);
    return shoreY(x) - H * (0.035 + 0.13 * (1 - a) ** 1.4) * (0.8 + 0.4 * noise1(x / (cw * 12), seed + 60));
  };

  // The pines: where each one stands and how big it is.
  const pines = [];
  // A cluster of tall ones at each edge of the screen, standing in front of everything; the
  // ones nearest the edge are the tallest.
  for (const [from, to, tallest] of [[0, 0.12, 0.44], [0.88, 1, 0.54]]) {
    const count = 4 + Math.floor(r01(10 + from * 10) * 3);
    for (let k = 0; k < count; k++) {
      const f = hash3(k, 4, seed + from * 100); // 0..1 across the cluster
      const x = W * (from + (to - from) * f);
      const edge = from === 0 ? 1 - f : f; // 1 at the screen's edge
      const tall = H * tallest * (0.35 + 0.35 * edge + 0.3 * hash3(k, 3, seed + from * 100));
      pines.push({ x, top: shoreY(x) - tall, tall, wide: tall * 0.16 });
    }
  }
  // Smaller ones dotted along the forest at the feet of the slopes, poking up above it.
  for (let u = 0.1; u < 0.9; u += 0.012 + 0.02 * hash3(Math.round(u * 1000), 5, seed)) {
    if (u > leftEnd - 0.02 && u < rightEnd + 0.02) continue; // not in front of the big peak
    if (hash3(Math.round(u * 1000), 6, seed) < 0.35) continue;
    const x = W * u;
    const tall = shoreY(x) - forestTop(x) + H * (0.02 + 0.045 * hash3(Math.round(u * 1000), 7, seed));
    pines.push({ x, top: shoreY(x) - tall, tall, wide: tall * 0.17 });
  }
  // Is (x, y) inside a pine? A pine is a narrow cone made of tiers of drooping branches.
  const inPine = (x, y) => {
    for (const p of pines) {
      const d = y - p.top;
      if (d < 0 || d > p.tall) continue;
      const f = d / p.tall;
      const tier = (d / (p.tall / 8)) % 1; // each tier of branches widens toward its bottom
      if (Math.abs(x - p.x) < p.wide * f * (0.55 + 0.45 * tier) + cw * 0.4) return true;
    }
    return false;
  };

  const shore = new Int16Array(cols);
  for (let c = 0; c < cols; c++) {
    const x = (c + 0.5) * cw;
    shore[c] = Math.min(rows - 1, Math.round(shoreY(x) / ch));
    const ys = shore[c] * ch; // this column's shoreline, in pixels
    const far = farTop(x), slope = slopeTop(x);
    // The forest's top edge, a little ragged from column to column.
    const woods = forestTop(x) - ch * 1.6 * hash3(c, 1, seed);
    const inForest = (y) => y >= slope && y >= woods;
    // A thin line of trees along the far shore, one or two cells tall.
    const shoreTrees = 1 + (hash3(c, 9, seed) < 0.45 ? 1 : 0);
    for (let r = 0; r < shore[c]; r++) {
      const i = r * cols + c;
      const y = (r + 0.5) * ch;
      const h = hash3(c, r, seed + 7);
      const fromShore = shore[c] - 1 - r; // rows above the water: 0 is the row touching it
      let what = SKY;
      if (inPine(x, y)) what = PINE;
      else if (y >= slope) what = inForest(y) ? FOREST : SLOPE;
      else if (fromShore < shoreTrees) what = FOREST;
      else if (y >= far) what = FAR;
      if (what === SKY) continue;
      kind[i] = what;
      cells.push(i);

      if (what === PINE) {
        const isTop = !inPine(x, y - ch);
        fill[i] = pack(...PINE_FILL);
        glyph[i] = isTop ? code('^') : h < 0.3 ? code('A') : BLANK;
        ink[i] = pack(...PINE_INK);
        snow[i] = 0.05;
        continue;
      }
      if (what === FOREST) {
        // Pointed tree tops along the top edge of the forest, dark branches below.
        const isTop = y >= slope ? !inForest(y - ch) : fromShore === shoreTrees - 1;
        // The trees along the far shore stand in the mist, so they're paler.
        const misty = y >= slope ? 0.1 * smoothstep(ys - ch * 3, ys, y) : 0.4;
        fill[i] = pack(...mix(FOREST_FILL, MIST, misty));
        glyph[i] = isTop ? code('^') : h < 0.35 ? code('A') : h < 0.5 ? code('^') : BLANK;
        ink[i] = pack(...mix(isTop && h < 0.3 ? FOREST_TIP : FOREST_INK, MIST, misty));
        snow[i] = isTop ? 0.15 : 0.05;
        continue;
      }

      const top = what === FAR ? far : slope;
      const ridge = what === FAR ? farTop : slopeTop;
      const depth = y - top; // how far below the ridge, in pixels
      // Which way the mountain faces here (see THE LIGHT above): > 0 faces the light.
      const w = cw * 1.5 + depth * 0.7;
      const left = ridge(x - w), right = ridge(x + w);
      const facing = Number.isFinite(left) && Number.isFinite(right) ? (left - right) / (2 * w) : 0;
      const local = (ridge(x - cw) - ridge(x + cw)) / (2 * cw); // the ridge's slope right here
      // Gullies: long streaks running down the face, where snow collects.
      const slant = (depth / ch) * 0.45 * Math.sign(facing || 1);
      const gully = noise2(x / (cw * 2) + slant, depth / (ch * 10), seed + 20 + what);
      let color, g = BLANK, k = 1;
      if (what === FAR) {
        // Ribs: rock and snow alternating in streaks down the face, following its slope.
        const rib = noise2(x / (cw * 1.3) + slant * 1.4, depth / (ch * 5), seed + 25);
        const light = clamp(0.5 + facing * 1.8 + (gully - 0.5) * 0.3 + (rib - 0.5) * 0.35, 0, 1);
        const rocky = rib > 0.72 - Math.abs(facing) * 0.12 && depth > ch * 1.5;
        color = rocky ? mix(SNOW_ROCK, SNOW_SHADE, 0.4) : mix(SNOW_SHADE, SNOW_LIT, light);
        // Farther down, the mountain fades into the haze, then into the mist over the water.
        color = mix(color, HAZE, 0.15 + 0.35 * smoothstep(yh - H * 0.14, yh, y));
        color = mix(color, MIST, 0.55 * smoothstep(yh - H * 0.06, yh, y));
        snow[i] = rocky ? 0.2 : 0.5 + light * 0.5;
        if (depth < ch) {
          // The ridge line: / or \ along the slopes, ^ on the peaks.
          g = code(local > 0.35 ? '/' : local < -0.35 ? '\\' : ridge(x) <= Math.min(ridge(x - cw), ridge(x + cw)) ? '^' : '-');
          k = 1.2;
        } else if (rocky) {
          g = h < 0.4 ? code(':') : BLANK;
          k = 1.6;
        } else if (light < 0.45 && h < 0.3) {
          g = code(facing < 0 ? '\\' : '/'); // a little hatching in the shadows
          k = 1.35;
        }
      } else {
        // The dark slopes: mostly bare, dark rock, with snow lying in the gullies.
        const light = clamp(0.4 + facing * 1.4, 0, 1);
        const snowy = gully > 0.74;
        color = snowy ? mix(SLOPE_SHADE, SLOPE_SNOW, 0.5 + light * 0.5) : mix(SLOPE_SHADE, SLOPE_LIT, light);
        snow[i] = snowy ? 0.5 : 0.12;
        if (depth < ch) {
          g = code(local > 0.35 ? '/' : local < -0.35 ? '\\' : '-');
          k = 1.6;
        } else if (snowy && h < 0.45) {
          g = code(h < 0.2 ? ':' : '.');
          k = 1.4;
        }
      }
      fill[i] = pack(...color);
      glyph[i] = g;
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
