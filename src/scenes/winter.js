// Winter: snowy mountains over a cold lake at night, seen from the side (unlike the other
// themes, which look straight down).
// Same scene shape as koi-pond.js (see the list of what a scene provides at the top of that file).
//
// The screen is split at the horizon: sky above, lake below. The sky and the lake are the
// ground (lake.js); the mountains and the pine forest along the far shore are solid cells
// drawn on top of it (mountains.js). The northern lights are part of the sky (aurora.js), and
// their light tints the snow.
//
// The mouse ripples the lake (and a click makes a splash): that's a wave simulation (water.js),
// whose slopes bend the reflections. It thinks the cells are much taller than they are, so a
// ring of ripples comes out as a flat oval, the way a circle on the water looks from the shore.
import { NightLake } from '../engine/lake.js';
import { clamp, rand } from '../engine/math.js';
import { Water } from '../engine/water.js';
import { buildLand, drawLand } from './mountains.js';

const PALETTE = {
  background: [3, 6, 16],
  grid: [170, 190, 255, 0.03],
  trailAlpha: 0.85,
  trail: [150, 200, 255],
};

const HORIZON = 0.63; // where the far shore is, as a fraction of the screen's height
const FLATTEN = 2.4; // how much flatter ripples look than they would from straight above

export function createWinter() {
  const tuning = { fog: 0, shimmer: 0, sparkle: 0, trail: 0, trailFade: 1, grid: 1 };
  const seed = Math.floor(rand(0, 1000));
  const lake = new NightLake({ seed });
  const water = new Water();
  lake.water = water;
  let land = null;
  let time = 0;
  let shore = 0; // the shoreline, in pixels from the top
  let size = { w: 0, h: 0 };
  let lastPointer = null;
  let nextRise = rand(3, 8);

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
      water.resize(cols, rows, cw, ch);
      water.aspect = cw / (ch * FLATTEN);
      // Everything above the shoreline is land, so waves bounce off the shore.
      water.solid = new Uint8Array(cols * rows).fill(1, 0, (hr + 1) * cols);
      shore = hr * ch;
      size = { w, h };
    },

    step(dt) {
      time += dt;
      // Now and then something breaks the surface somewhere out on the lake: a fish rising.
      nextRise -= dt;
      if (nextRise <= 0) {
        nextRise = rand(4, 10);
        water.disturb(rand(0.05, 0.95) * size.w, shore + rand(0.15, 0.85) * (size.h - shore), rand(0.5, 0.9), 1);
      }
      water.step(dt);
    },

    draw(pen) {
      drawLand(land, pen, lake.glow);
    },

    // A click on the lake: a splash.
    tap(x, y) {
      if (y > shore + 4) water.disturb(x, y, 1.6, 1.6);
    },

    // The mouse drags through the lake: the faster it moves, the bigger the wake.
    pointer(x, y) {
      const now = performance.now();
      if (lastPointer && now - lastPointer.t < 200 && y > shore && lastPointer.y > shore) {
        const dt = Math.max(0.008, (now - lastPointer.t) / 1000);
        const speed = Math.hypot(x - lastPointer.x, y - lastPointer.y) / dt;
        water.disturbLine(lastPointer.x, lastPointer.y, x, y, clamp(speed / 12000, 0.01, 0.1), 1.1);
      }
      lastPointer = { x, y, t: now };
    },
    setDensity() {}, // no animals here (yet)
  };
}
