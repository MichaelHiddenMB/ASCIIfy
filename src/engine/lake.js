// The winter scene's ground: a night sky above a still, cold lake, seen from the side.
//
// Like water.js and grass.js, it fills two things per cell every frame for the renderer: a
// color (the smooth background, stretched across the screen) and, optionally, a character
// drawn on top. Above the horizon row that's the sky: a gradient from near-black at the top
// to a cold blue glow at the horizon, the northern lights (aurora.js) and twinkling stars.
// Under the mountains it paints the mountain's own color (tinted by the aurora's light the same
// way mountains.js tints the solid cells), so the thin gaps between cells don't show sky.
// Below the horizon is the lake.
//
// THE REFLECTIONS. Still water is a mirror: a spot on the lake shows the bit of sky (or
// mountain) as far ABOVE the shoreline as the spot is below it. So each cell of the lake looks
// up its mirror cell in the sky's colors and paints that. Three things make it look like real
// water rather than glass:
//   - Small waves tilt the surface, so each cell actually shows a spot a little to one side or
//     up or down from its mirror cell. That shift drifts slowly (it's noise, see noise.js), so
//     the reflection wobbles. The waves are seen in perspective: near the far shore they're far
//     away and tiny, close to you they're bigger, so the shift grows toward the bottom.
//   - Ripples smear a reflection downward into streaks, so each cell blends a few samples
//     above and below its mirror spot, spread a little wider closer to you.
// Each column mirrors about its own shoreline: a mirror flips things about where they touch
// the water, so a mountain standing in the water at the side of the bay is reflected straight
// down from its own foot, while in the middle the far shore is the line.
//   - Water reflects more when you look across it than when you look down into it (the
//     "Fresnel effect"): near the far shore the reflection is almost as bright as the sky,
//     at the bottom of the screen it fades into the dark water.
// The mouse and clicks make real ripples too: a wave simulation (water.js, set by the scene as
// `this.water`) whose slopes are added to the waves' shift, and whose crests get characters.
// The characters are mirrored too, flipped upside down (/ becomes \, ^ becomes v), and
// dimmer: the mountains, the aurora's rays and the brighter stars. A few faint dashes mark
// the crests of the little waves.
import { Aurora } from './aurora.js';
import { ShootingStars } from './meteors.js';
import { clamp, hash3 } from './math.js';
import { noise2 } from './noise.js';
import { lineGlyph } from './renderer.js';

const SKY_TOP = [4, 8, 22];
const SKY_LOW = [28, 46, 84];
const LAKE_FAR = [8, 16, 28]; // the water near the far shore
const LAKE_NEAR = [3, 8, 15]; // the water at the bottom of the screen
const STAR_COLORS = [[236, 240, 255], [210, 224, 255], [255, 240, 214]];
const TINT = [0.8, 0.9, 1]; // cold water soaks up a little red from what it reflects
const MIST = [118, 138, 176];

// A character turned upside down, as seen in a reflection.
const FLIP = new Map([['/', '\\'], ['\\', '/'], ['^', 'v'], ['A', 'V'], ['_', '-'], ["'", '.'], ['.', "'"], ['|', '|'], [':', ':'], ['#', '#'], ['%', '%'], ['-', '-'], ['*', '*'], ['+', '+']]
  .map(([a, b]) => [a.charCodeAt(0), b.charCodeAt(0)]));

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
    this.meteors = new ShootingStars();
    this.rings = []; // little ripple rings where snowflakes land (see addRing)
    this.now = 0;
    // Each cell's color is drawn as a sharp block instead of being blended smoothly into its
    // neighbours (see renderer.js), so the sky and lake are as crisp as the mountains.
    this.crisp = true;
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
    this.from = new Int32Array(n).fill(-1); // for each lake cell, the sky cell it reflects (after the waves)
  }

  // The sky's color at a point between cells (blending the four cells around it), into out[0..2].
  sampleAbove(x, y, out) {
    const { cols, rows, above } = this;
    x = clamp(x, 0, cols - 1.001);
    y = clamp(y, 0, rows - 1.001);
    const c = x | 0, r = y | 0, fx = x - c, fy = y - r;
    const i = (r * cols + c) * 3, j = i + cols * 3;
    for (let k = 0; k < 3; k++) {
      const top = above[i + k] + (above[i + 3 + k] - above[i + k]) * fx;
      const bottom = above[j + k] + (above[j + 3 + k] - above[j + k]) * fx;
      out[k] += top + (bottom - top) * fy;
    }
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
    // ...and now and then a shooting star (meteors.js)...
    this.meteors.update(t, W, H, hr, ch);
    this.meteors.paint(above, glyph, glyphColor, land.kind, cols, hr, cw, ch, packStep);
    // ...and the land's own colors, lit by the aurora, where the mountains are.
    for (const i of land.cells) {
      const f = land.fill[i], s = land.snow[i], o = i * 3, g = (i % cols) * 3;
      above[o] = (f >>> 16) + glow[g] * s;
      above[o + 1] = ((f >>> 8) & 255) + glow[g + 1] * s;
      above[o + 2] = (f & 255) + glow[g + 2] * s;
    }
    // Everything above the water is drawn as it is. Under the water line, `above` just
    // repeats the color at the shore, so a reflection that looks a little past it still finds
    // the shore there rather than nothing.
    const shore = land.shore;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < shore[c]; r++) {
        const i = r * cols + c, o = i * 4, k = i * 3;
        rgba[o] = above[k];
        rgba[o + 1] = above[k + 1];
        rgba[o + 2] = above[k + 2];
        rgba[o + 3] = 255;
      }
      const top = ((shore[c] - 1) * cols + c) * 3;
      for (let r = shore[c]; r < rows; r++) {
        const k = (r * cols + c) * 3;
        above[k] = above[top];
        above[k + 1] = above[top + 1];
        above[k + 2] = above[top + 2];
      }
    }

    // Characters in the sky: the aurora's rays as vertical marks (brighter rays, bolder
    // marks), and stars, which twinkle: each one's brightness drifts up and down at its own pace.
    for (let i = 0; i < hr * cols; i++) {
      const I = light[i], rs = ray[i];
      if (glyph[i]) continue; // a shooting star is passing through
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

    this.now = t;
    this.reflect(t);
    this.drawRings(t);
    this.mist(t);
  }

  // The lake: the mirrored sky (see THE REFLECTIONS at the top).
  reflect(t) {
    const { cols, rows, hr, rgba, glyph, glyphColor, land, light, ray, from, seed } = this;
    const h = this.water && this.water.cols === cols ? this.water.h : null;
    const sum = [0, 0, 0];
    const lakeRows = rows - hr;
    const shore = land.shore;
    for (let r = hr; r < rows; r++) {
      const p = (r - hr + 0.5) / lakeRows; // 0 at the far shore, 1 at the bottom of the screen
      // Perspective: how far away this row of water is (large near the far shore).
      const far = 1 / (p + 0.05);
      const shiftX = 0.15 + 1.3 * p, shiftY = 0.1 + 0.7 * p; // how far the waves move the image, in cells (a calm lake: not far)
      const smear = 0.2 + 1.1 * p; // how far the streaks reach, in rows
      const reflects = 0.9 - 0.36 * p; // the Fresnel effect: less reflection close up
      const wz = far * 5 + t * 0.45; // waves roll in toward you
      for (let c = 0; c < cols; c++) {
        if (r < shore[c]) continue; // land, at the sides of the bay
        const i = r * cols + c, o = i * 4;
        const mirror = 2 * shore[c] - 1 - r; // the row as far above this column's shore as we are below it
        // The waves' slope here, from noise laid out in perspective across the water.
        const wx = ((c + 0.5 - cols / 2) / cols) * far * 9;
        let dx = (noise2(wx + t * 0.1, wz, seed + 40) - 0.5) * 2 * shiftX;
        let dy = (noise2(wx - t * 0.07, wz + 7.3, seed + 41) - 0.5) * 2 * shiftY;
        // Ripples from the mouse: their slope tilts the mirror much further.
        let gx = 0, gy = 0;
        if (h && r > shore[c] && r < rows - 1 && c > 0 && c < cols - 1) {
          gx = (h[i + 1] - h[i - 1]) * 0.5;
          gy = (h[i + cols] - h[i - cols]) * 0.5;
          dx += gx * 9;
          dy += gy * 5;
        }
        const ripple = Math.hypot(gx, gy);
        const sx = c + dx, sy = mirror + dy;
        sum[0] = sum[1] = sum[2] = 0;
        this.sampleAbove(sx, sy, sum);
        this.sampleAbove(sx, sy - smear * 0.5, sum);
        this.sampleAbove(sx, sy + smear, sum);
        const f = (r - hr + 0.5) / lakeRows;
        for (let k = 0; k < 3; k++) {
          const water = LAKE_FAR[k] + (LAKE_NEAR[k] - LAKE_FAR[k]) * f;
          // A ripple's face tilted toward you catches a little more of the sky's light.
          rgba[o + k] = (water * (1 - reflects) + (sum[k] / 3) * reflects * TINT[k]) * (1 + clamp(-gy * 4.5, -0.35, 0.7));
        }
        rgba[o + 3] = 255;

        // Characters: whatever's at the mirrored cell, flipped and dimmed.
        const sc = clamp(Math.round(sx), 0, cols - 1), sr = clamp(Math.round(sy), 0, shore[sc] - 1);
        const j = sr * cols + sc;
        from[i] = j;
        const crest = noise2(wx * 2.2 - t * 0.05, wz * 1.8 + 3.1, seed + 42);
        const dim = reflects * 0.75;
        let g = 0, gc = 0;
        if (land.kind[j] && land.glyph[j] !== 32) {
          g = FLIP.get(land.glyph[j]) ?? land.glyph[j];
          const ink = land.ink[j];
          gc = packStep((ink >>> 16) * dim * TINT[0], ((ink >>> 8) & 255) * dim * TINT[1], (ink & 255) * dim);
        } else if (ripple > 0.045) {
          g = lineGlyph(Math.atan2(gy * 2.2, gx) + Math.PI / 2).charCodeAt(0); // a ripple's crest
          const k = 1.3 + clamp(ripple * 3, 0, 0.8);
          gc = packStep(rgba[o] * k + 16, rgba[o + 1] * k + 22, rgba[o + 2] * k + 30);
        } else if (glyph[j] && light[j] > 0.3 && ray[j] > 0.4) {
          g = FLIP.get(glyph[j]) ?? glyph[j]; // the aurora's rays
          const gcol = glyphColor[j];
          gc = packStep((gcol >>> 16) * dim, ((gcol >>> 8) & 255) * dim, (gcol & 255) * dim);
        } else if (crest > 0.78 - 0.06 * p && hash3(c, r, (t * 0.8) | 0) < 0.4) {
          g = (crest > 0.8 ? '~' : '-').charCodeAt(0); // the crest of a little wave catching the light
          const k = 1.25 + 0.4 * p;
          gc = packStep(rgba[o] * k + 10, rgba[o + 1] * k + 14, rgba[o + 2] * k + 20);
        } else if (glyph[j] && p < 0.6 && hash3(c, r, seed) < 0.7) {
          g = glyph[j]; // a star, if the water's calm enough here to show it
          const gcol = glyphColor[j];
          gc = packStep((gcol >>> 16) * dim * 0.8, ((gcol >>> 8) & 255) * dim * 0.8, (gcol & 255) * dim * 0.8);
        }
        glyph[i] = g;
        glyphColor[i] = gc;
      }
    }
  }

  // A little ring of ripples spreading out from (x, y) (in pixels), `size` pixels across at
  // its widest: where a snowflake lands on the lake.
  addRing(x, y, size) {
    if (this.rings.length > 120) return;
    this.rings.push({ x, y, size, born: this.now, life: 0.8 + size / 30 });
  }

  // The rings: each is an oval (the water is seen from the side, so a round ring looks
  // squashed flat) that grows outward and fades as it goes. The cells along its edge catch a
  // little more light, so it shows as a faint bright oval on the water.
  drawRings(t) {
    const { cols, rows, cw, ch, rgba, land } = this;
    this.rings = this.rings.filter((g) => t - g.born < g.life && t >= g.born);
    for (const g of this.rings) {
      const f = (t - g.born) / g.life; // 0 when it starts, 1 when it's gone
      const rx = Math.max(cw * 0.9, g.size * (0.25 + 0.75 * Math.sqrt(f)) * 0.5); // at least a cell, so far ones still glint
      const ry = rx / 3.2; // squashed flat by the low viewing angle
      const strength = 0.6 * (1 - f) ** 1.5;
      const c0 = Math.max(0, Math.floor((g.x - rx * 1.4) / cw)), c1 = Math.min(cols - 1, Math.floor((g.x + rx * 1.4) / cw));
      const r0 = Math.max(0, Math.floor((g.y - ry * 1.4 - ch) / ch)), r1 = Math.min(rows - 1, Math.floor((g.y + ry * 1.4 + ch) / ch));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (r < land.shore[c]) continue;
          const dx = ((c + 0.5) * cw - g.x) / rx, dy = ((r + 0.5) * ch - g.y) / Math.max(ry, ch * 0.5);
          const d = Math.sqrt(dx * dx + dy * dy);
          const k = strength * Math.exp(-(((d - 1) / 0.35) ** 2));
          if (k < 0.02) continue;
          const o = (r * cols + c) * 4;
          rgba[o] += (190 - rgba[o]) * k;
          rgba[o + 1] += (205 - rgba[o + 1]) * k;
          rgba[o + 2] += (235 - rgba[o + 2]) * k;
        }
      }
    }
  }

  // Mist lying low over the water along the far shore: a pale band a few rows tall, thicker in
  // some places than others, slowly drifting sideways. It sits over the sky and the water there
  // (the mountains and trees have their own mist worked into their colors, see mountains.js).
  mist(t) {
    const { cols, rows, rgba, land, seed } = this;
    for (let c = 0; c < cols; c++) {
      const s = land.shore[c]; // the band follows the shoreline, which curves forward at the sides
      for (let r = Math.max(0, s - 4); r < Math.min(rows, s + 4); r++) {
        const band = Math.exp(-(((r + 0.5 - s) / 1.4) ** 2));
        const i = r * cols + c;
        if (land.kind[i]) continue;
        const n = noise2(c * 0.06 - t * 0.04, r * 0.35 + t * 0.015, seed + 50);
        const m = 0.26 * band * (0.1 + 0.9 * n * n); // patchy: thick in places, almost clear in others
        const o = i * 4;
        rgba[o] += (MIST[0] - rgba[o]) * m;
        rgba[o + 1] += (MIST[1] - rgba[o + 1]) * m;
        rgba[o + 2] += (MIST[2] - rgba[o + 2]) * m;
      }
    }
  }
}
