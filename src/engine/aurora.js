// The northern lights (aurora): glowing curtains of light hanging in the night sky.
//
// WHAT THEY LOOK LIKE. A real aurora is a curtain: a wavy band across the sky with a sharp,
// bright lower edge, fading out upward. Low down it's green; higher up it turns blue and then
// purple-red, because the air up there glows in different colors. Inside the curtain are fine
// vertical streaks ("rays") that flicker and slide sideways, and the whole curtain slowly
// folds and drifts, brightening and dimming, with surges of light running along it.
//
// HOW IT'S MADE. Each curtain is a few numbers: how high its lower edge hangs, how much that
// edge waves, how tall the curtain is and how bright. For every column of the sky we work out,
// from noise (smooth randomness, see noise.js) that drifts with time:
//   - where the lower edge is in this column (the wavy line, slowly folding)
//   - how bright the curtain is here (some stretches fade away completely, then come back)
//   - the rays: fine noise across the columns, moving sideways, that makes some columns of
//     the curtain brighter and taller than their neighbours
// Then, going up the column from the lower edge, the light falls off: sharply below the
// edge, slowly above it. The light is ADDED to the sky's color, the way light adds to light.
//
// It also works out how much light the aurora casts down on the land below it, column by
// column (`glow`), so snow on the mountains can take on its green tint.
import { clamp, smoothstep } from './math.js';
import { noise1 } from './noise.js';

const GREEN = [70, 255, 150];
const BLUE = [80, 130, 240];
const PURPLE = [170, 60, 180];

export class Aurora {
  constructor(seed = 0) {
    this.seed = seed;
    // base: lower edge height (fraction of the screen from the top); wave: how far it swings;
    // tall: curtain height (fraction of the screen); fold: how many bends across the screen;
    // drift: how fast the bends move; power: brightness.
    this.curtains = [
      { base: 0.33, wave: 0.07, tall: 0.17, fold: 1.4, drift: 0.045, power: 1, seed: seed + 10 },
      { base: 0.19, wave: 0.05, tall: 0.12, fold: 2.1, drift: -0.035, power: 0.65, seed: seed + 20 },
      { base: 0.45, wave: 0.05, tall: 0.15, fold: 1.1, drift: 0.03, power: 0.75, seed: seed + 30 },
    ];
    this.cols = 0;
  }

  // Adds the aurora into `sky` (r, g, b per cell, rows 0 to hr-1) and records, per cell, how
  // bright it is (`light`) and how strong its rays are (`ray`, for picking characters).
  // `skip[i]` is nonzero for cells the aurora is hidden behind (the land).
  paint(t, sky, light, ray, skip, cols, hr, cw, ch, W, H) {
    if (this.cols !== cols) {
      this.cols = cols;
      this.glow = new Float32Array(cols * 3);
      this.rawGlow = new Float32Array(cols * 3);
      this.colRay = new Float32Array(cols);
    }
    const { glow, rawGlow, colRay } = this;
    rawGlow.fill(0);
    light.fill(0, 0, cols * hr);
    ray.fill(0, 0, cols * hr);
    for (const k of this.curtains) {
      const pulse = 0.7 + 0.3 * Math.sin(t * 0.33 + k.seed); // the whole curtain breathes
      for (let c = 0; c < cols; c++) {
        const x = (c + 0.5) * cw, u = x / W;
        // The lower edge: two layers of slowly sliding noise, so it folds and bends.
        const edge = H * (k.base
          + k.wave * (2 * noise1(u * k.fold * 2 + t * k.drift, k.seed) - 1)
          + k.wave * 0.45 * (2 * noise1(u * k.fold * 5.3 - t * k.drift * 2.2, k.seed + 1) - 1)
          // ...and a small ripple running along it, the way a real curtain shivers.
          + k.wave * 0.18 * Math.sin(u * 22 - t * 1.1 + k.seed));
        // Stretches where the curtain is bright or fades to a faint glow, slowly changing.
        const patch = 0.18 + 0.82 * smoothstep(0.22, 0.72, noise1(u * 2.6 + t * 0.04, k.seed + 2));
        // A surge of light running along the curtain.
        const surge = 0.68 + 0.32 * Math.sin(u * 13 - t * 0.9 + k.seed);
        // The rays: fine noise across the columns, sliding sideways and flickering.
        const fine = noise1(c * 0.42 + t * 0.6, k.seed + 3), broad = noise1(c * 0.11 - t * 0.25, k.seed + 4);
        const r = clamp((fine * 0.6 + broad * 0.4 - 0.25) * 1.6, 0, 1);
        const strength = k.power * patch * pulse * surge * (0.45 + 0.75 * r * r);
        if (strength < 0.01) continue;
        const tall = H * k.tall * (0.6 + 0.7 * r); // bright rays reach higher
        const sharp = ch * 0.6;
        for (let row = 0; row < hr; row++) {
          const i = row * cols + c;
          if (skip[i]) continue;
          const dy = edge - (row + 0.5) * ch; // how far above the lower edge (negative = below it)
          if (dy < -3 * sharp || dy > tall * 3) continue;
          const v = dy < 0 ? Math.exp(-((dy / sharp) ** 2)) : Math.exp(-dy / tall) * (0.55 + 0.45 * Math.exp(-dy / (ch * 1.5)));
          const I = strength * v;
          if (I < 0.004) continue;
          // Green low down, blue then purple higher up.
          const f = dy / tall;
          const b = smoothstep(0.4, 1.3, f), p = smoothstep(1.1, 2.4, f);
          const o = i * 3;
          for (let j = 0; j < 3; j++) {
            const col = GREEN[j] + (BLUE[j] - GREEN[j]) * b;
            sky[o + j] += (col + (PURPLE[j] - col) * p) * I * 1.15;
            rawGlow[c * 3 + j] += GREEN[j] * I * (ch / H) * (1 - b);
          }
          light[i] += I;
          ray[i] = Math.max(ray[i], r * Math.min(1, I * 2.5));
        }
      }
    }
    // Light spreads out as it falls, so blur the glow across neighbouring columns.
    const reach = Math.max(2, Math.round(cols / 30));
    for (let c = 0; c < cols; c++) {
      let a = 0, g = 0, b = 0, n = 0;
      for (let d = -reach; d <= reach; d++) {
        const cc = clamp(c + d, 0, cols - 1) * 3;
        a += rawGlow[cc];
        g += rawGlow[cc + 1];
        b += rawGlow[cc + 2];
        n++;
      }
      glow[c * 3] = Math.min(60, (a / n) * 1.6);
      glow[c * 3 + 1] = Math.min(60, (g / n) * 1.6);
      glow[c * 3 + 2] = Math.min(60, (b / n) * 1.6);
    }
  }
}
