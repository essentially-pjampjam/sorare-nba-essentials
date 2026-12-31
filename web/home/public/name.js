/*
 * pjampjam, again and again, as one soft mass. Whole rows stretch over and under everything that
 * carries [data-around], like slime around a stone, and never come apart. The pointer pushes into it.
 *
 * Own letters: straight strokes and arcs only. One unit is the radius of the p and a rings.
 * Without this script pattern.svg fills the page instead.
 */
(() => {
  // Every letter is a set of lines made of close points, so that each point can move by itself.
  const line = (x1, y1, x2, y2) => {
    const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 0.3);
    return Array.from({ length: n + 1 }, (_, i) => [x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
  };
  const arc = (x, y, r, from, to) => {
    const n = Math.ceil(Math.abs(to - from) / (r > 0.5 ? 0.3 : 0.6));
    return Array.from({ length: n + 1 }, (_, i) => {
      const a = from + ((to - from) * i) / n;
      return [x + r * Math.cos(a), y + r * Math.sin(a)];
    });
  };
  const PI = Math.PI, M = 0.7; // M: radius of the m arches
  const P = { w: 2, lines: [line(0, 0, 0, 2.1), arc(1, 0, 1, 0, 2 * PI)] };
  const J = { w: 0, lines: [[...line(0, -1, 0, 1.45), ...arc(-0.65, 1.45, 0.65, 0, PI / 2)], arc(0, -2.12, 0.1, 0, 2 * PI)] };
  const A = { w: 2, lines: [arc(1, 0, 1, 0, 2 * PI), line(2, 0, 2, 1)] };
  const m = { w: 4 * M, lines: [
    [...line(0, 1, 0, M - 1), ...arc(M, M - 1, M, PI, 2 * PI), ...line(2 * M, M - 1, 2 * M, 1)],
    [...arc(3 * M, M - 1, M, PI, 2 * PI), ...line(4 * M, M - 1, 4 * M, 1)],
  ] };
  const WORD = [[P, 1.08], [J, 1.08], [A, 1.24], [m, 1.24], [P, 1.08], [J, 1.08], [A, 1.24], [m, 2.7]];
  let period = 0;
  const LETTERS = WORD.map(([l, gap]) => { const o = { ...l, at: period }; period += l.w + gap; return o; });

  const THIN = 0.36, HEAVY = 0.8;  // stroke width far from and near the pointer
  const LINE = 5.35;               // from row to row
  const SOFT = 2.8;                // how far the push of a thing reaches, in its own radii
  const INK = '#a8a8ab', PAGE = '#2a2a2c';

  const canvas = document.querySelector('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const query = new URLSearchParams(location.search);
  const still = () => calm.matches || query.has('x');

  let W = 0, H = 0, u = 16, reach = 200, vignette;
  let letters = [];
  let raf = 0, last = 0, pointerAt = -1e9, time = 0;
  const want = { x: 0.62, y: 0.42 }, now = { x: 0.62, y: 0.42, vx: 0, vy: 0 };
  if (query.has('x')) { want.x = now.x = +query.get('x'); want.y = now.y = +query.get('y'); }

  const things = [...document.querySelectorAll('[data-around]')].map((el, i) => {
    const t = { el, i, x: 0, y: 0, half: 0, R: 0, grow: 0, over: false };
    el.addEventListener('pointerenter', () => { t.over = true; });
    el.addEventListener('pointerleave', () => { t.over = false; });
    return t;
  });

  function layout() {
    W = innerWidth; H = innerHeight;
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.lineCap = ctx.lineJoin = 'round';
    u = Math.max(10.5, Math.min(21, Math.sqrt(W * H) * 0.0143));
    reach = Math.max(W, H) * 0.15;
    const step = LINE * u;
    for (const t of things) {
      t.el.style.translate = '';
      const r = t.el.getBoundingClientRect();
      t.R = r.height * 0.46 + 0.1 * u; t.half = Math.max(0, (r.width - r.height) / 2);
      t.x = r.left + r.width / 2; t.y = r.top + r.height / 2;
    }
    // A thing always opens the mass between two rows, so no letter is ever cut in two.
    const seam = things.length ? things[0].y : H / 2;
    for (const t of things) {
      let y = seam + Math.round((t.y - seam) / step) * step;
      if (y + t.R > H) y -= step;
      t.el.style.translate = `0 ${(y - t.y).toFixed(2)}px`;
      t.y = y;
    }
    letters = [];
    const from = Math.floor((-4 * step - seam) / step), to = Math.ceil((H + 4 * step - seam) / step);
    for (let i = from; i < to; i++) {
      const y = seam + (i + 0.5) * step;
      // Every second row starts two letters later, like bricks.
      const base = W / 2 - (i % 2 ? 0.27 : 0.02) * period * u;
      const n = Math.ceil(W / 2 / (period * u)) + 2;
      for (let k = -n; k <= n; k++) {
        for (const l of LETTERS) letters.push({ l, x: base + (k * period + l.at) * u, y });
      }
    }
    const long = Math.hypot(W, H) / 2;
    vignette = ctx.createRadialGradient(W / 2, H * 0.46, long * 0.2, W / 2, H * 0.46, long * 1.02);
    vignette.addColorStop(0, 'rgb(12 12 13 / 0)');
    vignette.addColorStop(0.6, 'rgb(12 12 13 / .56)');
    vignette.addColorStop(1, 'rgb(12 12 13 / .97)');
  }

  const out = [0, 0, 0]; // x, y, how much the mass is squeezed here
  /** Where a point of the resting pattern goes. */
  function warp(x, y) {
    // Close to a thing everything else pushes less, so a point can never be pushed over its seam.
    let hold = 1;
    const n = things.length, soft = 9 * u * u;
    for (let i = 0; i < n; i++) {
      const t = things[i];
      const qx = x - Math.max(t.x - t.half, Math.min(t.x + t.half, x)), qy = y - t.y;
      t.qx = qx; t.qy = qy; t.d = Math.sqrt(qx * qx + qy * qy) || 1e-6;
      t.w = (t.d * t.d) / (t.d * t.d + soft);
      hold *= t.w;
    }
    // The pointer: a bulge, a drag along its way, and a slow wave through the whole mass.
    const ax = x - now.x * W, ay = y - now.y * H, near = Math.exp(-(ax * ax + ay * ay) / (2 * reach * reach));
    const wave = still() ? 0 : u * 0.28;
    let mx = (0.42 * ax + now.vx) * near + wave * Math.sin(y / (7 * u) + time * 0.8);
    let my = (0.42 * ay + now.vy) * near + wave * Math.sin(x / (9 * u) + time * 0.65);
    mx *= hold; my *= hold;
    let tight = 0;
    for (let i = 0; i < n; i++) {
      const t = things[i], fall = Math.exp(-t.d / (t.R * SOFT));
      if (fall < 0.004) continue; // less than half a pixel
      const angle = Math.atan2(t.qy, t.qx);
      const wobble = still() ? 0 : 0.035 * Math.sin(3 * angle + time * 1.1 + i) + 0.025 * Math.sin(2 * angle - time * 0.8);
      const R = t.R * (1 + 0.05 + wobble + t.grow);
      let others = 1;
      for (let j = 0; j < n; j++) if (j !== i) others *= things[j].w;
      const push = (R * fall * others) / t.d;
      mx += t.qx * push; my += t.qy * push;
      tight = Math.max(tight, fall);
    }
    out[0] = x + mx; out[1] = y + my; out[2] = tight;
  }

  function draw() {
    ctx.fillStyle = PAGE;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = INK;
    const edge = 5 * u;
    for (const { l, x, y } of letters) {
      warp(x + (l.w * u) / 2, y);
      const cx = out[0], cy = out[1], tight = out[2];
      if (cx < -edge || cx > W + edge || cy < -edge || cy > H + edge) continue;
      const d2 = ((cx - now.x * W) ** 2 + (cy - now.y * H) ** 2) / (reach * reach);
      ctx.lineWidth = u * (THIN + (HEAVY - THIN) * Math.exp(-d2)) * (1 - 0.35 * tight);
      ctx.beginPath();
      for (const points of l.lines) {
        for (let i = 0; i < points.length; i++) {
          warp(x + points[i][0] * u, y + points[i][1] * u);
          if (i) ctx.lineTo(out[0], out[1]); else ctx.moveTo(out[0], out[1]);
        }
      }
      ctx.stroke();
    }
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);
  }

  function step(t) {
    raf = 0;
    const dt = Math.min(0.033, last ? (t - last) / 1000 : 0.016);
    last = t; time += dt;
    const idle = t - pointerAt > 3500;
    if (idle) { // nobody is steering
      want.x = 0.5 + 0.36 * Math.sin(time * 0.35); want.y = 0.5 + 0.3 * Math.sin(time * 0.27 + 1);
    }
    const k = 1 - Math.exp(-dt * (idle ? 1.4 : 6));
    const sx = (want.x - now.x) * k, sy = (want.y - now.y) * k;
    now.x += sx; now.y += sy;
    // The mass is dragged along with a moving pointer and flows back.
    const speed = Math.hypot(sx * W, sy * H) / dt, most = 2.6 * u, pull = (most * speed) / (speed + 900) / (speed || 1);
    const follow = 1 - Math.exp(-dt * 5);
    now.vx += ((sx * W * pull) / dt - now.vx) * follow; now.vy += ((sy * H * pull) / dt - now.vy) * follow;
    for (const o of things) o.grow += ((o.over ? 0.1 : 0) - o.grow) * (1 - Math.exp(-dt * 7));
    draw();
    wake();
  }
  function wake() { if (!raf && !document.hidden && !still()) raf = requestAnimationFrame(step); }

  addEventListener('pointermove', (e) => { want.x = e.clientX / W; want.y = e.clientY / H; pointerAt = performance.now(); }, { passive: true });
  addEventListener('resize', () => { layout(); draw(); });
  document.addEventListener('visibilitychange', () => { last = 0; wake(); });
  calm.addEventListener('change', () => { draw(); wake(); });

  document.documentElement.classList.add('live');
  layout();
  draw();
  wake();
  document.fonts?.ready.then(() => { layout(); draw(); });
})();
