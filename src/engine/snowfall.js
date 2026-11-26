// Falling snow: flakes drifting down through the scene, at many different distances.
//
// DEPTH. What makes falling snow look real is that it's spread through space: flakes right in
// front of you, flakes out over the lake, flakes far off by the mountains. Each flake has a
// nearness, `z`: 0 is far away, 1 is right in front of you. From that one number comes its
// "scale" (how big things at that distance look; it shrinks fast with distance), and the
// scale decides almost everything, the way perspective does for real snow:
//   - size: near flakes are big, far ones are specks
//   - speed: all flakes really fall at about the same speed, but a near one crosses much more
//     of your view each second, so on screen near flakes rush down and far ones drift
//   - sideways sway and wind: the same, a near flake swings across far more of the screen
//   - brightness: far flakes are seen through more air (haze), so they're fainter
// Things in between also matter: a far flake passes BEHIND the trees, a near one in front of
// them. That's called parallax (things at different distances moving differently and covering
// each other) and it's what lets your eye place each flake in the scene.
//
// A flake disappears where it reaches the ground at its own distance: far ones around the far
// shore, nearer ones further down the lake, the nearest off the bottom of the screen. Then it
// starts again at the top, somewhere new. There are many more far flakes than near ones.
// The scene hears about each landing (`onLand`), so a flake landing on the lake can make a ripple.
//
// DRAWING. Far and middle flakes are drawn as cells, like the rest of the scene: the farthest
// as a faint character on top of whatever is behind it (see Pen.speck in renderer.js), the
// rest as small blocks of white. The nearest ones are bigger than a cell, so they're painted
// straight onto the canvas on top of everything (the scene's overlay, see renderer.js) as soft
// round flakes, bright in the middle and fading at the edges, stretched a little downward by
// how fast they're moving.
import { rand } from './math.js';

const SNOW = [222, 232, 255];
const NEAR = 0.7; // flakes nearer than this are painted as round flakes over everything

export class Snowfall {
  constructor() {
    this.flakes = [];
    this.near = [];
    this.t = 0;
    this.onLand = null; // optional: called with (x, y, z) when a flake reaches the ground on screen
    this.W = 0;
    this.H = 0;
  }

  // `horizon` is the far shore's height on screen, in pixels.
  resize(W, H, horizon) {
    this.W = W;
    this.H = H;
    this.horizon = horizon;
    const count = Math.round((W * H) / 4000);
    this.flakes = [];
    for (let k = 0; k < count; k++) {
      const f = this.spawn();
      f.y = rand(-0.1 * H, f.floor); // start spread over the screen, not all at the top
      this.flakes.push(f);
    }
  }

  spawn() {
    const { W, H, horizon } = this;
    const z = Math.random() ** 2.8; // many far flakes, few near ones
    const scale = 0.1 + 0.9 * z * z; // how big (and fast, on screen) things at this distance look
    return {
      x: rand(-0.05, 1.05) * W,
      y: -rand(0.01, 0.1) * H,
      z,
      scale,
      speed: H * 0.26 * scale * rand(0.8, 1.2), // pixels per second
      size: 1 + 4.5 * scale * rand(0.8, 1.2), // radius in pixels, for the near ones
      sway: H * 0.03 * scale * rand(0.5, 1.5), // how far it swings side to side, in pixels
      pace: rand(0.5, 1.3), // how fast it swings
      phase: rand(0, 6.28),
      // Where it reaches the ground (see the note at the top).
      floor: horizon + (H - horizon) * Math.min(1.2, z * rand(0.9, 1.6)),
    };
  }

  step(dt) {
    this.t += dt;
    const wind = this.W * 0.03 * Math.sin(this.t * 0.06 + 1); // a breeze that slowly turns
    const out = this.W * 0.1;
    for (let k = 0; k < this.flakes.length; k++) {
      const f = this.flakes[k];
      f.y += f.speed * dt;
      f.x += (wind + f.sway * f.pace * Math.cos(this.t * f.pace + f.phase)) * f.scale * dt * 2;
      if (f.y > f.floor || f.x < -out || f.x > this.W + out) {
        if (f.y > f.floor && f.floor < this.H && this.onLand) this.onLand(f.x, f.floor, f.z);
        this.flakes[k] = this.spawn();
      }
    }
  }

  // The far and middle flakes, as cells. `hides(i, z)` says whether something in cell i
  // (a tree) stands in front of a flake at nearness z.
  draw(pen, hides) {
    this.near.length = 0;
    for (const f of this.flakes) {
      if (f.z >= NEAR) {
        this.near.push(f);
        continue;
      }
      const i = pen.cellIndex(f.x, f.y);
      if (i < 0 || (hides && hides(i, f.z))) continue;
      const k = 0.3 + 0.7 * Math.min(1, f.z / NEAR) ** 0.8; // fainter further off, in the haze
      const color = (Math.round(SNOW[0] * k) << 16) | (Math.round(SNOW[1] * k) << 8) | Math.round(SNOW[2] * k);
      if (f.z < 0.12) pen.speck(i, 46, color); // a '.' far away
      else pen.cell(i, 32, color, color); // a small block of white
    }
  }

  // The nearest flakes, painted onto the canvas on top of everything.
  overlay(ctx) {
    this.near.sort((a, b) => a.z - b.z);
    for (const f of this.near) {
      const r = f.size * 1.5;
      const stretch = 1 + Math.min(0.6, f.speed / 700); // a little motion blur
      // Bright in the middle, fading softly to nothing at the edge: the nearest flakes are a
      // little out of focus, the way they'd be through a camera focused on the mountains.
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
      g.addColorStop(0, 'rgba(240,245,255,0.95)');
      g.addColorStop(0.45, 'rgba(225,234,255,0.6)');
      g.addColorStop(1, 'rgba(210,222,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(f.x, f.y, r, r * stretch, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
