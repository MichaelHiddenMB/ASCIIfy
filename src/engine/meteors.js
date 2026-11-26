// Shooting stars: every so often a bright streak shoots across the night sky and fades.
//
// A shooting star is a speck of rock burning up high in the air: a bright head moving fast in
// a straight line, leaving a glowing trail that fades behind it. Each one here is a few numbers:
// where it starts, which way and how fast it moves, how long its trail is and how long it
// lasts. Every frame we work out where the head is now and walk back along the trail from it,
// adding light to the sky's colors (bright at the head, fading toward the tail), and putting a
// character on the cells it passes through: a slash along its direction, a star at the head.
//
// It brightens quickly as it starts and fades out at the end of its life. Because it's added
// to the sky's colors before the lake mirrors the sky, its reflection shows in the water too;
// and the mountains are drawn over the sky, so one that crosses behind a peak disappears there.
import { clamp, rand } from './math.js';

const HEAD = [235, 242, 255];
const TAIL = [150, 190, 255];

export class ShootingStars {
  constructor() {
    this.live = [];
    this.wait = rand(2, 6); // seconds until the next one
    this.last = null;
  }

  // Moves time on to t (in seconds): starts new shooting stars now and then and drops old ones.
  update(t, W, H, hr, ch) {
    const dt = this.last === null ? 0 : clamp(t - this.last, 0, 0.25);
    this.last = t;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = rand(4, 12);
      const right = Math.random() < 0.5; // which way it's heading
      const angle = rand(0.25, 0.7); // how steeply it falls, in radians below level
      const speed = rand(0.55, 1) * W; // pixels per second
      this.live.push({
        x: rand(0.1, 0.9) * W,
        y: rand(0.03, 0.4) * hr * ch,
        dx: Math.cos(angle) * (right ? 1 : -1),
        dy: Math.sin(angle),
        speed,
        tail: rand(0.12, 0.22) * W,
        life: rand(0.5, 1.1),
        age: 0,
      });
    }
    for (const m of this.live) m.age += dt;
    this.live = this.live.filter((m) => m.age < m.life);
  }

  // Adds the shooting stars into the sky: `above` (r, g, b per cell) and the sky's characters.
  // `kind[i]` is nonzero for land cells, which hide them.
  paint(above, glyph, glyphColor, kind, cols, hr, cw, ch, pack) {
    for (const m of this.live) {
      const f = m.age / m.life;
      const fade = Math.min(1, f * 6) * (1 - f) ** 0.7; // quick to brighten, slower to fade
      const travelled = m.speed * m.age;
      const hx = m.x + m.dx * travelled, hy = m.y + m.dy * travelled;
      const tail = Math.min(m.tail, travelled + cw);
      const step = Math.min(cw, ch) * 0.5;
      const mark = Math.abs(m.dy) < 0.3 ? '-' : m.dx * m.dy > 0 ? '\\' : '/';
      let lastCell = -1;
      for (let d = 0; d <= tail; d += step) {
        const x = hx - m.dx * d, y = hy - m.dy * d;
        const c = Math.floor(x / cw), r = Math.floor(y / ch);
        if (c < 0 || c >= cols || r < 0 || r >= hr) continue;
        const i = r * cols + c;
        if (kind[i] || i === lastCell) continue;
        lastCell = i;
        const along = d / tail; // 0 at the head, 1 at the end of the trail
        const I = fade * (1 - along) ** 1.6;
        const col = along < 0.15 ? HEAD : TAIL;
        const o = i * 3;
        for (let j = 0; j < 3; j++) above[o + j] += (col[j] - above[o + j]) * Math.min(1, I * 0.9);
        if (I < 0.12) continue;
        glyph[i] = (d === 0 ? '*' : mark).charCodeAt(0);
        const k = Math.min(1, 0.4 + I);
        glyphColor[i] = pack(255 * k, 255 * k, 255 * Math.min(1, k + 0.1));
      }
    }
  }
}
