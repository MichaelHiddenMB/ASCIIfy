// The winter scene's ground: a night sky above a still, cold lake, seen from the side.
//
// Like water.js and grass.js, it fills two things per cell every frame for the renderer: a
// color (the smooth background, stretched across the screen) and, optionally, a character
// drawn on top. Above the horizon row that's the sky: a gradient from near-black at the top
// to a cold blue glow at the horizon, the northern lights (aurora.js) and twinkling stars.
// Under the mountains it paints the mountain's own color (tinted by the aurora's light the same
// way mountains.js tints the solid cells), so the thin gaps between cells don't show sky.
// Below the horizon is the lake.
import { Aurora } from './aurora.js';
import { clamp, hash3 } from './math.js';

const SKY_TOP = [3, 6, 16];
const SKY_LOW = [18, 30, 52];
const LAKE_FAR = [8, 16, 28]; // the water near the far shore
const LAKE_NEAR = [3, 8, 15]; // the water at the bottom of the screen
const STAR_COLORS = [[236, 240, 255], [210, 224, 255], [255, 240, 214]];

const pack = (r, g, b) => (clamp(Math.round(r), 0, 255) << 16) | (clamp(Math.round(g), 0, 255) << 8) | clamp(Math.round(b), 0, 255);
// Rounds a color to steps of 8, so characters can be drawn in batches of the same color
// (the renderer groups ground characters by color: fewer colors, fewer groups, faster).
const packStep = (r, g, b) => pack(Math.round(r / 8) * 8, Math.round(g / 8) * 8, Math.round(b / 8) * 8);

export class NightLake {
  constructor({ seed = Math.floor(Math.random() * 1000) } = {}) {
    this.seed = seed;
    this.cols = 0;
    this.rows = 0;
    this.land = null;
    this.hr = 0;
    this.stars = [];
    this.aurora = new Aurora(seed);
  }

  resize(cols, rows, cw, ch) {
    this.cw = cw;
    this.ch = ch;
    if (cols === this.cols && rows === this.rows) return;
    this.cols = cols;
    this.rows = rows;
    const n = cols * rows;
    this.rgba = new Uint8ClampedArray(n * 4);
    this.glyph = new Uint16Array(n);
    this.glyphColor = new Uint32Array(n);
    this.above = new Float32Array(n * 3); // the sky's colors, before they're turned into pixels
    this.light = new Float32Array(n); // how bright the aurora is in each cell
    this.ray = new Float32Array(n); // how strong its rays are in each cell
  }

  // Light the aurora casts down on the land, per column ([r, g, b] triples).
  get glow() {
    return this.aurora.glow;
  }

  // The scenery (from mountains.js) and the horizon row. Scatters stars across the open sky.
  setLand(land, hr) {
    this.land = land;
    this.hr = hr;
    this.stars = [];
    const { cols, seed } = this;
    for (let r = 0; r < hr; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (land.kind[i] || hash3(c, r, seed) > 0.018) continue;
        const bright = hash3(c, r, seed + 1);
        this.stars.push({
          i,
          glyph: (bright > 0.93 ? '+' : bright > 0.75 ? '*' : '.').charCodeAt(0),
          base: 0.35 + bright * 0.65 * (1 - 0.5 * (r / hr)), // stars fade a little toward the horizon haze
          color: STAR_COLORS[(hash3(c, r, seed + 2) * STAR_COLORS.length) | 0],
          phase: hash3(c, r, seed + 3) * 6.28,
          speed: 1 + hash3(c, r, seed + 4) * 3,
        });
      }
    }
  }

  surface(t, W, H) {
    const { cols, rows, hr, cw, ch, rgba, glyph, glyphColor, land, above, light, ray } = this;
    if (!land) return;
    glyph.fill(0);

    // The sky: a gradient, brighter toward the horizon...
    for (let r = 0; r < hr; r++) {
      const f = (r + 0.5) / hr, k = f * f; // the glow gathers near the horizon
      const R = SKY_TOP[0] + (SKY_LOW[0] - SKY_TOP[0]) * k, G = SKY_TOP[1] + (SKY_LOW[1] - SKY_TOP[1]) * k, B = SKY_TOP[2] + (SKY_LOW[2] - SKY_TOP[2]) * k;
      for (let c = 0; c < cols; c++) {
        const o = (r * cols + c) * 3;
        above[o] = R;
        above[o + 1] = G;
        above[o + 2] = B;
      }
    }
    // ...with the aurora's light added in...
    this.aurora.paint(t, above, light, ray, land.kind, cols, hr, cw, ch, W, H);
    const glow = this.aurora.glow;
    // ...and the land's own colors, lit by the aurora, where the mountains are.
    for (const i of land.cells) {
      const f = land.fill[i], s = land.snow[i], o = i * 3, g = (i % cols) * 3;
      above[o] = (f >>> 16) + glow[g] * s;
      above[o + 1] = ((f >>> 8) & 255) + glow[g + 1] * s;
      above[o + 2] = (f & 255) + glow[g + 2] * s;
    }
    for (let i = 0; i < hr * cols; i++) {
      const o = i * 4, k = i * 3;
      rgba[o] = above[k];
      rgba[o + 1] = above[k + 1];
      rgba[o + 2] = above[k + 2];
      rgba[o + 3] = 255;
    }

    // Characters in the sky: the aurora's rays as vertical marks (brighter rays, bolder
    // marks), and stars, which twinkle: each one's brightness drifts up and down at its own pace.
    for (let i = 0; i < hr * cols; i++) {
      const I = light[i], rs = ray[i];
      if (I < 0.3 || rs < 0.4 || hash3(i, 0, this.seed) > 0.25 + rs * 0.6) continue;
      const k = i * 3;
      glyph[i] = (rs > 0.7 && I > 0.6 ? '|' : rs > 0.55 ? ':' : "'").charCodeAt(0);
      const lift = 0.45 + Math.min(0.5, I * 0.4);
      glyphColor[i] = packStep(above[k] + (255 - above[k]) * lift * 0.5, above[k + 1] + (255 - above[k + 1]) * lift, above[k + 2] + (255 - above[k + 2]) * lift * 0.7);
    }
    for (const s of this.stars) {
      if (glyph[s.i]) continue; // hidden by a bright ray
      const k = s.base * (0.65 + 0.35 * Math.sin(t * s.speed + s.phase)) * (1 - Math.min(0.7, light[s.i]));
      glyph[s.i] = s.glyph;
      glyphColor[s.i] = packStep(s.color[0] * k, s.color[1] * k, s.color[2] * k);
    }

    // The lake (for now): dark water, a little lighter toward the far shore.
    for (let r = hr; r < rows; r++) {
      const f = (r - hr + 0.5) / (rows - hr);
      for (let c = 0; c < cols; c++) {
        const o = (r * cols + c) * 4;
        rgba[o] = LAKE_FAR[0] + (LAKE_NEAR[0] - LAKE_FAR[0]) * f;
        rgba[o + 1] = LAKE_FAR[1] + (LAKE_NEAR[1] - LAKE_FAR[1]) * f;
        rgba[o + 2] = LAKE_FAR[2] + (LAKE_NEAR[2] - LAKE_FAR[2]) * f;
        rgba[o + 3] = 255;
      }
    }
  }
}
