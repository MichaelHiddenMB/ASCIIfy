// Falling snow: flakes drifting down in front of the scene.
//
// Each flake has a depth: 0 is far away, 1 is right in front of you. That one number decides
// almost everything about it, the way it does when you watch real snow: near flakes look
// bigger and brighter and seem to fall faster (they cross more of your view each second),
// far ones are faint specks drifting slowly. There are more far flakes than near ones.
//
// A flake falls straight down at its own speed, swaying gently from side to side (a slow sine
// wave, each flake at its own pace) and pushed a little sideways by a light wind. It stops
// where it reaches the ground: far flakes vanish around the far shore, near ones carry on
// further down the lake, toward you. Then it starts again at the top, somewhere new.
//
// Every frame each flake is drawn in front of whatever is there: a far one as a faint
// character (the mountain behind keeps its color, see Pen.speck in renderer.js), a nearer one
// as a small solid block of white, brighter the nearer it is.
import { rand } from './math.js';

const SNOW = [222, 232, 255];

export class Snowfall {
  constructor() {
    this.flakes = [];
    this.t = 0;
    this.W = 0;
    this.H = 0;
  }

  // `horizon` is the far shore's height on screen, in pixels.
  resize(W, H, horizon) {
    this.W = W;
    this.H = H;
    this.horizon = horizon;
    const count = Math.round((W * H) / 4500);
    this.flakes = [];
    for (let k = 0; k < count; k++) {
      const f = this.spawn();
      f.y = rand(0, f.floor); // start spread over the screen, not all at the top
      this.flakes.push(f);
    }
  }

  spawn() {
    const { W, H, horizon } = this;
    const depth = Math.random() ** 1.6; // more far ones than near ones
    return {
      x: rand(-0.05, 1.05) * W,
      y: -rand(0, 0.1) * H,
      depth,
      speed: H * (0.03 + 0.1 * depth) * rand(0.85, 1.15), // pixels per second
      sway: rand(4, 14) * (0.4 + depth), // how far it swings side to side, in pixels
      pace: rand(0.6, 1.4), // how fast it swings
      phase: rand(0, 6.28),
      // Where it reaches the ground: near the far shore for far flakes, further down for near ones.
      floor: horizon + (H - horizon) * depth * rand(0.6, 1.05),
    };
  }

  step(dt) {
    this.t += dt;
    const wind = this.W * 0.006 * Math.sin(this.t * 0.07); // a light breeze that slowly turns
    for (let k = 0; k < this.flakes.length; k++) {
      const f = this.flakes[k];
      f.y += f.speed * dt;
      f.x += (wind * (0.4 + f.depth) + f.sway * f.pace * Math.cos(this.t * f.pace + f.phase)) * dt;
      if (f.y > f.floor || f.x < -0.1 * this.W || f.x > 1.1 * this.W) this.flakes[k] = this.spawn();
    }
  }

  draw(pen) {
    // Far flakes first, so a near one in the same cell wins.
    const order = this.flakes.slice().sort((a, b) => a.depth - b.depth);
    for (const f of order) {
      const i = pen.cellIndex(f.x, f.y);
      if (i < 0) continue;
      const k = 0.35 + 0.65 * f.depth;
      const color = (Math.round(SNOW[0] * k) << 16) | (Math.round(SNOW[1] * k) << 8) | Math.round(SNOW[2] * k);
      if (f.depth < 0.3) {
        pen.speck(i, f.depth > 0.15 ? 43 : 46, color); // far away: a faint '+' or '.'
        continue;
      }
      pen.cell(i, 32, color, color); // nearer: a small solid block of white
    }
  }
}
