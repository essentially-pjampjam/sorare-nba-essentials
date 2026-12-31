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
    const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 0.4);
    return Array.from({ length: n + 1 }, (_, i) => [x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
  };
  const arc = (x, y, r, from, to) => {
    const n = Math.ceil(Math.abs(to - from) / (r > 0.5 ? 0.36 : 0.8));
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
  const NAME = [[P, 1.08], [J, 1.08], [A, 1.24], [m, 1.24], [P, 1.08], [J, 1.08], [A, 1.24], [m, 2.7]];
  const HALF = [[P, 1.08], [J, 1.08], [A, 1.24], [m, 3]];
  // No room between words, and the rows fit into each other: tails and dots stand in the free places of the next
  // row. So the room is the same everywhere, between letters and between rows.
  const ROOM = 1.16, CLOSE = [[P, ROOM], [J, ROOM], [A, ROOM], [m, ROOM]];
  /*
   * word: letters with the room after them. rows: room to the next row, repeated. shift: how much later each
   * row starts, in words. top, low: highest and lowest point of a letter. thin, heavy: stroke width far from
   * and near the pointer. reach: how far the pointer goes, of the longer side. bulge: how much it magnifies.
   */
  const LOOKS = {
    tight: { word: CLOSE, rows: [3.12 + ROOM], shift: [0.52, 0.02], size: 1.08, top: -2.12, low: 2.1, thin: 0.4, heavy: 0.78, reach: 0.15, bulge: 0.34, wave: 0.24, exact: true },
    slime: { word: NAME, rows: [5.35], shift: [0.02, 0.27], size: 1, top: -2.12, low: 2.1, thin: 0.36, heavy: 0.8, reach: 0.15, bulge: 0.42, wave: 0.28 },
    blob: { word: NAME, rows: [5.35], shift: [0.02, 0.27], size: 1, top: -2.12, low: 2.1, thin: 0.54, heavy: 1.9, reach: 0.125, bulge: 0.1, wave: 0.2, melt: true },
    stack: { word: HALF, rows: [4.95, 6.3], shift: [0, 0, 0.5, 0.5], size: 1.05, top: -2.12, low: 2.1, thin: 0.56, heavy: 1.9, reach: 0.125, bulge: 0.1, wave: 0.2, melt: true },
    pp: { word: [[P, 0.62], [P, 1.9]], rows: [4.5], shift: [0, 0.5], size: 1.45, top: -1, low: 2.1, thin: 0.56, heavy: 1.7, reach: 0.13, bulge: 0.1, wave: 0.16, melt: true },
    rings: { word: HALF, rows: [6.2], shift: [0, 0.5], size: 1.6, top: -2.12, low: 2.1, thin: 0.44, heavy: 0.44, reach: 0.16, bulge: 0.22, wave: 0.22, rings: 5 },
  };
  const SOFT = 2.8;                // how far the push of a thing reaches, in its own radii

  /*
   * The light. Each line: hour, page top and bottom, letters near the light, between and far from it, and at
   * the pointer. The page always stays dark enough for the white links.
   */
  const DAY = [
    [0, '#0a0c1d', '#17132f', '#a9b4f2', '#5a5fa8', '#2f3163', '#d8ccff'],
    [5, '#14122f', '#3a1f45', '#e7a1b4', '#7d5a9c', '#383264', '#ffd3b8'],
    [7, '#1d2547', '#6b3650', '#ffc89e', '#d17a8c', '#5b4f8a', '#fff0c4'],
    [10, '#12304d', '#2c5470', '#ffe9c4', '#8fbbd6', '#4a779c', '#ffffff'],
    [14, '#0f3553', '#1f5d74', '#eafaff', '#86c5db', '#417f9f', '#fff6cf'],
    [17, '#23254f', '#7a3a48', '#ffd58a', '#ea8566', '#7a4a80', '#ffe9d2'],
    [19, '#24124a', '#7c2458', '#ffb56b', '#f0569a', '#6a45b8', '#ffd9ef'],
    [21, '#150d38', '#421554', '#ff7ac8', '#8f5be0', '#3a3f96', '#e3d2ff'],
    [24, '#0a0c1d', '#17132f', '#a9b4f2', '#5a5fa8', '#2f3163', '#d8ccff'],
  ].map(([hour, ...colours]) => ({ hour, colours: colours.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))) }));

  const VAPOR = ['#1f1147', '#6e2160', '#ffa56e', '#f45fa6', '#4a49c4', '#7df3ff'].map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  const rgb = (c, alpha = 1) => `rgb(${c.map(Math.round).join(' ')} / ${alpha})`;

  const page = document.documentElement;
  const canvas = document.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  // ?look= and #look= try another look, ?x=&y= holds the pointer still for a picture.
  const query = new URLSearchParams(location.search);
  let look, period, light;
  const still = () => calm.matches || query.has('x');

  let W = 0, H = 0, u = 16, reach = 200;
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

  function choose() {
    const hash = new URLSearchParams(location.hash.slice(1)), get = (k) => hash.get(k) ?? query.get(k) ?? page.dataset[k];
    look = LOOKS[get('look')] ?? LOOKS.tight;
    period = 0;
    look.letters = look.word.map(([l, gap]) => { const o = { ...l, at: period }; period += l.w + gap; return o; });
    light = { sky: get('sky') ?? 'gray', hour: get('hour') };
  }

  /** The colours of this moment: page top, page bottom, letters near, between and far, pointer. */
  function colours() {
    if (light.sky === 'gray') return { c: [42, 42, 180, 160, 140, 214].map((v) => [v, v, v + 2]), x: 0.5, y: 0.4, dark: 0.92 };
    if (light.sky === 'vapor') return { c: VAPOR, x: 0.86, y: 0.2, dark: 0.58 };
    const now = new Date(), hour = Number(light.hour ?? now.getHours() + now.getMinutes() / 60) || 0;
    const i = Math.max(1, DAY.findIndex((d) => d.hour >= hour)), a = DAY[i - 1], b = DAY[i], k = (hour - a.hour) / (b.hour - a.hour);
    const c = a.colours.map((from, n) => from.map((v, j) => v + (b.colours[n][j] - v) * k));
    // The sun goes from left to right by day, the moon by night.
    const way = hour >= 6 && hour < 20 ? (hour - 6) / 14 : ((hour + 4) % 24) / 10;
    return { c, x: 0.08 + 0.84 * way, y: 0.62 - 0.6 * Math.sin(way * PI), dark: 0.58 };
  }

  let paint;
  function mix() {
    const { c: raw, x, y, dark } = colours(), c = raw.map((v) => rgb(v)), long = Math.hypot(W, H);
    const back = ctx.createLinearGradient(0, 0, 0, H);
    back.addColorStop(0, c[0]); back.addColorStop(1, c[1]);
    const ink = ctx.createRadialGradient(x * W, y * H, 0, x * W, y * H, long * 0.78);
    ink.addColorStop(0, c[2]); ink.addColorStop(0.48, c[3]); ink.addColorStop(1, c[4]);
    const vignette = ctx.createRadialGradient(W / 2, H * 0.46, long * 0.12, W / 2, H * 0.46, long * 0.52);
    vignette.addColorStop(0, 'rgb(8 8 12 / 0)');
    vignette.addColorStop(0.6, `rgb(8 8 12 / ${dark * 0.5})`);
    vignette.addColorStop(1, `rgb(8 8 12 / ${dark})`);
    paint = { back, ink, vignette, hot: c[5], cold: rgb(raw[5], 0), at: performance.now() };
    page.style.setProperty('--page', c[0]);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', c[0]);
  }

  function layout() {
    W = innerWidth; H = innerHeight;
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.lineCap = ctx.lineJoin = 'round';
    u = Math.max(10.5, Math.min(21, Math.sqrt(W * H) * 0.0143)) * look.size;
    reach = Math.max(W, H, 700) * look.reach;
    for (const t of things) {
      t.el.style.translate = '';
      const r = t.el.getBoundingClientRect();
      t.R = r.height * 0.46 + (look.rings ? 0.45 : 0.1) * u; t.half = Math.max(0, (r.width - r.height) / 2); t.high = r.height;
      t.x = r.left + r.width / 2; t.y = r.top + r.height / 2;
    }
    if (look.exact && things.length > 1) {
      // The size changes a little so that a whole number of rows fits between the first and the last thing.
      const far = things.at(-1).y - things[0].y, row = look.rows[0];
      u = far / (row * Math.max(1, Math.round(far / (row * u))));
    }
    // Rows from far above to far below. A seam is the middle of the free room under a row.
    const rows = [], room = look.rows.reduce((a, b) => a + b);
    for (let y = 0, i = 0; y < 2 * H + 6 * room * u; i++) {
      const next = look.rows[i % look.rows.length] * u;
      rows.push({ even: i % 2 === 0, y, seam: y + (look.low * u + next + look.top * u) / 2, shift: look.shift[i % look.shift.length], open: next });
      y += next;
    }
    // A thing always opens the mass at a seam, so no letter is ever cut in two. The first one sets the rows,
    // at the widest seam there is.
    const wide = Math.max(...look.rows) * u;
    const middle = rows.find((r) => r.seam > H / 2 + 3 * room * u && r.open === wide && r.even);
    const lift = (things.length ? things[0].y : H / 2) - middle.seam;
    for (const r of rows) { r.y += lift; r.seam += lift; }
    // The rows move apart a little, so that the last thing finds a seam exactly where it stands.
    const top = things[0], end = things.at(-1);
    if (end !== top) {
      const seam = rows.map((r) => r.seam - top.y).filter((d) => d > 0 && d <= (end.y - top.y) * 1.03).at(-1);
      const stretch = seam ? Math.min(1.3, (end.y - top.y) / seam) : 1;
      for (const r of rows) { r.y = top.y + (r.y - top.y) * stretch; r.seam = top.y + (r.seam - top.y) * stretch; }
    }
    for (const t of things) {
      const y = rows.map((r) => r.seam).filter((s) => s + t.R < H).reduce((a, b) => (Math.abs(b - t.y) < Math.abs(a - t.y) ? b : a));
      t.el.style.translate = `0 ${(y - t.y).toFixed(2)}px`;
      // The whole opening can be clicked, not just the words.
      t.el.style.setProperty('--field', `${(t.R + 0.55 * u - t.high / 2).toFixed(1)}px`);
      t.y = y;
    }
    letters = [];
    for (const row of rows) {
      if (row.y < -3 * room * u || row.y > H + 3 * room * u) continue;
      const base = W / 2 - (row.shift + (look.exact || look.word.length > 4 ? 0 : 0.42)) * period * u, n = Math.ceil(W / 2 / (period * u)) + 2;
      for (let k = -n; k <= n; k++) {
        for (const l of look.letters) letters.push({ l, x: base + (k * period + l.at) * u, y: row.y });
      }
    }
    mix();
  }

  const out = [0, 0, 0, 1]; // x, y, how much the mass is squeezed here, how far it is from the things
  /** Where a point of the resting pattern goes. */
  function warp(x, y, row) {
    // Close to a thing everything else pushes less, so a point can never be pushed over its seam.
    let hold = 1;
    const n = things.length, soft = 9 * u * u;
    for (let i = 0; i < n; i++) {
      const t = things[i];
      const qx = x - Math.max(t.x - t.half, Math.min(t.x + t.half, x)), side = row < t.y ? -1 : 1;
      // A row stays on its own side, even where a tail or a dot reaches the seam.
      const qy = side * Math.max(side * (y - t.y), 0.05 * u);
      t.qx = qx; t.qy = qy; t.d = Math.sqrt(qx * qx + qy * qy) || 1e-6;
      t.w = (t.d * t.d) / (t.d * t.d + soft);
      hold *= t.w;
    }
    // The pointer: a bulge, a drag along its way, and a slow wave through the whole mass.
    const ax = x - now.x * W, ay = y - now.y * H, a2 = (ax * ax + ay * ay) / (2 * reach * reach), near = a2 > 9 ? 0 : Math.exp(-a2);
    const wave = still() ? 0 : u * look.wave;
    let mx = (look.bulge * ax + now.vx) * near + wave * Math.sin(y / (7 * u) + time * 0.8);
    let my = (look.bulge * ay + now.vy) * near + wave * Math.sin(x / (9 * u) + time * 0.65);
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
    out[0] = x + mx; out[1] = y + my; out[2] = tight; out[3] = hold;
  }

  const fill = (how, style) => { ctx.globalCompositeOperation = how; ctx.fillStyle = style; ctx.fillRect(0, 0, W, H); };

  /** Lines around lines: the letters and the things together, wide to narrow, ink and gap in turn. */
  function rings(shapes) {
    for (let i = look.rings; i >= 0; i--) {
      for (const gap of [0, 1]) {
        const width = u * (look.thin + i * 1.04 - gap * 0.52);
        if (width <= 0) continue;
        ctx.globalCompositeOperation = gap ? 'destination-out' : 'source-over';
        for (const s of shapes) { ctx.lineWidth = width * (1 + 0.16 * s.near); ctx.stroke(i > 1 ? s.rough : s.path); }
        for (const t of things) {
          ctx.lineWidth = 2 * (t.R * (1 + t.grow) - 0.2 * u) + width;
          ctx.beginPath(); ctx.moveTo(t.x - t.half, t.y); ctx.lineTo(t.x + t.half + 0.01, t.y); ctx.stroke();
        }
      }
    }
    ctx.globalCompositeOperation = 'destination-out';
    for (const t of things) {
      ctx.lineWidth = 2 * (t.R * (1 + t.grow) - 0.2 * u);
      ctx.beginPath(); ctx.moveTo(t.x - t.half, t.y); ctx.lineTo(t.x + t.half + 0.01, t.y); ctx.stroke();
    }
  }

  const goo = document.createElement('canvas'), gtx = goo.getContext('2d', { willReadFrequently: true });
  let soft = new Float32Array(0), swap = soft;
  /** One pass of a box blur over all rows; the result is turned on its side, so two passes do both directions. */
  function blur(from, to, n, r) {
    for (let y = 0; y < n; y++) {
      let sum = 0;
      const row = y * n;
      for (let x = 0; x < r; x++) sum += from[row + x];
      for (let x = 0; x < n; x++) {
        if (x + r < n) sum += from[row + x + r];
        if (x - r - 1 >= 0) sum -= from[row + x - r - 1];
        to[x * n + y] = sum / (2 * r + 1);
      }
    }
  }
  /**
   * Around the pointer the letters melt into one blob: a small copy is blurred and cut off at a height.
   * That height is low at the pointer, so close shapes grow together, and too high to add anything far away.
   */
  function melt(shapes) {
    const half = reach * 2.1, n = Math.min(300, Math.max(240, Math.ceil(half * 0.8))), z = n / (2 * half);
    const left = now.x * W - half, top = now.y * H - half;
    if (soft.length !== n * n) { goo.width = goo.height = n; soft = new Float32Array(n * n); swap = new Float32Array(n * n); }
    gtx.setTransform(1, 0, 0, 1, 0, 0);
    gtx.clearRect(0, 0, n, n);
    gtx.setTransform(z, 0, 0, z, -left * z, -top * z);
    gtx.lineCap = gtx.lineJoin = 'round';
    gtx.strokeStyle = '#fff';
    for (const s of shapes) { gtx.lineWidth = s.width; gtx.stroke(s.path); }
    const image = gtx.getImageData(0, 0, n, n), px = image.data;
    for (let i = 0; i < n * n; i++) soft[i] = px[i * 4 + 3] / 255;
    const r = Math.max(2, Math.round(0.75 * u * z));
    blur(soft, swap, n, r); blur(swap, soft, n, r); blur(soft, swap, n, r); blur(swap, soft, n, r);
    const close = things.filter((t) => Math.abs(t.y - now.y * H) < half + t.R + 3 * u);
    for (let y = 0, i = 0; y < n; y++) {
      const py = top + y / z, dy = (py - now.y * H) / half;
      for (let x = 0; x < n; x++, i++) {
        const v = soft[i], dx = (2 * x) / n - 1;
        let alpha = 0;
        if (v > 0.04 && dx * dx + dy * dy < 1) {
          const qx = left + x / z;
          let cut = 0.66 - 0.6 * Math.exp(-(dx * dx + dy * dy) * 7);
          for (const t of close) {
            const tx = Math.max(0, Math.abs(qx - t.x) - t.half), far = Math.sqrt(tx * tx + (py - t.y) ** 2) - t.R;
            if (far < 3 * u) cut += 0.7 * (1 - far / (3 * u));
          }
          alpha = Math.min(255, Math.max(0, (v - cut) * 4500));
        }
        px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = 255; px[i * 4 + 3] = alpha;
      }
    }
    gtx.putImageData(image, 0, 0);
    ctx.drawImage(goo, left, top, 2 * half, 2 * half);
  }

  function draw() {
    if (performance.now() - paint.at > 60000) mix();
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = '#fff';
    const edge = 5 * u, shapes = [];
    for (const { l, x, y } of letters) {
      warp(x + (l.w * u) / 2, y, y);
      const cx = out[0], cy = out[1], tight = out[2], free = out[3];
      if (cx < -edge || cx > W + edge || cy < -edge || cy > H + edge) continue;
      const d2 = ((cx - now.x * W) ** 2 + (cy - now.y * H) ** 2) / (reach * reach);
      const near = d2 > 9 ? 0 : look.melt ? Math.exp(-(d2 ** 1.4)) * free : Math.exp(-d2);
      const path = new Path2D(), rough = look.rings ? new Path2D() : null; // rough: fewer points, for wide lines
      for (const points of l.lines) {
        for (let i = 0; i < points.length; i++) {
          warp(x + points[i][0] * u, y + points[i][1] * u, y);
          if (i) path.lineTo(out[0], out[1]); else path.moveTo(out[0], out[1]);
          if (rough && (i % 3 === 0 || i === points.length - 1)) { if (i) rough.lineTo(out[0], out[1]); else rough.moveTo(out[0], out[1]); }
        }
      }
      if (look.rings) { shapes.push({ path, rough, near }); continue; }
      ctx.lineWidth = u * (look.thin + (look.heavy - look.thin) * near) * (1 - 0.35 * tight);
      ctx.stroke(path);
      if (look.melt && d2 < 9) shapes.push({ path, width: ctx.lineWidth });
    }
    if (look.rings) rings(shapes);
    if (look.melt) melt(shapes);
    // Colour only what is drawn, then lay the page under it and the vignette over it.
    fill('source-atop', paint.ink);
    const x = now.x * W, y = now.y * H, glow = ctx.createRadialGradient(x, y, 0, x, y, reach * 1.7);
    glow.addColorStop(0, paint.hot); glow.addColorStop(1, paint.cold);
    ctx.globalAlpha = 0.85;
    fill('source-atop', glow);
    ctx.globalAlpha = 1;
    fill('destination-over', paint.back);
    fill('source-over', paint.vignette);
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

  addEventListener('hashchange', () => { choose(); layout(); draw(); });

  page.classList.add('live');
  choose();
  layout();
  draw();
  wake();
  document.fonts?.ready.then(() => { layout(); draw(); });
})();
