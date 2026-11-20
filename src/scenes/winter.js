// Winter: snowy mountains over a cold lake at night, seen from the side (unlike the other
// themes, which look straight down).
// Same scene shape as koi-pond.js (see the list of what a scene provides at the top of that file).
//
// The screen is split at the horizon: sky above, lake below. The sky and the lake are the
// ground (lake.js); the mountains and the pine forest along the far shore are solid cells
// drawn on top of it (mountains.js). The northern lights are part of the sky (aurora.js), and
// their light tints the snow.
import { NightLake } from '../engine/lake.js';
import { rand } from '../engine/math.js';
import { buildLand, drawLand } from './mountains.js';

const PALETTE = {
  background: [3, 6, 16],
  grid: [170, 190, 255, 0.03],
  trailAlpha: 0.85,
  trail: [150, 200, 255],
};

const HORIZON = 0.63; // where the far shore is, as a fraction of the screen's height

export function createWinter() {
  const tuning = { fog: 0, shimmer: 0, sparkle: 0, trail: 0, trailFade: 1, grid: 1 };
  const seed = Math.floor(rand(0, 1000));
  const lake = new NightLake({ seed });
  let land = null;
  let time = 0;

  return {
    palette: PALETTE,
    tuning,
    ground: lake,
    events: [],
    get time() { return time; },

    resize(w, h, cw, ch) {
      const cols = Math.ceil(w / cw), rows = Math.ceil(h / ch);
      const hr = Math.round(rows * HORIZON);
      lake.resize(cols, rows, cw, ch);
      land = buildLand({ cols, rows, cw, ch, hr, W: w, H: h, seed });
      lake.setLand(land, hr);
    },

    step(dt) {
      time += dt;
    },

    draw(pen) {
      drawLand(land, pen, lake.glow);
    },

    tap() {},
    pointer() {},
    setDensity() {}, // no animals here (yet)
  };
}
