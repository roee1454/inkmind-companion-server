/*
 * The living ink of the app's sign-in screens, for the one page the server draws itself. A port of the app's
 * lib/ui/motion/ink_spill.dart, ink_live.dart and lib/ui/brand/living_curtain.dart (the "lively" look): keep the
 * numbers the same as there. Runs in the browser, inlined into the page by AuthorizePageService.
 */
// oxlint-disable-next-line no-unused-vars -- used by the script of the page this is inlined into
const Ink = (() => {
  const TAU = Math.PI * 2;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const part = (t, a, b) => clamp((t - a) / (b - a));
  const soft = (x) => x * x * (3 - 2 * x);
  const easeOut = (x) => 1 - Math.pow(1 - x, 4);
  const easeInOut = (x) =>
    x < 0.5 ? 16 * x ** 5 : 1 - Math.pow(-2 * x + 2, 5) / 2;
  const random = (seed) => {
    let s = seed % 2147483647;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  };
  const n2 = (n) => n.toFixed(2);

  // Shapes: the rough blot around the logo, a drip, a drop.

  function blot(cx, cy, radius, seed, n, rough, spikes, spikeLength) {
    const r = random(seed);
    const points = [];
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * TAU + (r() - 0.5) * 0.09;
      let k = 1 + (r() - 0.5) * 2 * rough;
      if (r() < spikes / n) k *= 1 + spikeLength * (0.75 + r() * 0.5);
      points.push([angle, k, 1.2 + r() * 1.9, r() * 6.28]);
    }
    return (t = 0, wobble = 0, ox = 0, oy = 0) =>
      points.map(([angle, k, w, phase]) => {
        const q = radius * k * (1 + wobble * Math.sin(t * w + phase));
        return [cx + ox + q * Math.cos(angle), cy + oy + q * Math.sin(angle)];
      });
  }

  const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

  function closed(points) {
    const path = new Path2D();
    const n = points.length;
    path.moveTo(...middle(points[n - 1], points[0]));
    points.forEach((p, i) =>
      path.quadraticCurveTo(...p, ...middle(p, points[(i + 1) % n])),
    );
    path.closePath();
    return path;
  }

  /** The same line as [closed], as points: what a drip of the logo hangs from. */
  function outline(points, steps = 5) {
    const n = points.length;
    return points.flatMap((k, i) => {
      const a = middle(points[(i + n - 1) % n], k);
      const b = middle(k, points[(i + 1) % n]);
      return Array.from({ length: steps }, (_, j) => {
        const u = j / steps;
        const at = (d) =>
          a[d] * (1 - u) ** 2 + k[d] * 2 * u * (1 - u) + b[d] * u * u;
        return [at(0), at(1)];
      });
    });
  }

  function lowest(edge, x) {
    let y = null;
    edge.forEach((a, i) => {
      const b = edge[(i + 1) % edge.length];
      if ((a[0] - x) * (b[0] - x) > 0 || a[0] === b[0]) return;
      const v = a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
      if (y === null || v > y) y = v;
    });
    return y;
  }

  /** The largest rounding between ink and drip that still leaves the drop its length. */
  function fillet(width, dropAt, fit) {
    for (let round = 0.55 * width; round > 0.12 * width; round *= 0.75) {
      const g = fit(round);
      if (g.at <= dropAt) return g;
    }
    return null;
  }

  function dripFrom(x, y, length, width, { root, bulb = 1, pinch = 0 }, side) {
    if (length <= width * 0.08) return null;
    const half = width / 2;
    const r = Math.min(half * bulb, length * 0.45);
    const long = clamp((length - 1.3 * width) / (1.7 * width));
    const neck = Math.min(half, length * 0.45) * (1 - 0.28 * long);
    const top = neck + (half - neck) * 0.4;
    const waist = lerp(neck, width * 0.05, pinch);
    const tip = y + length;
    const L = fillet(width, tip - r, (round) => side(-1, round, top));
    const R = fillet(width, tip - r, (round) => side(1, round, top));
    const from = Math.min(y, L ? L.from[1] : y, R ? R.from[1] : y) - root;
    const ye = tip - r;
    const start = Math.min(Math.max(L ? L.at : y, R ? R.at : y), ye);
    const yn = Math.min(start + r * 0.15, ye);
    const yw = Math.max(yn, ye - r * (0.9 + 1.1 * long));
    const sw = Math.min(y + r * (L || R ? 0.7 : 1.3), yw);
    const P = (a, b) => `${n2(a)} ${n2(b)}`;
    const left = L
      ? `M${P(L.from[0], from)}L${P(...L.from)}A${n2(L.round)} ${n2(L.round)} 0 0 1 ${P(x - top, L.at)}`
      : `M${P(x, from)}C${P(x - top * 0.15, from + (sw - from) * 0.6)} ${P(x - top, sw - (sw - from) * 0.5)} ${P(x - top, sw)}`;
    const body =
      `L${P(x - top, yn)}C${P(x - top, yn + (yw - yn) * 0.5)} ${P(x - waist, yw - (yw - yn) * 0.5)} ${P(x - waist, yw)}` +
      `C${P(x - waist, yw + (ye - yw) * 0.55)} ${P(x - r, ye - (ye - yw) * 0.5)} ${P(x - r, ye)}A${n2(r)} ${n2(r)} 0 0 0 ${P(x + r, ye)}` +
      `C${P(x + r, ye - (ye - yw) * 0.5)} ${P(x + waist, yw + (ye - yw) * 0.55)} ${P(x + waist, yw)}` +
      `C${P(x + waist, yw - (yw - yn) * 0.5)} ${P(x + top, yn + (yw - yn) * 0.5)} ${P(x + top, yn)}`;
    const right = R
      ? `L${P(x + top, R.at)}A${n2(R.round)} ${n2(R.round)} 0 0 1 ${P(...R.from)}L${P(R.from[0], from)}`
      : `L${P(x + top, sw)}C${P(x + top, sw - (sw - from) * 0.5)} ${P(x + top * 0.15, from + (sw - from) * 0.6)} ${P(x, from)}`;
    return new Path2D(`${left}${body}${right}Z`);
  }

  /** A drip off a line that rises by [slope] at x. */
  function drip(x, y, length, width, options = {}) {
    const { slope = 0 } = options;
    const steep = Math.hypot(1, slope);
    return dripFrom(
      x,
      y,
      length,
      width,
      { root: 16, ...options },
      (s, round, top) => {
        const cx = x + s * (top + round);
        const cy = y + slope * (cx - x) + round * steep;
        return {
          from: [cx + (round * slope) / steep, cy - round / steep],
          at: cy,
          round,
        };
      },
    );
  }

  /** A drip off a closed outline, down to [tip]. */
  function dripOff(edge, x, tip, width, options) {
    const y = lowest(edge, x);
    if (y === null) return null;
    const nearest = (px, py) => {
      let best = null;
      let far = Infinity;
      edge.forEach((a, i) => {
        const b = edge[(i + 1) % edge.length];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const l = dx * dx + dy * dy;
        const u = l ? clamp(((px - a[0]) * dx + (py - a[1]) * dy) / l) : 0;
        const q = [a[0] + dx * u, a[1] + dy * u];
        const d = Math.hypot(px - q[0], py - q[1]);
        if (d < far) [far, best] = [d, q];
      });
      return { at: best, far };
    };
    return dripFrom(
      x,
      y,
      tip - y,
      width,
      { root: 12, ...options },
      (s, round, top) => {
        const cx = x + s * (top + round);
        let low = lowest(edge, cx) ?? y;
        let high = low + round * 3;
        for (let i = 0; i < 14; i++) {
          const m = (low + high) / 2;
          if (nearest(cx, m).far > round) high = m;
          else low = m;
        }
        return { from: nearest(cx, high).at, at: high, round };
      },
    );
  }

  /** A drop in the air; tail 1.1 is pointed, 0 a ball. */
  function drop(x, y, r, tail) {
    const u = clamp(tail / 1.1);
    const top = y - r * (1 + tail);
    const w = r * (tail > 0 ? 1 - 0.1 * u : 1 - tail * 0.5);
    const k = w * lerp(0.55, 0.42, u);
    const shoulder = lerp(y - r * (1 + Math.min(0, tail)), y - r * 1.25, u);
    return new Path2D(
      `M${n2(x)} ${n2(top)}C${n2(x + k)} ${n2(shoulder)} ${n2(x + w)} ${n2(y - r * 0.55)} ${n2(x + w)} ${n2(y)}` +
        `A${n2(w)} ${n2(r)} 0 0 1 ${n2(x - w)} ${n2(y)}C${n2(x - w)} ${n2(y - r * 0.55)} ${n2(x - k)} ${n2(shoulder)} ${n2(x)} ${n2(top)}Z`,
    );
  }

  // Motion: a surface that sloshes, a drip that lets drops go, and the drops.

  /** A line of ink that can be hit. Heights are added to the edge at rest. */
  class Wave {
    constructor(width, points, pull, spread, damping) {
      Object.assign(this, { width, n: points, pull, spread, damping });
      this.h = new Float64Array(points + 1);
      this.v = new Float64Array(points + 1);
    }
    step(dt) {
      const { h, v, n } = this;
      const times = Math.ceil(dt / 0.006);
      const q = dt / times;
      for (let m = 0; m < times; m++) {
        for (let i = 0; i <= n; i++) {
          const l = h[Math.max(0, i - 1)];
          const r = h[Math.min(n, i + 1)];
          v[i] +=
            (-this.pull * h[i] +
              this.spread * (l + r - 2 * h[i]) -
              this.damping * v[i]) *
            q;
        }
        for (let i = 0; i <= n; i++) h[i] += v[i] * q;
      }
    }
    near(x, wide, tell) {
      for (let i = 0; i <= this.n; i++) {
        const d = ((i * this.width) / this.n - x) / wide;
        tell(i, Math.exp(-d * d));
      }
    }
    hit(x, amount, wide) {
      this.near(x, wide, (i, g) => (this.v[i] += amount * g));
    }
    hold(x, amount, wide) {
      this.near(x, wide, (i, g) => {
        this.h[i] = lerp(this.h[i], amount * g, 0.35);
        this.v[i] *= 0.6;
      });
    }
    at(x) {
      const u = clamp(x / this.width) * this.n;
      const i = Math.min(this.n - 1, Math.floor(u));
      return lerp(this.h[i], this.h[i + 1], soft(u - i));
    }
  }

  /** A drip that takes on ink, hangs by a thread, lets a drop go and springs back. */
  class Runner {
    constructor(x, length, width, every, wait, reach, seed) {
      Object.assign(this, { x, length, width, every, reach, wait });
      this.random = random(seed * 97 + Math.round(x));
      this.state = 'wait';
      this.t = 0;
      this.k = 1;
      this.v = 0;
      this.bulb = 1;
      this.pinch = 0;
    }
    feed() {
      if (this.state === 'wait') this.grow(0.42);
    }
    grow(time) {
      Object.assign(this, { state: 'grow', t: 0, from: this.k, time });
    }
    step(dt, onDrop) {
      this.t += dt;
      if (this.state === 'wait') {
        for (let i = 0; i < 4; i++) {
          this.v += ((150 * (1 - this.k) - 7.35 * this.v) * dt) / 4;
          this.k += (this.v * dt) / 4;
        }
        this.bulb += (1 - this.bulb) * Math.min(1, dt * 2.2);
        if (this.t >= this.wait) this.grow(Math.max(0.9, this.every * 0.45));
      } else if (this.state === 'grow') {
        const u = clamp(this.t / this.time);
        this.k = lerp(this.from, 1 + this.reach, soft(u));
        this.v = 0;
        this.bulb = lerp(this.bulb, 1.24, soft(u) * 0.2 + 0.02);
        if (u >= 1) Object.assign(this, { state: 'pinch', t: 0 });
      } else {
        const u = clamp(this.t / 0.2);
        this.k = 1 + this.reach + this.reach * 0.42 * u * u;
        this.pinch = u * u;
        if (u < 1) return;
        const r = (this.width / 2) * this.bulb;
        const full = this.length * this.k;
        Object.assign(this, {
          state: 'wait',
          t: 0,
          wait: this.every * (0.4 + 0.3 * this.random()),
          pinch: 0,
          k: Math.max(0.3, (full - r * 2.3) / this.length),
          v: -5,
          bulb: 0.7,
        });
        onDrop(full - r, r);
      }
    }
    get current() {
      return Math.max(0, this.length * this.k);
    }
  }

  class Drops {
    constructor(gravity) {
      this.gravity = gravity;
      this.air = [];
      this.landed = [];
    }
    add(x, y, r, o) {
      this.air.push({ x, y, r, vx: 0, vy: 60, t: 0, tail: 1.5, ...o });
    }
    splat(x, y, r) {
      this.landed.push({ x, y, r, t: 0 });
    }
    spray(x, y, r) {
      const q = random(Math.round(x * 7 + this.air.length * 31 + r * 100) + 5);
      for (let i = 0; i < 3; i++) {
        const side = i % 2 ? 1 : -1;
        this.add(x + side * r * 0.6, y, r * (0.18 + q() * 0.22), {
          vx: side * (30 + q() * 95),
          vy: -(110 + q() * 170),
          tail: 0,
          floor: () => y + 3,
        });
      }
    }
    step(dt, bottom) {
      for (const d of this.air) {
        d.t += dt;
        d.vy += this.gravity * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (d.tail) {
          const aim = clamp((d.vy - 380) / 1400, 0, 0.5);
          const shake = Math.exp(-d.t * 9) * 0.22 * Math.sin(d.t * 46);
          d.tail += (aim + shake - d.tail) * Math.min(1, dt * 16);
        }
        const floor = d.floor?.(d.x) ?? Infinity;
        if (d.y + d.r * 0.6 >= floor && d.vy > 0) {
          d.gone = true;
          d.land?.(d, floor);
        }
      }
      this.air = this.air.filter((d) => !d.gone && d.y < bottom + 40);
      for (const s of this.landed) s.t += dt;
      this.landed = this.landed.filter((s) => s.t < 0.55);
    }
    paint(g, color) {
      g.fillStyle = color;
      for (const d of this.air) g.fill(drop(d.x, d.y, d.r, d.tail));
      for (const s of this.landed) {
        const u = s.t / 0.55;
        const spread = easeOut(clamp(u * 2.4));
        const w =
          s.r * (1 + 2.1 * spread) * (1 - 0.55 * soft(part(u, 0.45, 1)));
        const h = s.r * lerp(1.1, 0.42, spread) * (1 - soft(part(u, 0.4, 1)));
        if (h < 0.15) continue;
        const y = s.y + 0.4;
        g.beginPath();
        g.moveTo(s.x - w, y);
        g.bezierCurveTo(
          s.x - w * 0.72,
          y - h * 0.1,
          s.x - w * 0.6,
          y - h,
          s.x,
          y - h,
        );
        g.bezierCurveTo(
          s.x + w * 0.6,
          y - h,
          s.x + w * 0.72,
          y - h * 0.1,
          s.x + w,
          y,
        );
        g.fill();
      }
    }
  }

  // The logo's own box is 512 units wide; the blot, its paint and its drips are in the same units.
  const LOGO = { size: 512, center: 255.8, height: 470 };
  const MARK = blot(255.8, 255.8, 285, 23, 52, 0.03, 5, 0.1)();
  const MARK_EDGE = outline(MARK);
  const PAINT = blot(275, 275, 299, 11, 46, 0.06, 7, 0.2);
  const LOGO_DRIPS = [
    [196, 624, 38, 3, 0.9],
    [288, 582, 26, 4.4, 2.9],
    [362, 590, 30, 3.7, 1.9],
  ];

  const REST = 22;
  const wave = (x, amp, waves, phase) =>
    amp *
    (0.62 * Math.sin((x / 390) * waves * 2 + phase) +
      0.38 * Math.sin((x / 390) * waves * 5.3 + phase * 1.7));
  const inkRest = (x) => REST + wave(x, 6, 2.3, 0.9);
  const paintRest = (x) => REST + 7 + wave(x, 13, 1.4, 4.1);

  /** Long drips near the sides; a wide window gets more between them, short where the words are. */
  function curtainDrips(width) {
    const out = [
      [26, 84, 16],
      [78, 34, 10],
      [width - 92, 26, 9],
      [width - 28, 62, 13],
    ];
    const lengths = [58, 104, 30, 76, 40, 92];
    const gaps = [96, 152, 118, 174, 104, 138];
    for (let x = 206, i = 0; x < width - 190; x += gaps[i++ % 6]) {
      const overWords = Math.abs(x - width / 2) < 250;
      const length = overWords ? 24 + (i % 3) * 5 : lengths[i % 6];
      out.push([x, length, 8 + length * 0.11]);
    }
    return out;
  }

  const ALIVE = 26;
  const RUN = 1.4;

  /**
   * The ink that hangs over the page with the logo in it. It measures the page: `top` is the box the ink fills,
   * `mark` the room for the logo, `floor()` the card or button drops fall on.
   */
  class Curtain {
    constructor({ canvas, top, mark, floor, logo, arrived }) {
      Object.assign(this, { canvas, top, mark, floor });
      this.g = canvas.getContext('2d');
      this.logo = new Path2D(logo);
      this.still = matchMedia('(prefers-reduced-motion: reduce)');
      this.time = arrived ? RUN : 0;
      this.until = ALIVE;
      this.width = 0;
      this.drops = new Drops(1350);
      this.white = new Drops(900);
      this.rings = [];
      this.later = [];
      this.nextKnock = 2;
      this.logoRunners = LOGO_DRIPS.map(
        ([x, tip, w, every, wait], i) =>
          new Runner(x, tip - 541, w, every, wait, 0.62, 11 + i),
      );
      const wake = () => this.wake();
      new ResizeObserver(wake).observe(document.body);
      new ResizeObserver(wake).observe(top);
      matchMedia('(prefers-color-scheme: dark)').addEventListener(
        'change',
        wake,
      );
      this.still.addEventListener('change', wake);
      addEventListener('pointerdown', (e) => this.touch(e.pageX, e.pageY));
      addEventListener('pointermove', (e) => this.drag(e.pageX, e.pageY));
      wake();
    }

    wake() {
      this.until = this.time + ALIVE;
      if (this.frame) return;
      this.last = null;
      const tick = (now) => {
        this.frame = null;
        const dt = Math.min(0.04, (now - (this.last ?? now)) / 1000);
        this.last = now;
        this.measure();
        if (this.still.matches) this.settle();
        else this.step(dt);
        this.paint();
        if (!this.still.matches && this.time < this.until)
          this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    }

    /** After a yes the ink runs down over the whole page. */
    pour() {
      this.poured = this.time;
      this.front.hit(this.width / 2, 260, 90);
      this.runners.forEach((r) => r.feed());
      this.wake();
    }

    measure() {
      const page = document.documentElement;
      const width = page.clientWidth;
      // Not the body's scroll height: that counts the canvas itself, and would never shrink again.
      const end =
        document.querySelector('main').getBoundingClientRect().bottom + scrollY;
      const height = Math.max(page.clientHeight, Math.ceil(end));
      const scale = Math.min(2, devicePixelRatio || 1);
      if (
        this.canvas.width !== Math.round(width * scale) ||
        this.canvas.height !== Math.round(height * scale)
      ) {
        this.canvas.width = Math.round(width * scale);
        this.canvas.height = Math.round(height * scale);
        this.canvas.style.height = `${height}px`;
      }
      this.scale = scale;
      this.height = height;
      const box = (e) => {
        const b = e.getBoundingClientRect();
        return {
          x: b.left + scrollX,
          y: b.top + scrollY,
          w: b.width,
          h: b.height,
        };
      };
      const top = box(this.top);
      const mark = box(this.mark);
      // The ink glides to where the next step of the page leaves it instead of jumping.
      this.aim = {
        edge: top.y + top.h,
        logoY: mark.y + mark.h / 2,
        logo: clamp(Math.min(page.clientHeight * 0.18, mark.h * 0.58), 88, 170),
      };
      this.at ??= { ...this.aim };
      this.logoX = mark.x + mark.w / 2;
      const under = this.floor();
      this.under = under && box(under);
      if (width === this.width) return;
      this.width = width;
      const points = clamp(Math.round(width / 7.5), 24, 220);
      this.front = new Wave(width, points, 26, 620, 1.25);
      this.back = new Wave(width, Math.round(points * 0.77), 14, 380, 1.1);
      const every = [3.4, 4.6, 5.2, 3.9];
      const wait = [1.5, 2.6, 3.4, 2.1];
      const reach = [0.42, 0.6, 0.7, 0.5];
      this.runners = curtainDrips(width).map(([x, length, w], i) => {
        const more = Math.floor(i / 4);
        const j = i % 4;
        return new Runner(
          x,
          length,
          w,
          every[j] + more * 0.7,
          wait[j] + more * 0.9,
          reach[j],
          3 + i,
        );
      });
    }

    settle() {
      this.time = Math.max(this.time, RUN + 0.1);
      this.at = { ...this.aim };
      if (this.poured !== undefined) this.poured = this.time - 1;
    }

    inkAt(x) {
      return this.at.edge + inkRest(x) + this.front.at(x);
    }

    touch(x, y) {
      if (this.still.matches || !this.front) return;
      this.wake();
      if (y > this.at.edge + 60) return;
      this.front.hit(x, 170, 26);
      this.ring(x, Math.min(y, this.inkAt(x) - 14));
      this.runners
        .reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a))
        .feed();
    }

    drag(x, y) {
      const from = (this.at?.edge ?? 0) + REST;
      if (this.still.matches || Math.abs(y - from) > 90) return;
      this.wake();
      this.finger = {
        x,
        amount: clamp((y - from) * 0.45, -16, 30),
        left: 0.12,
      };
    }

    ring(x, y) {
      this.rings.push({ x, y, at: this.time });
    }

    step(dt) {
      this.time += dt;
      const glide = 1 - Math.exp(-dt * 9);
      for (const k of Object.keys(this.at))
        this.at[k] = lerp(this.at[k], this.aim[k], glide);
      this.front.step(dt);
      this.back.step(dt);
      if (this.finger && (this.finger.left -= dt) > 0) {
        this.front.hold(this.finger.x, this.finger.amount, 40);
        this.back.hold(this.finger.x, this.finger.amount * 0.4, 60);
      }
      if ((this.nextKnock -= dt) < 0) {
        this.nextKnock = 1.7;
        const x = this.width * 0.1 + ((this.time * 137) % (this.width * 0.8));
        this.front.hit(x, 34, 60);
        this.back.hit(this.width - x, 30, 70);
      }
      if (this.time > RUN + 0.05 && this.poured === undefined) {
        for (const r of this.runners)
          r.step(dt, (below, size) => this.letGo(r, below, size));
      }
      if (this.time > 0.8) {
        this.logoRunners.forEach((r, i) =>
          r.step(dt, (below, size) =>
            this.offLogo(LOGO_DRIPS[i][0], below, size),
          ),
        );
      }
      this.drops.step(dt, this.height);
      this.white.step(dt, this.height);
      this.rings = this.rings.filter((r) => this.time - r.at < 0.8);
      const due = this.later.filter((l) => this.time >= l.at);
      this.later = this.later.filter((l) => this.time < l.at);
      due.forEach((l) => l.run());
    }

    letGo(r, below, size) {
      const { x } = r;
      const y = this.inkAt(x) + below;
      this.front.hit(x, -46, 20);
      const u = this.under;
      const over = u && x > u.x - 4 && x < u.x + u.w + 4 && u.y > y;
      this.drops.add(x, y, size, {
        floor: over ? () => u.y : undefined,
        land: (d, floor) => {
          const on = clamp(d.x, u.x + 24, u.x + u.w - 24);
          this.drops.splat(on, floor + 0.5, d.r * 0.8);
          this.drops.spray(on, floor - 1, d.r);
        },
      });
    }

    /** A drop from the logo falls into the ink, and what it stirs up runs down two drips. */
    offLogo(x, below, size) {
      const s = this.at.logo / LOGO.height;
      this.white.add(
        this.logoX + (x - LOGO.center) * s,
        this.at.logoY + (541 + below - LOGO.center) * s,
        size * s * 1.12,
        {
          tail: 1.4,
          floor: (at) => this.inkAt(at) - 16,
          land: (d, floor) => {
            this.ring(d.x, floor);
            this.front.hit(d.x, 165, 20);
            this.white.spray(d.x, floor, d.r);
            const [long, short] = d.x < this.width / 2 ? [0, 1] : [3, 2];
            this.later.push(
              { at: this.time + 0.55, run: () => this.runners[long].feed() },
              { at: this.time + 0.4, run: () => this.runners[short].feed() },
            );
          },
        },
      );
    }

    field(edge) {
      const p = new Path2D();
      p.moveTo(-1, -2);
      for (let x = -1; x <= this.width + 4; x += 4) p.lineTo(x, edge(x));
      p.lineTo(this.width + 4, -2);
      p.closePath();
      return p;
    }

    paint() {
      const { g, width, height, time } = this;
      const css = getComputedStyle(document.documentElement);
      const color = (name) => css.getPropertyValue(`--${name}`).trim();
      const ink = color('ink');
      const logo = color('logo');
      g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      g.clearRect(0, 0, width, height);
      const fill = (path) => path && g.fill(path);

      const run = time >= RUN ? 1 : 1 - Math.pow(2, (-10 * time) / RUN);
      const grown = 0.25 + 0.75 * run;
      const pour =
        this.poured === undefined
          ? 0
          : easeInOut(part(time - this.poured, 0.04, 0.82));
      const down = pour * (height - this.at.edge + 103);
      const inkAt = (x) =>
        this.inkAt(x) + down * (1 + 0.1 * Math.sin(x * 0.035 + 1));
      const paintAt = (x) =>
        this.at.edge +
        paintRest(x) +
        this.back.at(x) +
        this.front.at(x) * 0.35 +
        Math.min(1, pour * 1.25) * (height - this.at.edge + 113);

      g.fillStyle = color('ink-paint');
      fill(this.field(paintAt));
      for (const [x, length] of [
        [52, 24],
        [width - 58, 30],
      ])
        fill(drip(x, paintAt(x), length * grown * (1 + pour), 10));

      g.fillStyle = ink;
      fill(this.field(inkAt));
      for (const r of this.runners) {
        const length =
          (time > RUN + 0.05 ? r.current : r.length * grown) * (1 + pour * 1.1);
        const slope = (inkAt(r.x + 1) - inkAt(r.x - 1)) / 2;
        fill(
          drip(r.x, inkAt(r.x), length, r.width, {
            slope,
            bulb: r.bulb,
            pinch: r.pinch,
          }),
        );
      }
      this.drops.paint(g, ink);

      for (const r of this.rings) {
        const k = (time - r.at) / 0.8;
        const w = 8 + 44 * easeOut(k);
        g.globalAlpha = 0.55 * (1 - k);
        g.strokeStyle = color('logo-paint');
        g.lineWidth = 1.6;
        g.beginPath();
        g.ellipse(r.x, r.y, w, w * 0.26, 0, 0, TAU);
        g.stroke();
      }
      g.globalAlpha = 1;
      this.paintLogo(ink, logo, color('logo-paint'));
      this.white.paint(g, logo);
    }

    paintLogo(ink, logo, paint) {
      const { g, time } = this;
      const s = this.at.logo / LOGO.height;
      const wobble = this.still.matches ? 0 : 0.02 * clamp((time - 1) / 2);
      const turn = (time * TAU) / 6;
      g.save();
      g.translate(this.logoX, this.at.logoY);
      g.scale(s, s);
      g.translate(-LOGO.center, -LOGO.center);
      g.fillStyle = paint;
      g.fill(
        closed(
          PAINT(
            time,
            wobble,
            wobble * 250 * Math.cos(turn),
            wobble * 250 * Math.sin(turn),
          ),
        ),
      );
      g.fillStyle = logo;
      LOGO_DRIPS.forEach(([x, , width], i) => {
        const r = this.logoRunners[i];
        const path = dripOff(MARK_EDGE, x, 541 + r.current, width, {
          bulb: r.bulb,
          pinch: r.pinch,
        });
        if (path) g.fill(path);
      });
      g.fill(closed(MARK));
      g.fillStyle = ink;
      g.fill(this.logo, 'evenodd');
      g.restore();
    }
  }

  return { Curtain };
})();
