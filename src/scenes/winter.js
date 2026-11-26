// Winter: a mountain lake in a valley at night, seen from the side (unlike the other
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
import { Snowfall } from '../engine/snowfall.js';
import { Water } from '../engine/water.js';
import { FOREST, PINE, buildLand, drawLand } from './mountains.js';

const PALETTE = {
  background: [3, 6, 16],
  grid: [170, 190, 255, 0.03],
  trailAlpha: 0.85,
  trail: [150, 200, 255],
};

const HORIZON = 0.6; // where the shoreline is, as a fraction of the screen's height
const FLATTEN = 2.4; // how much flatter ripples look than they would from straight above

export function createWinter(options = {}) {
  const tuning = { fog: 0, shimmer: 0, sparkle: 0, trail: 0, trailFade: 1, grid: 1 };
  const seed = Math.floor(rand(0, 1000));
  const lake = new NightLake({ seed });
  const water = new Water();
  lake.water = water;
  let land = null;
  let time = 0;
  let size = { w: 0, h: 0 };
  let lastPointer = null;
  let nextRise = rand(3, 8);
  const snowfall = new Snowfall();
  let snowing = Boolean(options.snow);
  // A snowflake landing on the lake makes a tiny ripple: smaller and fainter the further away
  // it lands (z is its nearness, 0 far .. 1 near), the way everything shrinks with distance.
  snowfall.onLand = (x, y, z) => {
    if (!onLake(x, y, 1)) return;
    lake.addRing(x, y, 10 + 34 * z * z);
    water.disturb(x, y, 0.15 + 0.4 * z, 0.6 + 0.8 * z); // and a little wobble in the reflection
  };

  // Is (x, y) on the water, at least `margin` rows out from the shore?
  function onLake(x, y, margin = 0) {
    if (!land) return false;
    const c = Math.floor(x / size.cw), r = Math.floor(y / size.ch);
    return c >= 0 && c < land.cols && r < land.rows && r >= land.shore[c] + margin;
  }

  // Does something in cell i stand in front of a snowflake at nearness z (0 far .. 1 near)?
  // The tall pines are close to us, so they hide all but the nearest flakes; the trees along
  // the far shore only hide flakes further off than they are. The mountains are far away,
  // so the snow is always in front of them.
  function hides(i, z) {
    const k = land.kind[i];
    return (k === PINE && z < 0.45) || (k === FOREST && z < 0.08);
  }

  return {
    palette: PALETTE,
    tuning,
    ground: lake,
    // Smaller cells than the other themes (9 pixels wide): a big landscape like this looks
    // best drawn in finer detail, the way it does when you zoom the page out.
    cellWidth: 4.5,
    maxCells: 46000, // more than the other themes (see MAX_CELLS in main.js): its cells are cheap to draw
    events: [],
    get time() { return time; },

    resize(w, h, cw, ch) {
      const cols = Math.ceil(w / cw), rows = Math.ceil(h / ch);
      const hr = Math.round(rows * HORIZON);
      lake.resize(cols, rows, cw, ch);
      land = buildLand({ cols, rows, cw, ch, hr, W: w, H: h, seed });
      lake.setLand(land, hr);
      water.resize(cols, rows, cw, ch);
      snowfall.resize(w, h, hr * ch);
      water.aspect = cw / (ch * FLATTEN);
      // Everything above the shoreline is land, so waves bounce off the shore.
      water.solid = new Uint8Array(cols * rows);
      for (let c = 0; c < cols; c++) for (let r = 0; r <= land.shore[c] && r < rows; r++) water.solid[r * cols + c] = 1;
      size = { w, h, cw, ch };
    },

    step(dt) {
      time += dt;
      // Now and then something breaks the surface somewhere out on the lake: a fish rising.
      nextRise -= dt;
      if (nextRise <= 0) {
        nextRise = rand(4, 10);
        const x = rand(0.05, 0.95) * size.w, y = rand(0.6, 1) * size.h;
        if (onLake(x, y, 2)) water.disturb(x, y, rand(0.5, 0.9), 1);
      }
      water.step(dt);
      if (snowing) snowfall.step(dt);
    },

    draw(pen) {
      drawLand(land, pen, lake.glow);
      if (snowing) snowfall.draw(pen, hides);
    },

    // The nearest snowflakes, painted over everything (see snowfall.js).
    overlay(ctx) {
      if (snowing) snowfall.overlay(ctx);
    },

    // A click on the lake: a splash.
    tap(x, y) {
      if (onLake(x, y)) water.disturb(x, y, 1.6, 1.6);
    },

    // The mouse drags through the lake: the faster it moves, the bigger the wake.
    pointer(x, y) {
      const now = performance.now();
      if (lastPointer && now - lastPointer.t < 200 && onLake(x, y) && onLake(lastPointer.x, lastPointer.y)) {
        const dt = Math.max(0.008, (now - lastPointer.t) / 1000);
        const speed = Math.hypot(x - lastPointer.x, y - lastPointer.y) / dt;
        water.disturbLine(lastPointer.x, lastPointer.y, x, y, clamp(speed / 12000, 0.01, 0.1), 1.1);
      }
      lastPointer = { x, y, t: now };
    },
    setDensity() {}, // no animals here (yet)
    // The snow option in settings: flakes falling in front of everything (snowfall.js).
    setSnow(on) {
      snowing = Boolean(on);
    },
  };
}
