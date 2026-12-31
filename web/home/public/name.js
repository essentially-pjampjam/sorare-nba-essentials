/*
 * pjampjam, again and again, as one soft mass. Whole rows stretch over and under everything that
 * carries [data-around], like slime around a stone, and never come apart. The pointer pushes into it.
 *
 * Own letters: straight strokes and arcs only. One unit is the radius of the p and a rings.
 * Without this script pattern.svg fills the page instead.
 */
(() => {
  // Every letter is a set of lines made of close points, so that each point can move by itself.
  let grain = 1; // smaller: more points, for digits that fill the page
  const line = (x1, y1, x2, y2) => {
    const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 0.4);
    return Array.from({ length: n + 1 }, (_, i) => [x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
  };
  const arc = (x, y, r, from, to) => {
    const n = Math.ceil(Math.abs(to - from) / ((r > 0.5 ? 0.36 : 0.8) * grain));
    return Array.from({ length: n + 1 }, (_, i) => {
      const a = from + ((to - from) * i) / n;
      return [x + r * Math.cos(a), y + r * Math.sin(a)];
    });
  };
  const PI = Math.PI, M = 0.7; // M: radius of the m arches
  const P = { w: 2, low: true, lines: [line(0, 0, 0, 2.1), arc(1, 0, 1, 0, 2 * PI)] };
  const J = { w: 0, low: true, lines: [[...line(0, -1, 0, 1.45), ...arc(-0.65, 1.45, 0.65, 0, PI / 2)], arc(0, -2.12, 0.1, 0, 2 * PI)] };
  const A = { w: 2, lines: [arc(1, 0, 1, 0, 2 * PI), line(2, 0, 2, 1)] };
  const m = { w: 4 * M, lines: [
    [...line(0, 1, 0, M - 1), ...arc(M, M - 1, M, PI, 2 * PI), ...line(2 * M, M - 1, 2 * M, 1)],
    [...arc(3 * M, M - 1, M, PI, 2 * PI), ...line(4 * M, M - 1, 4 * M, 1)],
  ] };
  const LETTER_J = 2 + 1.16; // where the j stands in the close pattern
  const NAME = [[P, 1.08], [J, 1.08], [A, 1.24], [m, 1.24], [P, 1.08], [J, 1.08], [A, 1.24], [m, 2.7]];
  const HALF = [[P, 1.08], [J, 1.08], [A, 1.24], [m, 3]];
  // No room between words, and the rows fit into each other: tails and dots stand in the free places of the next
  // row. So the room is the same everywhere, between letters and between rows.
  const ROOM = 1.16, CLOSE = [[P, ROOM], [J, ROOM], [A, ROOM], [m, ROOM]];
  // The same hand draws digits, as wide as the round letters.
  const digits = () => ({
    0: [arc(1, 0, 1, 0, 2 * PI)],
    1: [[...line(0.45, -0.5, 1.1, -1), ...line(1.1, -1, 1.1, 1)]],
    2: [[...arc(1, -0.36, 0.64, -PI, 0.35), ...line(1.5, 0.05, 0.3, 1), ...line(0.3, 1, 1.75, 1)]],
    3: [[...line(0.35, -1, 1.6, -1), ...line(1.6, -1, 0.95, -0.25), ...arc(0.98, 0.37, 0.63, -PI / 2, PI * 0.8)]],
    4: [[...line(1.4, 1, 1.4, -1), ...line(1.4, -1, 0.15, 0.45), ...line(0.15, 0.45, 1.9, 0.45)]],
    5: [[...line(1.6, -1, 0.55, -1), ...line(0.55, -1, 0.45, -0.18), ...arc(0.98, 0.34, 0.66, -PI * 0.7, PI * 0.8)]],
    6: [[...line(1.3, -1, 0.5, 0), ...arc(1, 0.35, 0.65, PI * 1.17, PI * 3.17)]],
    7: [[...line(0.25, -1, 1.7, -1), ...line(1.7, -1, 0.8, 1)]],
    8: [arc(1, -0.5, 0.49, 0, 2 * PI), arc(1, 0.42, 0.58, 0, 2 * PI)],
    9: [[...line(0.7, 1, 1.5, 0), ...arc(1, -0.35, 0.65, PI * 0.17, PI * 2.17)]],
    ':': [arc(0, -0.5, 0.1, 0, 2 * PI), arc(0, 0.5, 0.1, 0, 2 * PI)],
  });
  grain = 0.2;
  /**
   * Every letter and digit as two lines of the same number of points, standing around x = 0 (a letter: around its
   * place in the word). So anything can flow into anything: point by point.
   */
  const POINTS = 44;
  const even = (points) => {
    const far = [0];
    for (let i = 1; i < points.length; i++) far.push(far[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    let j = 1;
    return Array.from({ length: POINTS }, (_, i) => {
      const want = (far.at(-1) * i) / (POINTS - 1);
      while (j < far.length - 1 && far[j] < want) j++;
      const k = (want - far[j - 1]) / (far[j] - far[j - 1] || 1), [a, b] = [points[j - 1], points[j]];
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    });
  };
  const pair = (lines) => [...even(lines[0]), ...even(lines[1] ?? lines[0])];
  const GLYPHS = Object.fromEntries(Object.entries(digits()).map(([c, lines]) => {
    const xs = lines.flat().map((p) => p[0]), mid = c === '1' ? 1 : (Math.min(...xs) + Math.max(...xs)) / 2;
    return [c, pair(lines.map((l) => l.map(([x, y]) => [x - mid, y])))];
  }));
  const blend = (from, to, k) => from.map((p, i) => [p[0] + (to[i][0] - p[0]) * k, p[1] + (to[i][1] - p[1]) * k]);
  grain = 1;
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
  let letters = [], swaps = [], all = [];
  let raf = 0, last = 0, time = 0, frame = 0, raw = 0;
  const want = { x: 0.62, y: 0.42 }, now = { x: 0.62, y: 0.42, vx: 0, vy: 0 };
  // The pointer's bulge: here (mouse in the window, finger on the screen), side (1 up, -1 down: a click turns
  // it over), and up, which follows them like a spring.
  const push = { here: false, side: 1, up: 0, speed: 0 };
  if (query.has('x')) { want.x = now.x = +query.get('x'); want.y = now.y = +query.get('y'); }

  const things = [...document.querySelectorAll('[data-around]')].map((el, i) => {
    const t = { el, i, x: 0, y: 0, half: 0, R: 0, grow: 0, over: false };
    el.addEventListener('pointerenter', () => { t.over = true; });
    el.addEventListener('pointerleave', () => { t.over = false; });
    return t;
  });

  /** A party hat for every project that has its day. */
  function dress() {
    for (const { el } of things) {
      const e = scene.hats.find((h) => h.hat === el.dataset.id), worn = el.querySelector('.hat');
      if (worn && worn.dataset.day !== e?.id) worn.remove();
      if (!e || worn?.isConnected || typeof FIGURES === 'undefined') continue;
      const make = (tag, more) => { const x = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(more)) x.setAttribute(k, v); return x; };
      const hat = make('svg', { class: 'hat', viewBox: '-10 -11.5 20 21.5', 'aria-hidden': 'true', 'data-day': e.id }), tones = e.pen ?? e.colours;
      FIGURES.hat.forEach((d, i) => hat.append(make('path', { d, fill: i === 0 || i === 3 ? tones[i % tones.length] : 'none', stroke: tones[i % tones.length], 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })));
      el.prepend(hat);
    }
  }

  function choose() {
    const hash = new URLSearchParams(location.hash.slice(1)), get = (k) => hash.get(k) ?? query.get(k) ?? page.dataset[k];
    look = LOOKS[get('look')] ?? LOOKS.tight;
    period = 0;
    look.letters = look.word.map(([l, gap]) => { const o = { ...l, at: period }; period += l.w + gap; return o; });
    light = { sky: get('sky') ?? 'gray', hour: get('hour') };
    if (still()) shown = null;
    scene.setDay(get('day'));
    if (get('weather')) scene.setWeather({ kind: get('weather') });
  }

  /** The hour that is shown. When it changes at once (the real sunrise is known now) the light glides there. */
  let shown = null;
  const hourNow = () => (Number(light.hour ?? scene.hourOf(scene.clock())) || 0) % 24;
  function glide(dt) {
    if (light.sky !== 'clock' || shown === null) return;
    const far = ((hourNow() - shown + 36) % 24) - 12;
    if (Math.abs(far) < 0.004) return; // about a quarter of a minute
    shown = (shown + far * (1 - Math.exp(-dt * 2.4)) + 24) % 24;
    mix();
  }
  /** The colours of this moment: page top, page bottom, letters near, between and far, pointer. */
  function colours() {
    if (light.sky === 'gray') return { c: [42, 42, 180, 160, 140, 214].map((v) => [v, v, v + 2]), x: 0.5, y: 0.4, dark: 0.92 };
    if (light.sky === 'vapor') return { c: VAPOR, x: 0.86, y: 0.2, dark: 0.58 };
    const hour = shown ??= hourNow();
    const i = Math.max(1, DAY.findIndex((d) => d.hour >= hour)), a = DAY[i - 1], b = DAY[i], k = (hour - a.hour) / (b.hour - a.hour);
    const c = a.colours.map((from, n) => from.map((v, j) => v + (b.colours[n][j] - v) * k));
    // The light comes from the sun and the moon, each from its own side.
    const [sun, moon] = scene.place(hour), more = sun.light > moon.light ? sun : moon;
    return { c, x: sun.x / W, y: sun.y / H, other: moon, dark: 0.58, low: more.low };
  }

  let paint;
  function mix() {
    const now = colours(), { x, y, dark } = now, raw = scene.tint(now.c), c = raw.map((v) => rgb(v)), long = Math.hypot(W, H);
    const back = ctx.createLinearGradient(0, 0, 0, H);
    back.addColorStop(0, c[0]); back.addColorStop(1, c[1]);
    const from = (px, py) => { const g = ctx.createRadialGradient(px, py, 0, px, py, long * 0.78); g.addColorStop(0, c[2]); g.addColorStop(0.48, c[3]); g.addColorStop(1, c[4]); return g; };
    const ink = from(x * W, y * H), night = now.other?.light ? { ink: from(now.other.x, now.other.y), light: now.other.light } : null;
    const vignette = ctx.createRadialGradient(W / 2, H * 0.46, long * 0.12, W / 2, H * 0.46, long * 0.52);
    vignette.addColorStop(0, 'rgb(8 8 12 / 0)');
    vignette.addColorStop(0.6, `rgb(8 8 12 / ${dark * 0.5})`);
    vignette.addColorStop(1, `rgb(8 8 12 / ${dark})`);
    paint = { back, ink, night, vignette, hot: c[5], cold: rgb(raw[5], 0), shade: c[0], clear: rgb(raw[0], 0), sun: (a) => rgb(raw[5], a), pale: (k) => rgb(raw[5].map((v, i) => { const base = v + (raw[2][i] * 0.62 + raw[3][i] * 0.42 - v) * Math.min(1, (now.low ?? 0) * 1.3); return base + (250 - base) * k * (1 - 0.9 * (now.low ?? 0)); })), ground: rgb(raw[1].map((v) => v * 0.72)), tone: raw[5], deep: rgb(raw[0].map((v, i) => (v + raw[1][i]) * 0.36)), dark: (a) => rgb(raw[0].map((v) => v * 0.5), a), at: performance.now() };
    page.style.setProperty('--page', c[0]);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', c[0]);
  }

  function layout() {
    W = innerWidth; H = innerHeight;
    if (W < 60 || H < 60) { paint = null; return; } // a tab that has no size yet
    scale = Math.min(devicePixelRatio || 1, 2, Math.sqrt(6e6 / (W * H))) * sharp;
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
      const far = things[things.length - 1].y - things[0].y, row = look.rows[0];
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
    const top = things[0], end = things[things.length - 1];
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
    swaps = []; number = null; drawing = null;
    let id = 0;
    for (const row of rows) {
      if (row.y < -3 * room * u || row.y > H + 3 * room * u) continue;
      const base = W / 2 - (row.shift + (look.exact || look.word.length > 4 ? 0 : 0.42)) * period * u, n = Math.ceil(W / 2 / (period * u)) + 2;
      for (let k = -n; k <= n; k++) {
        for (const l of look.letters) letters.push({ l, x: base + (k * period + l.at) * u, y: row.y, id: (id += 1) });
      }
    }
    all = letters;
    fillWater();
    scene.layout(W, H, still, things);
    count(true);
    scene.place(light.sky === 'clock' ? 12 : 20);
    mix();
  }

  /** Where a text stands in the pattern: instead of whole names, as near to the middle of the page as possible. */
  function seat(text) {
    const names = text.length > 4 ? 2 : 1, long = names * period * u, mid = scene.middle();
    const off = (o) => Math.abs(o.x + long / 2 - W / 2) + 0.35 * Math.abs(o.y - mid);
    const { x, y } = all.filter((o) => o.l.at === 0 && o.l === look.letters[0]).reduce((a, b) => (off(b) < off(a) ? b : a));
    const wide = [...text].reduce((n, c) => n + (c === ':' ? 0 : 2), 0);
    return { x, y, long, gap: (long / u - wide) / text.length };
  }
  /**
   * Puts the time (or the text of the show) into the pattern: the letters of one or two names flow into the digits,
   * and back into letters when it is over. Each swap keeps where its points are now, where they go and since when.
   */
  function count(now = false) {
    if (!all.some((o) => o.l === look.letters[0])) return; // the letters of another look: layout() is about to change them
    const text = look.exact ? scene.word() : null;
    let known = swaps.find((s) => s.text && text && (s.text.length > 4) === (text.length > 4));
    if (text && known?.text === text) return;
    if (!text && !swaps.some((s) => s.text)) return;
    for (const s of swaps) if (s.text && s !== known) aim(s, null, now);
    if (text) {
      if (!known) {
        const { x, y, long } = seat(text);
        known = swaps.find((s) => s.x === x && s.y === y && s.long === long);
        if (!known) {
          const own = all.filter((o) => o.y === y && o.x > x - 1 && o.x < x + long - 1).sort((a, b) => a.x - b.x);
          known = { x, y, long, own, text: null, home: own.map((o) => pair(o.l.lines).map(([px, py]) => [px + (o.x - x) / u, py])) };
          known.now = known.home; known.hot = 0;
          swaps.push(known);
        }
      }
      aim(known, text, now);
    }
    relist();
  }
  /** The letters that stand on their own: all but those that are something else now. */
  function relist() {
    const taken = new Set([...swaps.flatMap((s) => s.own), ...(drawing?.own ?? [])]);
    letters = all.filter((o) => !taken.has(o));
  }
  function aim(s, text, now) {
    const slow = !text !== !s.text; // between letters and digits; from one second to the next is quicker
    s.from = s.now; s.warm = s.hot; s.text = text; s.at = now || still() ? -9 : time; s.long2 = slow ? 1.1 : 0.45;
    if (!text) { s.to = s.home; return; }
    const { gap } = seat(text), places = [];
    let x = 0;
    for (const c of text) { const w = c === ':' ? 0 : 2; places.push(GLYPHS[c].map(([px, py]) => [px + x + w / 2, py])); x += w + gap; }
    s.to = s.home.map((_, i) => places[Math.floor((i * text.length) / s.home.length)]);
  }
  /** Moves the swaps on, and takes away those that are letters again. */
  function flowText() {
    let done = false;
    for (const s of swaps) {
      const k = ease((time - s.at) / s.long2);
      s.now = k >= 1 ? s.to : s.from.map((p, i) => blend(p, s.to[i], k)); s.hot = s.warm + ((s.text ? 1 : 0) - s.warm) * k;
      if (!s.text && k >= 1) { s.gone = true; done = true; }
    }
    if (done) { swaps = swaps.filter((s) => !s.gone); relist(); }
  }

  // ---- The last minute, and the first seconds of the show ----
  const ease = (k) => { const v = Math.max(0, Math.min(1, k)); return v * v * (3 - 2 * v); };
  const breath = { q: 0, speed: 0 };
  /**
   * The big number: { text, now: its points on the page, wide: stroke, free: how far it has left the pattern (0 to 1) }.
   * It grows out of the digits in the pattern, every number flows into the next, and all letters flow around it.
   */
  let number = null, burst = false;
  /** How bright the letters are: they step back a little while the number grows. */
  function dimming(t) {
    if (t === null || t < -60 || !look.exact || (t >= 0 && still())) return 1;
    if (t < 0) return 1 - 0.15 * ease((t + 60) / 48) - 0.2 * ease((t + 12) / 4);
    return 0.65 + 0.35 * ease(t / 2.5);
  }
  /** Sizes: one unit is half the height of a digit. */
  function sizes() {
    const free = things.length > 1 ? things[things.length - 1].y - things[things.length - 1].R - things[0].y - things[0].R : H * 0.7;
    const one = Math.min(0.8 * W, 0.8 * free) / 2.42;
    return { one, two: Math.min((0.8 * W) / 4.92, 0.6 * one), year: Math.min((0.84 * W) / 9.77, 0.5 * one) };
  }
  /** Where the number should be at this moment of the show. */
  function goal(t) {
    if (t === null || t < -60 || t > 7.5 || !look.exact || (t >= 0 && still())) return null;
    const { one, two, year } = sizes(), cy = scene.middle();
    if (t < 0) {
      const n = Math.ceil(-t) || 1, size = n >= 10 ? two * ((2.2 * u) / two) ** ((n - 10) / 50) : one * (0.62 + (0.38 * (9 - n)) / 8);
      return { text: String(n), size: size * (still() ? 1 : 1 - 0.12 * Math.max(0, (t + 0.5) / 0.5) ** 2), x: W / 2, y: cy, gap: 0.5 };
    }
    const text = scene.finale();
    if (!text) return t < 1.4 ? { text: '1', size: one * (1 + 0.35 * ease(t / 1.4)), x: W / 2, y: cy, gap: 0.5, fade: 1 - ease(t / 1.2) } : null; // it dissolves into the light
    const full = year * Math.min(1, 9.77 / (2.45 * text.length)), home = seat(text), k = ease((t - 5.6) / 1.9), gap = 0.45 + (home.gap - 0.45) * k;
    const wide = text.length * 2 + (text.length - 1) * home.gap;
    return { text, size: full + (u - full) * k, x: W / 2 + (home.x + (wide * u) / 2 - W / 2) * k, y: cy + (home.y - cy) * k, gap };
  }
  function grow(t) {
    const g = goal(t);
    if (!g) { number = null; return; }
    if (drawing) { drawing = null; relist(); }
    if (number?.drawn) number = null;
    const n = g.text.length, free = ease((g.size / u - 1) / 1.6), wide = n * 2 + (n - 1) * g.gap;
    const places = [...g.text].map((c, i) => GLYPHS[c].map(([x, y]) => {
      const px = g.x + (x - wide / 2 + 1 + i * (2 + g.gap)) * g.size, py = g.y + y * g.size;
      if (free > 0.99) return [px, py];
      warp(px, py, g.y); // still in the pattern: it moves along with the letters
      return [out[0] + (px - out[0]) * free, out[1] + (py - out[1]) * free];
    }));
    if (number?.text !== g.text) {
      // The points of the old number (or of the digits in the pattern) are where the new one starts from.
      const row = !number && t < -58 && !still() && swaps.find((s) => s.home.length === 8);
      const old = number?.now ?? (row ? row.now.map((g) => g.map(([x, y]) => { warp(row.x + x * u, row.y + y * u, row.y); return [out[0], out[1]]; })) : places);
      if (row) { swaps = swaps.filter((s) => s !== row); for (const o of row.own) o.born = time; relist(); }
      const many = Math.max(old.length, n);
      const from = Array.from({ length: many }, (_, i) => old[Math.floor((i * old.length) / many)]);
      if (number && t < 0 && !still()) drop(W / 2, g.y, 0.5);
      number = { text: g.text, from, was: number?.wide ?? (row ? 0.56 * u : 0), at: number || row ? t : -99, long: t >= 0 ? 1.15 : row ? 0.95 : 0.62 };
    }
    // Soft like jelly: a little too far, then back.
    const p = still() ? 9 : t - number.at, k = p >= number.long * 1.6 ? 1 : 1 - Math.exp((-5.2 * p) / number.long) * Math.cos((3.6 * p) / number.long) * (1 - ease(p / (number.long * 1.6)));
    number.now = k === 1 ? places : number.from.map((f, i) => blend(f, places[Math.floor((i * n) / number.from.length)], k));
    if (k === 1) number.from = places;
    number.wide = number.was + (g.size * (0.56 - 0.16 * free) - number.was) * Math.min(1, k); number.free = free; number.size = g.size; number.y = g.y; number.fade = g.fade ?? 1;
    if (t >= 0 && !burst) {
      // At zero the number bursts into light, and the dots of the j fly up as confetti.
      burst = true;
      if (t < 1) {
        const cloud = number.from[0].flatMap(([x, y], i) => (i % 2 ? [] : Array.from({ length: W < 600 ? 1 : 2 }, () => [x + (Math.random() - 0.5) * number.wide, y + (Math.random() - 0.5) * number.wide])));
        fireworks.shatter(cloud, W / 2, g.y);
        const dots = letters.filter((o) => o.l.at === LETTER_J && o.x > 0 && o.x < W && o.y > 0 && o.y < H + 3 * u && o.id % 2).map((o) => [o.x, o.y - 2.12 * u]);
        for (let i = 0; i < 3; i++) fireworks.shatter(dots.filter((_, j) => j % 3 === i), W / 2, H * 2, { force: 0.05, up: 520, fall: 210, drag: 0.9, fade: 0.34, wide: 3.4, tail: 0.25, c: [[255, 214, 120], [255, 150, 200], [140, 220, 255]][i] });
        drop(W / 2, g.y, 2.2);
      }
    } else if (t < 0) burst = false;
  }
  /*
   * The drawing of a special day. Its lines are cut into pieces as long as a letter, and every piece is the letter
   * that stands there: it stretches into its part of the line, stays a while, and is a letter again. All the time it
   * moves with the mass like any other letter: with the pointer, the waves and the clicks.
   */
  let drawing = null, wait = 3;
  const IN = 2.8, STAY = 11, OUT = 2.8, REST = 34, PIECE = 12;
  const figures = {};
  function figure(name) {
    if (typeof FIGURES === 'undefined' || !Object.hasOwn(FIGURES, name ?? '')) return null;
    return figures[name] ??= FIGURES[name].map((d) => {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      const long = path.getTotalLength();
      return Array.from({ length: POINTS }, (_, i) => { const p = path.getPointAtLength((long * i) / (POINTS - 1)); return [p.x / 10, p.y / 10]; });
    });
  }
  function sketch(t) {
    const lines = look.exact && (t === null || t > (scene.finale() ? 100 : 12)) ? figure(scene.event?.figure) : null;
    if (!lines) { if (drawing) { drawing = null; relist(); } return; }
    const free = things.length > 1 ? things[things.length - 1].y - things[things.length - 1].R - things[0].y - things[0].R : H * 0.7;
    const size = Math.min(0.36 * W, 0.36 * free), cx = W / 2, cy = scene.middle();
    if (!drawing) {
      if (!still() && (wait -= frame) > 0) return;
      const parts = [], own = [], homes = [];
      lines.forEach((line, tone) => {
        const at = line.map(([x, y]) => [cx + x * size, cy + y * size]);
        let long = 0;
        for (let i = 1; i < at.length; i++) long += Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]);
        const n = Math.max(1, Math.round(long / (2.7 * u)));
        for (let k = 0; k < n; k++) {
          const to = Array.from({ length: PIECE }, (_, i) => { const f = ((k + i / (PIECE - 1)) / n) * (at.length - 1), a = Math.min(at.length - 2, Math.floor(f)), v = f - a; return [at[a][0] + (at[a + 1][0] - at[a][0]) * v, at[a][1] + (at[a + 1][1] - at[a][1]) * v]; });
          const [mx, my] = to[PIECE >> 1], far = (l) => Math.hypot(l.x + (l.l.w * u) / 2 - mx, l.y - my);
          const o = letters.reduce((a, b) => (far(b) < far(a) ? b : a));
          let home = own.indexOf(o);
          if (home < 0) { home = own.push(o) - 1; const g = pair(o.l.lines), some = (from) => Array.from({ length: PIECE }, (_, i) => g[from + Math.round((i * (POINTS - 1)) / (PIECE - 1))]); homes.push([...some(0), ...some(POINTS)]); }
          parts.push({ to, home, tone, first: !parts.some((p) => p.home === home) });
        }
      });
      drawing = { own, homes, parts, at: time, name: scene.event.figure };
      relist();
      if (!still()) drop(cx, cy, 0.6);
    }
    const age = time - drawing.at, k = still() ? 1 : ease(age / IN) * (1 - ease((age - IN - STAY) / OUT));
    if ((age > IN + STAY && k <= 0) || drawing.name !== scene.event.figure) { drawing = null; wait = REST; relist(); return; }
    const { own, homes, parts } = drawing, wide = Math.max(0.085 * size, 0.7 * u), rest = [], spot = [now.x * W, now.y * H];
    const homeNow = k < 1 ? homes.map((g, i) => g.map(([x, y]) => { warp(own[i].x + x * u, own[i].y + y * u, own[i].y); return [out[0], out[1], out[2]]; })) : null;
    const pieces = parts.map(({ to, home, tone, first }, i) => {
      // The pieces start and arrive one after another, along the lines.
      const v = still() ? 1 : ease(k * 1.5 - (0.5 * i) / parts.length), path = new Path2D(), [mx, my] = to[PIECE >> 1];
      const sway = to.map(([x, y]) => { motion(x, y); return [x + moved[0], y + moved[1]]; });
      for (let line = 0; line < (v < 1 ? 2 : 1); line++) {
        sway.forEach(([x, y], j) => {
          const h = v < 1 ? homeNow[home][line * PIECE + j] : null, px = h ? h[0] + (x - h[0]) * v : x, py = h ? h[1] + (y - h[1]) * v : y;
          if (j) path.lineTo(px, py); else path.moveTo(px, py);
        });
      }
      const o = own[home], hx = o.x + (o.l.w * u) / 2, x = hx + (mx - hx) * v, y = o.y + (my - o.y) * v;
      if (i % Math.ceil(parts.length / 36) === 0) for (const j of [0, PIECE >> 1, PIECE - 1]) rest.push([hx + (to[j][0] - hx) * v, o.y + (to[j][1] - o.y) * v]);
      // As thick as a letter would be here: more under the pointer, more on a wave.
      const d2 = ((sway[PIECE >> 1][0] - spot[0]) ** 2 + (sway[PIECE >> 1][1] - spot[1]) ** 2) / (reach * reach), near = d2 > 9 ? 0 : Math.exp(-d2), up = near * Math.max(0, push.up), deep = near * Math.max(0, -push.up);
      const crest = water.most > 0.004 ? Math.max(-1, Math.min(1, at(water.high, x, y) * 1.9)) : 0, tight = homeNow ? homeNow[home][0][2] : 0;
      const letter = u * (look.thin + (look.heavy - look.thin) * up) * (1 - 0.35 * tight), line = wide * (1 + 0.4 * up);
      return { path, tone, v, first, up, deep, width: (letter + (line - letter) * v) * (1 - 0.4 * deep) * (1 + 0.3 * crest) };
    });
    number = { drawn: true, now: pieces, rest: [rest], wide, free: k, size, y: cy };
  }

  /** One clean stroke with a soft shadow under it. In the last seconds it turns from the colour of the hour to gold. */
  function drawNumber(t) {
    if (!number) return;
    if (number.drawn) return; // it stands among the letters: see draw()
    const { now: glyphs, size, wide, free, y } = number, path = new Path2D(), gold = t < 0 ? ease((t + 11) / 9) : 1 - ease((t - 5.4) / 1.6);
    for (const g of glyphs) for (let i = 0; i < g.length; i++) { motion(g[i][0], g[i][1]); const x = g[i][0] + moved[0] * free, y = g[i][1] + moved[1] * free; if (i % POINTS) path.lineTo(x, y); else path.moveTo(x, y); }
    const to = [255, 206, 128].map((v, i) => paint.tone[i] + (v - paint.tone[i]) * gold), face = ctx.createLinearGradient(0, y - 1.2 * size, 0, y + 1.2 * size);
    face.addColorStop(0, rgb(to.map((v) => v + (255 - v) * 0.85 * free))); face.addColorStop(1, rgb(to));
    ctx.save();
    ctx.globalAlpha = number.fade; ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = wide; ctx.strokeStyle = face;
    ctx.shadowColor = paint.dark(0.6 * free); ctx.shadowBlur = 0.3 * size * scale; ctx.shadowOffsetY = 0.07 * size * scale;
    ctx.stroke(path);
    ctx.restore();
  }

  /** The drawing in its colours, with some of the light that falls on the letters there. */
  function drawFigure() {
    const tones = (scene.event.pen ?? scene.event.colours).map((c) => (c.length < 6 ? [1, 2, 3].map((i) => parseInt(c[i] + c[i], 16)) : [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))));
    for (const p of number.now) {
      if (p.v < 0.01) continue;
      const k = 0.1 + 0.3 * p.up;
      ctx.globalAlpha = p.v; ctx.lineWidth = p.width; ctx.strokeStyle = rgb(tones[p.tone % tones.length].map((v, i) => v * (1 - 0.35 * p.deep) + (paint.tone[i] - v) * k)); ctx.stroke(p.path);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * How the big number pushes the letters away, on the grid of the water: like a thing, but in the shape of its
   * strokes. In the middle between two strokes the pushes cancel out, so nothing is ever torn.
   */
  const field = { x: null, y: null, tight: null, under: null, on: false };
  function press() {
    field.on = !!number && number.free * (number.fade ?? 1) > 0.01;
    if (!field.on) return;
    const { w, h, cell } = water, { size, wide } = number, free = number.free * (number.fade ?? 1), R = (wide / 2 + 0.75 * u) * free, eps = ((number.drawn ? 0.09 : 0.16) * size) ** 2, ramp = (0.3 * R) ** 2;
    if (field.x?.length !== w * h) for (const k of ['x', 'y', 'tight', 'under']) field[k] = new Float32Array(w * h);
    const px = [], py = [], step = number.drawn ? 1 : number.now.length > 2 ? 4 : 3;
    for (const g of number.drawn ? number.rest : number.now) for (let i = 0; i < g.length; i += step) { px.push(g[i][0]); py.push(g[i][1]); }
    const left = Math.min(...px), right = Math.max(...px), top = Math.min(...py), low = Math.max(...py);
    for (let j = 0, i = 0; j < h; j++) {
      for (let c = 0; c < w; c++, i++) {
        const x = (c - 1) * cell, y = (j - 1) * cell;
        // Too far from the whole number to feel anything (this is most of the page).
        if (Math.hypot(Math.max(0, left - x, x - right), Math.max(0, top - y, y - low)) > 6 * R) { field.x[i] = field.y[i] = field.tight[i] = field.under[i] = 0; continue; }
        let sx = 0, sy = 0, sum = 0, near = 1e12;
        for (let n = 0; n < px.length; n++) {
          const dx = x - px[n], dy = y - py[n], d2 = dx * dx + dy * dy, q = 1 / (d2 + eps), q2 = q * q;
          sx += dx * q2; sy += dy * q2; sum += q2;
          if (d2 < near) near = d2;
        }
        const d = Math.sqrt(near), fall = Math.exp(-d / (1.7 * R)) * (1 - ease(d / (6 * R)));
        if (fall < 0.002) { field.x[i] = field.y[i] = field.tight[i] = field.under[i] = 0; continue; }
        field.under[i] = 1 - ease((d - 0.45 * R) / (0.5 * R));
        const ox = sx / sum, oy = sy / sum, o = Math.hypot(ox, oy), push = (R * fall * Math.min(1, o / (d || 1)) * d) / Math.sqrt(near + ramp) / (o || 1);
        field.x[i] = ox * push; field.y[i] = oy * push; field.tight[i] = fall * free;
      }
    }
  }

  /*
   * Water under the letters: a grid of heights that follows the wave equation. Waves add up, pass through each
   * other, and come back from the things and from the edges of the window.
   */
  const water = { cell: 14, w: 0, h: 0, high: null, speed: null, open: null, gx: null, gy: null, drops: [], next: 0.6, left: 0, most: 0 };
  function fillWater() {
    const c = water.cell = Math.max(9, u * 0.85), w = water.w = Math.ceil(W / c) + 3, h = water.h = Math.ceil(H / c) + 3;
    for (const k of ['high', 'speed', 'open', 'gx', 'gy']) water[k] = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const px = (x - 1) * c, py = (y - 1) * c;
        const dry = things.some((t) => Math.hypot(Math.max(0, Math.abs(px - t.x) - t.half), py - t.y) < t.R * 0.9);
        water.open[y * w + x] = dry ? 0 : 1;
      }
    }
    water.drops.length = 0;
  }
  const drop = (x, y, force) => { if (water.drops.length < 12) water.drops.push({ x, y, force, age: 0 }); };

  function flow(dt) {
    const { cell, w, h, high, speed, open, gx, gy, drops } = water;
    if (!push.here) {
      // Nobody is touching it: rain, now and then two drops close together so that their rings meet.
      water.next -= dt;
      if (water.next <= 0) {
        const x = W * (0.08 + 0.84 * Math.random()), y = H * (0.12 + 0.76 * Math.random());
        drop(x, y, 0.6 + 0.4 * Math.random());
        water.next = Math.random() < 0.25 ? 0.35 : 2.4 + 2.6 * Math.random();
      }
    }
    const tick = 1 / 120, pace = (21 * u * tick) / cell, pull = pace * pace, beat = 1.65;
    for (water.left = Math.min(0.05, water.left + dt); water.left >= tick; water.left -= tick) {
      for (const d of drops) {
        // A drop bobs up and down twice and sends out a ring each time.
        d.age += tick;
        const force = d.force * 0.0055 * Math.sin(2 * PI * beat * d.age) * Math.max(0, 1 - (d.age * beat) / 2.5);
        const cx = d.x / cell + 1, cy = d.y / cell + 1, size = (2.4 * u) / cell, far = Math.ceil(size * 2.2);
        for (let y = Math.max(1, Math.floor(cy - far)); y <= Math.min(h - 2, cy + far); y++) {
          for (let x = Math.max(1, Math.floor(cx - far)); x <= Math.min(w - 2, cx + far); x++) {
            if (open[y * w + x]) speed[y * w + x] -= force * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * size * size));
          }
        }
      }
      for (let i = drops.length - 1; i >= 0; i--) if (drops[i].age * beat > 2.5) drops.splice(i, 1);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
          if (!open[i]) continue;
          // A closed neighbour counts as equally high, so the wave comes back from it.
          const v = high[i];
          const sum = (open[i - 1] ? high[i - 1] : v) + (open[i + 1] ? high[i + 1] : v) + (open[i - w] ? high[i - w] : v) + (open[i + w] ? high[i + w] : v);
          speed[i] = (speed[i] + pull * (sum - 4 * v)) * 0.968;
        }
      }
      for (let i = 0; i < high.length; i++) high[i] = (high[i] + speed[i]) * 0.9995;
    }
    // Many drops must not raise or sink the whole pool.
    let level = 0, wet = 0;
    for (let i = 0; i < high.length; i++) if (open[i]) { level += high[i]; wet++; }
    level /= wet || 1;
    let most = 0;
    for (let i = 0; i < high.length; i++) if (open[i]) high[i] -= level;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
        const v = high[i];
        gx[i] = ((open[i + 1] ? high[i + 1] : v) - (open[i - 1] ? high[i - 1] : v)) / 2;
        gy[i] = ((open[i + w] ? high[i + w] : v) - (open[i - w] ? high[i - w] : v)) / 2;
        const a = Math.abs(v);
        if (a > most) most = a;
      }
    }
    water.most = most;
  }
  /** The value of one of the grids between its points. */
  function at(grid, x, y) {
    const { w, h, cell } = water, fx = Math.max(1, Math.min(w - 2.01, x / cell + 1)), fy = Math.max(1, Math.min(h - 2.01, y / cell + 1));
    const ix = fx | 0, iy = fy | 0, kx = fx - ix, ky = fy - iy, i = iy * w + ix;
    return (grid[i] * (1 - kx) + grid[i + 1] * kx) * (1 - ky) + (grid[i + w] * (1 - kx) + grid[i + w + 1] * kx) * ky;
  }

  const moved = [0, 0];
  /** How the whole mass moves at a point: the same for letters, numbers and drawings. */
  function motion(x, y) {
    // The pointer: a bulge, a drag along its way, and a slow wave through the whole mass.
    const ax = x - now.x * W, ay = y - now.y * H, a2 = (ax * ax + ay * ay) / (2 * reach * reach), near = a2 > 9 ? 0 : Math.exp(-a2);
    const wave = still() ? 0 : u * look.wave;
    const lens = push.up > 0 ? look.bulge * push.up : 0.5 * push.up;
    let mx = (lens * ax + now.vx) * near + wave * Math.sin(y / (7 * u) + time * 0.8);
    let my = (lens * ay + now.vy) * near + wave * Math.sin(x / (9 * u) + time * 0.65);
    if (breath.q) {
      // Before midnight everything is drawn in, and at midnight it is let go.
      const bx = x - W / 2, by = y - breath.y, k = breath.q * 0.16 * Math.exp(-(bx * bx + by * by) / (breath.r * breath.r));
      mx -= bx * k; my -= by * k;
    }
    if (water.most > 0.004) {
      // Letters slide off the slopes of the waves, never so far that they fold over.
      const sx = at(water.gx, x, y) * 7, sy = at(water.gy, x, y) * 7, slide = (1.35 * u) / (1 + Math.hypot(sx, sy));
      mx -= sx * slide; my -= sy * slide;
    }
    moved[0] = mx; moved[1] = my;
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
    motion(x, y);
    let mx = moved[0], my = moved[1];
    let tight = 0;
    if (field.on) { mx += at(field.x, x, y); my += at(field.y, x, y); tight = at(field.tight, x, y); }
    mx *= hold; my *= hold;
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
          let cut = 0.66 - 0.6 * Math.min(1, push.up) * Math.exp(-(dx * dx + dy * dy) * 7);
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

  let scale = 1;
  function draw() {
    if (!paint) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.lineCap = ctx.lineJoin = 'round';
    const showing = scene.showTime();
    field.on = false;
    grow(showing);
    if (showing !== null && showing > -62 && showing < 9) count();
    flowText();
    if (!number) sketch(showing);
    press();
    if (performance.now() - paint.at > 60000) { if (still()) shown = null; mix(); }
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = '#fff';
    const edge = 5 * u, shapes = [], bright = [];
    scene.dots.length = 0;
    for (const { l, x, y, id, born } of letters) {
      warp(x + (l.w * u) / 2, y, y);
      const cx = out[0], cy = out[1], tight = out[2], free = out[3];
      if (cx < -edge || cx > W + edge || cy < -edge || cy > H + edge) continue;
      const d2 = ((cx - now.x * W) ** 2 + (cy - now.y * H) ** 2) / (reach * reach);
      const close = d2 > 9 ? 0 : look.melt ? Math.exp(-(d2 ** 1.4)) * free : Math.exp(-d2);
      const near = close * Math.max(0, push.up), deep = close * Math.max(0, -push.up);
      const crest = water.most > 0.004 ? Math.max(-1, Math.min(1, at(water.high, cx, cy) * 1.9)) * free : 0;
      const path = new Path2D(), rough = look.rings ? new Path2D() : null; // rough: fewer points, for wide lines
      for (const points of l.lines) {
        if (points === J.lines[1] && scene.special(id)) {
          const m = scene.morph(id, time);
          if (m > 0) {
            // The dot stays as it is until the new shape has covered it, and is back before that one lets go.
            warp(x, y - 2.12 * u, y);
            const line = (look.thin + (look.heavy - look.thin) * near) * (1 - 0.35 * tight) * (1 - 0.4 * deep) * (1 + 0.3 * crest), r = (0.1 + line / 2) * u;
            scene.dots.push({ x: out[0], y: out[1], r: u * 0.3 * (1 + 0.5 * near), own: r, id, m });
            const rest = r * (1 - ease((m - 0.4) / 0.25));
            if (rest > 0.2) { ctx.fillStyle = '#fff'; ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(out[0], out[1], rest, 0, 2 * PI); ctx.fill(); }
            continue;
          }
        }
        for (let i = 0; i < points.length; i++) {
          warp(x + points[i][0] * u, y + points[i][1] * u, y);
          if (i) path.lineTo(out[0], out[1]); else path.moveTo(out[0], out[1]);
          if (rough && (i % 3 === 0 || i === points.length - 1)) { if (i) rough.lineTo(out[0], out[1]); else rough.moveTo(out[0], out[1]); }
        }
      }
      if (look.rings) { shapes.push({ path, rough, near }); continue; }
      ctx.lineWidth = u * (look.thin + (look.heavy - look.thin) * near) * (1 - 0.35 * tight) * (1 - 0.4 * deep) * (1 + 0.3 * crest);
      // A letter that would lie under the number steps back, so that only whole letters stand around it.
      const hidden = field.on ? Math.max(at(field.under, x + (l.w * u) / 2, y), l.low ? at(field.under, x, y + 1.7 * u) : 0) * Math.min(1, number.free * 2) * (number.fade ?? 1) : 0;
      if (hidden > 0.98) continue;
      ctx.globalAlpha = (1 - hidden) * (crest < 0 ? 1 + 0.3 * crest : 1) * (born ? ease((time - born) / 1.2) : 1);
      ctx.stroke(path);
      if (look.melt && d2 < 9) shapes.push({ path, width: ctx.lineWidth });
    }
    if (number?.drawn) for (const p of number.now) if (p.first || p.v > 0) { ctx.globalAlpha = 1; ctx.lineWidth = p.width; ctx.stroke(p.path); }
    for (const s of swaps) {
      for (const g of s.now) {
        const path = new Path2D();
        let tight = 0;
        g.forEach(([px, py], i) => { warp(s.x + px * u, s.y + py * u, s.y); tight = Math.max(tight, out[2]); if (i % POINTS) path.lineTo(out[0], out[1]); else path.moveTo(out[0], out[1]); });
        ctx.globalAlpha = 1; ctx.lineWidth = u * (look.thin + 0.16 * s.hot) * (1 - 0.35 * tight * (1 - s.hot));
        ctx.stroke(path);
        if (s.hot > 0.01) bright.push({ path, width: ctx.lineWidth, hot: s.hot });
      }
    }
    ctx.globalAlpha = 1;
    if (look.rings) rings(shapes);
    if (look.melt && push.up > 0.05) melt(shapes);
    // Colour only what is drawn, then lay the page under it and the vignette over it.
    fill('source-atop', paint.ink);
    if (paint.night) { ctx.globalAlpha = paint.night.light; fill('source-atop', paint.night.ink); ctx.globalAlpha = 1; }
    const x = now.x * W, y = now.y * H, glow = ctx.createRadialGradient(x, y, 0, x, y, reach * 1.7);
    // Up is lit, down lies in the shade.
    if (push.up > 0) { glow.addColorStop(0, paint.hot); glow.addColorStop(1, paint.cold); } else { glow.addColorStop(0, paint.shade); glow.addColorStop(1, paint.clear); }
    ctx.globalAlpha = Math.min(1, Math.abs(push.up)) * (push.up > 0 ? 0.85 : 0.6);
    fill('source-atop', glow);
    const dim = dimming(showing);
    if (dim < 1) { ctx.globalAlpha = 1 - dim; fill('source-atop', paint.shade); }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = paint.hot;
    for (const b of bright) { ctx.globalAlpha = b.hot; ctx.lineWidth = b.width; ctx.stroke(b.path); }
    ctx.globalAlpha = 1;
    if (number?.drawn) drawFigure();
    ctx.globalCompositeOperation = 'source-atop';
    if (light.sky !== 'gray') scene.shade(ctx, paint);
    scene.light(ctx);
    ctx.globalCompositeOperation = 'source-over';
    fill('source-atop', paint.vignette);
    ctx.globalCompositeOperation = 'source-over';
    scene.drawDots(ctx, time);
    if (light.sky !== 'gray') scene.behind(ctx, paint, time);
    fill('destination-over', paint.vignette);
    fill('destination-over', paint.back);
    ctx.globalCompositeOperation = 'source-over';
    scene.drawWeather(ctx, frame, time);
    if (showing !== null && showing >= 0 && showing < 3 && !still()) {
      // One slow swell of light when it starts, never a flash.
      ctx.globalAlpha = 0.16 * Math.min(1, showing / 0.25) * Math.exp(-Math.max(0, showing - 0.25) * 1.6);
      fill('lighter', paint.hot);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    scene.drawFire(ctx, raw);
    drawNumber(showing);
    ctx.lineCap = ctx.lineJoin = 'round';
  }

  // On a slow device the picture gets a little less sharp instead of slow.
  let sharp = 1;
  function step(t) {
    raf = 0;
    if (last && t - last < 10.5) { wake(); return; } // fast screens: no more than about 90 pictures a second
    raw = last ? (t - last) / 1000 : 0.016;
    if (raw > 1) { fireworks.clear(); raw = 0.016; } // back from sleep: nothing old may hang in the air
    measure(raw * 1000);
    const dt = Math.min(0.033, last ? (t - last) / 1000 : 0.016);
    last = t; time += dt; frame = dt;
    if (!paint) { wake(); return; }
    glide(dt);
    push.speed += ((push.here ? push.side : 0) - push.up) * 130 * dt - push.speed * 13 * dt;
    push.up += push.speed * dt;
    flow(dt);
    const k = 1 - Math.exp(-dt * 7);
    const sx = (want.x - now.x) * k, sy = (want.y - now.y) * k;
    now.x += sx; now.y += sy;
    // The mass is dragged along with a moving pointer and flows back.
    const speed = Math.hypot(sx * W, sy * H) / dt, most = 2.6 * u, pull = (most * speed) / (speed + 900) / (speed || 1);
    const flowing = 1 - Math.exp(-dt * 5);
    now.vx += ((sx * W * pull) / dt - now.vx) * flowing; now.vy += ((sy * H * pull) / dt - now.vy) * flowing;
    for (const o of things) o.grow += ((o.over ? 0.1 : 0) - o.grow) * (1 - Math.exp(-dt * 7));
    const show = scene.showTime(), goal = show !== null && show > -0.5 && show < 0 ? ((show + 0.5) / 0.5) ** 2 : 0;
    breath.speed += ((goal - breath.q) * 130 - breath.speed * 11) * dt; breath.q += breath.speed * dt;
    if (!goal && Math.abs(breath.q) < 0.002 && Math.abs(breath.speed) < 0.02) breath.q = breath.speed = 0;
    breath.y = scene.middle(); breath.r = Math.min(W, H) * 0.5;
    try { draw(); failed = 0; } catch (error) { if (++failed > 3) { page.classList.remove('live'); throw error; } }
    wake();
  }
  let failed = 0, slowFor = 0, usual = 17, tried = null;
  /** Less sharp only where that really helps: a phone that saves power draws 30 pictures whatever we do. */
  function measure(gap) {
    if (fireworks.busy || gap > 200) return; // during a show the fireworks save on sparks instead
    usual += (gap - usual) * 0.03; fireworks.pace = usual;
    if (tried) {
      if ((tried.wait -= gap) > 0) return;
      if (usual > tried.gap * 0.88) { sharp = tried.sharp; tried = { wait: Infinity }; layout(); } else tried = null;
      return;
    }
    slowFor = gap > 26 ? slowFor + gap : Math.max(0, slowFor - gap);
    if (slowFor > 1500 && sharp > 0.6) { tried = { gap: usual, sharp, wait: 3000 }; sharp *= 0.75; slowFor = 0; layout(); }
  }
  function wake() { if (!raf && !document.hidden && !still()) raf = requestAnimationFrame(step); }

  const follow = (e) => {
    want.x = e.clientX / W; want.y = e.clientY / H;
    if (push.here) return;
    push.here = true;
    if (Math.abs(push.up) < 0.15) { now.x = want.x; now.y = want.y; now.vx = now.vy = 0; } // it rises where the pointer comes in
  };
  /** The mouse has left the window or the finger the screen: the bulge falls back and sends out the first ring. */
  const leave = () => {
    if (!push.here) return;
    push.here = false;
    drop(Math.max(0, Math.min(W, now.x * W)), Math.max(0, Math.min(H, now.y * H)), push.side);
    water.next = 0.9;
  };
  addEventListener('pointermove', follow, { passive: true });
  addEventListener('pointerdown', follow, { passive: true });
  for (const name of ['pointerup', 'pointercancel']) addEventListener(name, (e) => { if (e.pointerType !== 'mouse') leave(); });
  page.addEventListener('pointerleave', leave);
  addEventListener('blur', leave);
  // A click next to the links turns the bulge over.
  addEventListener('click', (e) => {
    if (still() || e.target.closest?.('a')) return;
    scene.tap();
    push.side = -push.side;
    drop(e.clientX, e.clientY, 0.7 * push.side);
  });
  addEventListener('resize', () => { layout(); draw(); });
  document.addEventListener('visibilitychange', () => { fireworks.clear(); last = 0; wake(); awake(); if (!document.hidden && Date.now() - asked > 18e5) sky(); });
  canvas.addEventListener('contextrestored', () => { layout(); draw(); wake(); });
  calm.addEventListener('change', () => { if (still()) { push.up = push.here = 1; fillWater(); water.most = 0; fireworks.clear(true); } else { push.here = false; last = 0; } count(); draw(); wake(); });

  addEventListener('hashchange', () => { choose(); dress(); layout(); draw(); });

  scene.listen(drop, (all) => { if (all) dress(); if (!paint) return; count(); if (all) { if (still()) shown = null; mix(); } if (still()) draw(); });
  // The weather where the visitor roughly is; without an answer the sky stays clear.
  let asked = 0;
  function sky() {
    if (query.has('weather') || location.hash.includes('weather')) return;
    asked = Date.now();
    fetch('/sky').then((r) => (r.status === 200 ? r.json() : null)).then((w) => { if (w) scene.setWeather(w); }).catch(() => {});
  }
  // Around a show the screen of a phone should not go dark.
  let lock = null;
  function awake() {
    const t = scene.showTime(), wanted = t !== null && t > -300 && t < 90 && !document.hidden;
    if (wanted && !lock) { lock = true; navigator.wakeLock?.request('screen').then((l) => { lock = l; l.addEventListener('release', () => { lock = null; }); }).catch(() => { lock = null; }); }
    else if (!wanted && lock?.release) lock.release();
  }
  setInterval(awake, 20000);

  if (still()) push.up = push.here = 1;
  choose();
  dress();
  layout();
  draw();
  page.classList.add('live'); // only now: if anything above fails, the still pattern of the style sheet stays
  sky();
  wake();
  document.fonts?.ready.then(() => { layout(); draw(); });
})();
