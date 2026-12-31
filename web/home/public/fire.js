/*
 * Fireworks. Trails live on their own canvas that fades; the burning heads are drawn sharp on top; two small copies
 * of the trails, stretched back to full size, make the glow. Everything opens by the clock, so a slow phone shows
 * fewer sparks but never a late show. Large lights start at most 2.5 times a second and always swell softly.
 */
const fireworks = (() => {
  const TAU = Math.PI * 2, any = (list) => list[Math.floor(Math.random() * list.length)], between = (a, b) => a + (b - a) * Math.random();
  const mixed = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k)), css = (c, a = 1) => `rgb(${c.join(' ')} / ${a})`;
  const secs = () => performance.now() / 1000;
  const WHITE = [255, 252, 244], GOLD = [255, 196, 96], CROWN = [255, 224, 160], EMBER = [255, 120, 40];
  const C = { red: [255, 84, 92], pink: [255, 110, 184], violet: [176, 132, 255], blue: [92, 150, 255], cyan: [96, 224, 255], green: [112, 240, 150], lemon: [255, 236, 120], orange: [255, 152, 72] };
  // Colours that go well together: a volley uses one pair and gold, not everything at once.
  const OWN = [[C.pink, C.cyan], [C.violet, C.lemon], [C.blue, GOLD], [C.red, WHITE], [C.green, C.violet], [C.orange, C.blue], [C.cyan, WHITE], [C.pink, GOLD]];

  let PAIRS = OWN; // or the colours of the event
  let W = 0, H = 0, links = [], wind = 0, narrow = false;
  let rockets = [], shells = [], lights = [], cores = [], smoke = [];
  let quality = 1, slow = 11, usual = 17, checked = 0, lastGroup = -9, groupLight = 0, quiet = 9, fading = 0, swapped = 0;
  const canvas = () => { const c = document.createElement('canvas'); return [c, c.getContext('2d')]; };
  let [trail, tx] = canvas(), [old, ox] = canvas();
  const [near, nx] = canvas(), [far, fx] = canvas();

  // Glitter: one ring of slots for all shells, so it can never grow.
  const SLOTS = 1500, g = { x: new Float32Array(SLOTS), y: new Float32Array(SLOTS), vx: new Float32Array(SLOTS), vy: new Float32Array(SLOTS), age: new Float32Array(SLOTS), life: new Float32Array(SLOTS), phase: new Float32Array(SLOTS), next: 0, alive: 0 };
  function glint(x, y, vx, vy, life) {
    const size = narrow ? 520 : SLOTS, i = g.next = (g.next + 1) % size;
    g.x[i] = x; g.y[i] = y; g.vx[i] = vx; g.vy[i] = vy; g.age[i] = 0; g.life[i] = life; g.phase[i] = Math.random() * 3;
  }

  function layout(w, h, keep) {
    links = keep;
    if (w === W && h === H) return;
    const kx = W ? w / W : 1, ky = H ? h / H : 1;
    // A turned phone keeps its show: everything in the air moves along.
    for (const s of shells) for (let i = 0; i < s.n; i++) { s.x[i] *= kx; s.y[i] *= ky; }
    for (const r of rockets) { r.x *= kx; r.from *= kx; r.px *= kx; r.y *= ky; r.py *= ky; }
    for (const l of [...lights, ...cores, ...smoke]) { l.x *= kx; l.y *= ky; }
    W = w; H = h; narrow = W < 600;
    for (const c of [trail, old]) { c.width = W; c.height = H; }
    near.width = Math.ceil(W / 4); near.height = Math.ceil(H / 4); far.width = Math.ceil(W / 16); far.height = Math.ceil(H / 16);
  }
  /** Takes everything out of the air; rockets that have yet to open may stay. */
  function clear(all) {
    rockets = all ? [] : rockets.filter((r) => r.open > secs()); shells = []; lights = []; cores = []; smoke = []; g.life.fill(0); g.alive = 0;
    for (const c of [tx, ox]) c.clearRect(0, 0, W, H);
  }

  // ---- Shells ----
  const cap = () => (narrow ? 1300 : 3000) * quality;
  const flying = () => shells.reduce((n, s) => n + s.n, 0);
  /** Even points on a ball, turned at random so that the spiral never shows. */
  function ball(n) {
    const a = Math.random() * TAU, b = Math.random() * TAU, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    return (i) => {
      const z = 1 - (2 * (i + 0.5)) / n, t = i * 2.399963, r = Math.sqrt(1 - z * z), x = Math.cos(t) * r, y = Math.sin(t) * r;
      const y1 = y * ca - z * sa, z1 = y * sa + z * ca;
      return [x * cb + z1 * sb, y1];
    };
  }
  const circle = (n, squash = 1, turn = 0) => (i) => { const a = (i / n) * TAU, x = Math.cos(a), y = Math.sin(a) * squash; return [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)]; };

  /** n stars from one point. `parts` groups burn out one after another, as real ones do. */
  function shell(x, y, n, reach, more = {}, form = ball(n)) {
    const parts = more.parts ?? 3, drag = more.drag ?? 2, jitter = more.jitter ?? 0.04, groups = Array.from({ length: parts }, () => []);
    for (let i = 0; i < n; i++) { const [dx, dy] = form(i), v = reach * drag * between(1 - jitter, 1 + jitter); groups[i % parts].push([x, y, dx * v, dy * v - 0.06 * reach * drag, dx, dy]); }
    groups.forEach((stars, k) => add(stars, { ...more, drag, fade: (more.fade ?? 0.48) * (parts === 1 ? 1 : 0.85 + (0.37 * k) / (parts - 1)) }));
  }
  function add(stars, more) {
    const n = stars.length, s = { n, c: WHITE, drag: 2, fall: 46, fade: 0.55, wide: 2.2, tail: 1, head: 1, life: 1, age: 0, emit: 0, owed: 0, ...more };
    if (!n) return;
    for (const [k, name] of ['x', 'y', 'vx', 'vy', 'dx', 'dy'].entries()) s[name] = Float32Array.from(stars, (p) => p[k] ?? 0);
    if (s.c2) { const a = Math.random() * TAU; s.sweep = [Math.cos(a), Math.sin(a)]; }
    if (s.strobe) { s.tick = Float32Array.from({ length: n }, () => between(0.12, 0.18)); s.phase = Float32Array.from({ length: n }, () => Math.random() * 3); }
    shells.push(s);
  }

  const wanted = { peony: 160, chrys: 120, kamuro: 95, crown: 110, willow: 90, ghost: 120, strobe: 60, cross: 20, crackle: 60, palm: 14, ring: 90, saturn: 130, heart: 110, dahlia: 34 };
  function burst({ x, y, kind, size = 1, pair = any(PAIRS), sure = false }) {
    const base = Math.min(W * 0.9, H, 1000) * 0.23 * size, [a, b] = pair;
    // The sparks are shared: a crowded sky gives each shell fewer but fatter stars, never an empty one.
    const k = Math.max(0.35, Math.min(1, (cap() - flying()) / ((wanted[kind] ?? 100) * size))), fat = 1 / Math.sqrt(k), n = (v) => Math.max(6, Math.round(v * k * (narrow ? 0.75 : 1)));
    if (!sure && k <= 0.35 && Math.random() < 0.5) return;
    if (kind === 'peony') { shell(x, y, n(112 * size), base, { c: a, tail: 0.3, wide: 2.4 * fat }); shell(x, y, n(36 * size), base * 0.42, { c: b, fade: 0.62, tail: 0.3, wide: 2.2 }); if (size > 1.3) shell(x, y, 16, base * 0.18, { c: WHITE, fade: 0.7, tail: 0.2 }); }
    else if (kind === 'chrys') shell(x, y, n(120 * size), base * 1.1, { c: a, wide: 2.1 * fat, fade: 0.48, drag: 1.8 });
    else if (kind === 'kamuro') shell(x, y, n(92 * size), base * 1.3, { c: GOLD, drag: 1.25, fall: 55, fade: 0.19, wide: 2 * fat, emit: 11 });
    else if (kind === 'crown') shell(x, y, n(100 * size), base * 1.5, { c: CROWN, drag: 1.3, fall: 70, fade: 0.21, wide: 2.1 * fat, emit: 7 });
    else if (kind === 'willow') shell(x, y, n(84 * size), base * 1.25, { c: GOLD, drag: 1.5, fall: 82, fade: 0.25, wide: 2.1 * fat, emit: 3 });
    else if (kind === 'ghost') shell(x, y, n(120 * size), base * 1.1, { c: a, c2: b, fade: 0.38, drag: 1.8, tail: 0.55, wide: 2.3 * fat, parts: 2 });
    else if (kind === 'dark') shell(x, y, n(120 * size), base * 1.1, { c: null, c2: a, fade: 0.38, drag: 1.8, tail: 0.6, wide: 2.3 * fat, parts: 1 });
    else if (kind === 'strobe') shell(x, y, n(62 * size), base * 0.95, { c: b, fall: 24, fade: 0.27, tail: 0, strobe: true, parts: 2 });
    else if (kind === 'cross') shell(x, y, n(20), base * 0.95, { c: a, c2: b, whole: true, wide: 3, tail: 0.9, fade: 0.6, cross: true, parts: 3 }, circle(n(20)));
    else if (kind === 'crackle') shell(x, y, n(48 * size), base * 1.05, { c: GOLD, wide: 1.9, tail: 0.7, fade: 0.5, crackle: true, parts: 8 });
    else if (kind === 'palm') shell(x, y, 13, base * 1.25, { c: GOLD, fall: 78, fade: 0.36, drag: 1.7, wide: 4, emit: 34, parts: 2, jitter: 0.1 }, circle(13));
    else if (kind === 'dahlia') shell(x, y, n(34 * size), base * 1.15, { c: a, wide: 4, tail: 0.4, fade: 0.5 });
    else if (kind === 'ring') { shell(x, y, n(60), base * 1.1, { c: a, fade: 0.6, tail: 0.6, parts: 2, jitter: 0.01 }, circle(n(60), between(0.35, 0.75), Math.random() * 3)); shell(x, y, n(28), base * 0.4, { c: b, fade: 0.7, tail: 0.3 }); }
    else if (kind === 'saturn') { shell(x, y, n(80 * size), base * 0.62, { c: a, tail: 0.35 }); shell(x, y, n(56), base * 1.3, { c: b, tail: 0.5, parts: 2, jitter: 0.01 }, circle(n(56), 0.3, between(-0.5, 0.5))); }
    else if (kind === 'heart') for (const [v, c] of [[1, a], [0.6, b]]) shell(x, y, n(70 * v), base * 0.078 * v, { c, fall: 20, fade: 0.42, tail: 0.5, parts: 2, jitter: 0.01 }, (i) => { const t = (i / n(70 * v)) * TAU; return [16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]; });
    flash(x, y, base, kind === 'kamuro' || kind === 'crown' || kind === 'willow' || kind === 'palm' ? GOLD : a ?? b, size);
    if (size >= 0.9 && quality > 0.7) { if (smoke.length > 7) smoke.shift(); smoke.push({ x, y, base, c: mixed(a ?? GOLD, [120, 120, 140], 0.6), at: secs() }); }
    onBurst(x, y, Math.min(1, 0.6 * size));
  }
  /** The light of a burst: groups at least 0.4 s apart, so there are never more than 2.5 in a second. */
  function flash(x, y, base, c, size) {
    const now = secs();
    if (now - lastGroup > 0.08) { if (now - lastGroup < 0.4) return; lastGroup = now; groupLight = 0; }
    if (groupLight++ > 6) return;
    cores.push({ x, y, r: Math.min(base * 0.45, 100) / Math.sqrt(Math.max(1, groupLight * 0.6)), c, at: now });
    if (lights.length < 8) lights.push({ x, y, r: base * 2.7, c, at: now, force: Math.min(1, 0.65 * size) });
  }

  /** A rocket that opens at an exact moment. */
  const FLY = 1.1;
  function rocket(x, y, kind, { size = 1, wait = 0, from = x + between(-0.05, 0.05) * W, pair, sure, open = secs() + wait + FLY } = {}) {
    if (rockets.length < 26) rockets.push({ x, y, kind, size, from, pair, sure, open, px: from, py: H + 10, owed: 0 });
  }

  // ---- Who shoots when ----
  const BRIGHT = ['peony', 'chrys', 'peony', 'ring', 'dahlia', 'chrys'], CALM = ['ghost', 'dark', 'strobe', 'ghost'], RICH = ['cross', 'saturn', 'crackle', 'kamuro', 'palm', 'willow'], GRAND = ['kamuro', 'crown', 'chrys', 'peony'];
  function volley(kinds) {
    const pair = any(PAIRS), kind = any(kinds), n = narrow ? 5 : 7, form = Math.floor(Math.random() * 6), o = { pair };
    if (form === 0) for (let i = 0; i < n; i++) rocket(W * (0.08 + (0.84 * i) / (n - 1)), H * (0.25 + 0.05 * Math.sin(i * 2)), kind, { ...o, size: 0.8, wait: i * 0.14 });
    else if (form === 1) for (let i = 0; i < 5; i++) rocket(W * (0.14 + 0.18 * i), H * (0.18 + 0.05 * Math.abs(i - 2)), kind, { ...o, size: 0.95, wait: 0.1 * Math.abs(i - 2), from: W * 0.5 });
    else if (form === 2) rocket(W * between(0.35, 0.65), H * 0.32, any(['crown', 'peony', 'ghost', 'chrys']), { ...o, size: 1.9 });
    else if (form === 3) for (const side of [0.2, 0.8]) { rocket(W * side, H * 0.26, kind, { ...o, size: 1.2 }); rocket(W * side, H * 0.5, 'palm', { ...o, wait: 0.5 }); }
    else if (form === 4) { rocket(W * 0.5, H * 0.3, 'heart', { pair: [C.pink, C.red], size: 1.5 }); for (const side of [0.18, 0.82]) rocket(W * side, H * 0.36, kind, { ...o, wait: 0.4 }); }
    else for (const side of [0.12, 0.88]) for (let i = 0; i < 3; i++) rocket(W * (side + (0.5 - side) * 0.36 * i), H * (0.42 - 0.1 * i), kind, { ...o, size: 0.85, wait: i * 0.22, from: W * side });
  }
  const one = (size = 1) => rocket(between(0.1, 0.9) * W, between(0.14, 0.44) * H, any([...BRIGHT, ...CALM, ...RICH]), { size: size * between(0.75, 1.1) });
  let curtain = -9;

  /** The first salvo: launched before the start, open exactly then. */
  function salute(open) {
    const n = narrow ? 5 : 7;
    for (let i = 0; i < n; i++) rocket(W * (0.1 + (0.8 * i) / (n - 1)), H * (0.2 + 0.08 * (i % 2)), i % 2 ? 'peony' : 'kamuro', { size: 1.1, open, sure: true, pair: PAIRS === OWN ? OWN[i % 2 ? 7 : 2] : any(PAIRS) });
    rocket(W * 0.5, H * 0.34, 'peony', { size: 2, open: open + 0.4, sure: true, pair: PAIRS === OWN ? [C.pink, GOLD] : PAIRS[0] });
    at = open + 1.1;
  }
  let at = 0, party = -1;
  /** t: seconds of the show, `age`: seconds since it really began, `long`: until when there are rockets. */
  function conduct(t, age, evening, long) {
    const now = secs();
    if (now < at) return;
    if (now < party) { volley(any([BRIGHT, RICH, GRAND])); at = now + between(0.7, 1.2); }
    else if (t >= 0 && t < 90) {
      if (t < 25) { volley(BRIGHT); at = now + between(0.9, 1.5); }
      else if (t < 40) { volley(CALM); at = now + between(1.7, 2.6); if (t > 30 && curtain < 0) curtain = now + 7; }
      else if (t < 76) { volley(any([RICH, BRIGHT, GRAND])); at = now + between(1, 1.7); }
      else { volley(GRAND); one(1.3); at = now + (narrow ? 1.1 : 0.85); }
    } else if (age >= 0 && age < Math.min(900, long)) { if (Math.random() < 0.3) volley(any([BRIGHT, CALM, RICH])); else { one(); if (Math.random() < 0.5) one(); } at = now + between(2.5, 5); }
    else if (age >= 900 && age < long) { one(); if (Math.random() < 0.25) one(); at = now + between(6, 11) + 26 * (age / long); }
    else if (evening) { one(0.9); at = now + between(9, 18); }
    else at = now + 0.3;
  }

  // ---- Drawing ----
  const clearOf = (x, y) => { for (const t of links) if (Math.hypot(Math.max(0, Math.abs(x - t.x) - t.half), y - t.y) < 1.25 * t.R) return false; return true; };
  function mask(c, k = 1) {
    c.globalCompositeOperation = 'destination-out';
    for (const t of links) {
      const e = c.createRadialGradient(0, 0, 0.55, 0, 0, 1);
      e.addColorStop(0, 'rgb(0 0 0 / .85)'); e.addColorStop(1, 'rgb(0 0 0 / 0)');
      c.save(); c.scale(k, k); c.translate(t.x, t.y); c.scale(t.half + t.R * 1.3, t.R * 1.3); c.fillStyle = e; c.fillRect(-1, -1, 2, 2); c.restore();
    }
    c.globalCompositeOperation = 'source-over';
  }
  const heat = (s) => { const l = s.life, c = s.c ?? WHITE; return l > 0.86 ? mixed(c, WHITE, (l - 0.86) / 0.14) : l > 0.35 ? c : mixed(c, EMBER, 0.45 * (1 - l / 0.35)); };

  function move(s, dt) {
    const k = Math.exp(-dt * s.drag), blow = wind * 0.12 * dt;
    s.life -= dt * s.fade; s.age += dt;
    for (let i = 0; i < s.n; i++) { s.vx[i] *= k; s.vy[i] = s.vy[i] * k + s.fall * dt; s.x[i] += s.vx[i] * dt + blow; s.y[i] += s.vy[i] * dt; }
    if (s.emit && s.life > 0.12) {
      s.owed += dt * s.emit * s.n * quality * (g.alive > (narrow ? 360 : 1050) ? 0.4 : 1);
      for (; s.owed > 1; s.owed--) { const i = Math.floor(Math.random() * s.n); glint(s.x[i], s.y[i], s.vx[i] * 0.12 + between(-10, 10), s.vy[i] * 0.12 + between(-8, 8), between(0.6, 1.4)); }
    }
    if (s.life < 0.5 && (s.cross || s.crackle)) {
      const pieces = [];
      for (let i = 0; i < s.n; i++) {
        const turn = Math.random() * TAU;
        if (s.cross) for (let j = 0; j < 4; j++) { const v = between(70, 110); pieces.push([s.x[i], s.y[i], Math.cos(turn + (j * TAU) / 4) * v + s.vx[i] * 0.3, Math.sin(turn + (j * TAU) / 4) * v + s.vy[i] * 0.3]); }
        else for (let j = 0; j < 7; j++) { const a = Math.random() * TAU, v = 170 * Math.random() ** 0.45; pieces.push([s.x[i], s.y[i], Math.cos(a) * v, Math.sin(a) * v]); }
      }
      add(pieces, s.cross ? { c: s.c2, drag: 1.4, fall: 40, fade: 1.3, wide: 2.2, tail: 0.9 } : { c: [255, 224, 150], drag: 6, fall: 20, fade: 2.4, wide: 1.3, tail: 0.5 });
      s.life = -1;
    }
  }

  function draw(ctx, dt) {
    const now = secs(), step = Math.min(dt, 0.12), parts = Math.max(1, Math.ceil(step / 0.033));
    slow += (Math.min(dt, 0.2) * 1000 - slow) * 0.06;
    if (now > checked) { checked = now + 0.5; quality = slow > Math.max(21, usual * 1.25) ? Math.max(0.4, quality - 0.1) : slow < Math.max(17.5, usual * 1.08) ? Math.min(1, quality + 0.03) : quality; }
    const busy = rockets.length || shells.length || g.alive || now < curtain;
    quiet = busy ? 0 : quiet + dt;
    if (quiet > 3) return;

    // Old trails: a new sheet every few seconds, because a canvas can never fade completely.
    if (now - swapped > 2.6) { [trail, old] = [old, trail]; [tx, ox] = [ox, tx]; tx.globalCompositeOperation = 'source-over'; tx.clearRect(0, 0, W, H); swapped = now; }
    fading += dt;
    if (fading > 0.03) { for (const c of [tx, ox]) { c.globalCompositeOperation = 'destination-out'; c.fillStyle = `rgb(0 0 0 / ${1 - Math.exp(-fading * 2.9)})`; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over'; } fading = 0; }
    tx.lineCap = 'round';

    for (let i = rockets.length - 1; i >= 0; i--) {
      const f = rockets[i], t = 1 - (f.open - now) / FLY;
      if (t < 0) continue;
      const k = 1 - (1 - Math.min(1, t)) ** 2, x = f.from + (f.x - f.from) * k + Math.sin(t * 22) * 1.1, y = H + 10 + (f.y - H - 10) * k;
      tx.strokeStyle = css(CROWN, 0.85 * Math.min(1, 0.3 + (1 - t) * 4.5)); tx.lineWidth = 2.6 - 1.5 * k;
      tx.beginPath(); tx.moveTo(f.px, f.py); tx.lineTo(x, y); tx.stroke();
      f.owed += dt * 34 * quality; for (; f.owed > 1; f.owed--) glint(x, y, between(-14, 14), between(10, 60), between(0.3, 0.8));
      f.px = x; f.py = y;
      if (t >= 1) { rockets.splice(i, 1); if (f.kind === 'comet') add(Array.from({ length: 14 }, () => { const a = Math.random() * TAU, v = between(30, 110); return [x, y, Math.cos(a) * v, Math.sin(a) * v]; }), { c: GOLD, fade: 0.9, wide: 1.5 }); else burst({ ...f, x, y }); }
    }
    // A curtain of gold, falling from a line.
    if (now < curtain) for (let i = 0, n = 200 * dt * quality; i < n || Math.random() < n - i; i++) glint(W * between(0.15, 0.85), H * 0.24 + 6 * Math.sin(i), between(-6, 6), between(40, 110), between(1, 1.9));

    const heads = [];
    for (let i = shells.length - 1; i >= 0; i--) {
      const s = shells[i], fromX = s.lx ??= new Float32Array(s.n), fromY = s.ly ??= new Float32Array(s.n);
      fromX.set(s.x); fromY.set(s.y);
      for (let p = 0; p < parts && s.life > 0; p++) move(s, step / parts);
      if (s.life <= 0) { shells.splice(i, 1); continue; }
      const alpha = Math.min(1, s.life * 1.8) * (s.life < 0.35 ? 0.4 + 0.6 * (s.life / 0.35) : 1), wide = s.wide * (0.5 + 0.5 * s.life), c = heat(s);
      // Shells that change colour do it as a wave from one side to the other.
      const change = s.c2 && !s.whole, groups = change ? [[c, 0], [mixed(s.c2, WHITE, 0.1), 1]] : [[c, 2]];
      for (const [colour, which] of groups) {
        if (change && which === 0 && !s.c) continue;
        const sky = new Path2D(), head = new Path2D();
        let any = false;
        for (let j = 0; j < s.n; j++) {
          if (which < 2 && (s.life < 0.62 + 0.14 * (s.dx[j] * s.sweep[0] + s.dy[j] * s.sweep[1]) ? 1 : 0) !== which) continue;
          const x = s.x[j], y = s.y[j];
          if (s.tail) { sky.moveTo(fromX[j], fromY[j]); sky.lineTo(x, y); }
          if (s.strobe && s.life < 0.7 && Math.floor(s.age / s.tick[j] + s.phase[j]) % 3) continue;
          if (!clearOf(x, y)) continue;
          any = true;
          head.moveTo(x, y); head.lineTo(x - s.vx[j] * 0.027 + 0.01, y - s.vy[j] * 0.027 - 0.6);
        }
        if (s.tail) { tx.strokeStyle = css(colour, alpha * s.tail); tx.lineWidth = wide; tx.stroke(sky); }
        if (any) heads.push([head, s.strobe && s.life < 0.7 ? WHITE : mixed(colour, WHITE, 0.7), alpha, s.strobe ? 2.3 : wide * 0.6]);
      }
    }
    // Glitter twinkles by leaving out two beats of three.
    const pale = new Path2D(), warm = new Path2D(), size = narrow ? 520 : SLOTS;
    g.alive = 0;
    for (let i = 0; i < size; i++) {
      if (g.age[i] >= g.life[i]) continue;
      g.alive++; g.age[i] += step;
      const k = Math.exp(-step * 3); g.vx[i] *= k; g.vy[i] = g.vy[i] * k + 70 * step; g.x[i] += g.vx[i] * step + wind * 0.1 * step; g.y[i] += g.vy[i] * step;
      if (Math.floor((g.age[i] + g.phase[i]) * 9) % 3 || !clearOf(g.x[i], g.y[i])) continue;
      const p = g.age[i] < g.life[i] * 0.5 ? pale : warm;
      p.moveTo(g.x[i], g.y[i]); p.lineTo(g.x[i] + 0.8, g.y[i] + 0.8);
    }
    mask(tx);

    // Glow and lit smoke, on the small copies.
    nx.globalCompositeOperation = 'source-over'; nx.clearRect(0, 0, near.width, near.height);
    const late = Math.max(0, 1 - (now - swapped) / 1.3);
    nx.drawImage(trail, 0, 0, near.width, near.height); if (late) { nx.globalAlpha = late; nx.drawImage(old, 0, 0, near.width, near.height); nx.globalAlpha = 1; }
    nx.globalCompositeOperation = 'lighter';
    const spot = (x, y, r, c, a) => { const e = nx.createRadialGradient(x / 4, y / 4, 0, x / 4, y / 4, r / 4); e.addColorStop(0, css(c, a)); e.addColorStop(0.45, css(c, a * 0.45)); e.addColorStop(1, css(c, 0)); nx.fillStyle = e; nx.fillRect((x - r) / 4, (y - r) / 4, r / 2, r / 2); };
    cores = cores.filter((q) => now - q.at < 0.7);
    for (const q of cores) spot(q.x, q.y, q.r, mixed(q.c, WHITE, 0.6), 0.5 * Math.min(1, (now - q.at) / 0.05) * Math.exp(-(now - q.at) / 0.16));
    smoke = smoke.filter((q) => now - q.at < 5);
    for (const q of smoke) { const t = now - q.at, r = q.base * (0.5 + 0.8 * (1 - Math.exp(-t * 0.8))); spot(q.x + wind * 0.35 * t, q.y - 5 * t, r, q.c, 0.08 * Math.min(1, t / 0.5) * Math.exp(-t * 0.55)); }
    mask(nx, 0.25);
    fx.globalCompositeOperation = 'source-over'; fx.clearRect(0, 0, far.width, far.height); fx.drawImage(near, 0, 0, far.width, far.height);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5; ctx.drawImage(far, 0, 0, W, H);
    if (quality > 0.5) { ctx.globalAlpha = 0.45; ctx.drawImage(near, 0, 0, W, H); }
    ctx.globalAlpha = 1; ctx.drawImage(trail, 0, 0, W, H);
    if (late) { ctx.globalAlpha = late; ctx.drawImage(old, 0, 0, W, H); }
    ctx.lineCap = 'round';
    for (const [path, c, a, w] of heads) { ctx.globalAlpha = a; ctx.strokeStyle = css(c); ctx.lineWidth = w; ctx.stroke(path); }
    ctx.globalAlpha = 0.95; ctx.lineWidth = 1.6; ctx.strokeStyle = css([255, 236, 190]); ctx.stroke(pale);
    ctx.globalAlpha = 0.75; ctx.lineWidth = 1.3; ctx.strokeStyle = css([255, 176, 84]); ctx.stroke(warm);
    ctx.restore();
  }

  /** Their light on the letters; called while only the letters can be coloured. */
  function light(ctx) {
    const now = secs();
    lights = lights.filter((l) => now - l.at < 3.6);
    for (const l of lights) {
      const t = now - l.at, a = l.force * Math.min(1, t / 0.22) * Math.exp(-Math.max(0, t - 0.22) * 1.25), e = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
      e.addColorStop(0, css(l.c, 0.7 * a)); e.addColorStop(1, css(l.c, 0));
      ctx.fillStyle = e; ctx.fillRect(l.x - l.r, l.y - l.r, 2 * l.r, 2 * l.r);
    }
  }
  /** Points that become sparks: the last digit, the dots of the letters. */
  function shatter(points, cx, cy, { force = 0.42, up = 0, ...more } = {}) {
    add(points.map(([x, y]) => { const a = Math.atan2(y - cy, x - cx) + between(-0.35, 0.35), v = force * Math.min(W, H) * 2 * between(0.45, 1.1); return [x, y, Math.cos(a) * v, Math.sin(a) * v - up * between(0.6, 1.2)]; }), { c: [255, 244, 214], fade: 0.42, wide: 2.8, ...more });
  }

  let onBurst = () => {};
  return {
    layout, clear, conduct, draw, light, salute, shatter, burst,
    comet: (side) => rocket(W * side, H * 0.25, 'comet', { from: W * side }),
    celebrate: () => { party = secs() + 9; at = 0; },
    listen: (f) => { onBurst = f; },
    /** The colours for all shells, or null for the usual ones. Black does not shine and is left out. */
    set colours(list) {
      const c = (list ?? []).filter((v, i, all) => Math.max(...v) > 60 && all.findIndex((o) => `${o}` === `${v}`) === i).map((v) => mixed(v, WHITE, 0.12));
      PAIRS = c.length ? c.map((v, i) => [v, c.length > 1 ? c[(i + 1) % c.length] : WHITE]) : OWN;
    },
    set wind(v) { wind = v; }, set pace(ms) { usual = ms; },  get busy() { return quiet < 3; }, get count() { return flying(); }, get quality() { return quality; },
  };
})();
