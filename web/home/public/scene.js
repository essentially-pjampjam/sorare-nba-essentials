/*
 * Everything around the letters: the sun and the real moon, the weather, holidays and fireworks. No words, only
 * light and small things. name.js draws the letters and calls this in between.
 */
const scene = (() => {
  const TAU = Math.PI * 2, any = (list) => list[Math.floor(Math.random() * list.length)], between = (a, b) => a + (b - a) * Math.random();
  // ?at=2026-12-31T23:59:50 pretends it is that moment, to try things out.
  const wish = new Date(new URLSearchParams(location.search).get('at') ?? NaN).getTime();
  const shift = Number.isFinite(wish) ? wish - Date.now() : 0;
  const clock = () => new Date(Date.now() + shift);

  // The celebrations are in events.js, how their days are written in days.js. Without them it is a normal day.
  const LIST = typeof EVENTS === 'undefined' || typeof days === 'undefined' ? [] : EVENTS;
  const hex = (c) => (c.length < 6 ? [...c.slice(1)].map((d) => d + d) : c.slice(1).match(/../g)).map((d) => parseInt(d, 16));

  // ---- State ----
  let W = 0, H = 0, still = () => false, event = null, show = null, asked = 'auto', known = '', drop = () => {}, changed = () => {};
  let weather = { kind: 'clear', force: 0, wind: 0 }, sun = null, south = false;
  let land = Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Riga' ? 'LV' : null;
  let keep = [], balls = []; // the sun and the moon
  let started = null, before = null, tone = null, hats = [];
  let flakes = [], stars = [], flash = 0, bolt = null, nextBolt = 5, wet = 0;

  /** What the server said, or what the test page asks for. */
  function setWeather(w) {
    weather = { kind: w.kind ?? 'clear', force: w.force ?? (w.kind === 'clear' ? 0 : 0.8), wind: Math.max(-60, Math.min(60, w.wind ?? 12)) };
    const local = (ms) => { const d = new Date(ms); return d.getHours() + d.getMinutes() / 60; };
    // Sunset can come after midnight. And with a VPN the times belong to another place: then noon is not at noon.
    const up = w.up && w.down ? local(w.up) : 0, len = w.up && w.down ? (local(w.down) - up + 24) % 24 : 0, noon = (up + len / 2) % 24;
    sun = w.always ? { always: w.always } : len > 0.5 && noon > 10 && noon < 16 ? { up, len } : null;
    south = !!w.south; land = w.land ?? land; flakes = []; fireworks.wind = weather.wind;
    setDay(asked);
    changed(true);
  }
  function setDay(day) {
    asked = day || 'auto';
    const now = clock(), own = asked === 'auto' ? LIST : LIST.filter((e) => e.id === asked);
    const next = LIST.length ? days.showAt(own, now.getTime(), land) : null;
    if (next?.at !== show?.at || next?.event !== show?.event) started = before = null;
    show = next;
    const today = `${asked} ${land} ${now.toDateString()} ${show?.event.id}`;
    if (today === known) return;
    known = today;
    event = show?.event ?? (asked !== 'auto' ? own[0] : LIST.length ? days.eventOn(LIST, now, land) : null) ?? null;
    tone = event?.tint ? hex(event.tint) : null;
    hats = asked === 'auto' ? (LIST.length ? days.hatsOn(LIST, now, land) : []) : own.filter((e) => e.hat);
    fireworks.colours = event?.fire?.map(hex) ?? null;
    changed(true);
  }
  /** Seconds since the start of the show, below zero before it; nothing when there is none. */
  const sinceShow = () => (show ? (clock() - show.at) / 1000 : null);
  /*
   * Seconds of the show. Before it starts it is the time left, below zero. Then it runs from the start; who
   * opens the page (or wakes the laptop) in the first quarter of an hour still gets the whole show from the start.
   */
  function showTime() {
    if (!show) return null;
    const t = sinceShow(), now = performance.now() / 1000;
    if (t < 0) { started = null; before = { t, now }; return t; }
    if (started === null && document.hidden) return 1e9; // nobody is looking: the show waits
    if (started === null) {
      const live = before && t < 2 && now - before.now < 2;
      if (!live && t >= 900) started = now - t; else { started = now - (live ? t : 0); if (!live && !still()) fireworks.salute(now + 1.1); }
    }
    return now - started;
  }
  /** What is written in light after the show has started, or null. */
  const finale = () => show?.event.show.text?.replace('{year}', String(new Date(show.at).getFullYear())) ?? null;
  /** What stands in the pattern in place of names: the time left, and later the text of the show. */
  function word() {
    const t = showTime();
    if (t === null) return null;
    if (t >= 0) return t > 6.4 || still() ? finale() : null;
    const left = Math.ceil(-t), two = (n) => String(n).padStart(2, '0');
    return left > 86399 || left <= 60 ? null : `${two(Math.floor(left / 3600))}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
  }

  /** The hour the colours should show: the visitor's own sunrise is always at 6:30 and sunset at 18:42. */
  function hourOf(date) {
    const h = date.getHours() + date.getMinutes() / 60;
    if (!sun) return h;
    // Where the sun does not set (or rise) it swings from one side to the other and back.
    if (sun.always === 'day') return 12.6 - 4 * Math.cos((h / 24) * TAU);
    if (sun.always === 'night') return (24.6 - 4 * Math.cos((((h + 12) % 24) / 24) * TAU)) % 24;
    const since = (h - sun.up + 24) % 24;
    return since < sun.len ? 6.5 + (since / sun.len) * 12.2 : (18.7 + ((since - sun.len) / (24 - sun.len)) * 11.8) % 24;
  }
  /** Colours of the hour, with the weather and the holiday mixed in. */
  function tint(c) {
    const pull = (from, to, k) => from.map((v, i) => v + (to[i] - v) * k);
    let mixed = c;
    if (tone) mixed = mixed.map((v, i) => (i < 2 ? pull(v, tone.map((t) => t * 0.2), 0.3) : pull(v, tone.map((t) => t * [0, 0, 1, 0.8, 0.45, 1][i]), 0.45)));
    const dull = { cloud: 0.25, rain: 0.34, thunder: 0.5, fog: 0.4, snow: 0.25 }[weather.kind] ?? 0;
    if (dull) mixed = mixed.map((v, i) => { const g = 0.3 * v[0] + 0.55 * v[1] + 0.15 * v[2]; return pull(v, [g * 0.94, g * 0.99, g * 1.08], dull * (i < 2 ? 0.8 : 0.7)).map((n) => n * (weather.kind === 'thunder' ? 0.85 : 0.96)); });
    return mixed;
  }

  function layout(w, h, frozen, links) {
    still = frozen; keep = links;
    fireworks.layout(w, h, links);
    if (w === W && h === H) return;
    W = w; H = h;
    // Few stars, most of them faint: like a real sky over a town.
    const n = Math.round((W * H) / 26000);
    while (stars.length < n) stars.push({ x: Math.random(), y: Math.random(), r: 0.5 + 0.9 * Math.random() ** 3, t: Math.random() * TAU, s: between(0.15, 0.5) });
    stars.length = n;
    flakes = [];
  }

  // ---- Sun and moon ----
  const soft = (k) => { const v = Math.max(0, Math.min(1, k)); return v * v * (3 - 2 * v); };
  /**
   * The sun and the moon, as big as the room between the links allows. Each comes in from the left edge, stands in
   * the middle at midday or midnight, and leaves on the right. While one goes the other already comes, and for four
   * hours both give light: `light` says how much of it is theirs, together always 1.
   */
  function place(hour) {
    const high = keep.length > 1 ? keep[0].y + keep[0].R * 1.35 : H * 0.2, low = keep.length > 1 ? keep[keep.length - 1].y - keep[keep.length - 1].R * 1.9 : H * 0.85;
    const r = Math.max(60, Math.min((low - high) / 2, W * 0.43)), day = soft((hour - 4.5) / 4) * (1 - soft((hour - 16.7) / 4));
    balls = [[false, 12.6, 12.2, day], [true, 0.6, 11.8, 1 - day]].map(([night, noon, long, light]) => {
      const way = 0.5 + (((hour - noon + 36) % 24) - 12) / long, x = -r * 0.72 + (W + r * 1.44) * way, y = (high + low) / 2 + (1 - Math.sin(way * Math.PI)) * r * 0.22;
      return { night, light, r, x, y, home: { x, y }, low: Math.min(1, Math.abs(2 * way - 1)) ** 2.2 };
    });
    aim();
    return balls;
  }
  /** For the last ten minutes before a show the ball comes to the middle of the page, behind the countdown. */
  function aim() {
    const t = sinceShow(), k = t === null ? 0 : t < 0 ? soft((t + 600) / 590) : 1 - soft((t - 600) / 600);
    for (const b of balls) { const m = k * soft(b.light * 2 - 0.5); b.x = b.home.x + (W / 2 - b.home.x) * m; b.y = b.home.y + (middle() - b.home.y) * m; }
  }
  const middle = () => (keep.length > 1 ? (keep[0].y + keep[keep.length - 1].y) / 2 : H / 2);
  /** Tonight's moon: how far it is from the sun (0 new, half a turn full). Meeus' short series, good to about 1 %. */
  function moonAngle() {
    const T = (clock().getTime() / 864e5 + 2440587.5 - 2451545) / 36525, rad = Math.PI / 180;
    const D = (297.8501921 + 445267.1114034 * T) * rad, M = (357.5291092 + 35999.0502909 * T) * rad, N = (134.9633964 + 477198.8675055 * T) * rad;
    const e = D + (6.289 * Math.sin(N) - 2.1 * Math.sin(M) + 1.274 * Math.sin(2 * D - N) + 0.658 * Math.sin(2 * D) + 0.214 * Math.sin(2 * N) + 0.11 * Math.sin(D)) * rad;
    return ((e % TAU) + TAU) % TAU;
  }
  /** The lit part, with the centre at 0,0. */
  function litPath(ball) {
    const { r } = ball;
    const p = new Path2D();
    if (!ball.night) { p.arc(0, 0, r, 0, TAU); return p; }
    const angle = moonAngle(), k = Math.cos(angle);
    p.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); p.ellipse(0, 0, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0);
    if ((angle < Math.PI) !== south) return p; // growing: lit on the right, seen from the north
    const turned = new Path2D(); turned.addPath(p, new DOMMatrix([-1, 0, 0, 1, 0, 0]));
    return turned;
  }
  function drawBall(ctx, ball, paint) {
    const { night, r } = ball, lit = night ? (1 - Math.cos(moonAngle())) / 2 : 1;
    const halo = ctx.createRadialGradient(0, 0, r * 0.9, 0, 0, r * GLOWS);
    halo.addColorStop(0, paint.sun(0.3 * lit)); halo.addColorStop(0.4, paint.sun(0.09 * lit)); halo.addColorStop(1, paint.sun(0));
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, 0, r * GLOWS, 0, TAU); ctx.arc(0, 0, r, 0, TAU, true); ctx.fill();
    // One even light with one clean edge: the phase of tonight.
    if (night) { ctx.fillStyle = paint.sun(0.12); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); }
    ctx.fillStyle = paint.pale(0.6); ctx.fill(litPath(ball));
  }

  const GLOWS = 1.75, discs = [0, 1].map(() => { const disc = document.createElement('canvas'); return { disc, dtx: disc.getContext('2d'), painted: '' }; });
  const seen = () => ({ clear: 1, cloud: 0.8, snow: 0.5, fog: 0.4 })[weather.kind] ?? 0.3;
  const FAINT = 0.17; // the ball is only just there
  /** Letters in front of the ball catch a little of its light. Called while only the letters can be coloured. */
  function shade(ctx, paint) {
    aim();
    for (const b of balls) {
      if (b.light < 0.01) continue;
      ctx.save(); ctx.translate(b.x, b.y); ctx.fillStyle = paint.sun(1); ctx.globalAlpha = 0.3 * seen() * b.light;
      ctx.fill(litPath(b)); ctx.restore();
    }
  }
  /** Behind the letters, before the page colour goes under everything. */
  function behind(ctx, paint, time) {
    ctx.globalCompositeOperation = 'destination-over';
    // Painted once and kept: under the letters everything has to go down in one piece.
    balls.forEach((ball, i) => {
      if (ball.light < 0.01) return;
      const kept = discs[i], { disc, dtx } = kept, size = Math.ceil(ball.r * 2 * GLOWS), scale = Math.min(devicePixelRatio || 1, 1.5), key = `${size} ${scale} ${south} ${ball.night ? moonAngle().toFixed(2) : ''} ${paint.sun(1)} ${paint.pale(0.5)}`;
      if (key !== kept.painted) {
        kept.painted = key;
        const px = Math.round(size * scale);
        if (disc.width !== px || disc.height !== px) disc.width = disc.height = px; else { dtx.setTransform(1, 0, 0, 1, 0, 0); dtx.clearRect(0, 0, px, px); }
        dtx.setTransform(scale, 0, 0, scale, (size / 2) * scale, (size / 2) * scale);
        drawBall(dtx, ball, paint);
      }
      ctx.globalAlpha = seen() * FAINT * ball.light;
      ctx.drawImage(disc, ball.x - size / 2, ball.y - size / 2, size, size);
    });
    const moon = balls.find((b) => b.night);
    if (moon?.light > 0.01) {
      ctx.fillStyle = '#fff';
      for (const { x: sx, y: sy, ...s } of stars) {
        s.x = sx * W; s.y = sy * H;
        if ((s.x - moon.x) ** 2 + (s.y - moon.y) ** 2 < (moon.r * 1.04) ** 2) continue; // no stars in front of the moon
        // Mostly quiet; now and then one of them lights up. They go out with the coming day.
        const wink = still() ? 0 : Math.max(0, Math.sin(time * s.s + s.t)) ** 24;
        ctx.globalAlpha = Math.min(1, seen()) * moon.light * (0.22 + 0.7 * wink);
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r * (1 + 0.9 * wink), 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---- The dots of the j on a holiday ----
  const dots = [];
  /** Is the dot of this j a special one? Always the same ones, scattered. */
  const scatter = (id) => Math.abs(Math.sin(id * 12.9898) * 43758.5453) % 1;
  const special = (id) => !!event && scatter(id) < (event.dot === 'spark' ? 0.34 : 0.22);
  /**
   * How much this dot has changed: 0 is the dot of the j, 1 is the other thing. It gathers light, turns, stays a
   * while, and turns back. Every dot has its own time, so there are always a few and never all.
   */
  function morph(id, time) {
    if (still()) return 1;
    const spark = event.dot === 'spark', round = spark ? 9 + 7 * scatter(id + 0.7) : 14 + 9 * scatter(id + 0.7), stay = spark ? 0.4 : round * 0.48, turn = spark ? 1.1 : 1.3;
    const t = (time + scatter(id + 0.25) * round) % round, ease = (k) => { const v = Math.max(0, Math.min(1, k)); return v * v * v * (v * (6 * v - 15) + 10); };
    return ease(t / turn) * (1 - ease((t - turn - stay) / (turn * 1.5)));
  }
  const lines = {};
  const drawn = (figure) => (typeof FIGURES === 'undefined' || !Object.hasOwn(FIGURES, figure) ? null : lines[figure] ??= FIGURES[figure].map((d) => new Path2D(d)));
  function drawDots(ctx, time) {
    if (!event) return;
    const part = (m, from, to) => { const v = Math.max(0, Math.min(1, (m - from) / (to - from))); return v * v * (3 - 2 * v); };
    for (const { x, y, r: full, own, id, m: whole } of dots) {
      // First the dot takes the new colour, exactly on top of itself; then the shape grows out of it. Back the same way.
      const cover = part(whole, 0, 0.4), star = event.dot === 'spark', m = star ? cover : part(whole, 0.4, 0.8), shape = part(whole, 0.4, 1);
      const pick = Math.floor(scatter(id + 0.5) * event.colours.length), phase = scatter(id + 0.25) * TAU, beat = still() ? 0.8 : 0.5 + 0.5 * Math.sin(time * 1.3 + phase);
      const shine = still() ? 0 : part(whole, 0.1, 0.7) * (star ? 1 : 1 - part(whole, 0.7, 1)), r = full * (0.45 + 0.55 * shape);
      if (shine > 0.01) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, full * 6), a = star ? 0.34 : 0.5;
        g.addColorStop(0, `rgb(255 250 235 / ${a * shine})`); g.addColorStop(0.25, `rgb(255 244 220 / ${a * 0.3 * shine})`); g.addColorStop(1, 'rgb(255 244 220 / 0)');
        ctx.fillStyle = g; ctx.fillRect(x - full * 6, y - full * 6, full * 12, full * 12);
      }
      const left = star ? 0 : own * (1 - part(whole, 0.55, 0.85));
      if (left > 0.2) { ctx.globalAlpha = cover; ctx.fillStyle = event.colours[pick]; ctx.beginPath(); ctx.arc(x, y, left, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }
      if (m < 0.01) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = m;
      ctx.fillStyle = event.colours[pick];
      ctx.beginPath();
      const petals = (n, far, size) => { for (let i = 0; i < n; i++) { const a = (i * TAU) / n + id; ctx.moveTo(Math.cos(a) * r * far + r * size, Math.sin(a) * r * far); ctx.arc(Math.cos(a) * r * far, Math.sin(a) * r * far, r * size, 0, TAU); } };
      if (event.dot === 'bulb') {
        ctx.globalAlpha = m * (0.12 + 0.2 * beat); ctx.arc(0, 0, r * 2.6, 0, TAU); ctx.fill();
        ctx.globalAlpha = m * (0.7 + 0.3 * beat); ctx.beginPath(); ctx.arc(0, 0, r * 1.25, 0, TAU);
      } else if (event.dot === 'spark') {
        // The dot itself grows points, shines, and becomes the dot again.
        for (let i = 0; i <= 48; i++) {
          const a = (i * TAU) / 48 + shape * 0.25, k = (i % 12) / 6, far = own * (1 - shape) + full * (0.42 + 3.6 * Math.abs(1 - k) ** 5) * shape;
          ctx.lineTo(Math.cos(a) * far, Math.sin(a) * far);
        }
      } else if (event.dot === 'heart') {
        const s = r * (1.6 + 0.12 * beat);
        ctx.moveTo(0, s); ctx.bezierCurveTo(-s * 1.7, -s * 0.2, -s * 0.8, -s * 1.3, 0, -s * 0.4); ctx.bezierCurveTo(s * 0.8, -s * 1.3, s * 1.7, -s * 0.2, 0, s);
      } else if (event.dot === 'egg') {
        ctx.rotate(((id * 37) % 50 - 25) / 60); ctx.ellipse(0, 0, r * 1.25, r * 1.65, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgb(255 255 255 / .75)'; ctx.beginPath(); ctx.rect(-r * 1.17, -r * 0.3, r * 2.34, r * 0.5);
      } else if (event.dot === 'daisy' || event.dot === 'marigold') {
        const daisy = event.dot === 'daisy';
        petals(daisy ? 6 : 8, daisy ? 1.15 : 1.05, daisy ? 0.75 : 0.62); ctx.fill();
        ctx.fillStyle = daisy ? '#ffc531' : '#d9601a'; ctx.beginPath(); ctx.arc(0, 0, r * 0.75, 0, TAU);
      } else if (event.dot === 'clover') {
        for (const a of [-Math.PI / 2, Math.PI * 0.17, Math.PI * 0.83]) { ctx.moveTo(Math.cos(a) * r + r * 0.9, Math.sin(a) * r); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, r * 0.9, 0, TAU); }
        ctx.rect(-r * 0.18, 0, r * 0.36, r * 2);
      } else if (event.dot === 'leaf') {
        ctx.rotate(id % 6); ctx.moveTo(0, -r * 1.9); ctx.quadraticCurveTo(r * 1.7, 0, 0, r * 1.9); ctx.quadraticCurveTo(-r * 1.7, 0, 0, -r * 1.9);
      } else if (event.dot === 'tulip') {
        ctx.moveTo(-r * 1.2, -r * 1.3); ctx.lineTo(-r * 0.5, -r * 0.5); ctx.lineTo(0, -r * 1.6); ctx.lineTo(r * 0.5, -r * 0.5); ctx.lineTo(r * 1.2, -r * 1.3);
        ctx.quadraticCurveTo(r * 1.4, r * 0.9, 0, r); ctx.quadraticCurveTo(-r * 1.4, r * 0.9, -r * 1.2, -r * 1.3);
      } else if (event.dot === 'crescent') {
        ctx.arc(0, 0, r * 1.7, 0.6, TAU - 0.6); ctx.arc(r * 0.75, 0, r * 1.18, TAU - 0.95, 0.95, true);
      } else if (event.dot === 'flame') {
        const s = r * (1.75 + 0.25 * beat);
        ctx.globalAlpha = m * (0.16 + 0.12 * beat); ctx.arc(0, 0, r * 3, 0, TAU); ctx.fill(); ctx.globalAlpha = m * (1);
        ctx.beginPath(); ctx.moveTo(0, -s * 1.25); ctx.quadraticCurveTo(s, 0, 0, s * 0.75); ctx.quadraticCurveTo(-s, 0, 0, -s * 1.25);
      } else if (event.dot === 'lantern') {
        ctx.ellipse(0, 0, r * 1.6, r * 1.3, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffcf5a'; ctx.beginPath(); ctx.rect(-r * 0.7, -r * 1.6, r * 1.4, r * 0.35); ctx.rect(-r * 0.7, r * 1.25, r * 1.4, r * 0.35); ctx.rect(-r * 0.12, r * 1.6, r * 0.24, r * 0.9);
      } else if (event.dot === 'powder') {
        ctx.globalAlpha = m * (0.3); ctx.arc(0, 0, r * 2.7, 0, TAU); ctx.fill(); ctx.globalAlpha = m * (0.9); ctx.beginPath(); petals(5, 1, 0.8);
      } else if (event.dot === 'eyes') {
        const open = !still() && Math.sin(time * 0.7 + phase) > 0.96 ? 0.1 : 1;
        for (const s of [-1, 1]) { ctx.moveTo(s * r * 1.05 + r * 0.8, 0); ctx.ellipse(s * r * 1.05, 0, r * 0.8, r * 1.05 * open, 0, 0, TAU); }
        ctx.fill(); ctx.fillStyle = '#1a0d05'; ctx.beginPath();
        if (open === 1) for (const s of [-1, 1]) { ctx.moveTo(s * r * 1.05 + r * 0.22, 0); ctx.ellipse(s * r * 1.05, 0, r * 0.22, r * 0.8, 0, 0, TAU); }
      } else if (event.dot === 'flag') {
        const s = r * 1.6, n = event.colours.length;
        ctx.arc(0, 0, s, 0, TAU); ctx.clip();
        event.colours.forEach((c, i) => { ctx.fillStyle = c; const a = -s + (2 * s * i) / n; if (event.up) ctx.fillRect(a, -s, (2 * s) / n + 0.5, 2 * s); else ctx.fillRect(-s, a, 2 * s, (2 * s) / n + 0.5); });
        ctx.beginPath();
      } else if (drawn(event.dot)) {
        const z = r / 4.6;
        ctx.scale(z, z); ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = 2.6; ctx.strokeStyle = ctx.fillStyle;
        for (const d of drawn(event.dot)) ctx.stroke(d);
      } else if (/^\w*$/.test(event.dot ?? '')) ctx.arc(0, 0, r * 1.2, 0, TAU); // a shape that does not exist: a coloured dot
      else { ctx.font = `${r * 3.4}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(event.dot, 0, r * 0.2); }
      ctx.fill();
      ctx.restore();
    }
  }

  // ---- Weather ----
  function drawWeather(ctx, dt, time) {
    const { kind, force, wind } = weather;
    if (kind === 'cloud' || kind === 'fog' || kind === 'thunder' || kind === 'rain') {
      // Big soft shadows (clouds) or veils (fog) that drift with the wind.
      const fog = kind === 'fog';
      for (let i = 0; i < 4; i++) {
        const r = Math.max(W, H) * (0.3 + 0.07 * i), way = (time * (6 + Math.abs(wind) * 0.4) * (1 + i * 0.25)) % (W + 2 * r);
        const x = (((i * 0.37 * W + (wind < 0 ? -way : way)) % (W + 2 * r)) + W + 2 * r) % (W + 2 * r) - r, y = H * (fog ? 0.35 + 0.2 * i : 0.08 + 0.17 * i);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r), tone = fog ? '205 214 226' : '8 10 18', a = fog ? 0.16 : 0.22 * force;
        g.addColorStop(0, `rgb(${tone} / ${a})`); g.addColorStop(1, `rgb(${tone} / 0)`);
        ctx.save(); ctx.translate(x, y); ctx.scale(1, fog ? 0.3 : 0.45); ctx.fillStyle = g;
        ctx.fillRect(-r, -r, 2 * r, 2 * r); ctx.restore();
      }
    }
    if (still()) return;
    if (kind === 'rain' || kind === 'thunder') {
      const n = Math.round(Math.min(220, (W * H) / 6500) * force);
      while (flakes.length < n) flakes.push({ x: Math.random(), y: Math.random(), z: between(0.6, 1.3) });
      const lean = wind * 0.006;
      ctx.strokeStyle = 'rgb(214 230 255 / .4)'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (const f of flakes) {
        f.y += (dt * f.z * 1050) / H;
        f.x += (dt * f.z * 1050 * lean) / W;
        if (f.y > 1.05) { f.y = -0.05; f.x = Math.random() * 1.2 - 0.1; f.z = between(0.6, 1.3); }
        const long = 32 * f.z, x = f.x * W, y = f.y * H;
        ctx.moveTo(x, y); ctx.lineTo(x - long * lean, y - long);
      }
      ctx.stroke();
      wet -= dt * force;
      if (wet < 0) { wet = 0.9; drop(Math.random() * W, Math.random() * H, 0.5); }
    }
    if (kind === 'snow') {
      const n = Math.round(Math.min(170, (W * H) / 8500) * force);
      while (flakes.length < n) flakes.push({ x: Math.random(), y: Math.random(), z: between(0.5, 1.4), t: Math.random() * TAU });
      ctx.fillStyle = 'rgb(244 248 255 / .8)';
      ctx.beginPath();
      for (const f of flakes) {
        f.y += (dt * f.z * 48) / H; f.x += (dt * (wind * 0.9 + Math.sin(time * 0.8 + f.t) * 16) * f.z) / W;
        if (f.y > 1.03) { f.y = -0.03; f.x = Math.random(); }
        f.x = ((f.x % 1) + 1) % 1;
        const x = f.x * W, y = f.y * H, r = 2.1 * f.z;
        ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU);
      }
      ctx.fill();
    }
    if (kind === 'thunder') {
      // One soft glow at a time with a long rest: never a flicker.
      nextBolt -= dt;
      if (nextBolt < 0) {
        nextBolt = between(9, 20); flash = 1;
        const points = [[(Math.random() < 0.5 ? between(0.06, 0.32) : between(0.68, 0.94)) * W, -10]];
        while (points.at(-1)[1] < H * 0.62) points.push([points.at(-1)[0] + between(-1, 1) * W * 0.04, points.at(-1)[1] + between(0.05, 0.1) * H]);
        bolt = points;
      }
      if (flash > 0.02) {
        flash *= Math.exp(-dt * 2.4);
        const [bx] = bolt[0], g = ctx.createRadialGradient(bx, 0, 0, bx, 0, Math.max(W, H) * 0.8);
        g.addColorStop(0, `rgb(196 208 255 / ${0.3 * flash})`); g.addColorStop(1, 'rgb(196 208 255 / 0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = `rgb(228 234 255 / ${0.8 * flash})`; ctx.lineWidth = 2.5;
        ctx.beginPath(); bolt.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      }
    }
  }

  // ---- The show ----
  let hailed = false, comet = 0, seen60 = null;
  function drawFire(ctx, dt) {
    if (still()) return;
    const t = showTime();
    if (t !== null && t < 0) {
      if (t > -1.1 && !hailed) { hailed = true; fireworks.salute(performance.now() / 1000 - t); }
      if (t < -1.1) hailed = false;
      // A single comet at three quarters, half and one quarter of the last minute.
      const n = Math.ceil(-t);
      if (n !== seen60) { seen60 = n; if (n === 45 || n === 30 || n === 15) fireworks.comet((comet = 1 - comet) ? 0.12 : 0.88); }
    }
    const [h, min] = (event?.evening ?? '24:00').split(':').map(Number), now = clock(), evening = now.getHours() * 60 + now.getMinutes() >= h * 60 + min;
    if (t === null || t >= 0 || t < -1.2) fireworks.conduct(t ?? -1e9, sinceShow() ?? -1e9, evening, (show?.event.show.rockets ?? 12) * 3600);
    fireworks.draw(ctx, dt);
  }

  // ---- Secrets: type pjam, or tap five times quickly ----
  let typed = '', taps = [];
  const celebrate = () => fireworks.celebrate();
  addEventListener('keydown', (e) => {
    if (e.key.length !== 1) return;
    typed = (typed + e.key.toLowerCase()).slice(-4);
    if (typed === 'pjam') celebrate();
  });
  function tap() {
    const t = performance.now();
    taps = [...taps.filter((v) => t - v < 1600), t];
    if (taps.length >= 5) { celebrate(); taps = []; }
  }

  // Looks at the clock right after each full second.
  let shown;
  (function tick() {
    setDay(asked);
    const t = showTime(), w = t !== null && t < 0 && t >= -61 ? `last ${Math.ceil(-t)}` : word();
    if (w !== shown) { shown = w; changed(false); }
    setTimeout(tick, 1000 - (clock().getTime() % 1000) + 4);
  })();
  return {
    dots, special, morph, layout, place, tint, hourOf, setWeather, setDay, tap, behind, shade, light: fireworks.light, drawDots, drawWeather, drawFire, word, clock, moonAngle, showTime, finale, middle,
    listen: (onDrop, onChange) => { drop = onDrop; changed = onChange; fireworks.listen(onDrop); }, get event() { return event; }, get hats() { return hats; },
  };
})();
