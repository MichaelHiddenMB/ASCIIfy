// The winter scene's ground: a night sky above a still, cold lake, seen from the side.
//
// Like water.js and grass.js, it fills two things per cell every frame for the renderer: a
// color (the smooth background, stretched across the screen) and, optionally, a character
// drawn on top. Above the horizon row that's the sky: a gradient from near-black at the top
// to a cold blue glow at the horizon, plus twinkling stars. Under the mountains it paints the
// mountain's own color, so the thin gaps between their solid cells don't show sky.
// Below the horizon is the lake.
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

  surface(t) {
    const { cols, rows, hr, rgba, glyph, glyphColor, land } = this;
    glyph.fill(0);
    for (let r = 0; r < rows; r++) {
      let base;
      if (r < hr) {
        const f = (r + 0.5) / hr;
        const k = f * f; // the glow gathers near the horizon
        base = [SKY_TOP[0] + (SKY_LOW[0] - SKY_TOP[0]) * k, SKY_TOP[1] + (SKY_LOW[1] - SKY_TOP[1]) * k, SKY_TOP[2] + (SKY_LOW[2] - SKY_TOP[2]) * k];
      } else {
        const f = (r - hr + 0.5) / (rows - hr);
        base = [LAKE_FAR[0] + (LAKE_NEAR[0] - LAKE_FAR[0]) * f, LAKE_FAR[1] + (LAKE_NEAR[1] - LAKE_FAR[1]) * f, LAKE_FAR[2] + (LAKE_NEAR[2] - LAKE_FAR[2]) * f];
      }
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c, o = i * 4;
        if (land && land.kind[i]) {
          const f = land.fill[i];
          rgba[o] = f >>> 16;
          rgba[o + 1] = (f >>> 8) & 255;
          rgba[o + 2] = f & 255;
        } else {
          rgba[o] = base[0];
          rgba[o + 1] = base[1];
          rgba[o + 2] = base[2];
        }
        rgba[o + 3] = 255;
      }
    }
    // Stars twinkle: each one's brightness drifts up and down at its own pace.
    for (const s of this.stars) {
      const k = s.base * (0.65 + 0.35 * Math.sin(t * s.speed + s.phase));
      glyph[s.i] = s.glyph;
      glyphColor[s.i] = packStep(s.color[0] * k, s.color[1] * k, s.color[2] * k);
    }
  }
}
