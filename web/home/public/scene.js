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

  // ---- Holidays. Only some of the dots on the j change, so that it stays calm. ----
  const EVENTS = {
    newyear: { dot: 'spark', colours: ['#ffe9b0', '#ffffff', '#ffd9f2'] },
    lunar: { dot: 'lantern', colours: ['#e8402f'], tint: [255, 120, 70] },
    valentine: { dot: 'heart', colours: ['#ff6f91', '#ff9ab0'], tint: [255, 120, 150] },
    women: { dot: 'tulip', colours: ['#ffd34d', '#ff8fb3', '#ff6b6b', '#c79bff'] },
    patrick: { dot: 'clover', colours: ['#4fd07f'], tint: [90, 215, 130] },
    holi: { dot: 'powder', colours: ['#ff4fa0', '#ffc52e', '#39d0c3', '#8f6bff', '#6fdc4b'] },
    easter: { dot: 'egg', colours: ['#ffc6e0', '#c9e7ff', '#fff0a8', '#c8f2cf', '#e0cffc'] },
    eid: { dot: 'crescent', colours: ['#ffe3a0'], tint: [240, 210, 130] },
    earth: { dot: 'leaf', colours: ['#6ddc8b', '#a8e063'], tint: [110, 220, 150] },
    mother: { dot: 'tulip', colours: ['#ff8fb3', '#ffb3c8', '#ffd1dc'] },
    midsummer: { dot: 'daisy', colours: ['#ffffff'], tint: [250, 214, 120] },
    halloween: { dot: 'eyes', colours: ['#ffb02e'], tint: [255, 128, 32] },
    muertos: { dot: 'marigold', colours: ['#ff9a1f', '#ffb93b'], tint: [255, 150, 60] },
    diwali: { dot: 'flame', colours: ['#ffb43a'], tint: [255, 170, 70] },
    thanks: { dot: 'leaf', colours: ['#e8782f', '#d9a02b', '#c4482b'], tint: [240, 150, 70] },
    hanukkah: { dot: 'flame', colours: ['#bcd9ff'], tint: [140, 185, 255] },
    christmas: { dot: 'bulb', colours: ['#ff5a52', '#ffd257', '#5fd38a', '#6db7ff'] },
  };
  /** National days, only for visitors from there: [day, colours of the flag, standing stripes]. */
  const LANDS = {
    LV: [[504, 1118], ['#a4343a', '#fff', '#a4343a']], LT: [[216], ['#fdb913', '#006a44', '#c1272d']], EE: [[224], ['#2f7fd6', '#111', '#fff']],
    FI: [[1206], ['#fff', '#2a5db0', '#fff']], SE: [[606], ['#2f77b5', '#fecc02', '#2f77b5']], NO: [[517], ['#d4304a', '#fff', '#2a4b9b']],
    DK: [[605], ['#d4304a', '#fff', '#d4304a']], PL: [[503, 1111], ['#fff', '#dc3050']], DE: [[1003], ['#111', '#dd2020', '#ffce00']],
    FR: [[714], ['#2a52be', '#fff', '#ef4135'], 1], BE: [[721], ['#111', '#fdda24', '#ef3340'], 1], NL: [[427], ['#ff8c1a']],
    IT: [[602], ['#1fa055', '#fff', '#d8313c'], 1], ES: [[1012], ['#d02030', '#f6c100', '#d02030']], PT: [[610], ['#1a8a3a', '#e8303a'], 1],
    CH: [[801], ['#e0302a', '#fff', '#e0302a']], AT: [[1026], ['#e0303a', '#fff', '#e0303a']], CZ: [[1028], ['#fff', '#d8202a']],
    HU: [[820], ['#d04050', '#fff', '#4a8a5a']], GR: [[325], ['#2a6fc0', '#fff', '#2a6fc0']], UA: [[824], ['#2f77d0', '#ffd700']],
    TR: [[1029], ['#e0303a']], US: [[704], ['#d0364a', '#fff', '#3f63b8']], CA: [[701], ['#e0303a', '#fff', '#e0303a'], 1],
    MX: [[916], ['#1a8a5a', '#fff', '#d8303a'], 1], BR: [[907], ['#20a050', '#ffdf00', '#2a4fa0']], AR: [[525, 709], ['#8cc6f0', '#fff', '#8cc6f0']],
    IN: [[126, 815], ['#ff9933', '#fff', '#20903a']], JP: [[211], ['#fff', '#d0304a', '#fff']], KR: [[815], ['#d0364a', '#3f63b8']],
  };
  // The moon of India decides these two; the dates are looked up until 2030.
  const DIWALI = { 2027: 1029, 2028: 1017, 2029: 1105, 2030: 1026 }, HOLI = { 2027: 322, 2028: 311, 2029: 301, 2030: 320 };

  /** Easter Sunday (Gregorian computus). */
  function easter(year) {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = b >> 2, e = b % 4;
    const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 19 * l) / 433), n = h + l - 7 * m + 90;
    const month = Math.floor(n / 25);
    return new Date(year, month - 1, (n + 33 * month + 19) % 32);
  }
  /** Month and day in another calendar, which the browser knows. */
  function inCalendar(name, date) {
    try {
      const parts = new Intl.DateTimeFormat(`en-u-ca-${name}`, { day: 'numeric', month: 'numeric' }).formatToParts(date);
      const get = (type) => parts.find((p) => p.type === type)?.value;
      return { month: get('month'), day: Number(get('day')) };
    } catch { return { month: '', day: 0 }; }
  }
  function eventOf(date, land) {
    const y = date.getFullYear(), m = date.getMonth() + 1, d = date.getDate(), day = m * 100 + d, week = date.getDay();
    if (day === 1231 || day === 101) return 'newyear';
    if (LANDS[land]?.[0].includes(day)) return 'nation';
    if (day >= 1224 && day <= 1226) return 'christmas';
    const moon = inCalendar('chinese', date);
    if (moon.month === '1' && moon.day <= 2) return 'lunar';
    if (day === 214) return 'valentine';
    if (day === 308) return 'women';
    if (day === 317) return 'patrick';
    if (day === HOLI[y]) return 'holi';
    const days = Math.round((new Date(y, m - 1, d) - easter(y)) / 864e5);
    if (days >= -2 && days <= 1) return 'easter';
    const islam = inCalendar('islamic-umalqura', date);
    if ((islam.month === '10' && islam.day <= 2) || (islam.month === '12' && islam.day >= 10 && islam.day <= 11)) return 'eid';
    if (day === 422) return 'earth';
    if (m === 5 && week === 0 && d >= 8 && d <= 14) return 'mother';
    if (day === 623 || day === 624) return 'midsummer';
    if (day === 1031) return 'halloween';
    if (day === 1101 || day === 1102) return 'muertos';
    if (day === DIWALI[y]) return 'diwali';
    if (land === 'US' && m === 11 && week === 4 && d >= 22 && d <= 28) return 'thanks';
    const jewish = inCalendar('hebrew', date), k = Math.round((new Date(y, m - 1, d) - hanukkah(y)) / 864e5);
    if (jewish.day && k >= 0 && k < 8) return 'hanukkah';
    return day >= 1218 && day <= 1230 ? 'christmas' : null;
  }
  const kislev = {};
  /** 25 Kislev of this year, always between late November and the end of December. */
  function hanukkah(year) {
    if (!(year in kislev)) {
      kislev[year] = new Date(NaN);
      for (let d = 25; d < 70; d++) { const date = new Date(year, 10, d, 12), h = inCalendar('hebrew', date); if (h.day === 25 && /^(3|Kislev)$/.test(h.month)) { kislev[year] = new Date(year, 10, d); break; } }
    }
    return kislev[year];
  }

  // ---- State ----
  let W = 0, H = 0, still = false, name = null, event = null, asked = 'auto', drop = () => {}, changed = () => {};
  let weather = { kind: 'clear', force: 0, wind: 0 }, sun = null, south = false;
  let land = Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Riga' ? 'LV' : null;
  let keep = [], ball = { x: 0, y: 0, r: 0, night: false };
  let flakes = [], stars = [], flash = 0, bolt = null, nextBolt = 5, wet = 0;

  /** What the server said, or what the test page asks for. */
  function setWeather(w) {
    weather = { kind: w.kind ?? 'clear', force: w.force ?? (w.kind === 'clear' ? 0 : 0.8), wind: Math.max(-60, Math.min(60, w.wind ?? 12)) };
    const local = (ms) => { const d = new Date(ms); return d.getHours() + d.getMinutes() / 60; };
    sun = w.up && w.down && local(w.down) - local(w.up) > 1 ? { up: local(w.up), down: local(w.down) } : null;
    south = !!w.south; land = w.land ?? land; flakes = [];
    setDay(asked);
  }
  function setDay(day) {
    asked = day || 'auto';
    const next = asked === 'auto' ? eventOf(clock(), land) : asked === 'nation' ? 'nation' : asked;
    if (next === name) return;
    name = next;
    if (name === 'nation') { const [, colours, up] = LANDS[land] ?? LANDS.LV; event = { dot: 'flag', colours, up }; } else event = EVENTS[name] ?? null;
    changed();
  }
  /** Seconds since the last New Year, or, in December, below zero until the next. By the visitor's own clock. */
  function sinceNewYear() {
    const now = clock(), y = now.getFullYear() + (now.getMonth() === 11 ? 1 : 0);
    return (now - new Date(y, 0, 1)) / 1000;
  }
  /** What stands in the pattern in place of the name: the time left on 31 December, the new year on 1 January. */
  function word() {
    if (name !== 'newyear') return null;
    const s = sinceNewYear(), two = (n) => String(n).padStart(2, '0');
    if (s >= 0 && s < 86400) return String(clock().getFullYear());
    const left = Math.ceil(-s);
    return left > 86400 ? null : left === 86400 ? '23:59:59' : `${two(Math.floor(left / 3600))}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
  }

  /** The hour the colours should show: the visitor's own sunrise is always at 6:30 and sunset at 18:42. */
  function hourOf(date) {
    const h = date.getHours() + date.getMinutes() / 60;
    if (!sun) return h;
    const { up, down } = sun;
    if (h >= up && h < down) return 6.5 + ((h - up) / (down - up)) * 12.2;
    return (18.7 + (((h - down + 24) % 24) / (24 - down + up)) * 11.8) % 24;
  }
  /** Colours of the hour, with the weather and the holiday mixed in. */
  function tint(c) {
    const pull = (from, to, k) => from.map((v, i) => v + (to[i] - v) * k);
    let mixed = c;
    if (event?.tint) mixed = mixed.map((v, i) => (i < 2 ? pull(v, event.tint.map((t) => t * 0.2), 0.3) : pull(v, event.tint.map((t) => t * [0, 0, 1, 0.8, 0.45, 1][i]), 0.45)));
    const dull = { cloud: 0.25, rain: 0.34, thunder: 0.5, fog: 0.4, snow: 0.25 }[weather.kind] ?? 0;
    if (dull) mixed = mixed.map((v, i) => { const g = 0.3 * v[0] + 0.55 * v[1] + 0.15 * v[2]; return pull(v, [g * 0.94, g * 0.99, g * 1.08], dull * (i < 2 ? 0.8 : 0.7)).map((n) => n * (weather.kind === 'thunder' ? 0.85 : 0.96)); });
    return mixed;
  }

  function layout(w, h, frozen, links) {
    W = w; H = h; still = frozen; keep = links;
    // Few stars, most of them faint: like a real sky over a town.
    stars = Array.from({ length: Math.round((W * H) / 26000) }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 0.5 + 0.9 * Math.random() ** 3, t: Math.random() * TAU, s: between(0.15, 0.5) }));
    flakes = [];
    skyCanvas.width = W; skyCanvas.height = H;
  }

  // ---- Sun and moon ----
  /** Moves the ball aside so that it is never behind the white words of a link. */
  function around(b, r) {
    for (const t of keep) {
      const qx = b.x - Math.max(t.x - t.half, Math.min(t.x + t.half, b.x)), qy = b.y - t.y, d = Math.hypot(qx, qy) || 1, room = t.R + r * 1.3;
      if (d < room) { b.x += (qx / d) * (room - d); b.y += (qy / d) * (room - d); }
    }
  }
  /** One arc over the page: up on the left, down on the right. */
  function place(hour) {
    const night = hour < 6.5 || hour >= 18.7, way = night ? ((hour - 18.7 + 24) % 24) / 11.8 : (hour - 6.5) / 12.2;
    ball = { night, r: Math.max(24, Math.min(W, H) * 0.052), x: W * (0.07 + 0.86 * way), y: H * (0.74 - 0.56 * Math.sin(way * Math.PI)) };
    around(ball, ball.r);
    return ball;
  }
  /** Tonight's moon: how far it is from the sun (0 new, half a turn full). Meeus' short series, good to about 1 %. */
  function moonAngle() {
    const T = (clock().getTime() / 864e5 + 2440587.5 - 2451545) / 36525, rad = Math.PI / 180;
    const D = (297.8501921 + 445267.1114034 * T) * rad, M = (357.5291092 + 35999.0502909 * T) * rad, N = (134.9633964 + 477198.8675055 * T) * rad;
    const e = D + (6.289 * Math.sin(N) - 2.1 * Math.sin(M) + 1.274 * Math.sin(2 * D - N) + 0.658 * Math.sin(2 * D) + 0.214 * Math.sin(2 * N) + 0.11 * Math.sin(D)) * rad;
    return ((e % TAU) + TAU) % TAU;
  }
  function drawBall(ctx, r, paint) {
    const angle = moonAngle(), lit = ball.night ? (1 - Math.cos(angle)) / 2 : 1;
    const halo = ctx.createRadialGradient(0, 0, r * 0.7, 0, 0, r * 3.1);
    halo.addColorStop(0, paint.sun(0.07 + 0.25 * lit)); halo.addColorStop(1, paint.sun(0));
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, 0, r * 3.1, 0, TAU); ctx.fill();
    const face = ctx.createRadialGradient(-r * 0.25, -r * 0.25, 0, 0, 0, r);
    face.addColorStop(0, '#fffdf6'); face.addColorStop(1, paint.sun(1));
    if (!ball.night) { ctx.fillStyle = face; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); return; }
    // The dark side is just visible, the lit side ends where it really ends tonight.
    ctx.fillStyle = paint.dark(1); ctx.beginPath(); ctx.arc(0, 0, r * 0.995, 0, TAU); ctx.fill();
    ctx.fillStyle = paint.sun(0.13); ctx.fill();
    const k = Math.cos(angle);
    if ((angle < Math.PI) === south) ctx.scale(-1, 1); // growing: lit on the right, seen from the north
    ctx.fillStyle = face;
    ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); ctx.ellipse(0, 0, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0); ctx.fill();
  }

  const disc = document.createElement('canvas'), dtx = disc.getContext('2d');
  const seen = () => ({ clear: 1, cloud: 0.6, snow: 0.45 })[weather.kind] ?? 0.2;
  /** Behind the letters, before the page colour goes under everything. */
  function behind(ctx, paint, time) {
    ctx.globalCompositeOperation = 'destination-over';
    ctx.globalAlpha = seen();
    // Painted on its own first: under the letters everything has to go down in one piece.
    const size = Math.ceil(ball.r * 6.4), scale = Math.min(devicePixelRatio || 1, 2);
    if (disc.height !== Math.round(size * scale)) disc.width = disc.height = Math.round(size * scale);
    dtx.setTransform(scale, 0, 0, scale, 0, 0);
    dtx.clearRect(0, 0, size, size);
    dtx.translate(size / 2, size / 2);
    drawBall(dtx, ball.r, paint);
    ctx.drawImage(disc, ball.x - size / 2, ball.y - size / 2, size, size);
    if (ball.night) {
      ctx.fillStyle = '#fff';
      for (const s of stars) {
        // Mostly quiet; now and then one of them lights up.
        const wink = still ? 0 : Math.max(0, Math.sin(time * s.s + s.t)) ** 24;
        ctx.globalAlpha = seen() * (0.22 + 0.7 * wink);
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
  function drawDots(ctx, time) {
    if (!event) return;
    for (const { x, y, r, id } of dots) {
      const pick = Math.floor(scatter(id + 0.5) * event.colours.length), phase = scatter(id + 0.25) * TAU, beat = still ? 0.8 : 0.5 + 0.5 * Math.sin(time * 1.3 + phase);
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = event.colours[pick];
      ctx.beginPath();
      const petals = (n, far, size) => { for (let i = 0; i < n; i++) { const a = (i * TAU) / n + id; ctx.moveTo(Math.cos(a) * r * far + r * size, Math.sin(a) * r * far); ctx.arc(Math.cos(a) * r * far, Math.sin(a) * r * far, r * size, 0, TAU); } };
      if (event.dot === 'bulb') {
        ctx.globalAlpha = 0.12 + 0.2 * beat; ctx.arc(0, 0, r * 2.6, 0, TAU); ctx.fill();
        ctx.globalAlpha = 0.7 + 0.3 * beat; ctx.beginPath(); ctx.arc(0, 0, r * 1.25, 0, TAU);
      } else if (event.dot === 'spark') {
        // Like a star: dark most of the time, then one clear glint.
        const glint = still ? 0.6 : Math.max(0, Math.sin(time * 0.55 + phase)) ** 14, s = r * 3.6 * glint;
        if (glint < 0.02) { ctx.restore(); continue; }
        ctx.globalAlpha = Math.min(1, glint * 1.4);
        for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8, d = i % 2 ? s * 0.16 : s; ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d); }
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
        ctx.globalAlpha = 0.16 + 0.12 * beat; ctx.arc(0, 0, r * 3, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.moveTo(0, -s * 1.25); ctx.quadraticCurveTo(s, 0, 0, s * 0.75); ctx.quadraticCurveTo(-s, 0, 0, -s * 1.25);
      } else if (event.dot === 'lantern') {
        ctx.ellipse(0, 0, r * 1.6, r * 1.3, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffcf5a'; ctx.beginPath(); ctx.rect(-r * 0.7, -r * 1.6, r * 1.4, r * 0.35); ctx.rect(-r * 0.7, r * 1.25, r * 1.4, r * 0.35); ctx.rect(-r * 0.12, r * 1.6, r * 0.24, r * 0.9);
      } else if (event.dot === 'powder') {
        ctx.globalAlpha = 0.3; ctx.arc(0, 0, r * 2.7, 0, TAU); ctx.fill(); ctx.globalAlpha = 0.9; ctx.beginPath(); petals(5, 1, 0.8);
      } else if (event.dot === 'eyes') {
        const open = !still && Math.sin(time * 0.7 + phase) > 0.96 ? 0.1 : 1;
        for (const s of [-1, 1]) { ctx.moveTo(s * r * 1.05 + r * 0.8, 0); ctx.ellipse(s * r * 1.05, 0, r * 0.8, r * 1.05 * open, 0, 0, TAU); }
        ctx.fill(); ctx.fillStyle = '#1a0d05'; ctx.beginPath();
        if (open === 1) for (const s of [-1, 1]) { ctx.moveTo(s * r * 1.05 + r * 0.22, 0); ctx.ellipse(s * r * 1.05, 0, r * 0.22, r * 0.8, 0, 0, TAU); }
      } else if (event.dot === 'flag') {
        const s = r * 1.6, n = event.colours.length;
        ctx.arc(0, 0, s, 0, TAU); ctx.clip();
        event.colours.forEach((c, i) => { ctx.fillStyle = c; const a = -s + (2 * s * i) / n; if (event.up) ctx.fillRect(a, -s, (2 * s) / n + 0.5, 2 * s); else ctx.fillRect(-s, a, 2 * s, (2 * s) / n + 0.5); });
        ctx.beginPath();
      }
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
    if (still) return;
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

  // ---- Fireworks ----
  /*
   * They live on their own canvas that fades slowly, so every spark leaves a trail. All sparks of a shell share
   * one path per frame. Each shell also lights up the letters around it, softly and never faster than a breath.
   */
  const skyCanvas = document.createElement('canvas'), sky = skyCanvas.getContext('2d');
  const GLOW = [[255, 214, 102], [255, 110, 176], [110, 216, 255], [176, 142, 255], [126, 240, 160], [255, 150, 90], [255, 244, 214]];
  const GOLD = [255, 200, 104];
  let rockets = [], shells = [], lights = [], later = [], fading = 0, quiet = 0, next = 0, party = 0, salute = false;
  const sparks = () => shells.reduce((n, s) => n + s.p.length, 0);
  const rocket = (x, y, kind, size = 1, delay = 0, from = x + between(-0.05, 0.05) * W) => later.push({ wait: delay, x, y, kind, size, from });

  function burst({ x, y, kind, size }) {
    const base = Math.min(W * 0.9, H, 1000) * 0.23 * size, room = (W < 600 ? 1100 : 2600) - sparks(), c = any(GLOW);
    const make = (n, radius, more = {}, form = (a) => [Math.cos(a), Math.sin(a), between(0.86, 1.04)]) => {
      const drag = more.drag ?? 2, p = [];
      for (let i = 0; i < Math.min(n, room); i++) { const [vx, vy, v] = form((i / n) * TAU, i); p.push({ x, y, vx: vx * v * radius * drag, vy: vy * v * radius * drag }); }
      shells.push({ p, c, drag, fall: 46, life: 1, fade: 0.55, wide: 2.2, ...more });
    };
    const ball3 = () => { const z = Math.random() * 2 - 1, a = Math.random() * TAU, r = Math.sqrt(1 - z * z); return [Math.cos(a) * r, Math.sin(a) * r, 1]; };
    if (kind === 'willow') make(90 * size, base * 1.25, { c: GOLD, drag: 1.5, fall: 78, fade: 0.33, wide: 1.8 }, ball3);
    else if (kind === 'palm') make(14, base * 1.2, { c: GOLD, fall: 70, fade: 0.45, wide: 4 });
    else if (kind === 'ring') { const t = Math.random() * 3, s = between(0.35, 0.7); make(64, base * 1.1, { fade: 0.7 }, (a) => { const X = Math.cos(a), Y = Math.sin(a) * s; return [X * Math.cos(t) - Y * Math.sin(t), X * Math.sin(t) + Y * Math.cos(t), 1]; }); make(26, base * 0.45, { c: any(GLOW), fade: 0.8 }, ball3); }
    else if (kind === 'heart') make(70, base * 0.075, { c: GLOW[1], fall: 20, fade: 0.5 }, (a) => [16 * Math.sin(a) ** 3, -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)), 1]);
    else { make(110 * size, base, {}, ball3); make(44 * size, base * 0.52, { c: any(GLOW), fade: 0.7 }, ball3); if (kind === 'crackle') shells.at(-2).crackle = true; }
    if (lights.length < 7) lights.push({ x, y, r: base * 2.6, c, t: 0, force: Math.min(1, 0.6 * size) });
    drop(x, y, 0.8);
  }

  const KINDS = ['peony', 'peony', 'willow', 'ring', 'crackle', 'palm'];
  /** Several rockets that belong together. */
  function volley() {
    const n = W < 600 ? 5 : 9, form = Math.floor(Math.random() * 5), kind = any(KINDS);
    if (form === 0) for (let i = 0; i < n; i++) rocket(W * (0.08 + (0.84 * i) / (n - 1)), H * (0.24 + 0.05 * Math.sin(i * 2)), kind, 0.8, i * 0.13);
    else if (form === 1) for (let i = 0; i < 5; i++) rocket(W * (0.14 + 0.18 * i), H * (0.18 + 0.05 * Math.abs(i - 2)), kind, 0.95, 0.1 * Math.abs(i - 2), W * 0.5);
    else if (form === 2) rocket(W * between(0.35, 0.65), H * 0.3, any(['willow', 'peony']), 1.9);
    else if (form === 3) for (const side of [0.2, 0.8]) { rocket(W * side, H * 0.26, 'ring', 1.2); rocket(W * side, H * 0.46, 'palm', 1, 0.5); }
    else { rocket(W * 0.5, H * 0.3, 'heart', 1.5); for (const side of [0.18, 0.82]) rocket(W * side, H * 0.36, 'crackle', 1, 0.35); }
  }
  const one = (size = 1) => rocket(between(0.1, 0.9) * W, between(0.14, 0.46) * H, any(KINDS), size * between(0.75, 1.1));

  /** Who shoots when: the big show at midnight, then ever quieter until noon. */
  function conduct(dt) {
    party = Math.max(0, party - dt);
    const t = name === 'newyear' ? sinceNewYear() : -1e9;
    // The first shells leave the ground early, so that they open at 00:00:00.
    if (t > -1.15 && t < 0 && !salute) {
      salute = true;
      for (let i = 0; i < 7; i++) rocket(W * (0.1 + (0.8 * i) / 6), H * (0.2 + 0.07 * (i % 2)), i % 2 ? 'peony' : 'willow', 1.1);
      rocket(W * 0.5, H * 0.34, 'peony', 2, 0.35);
      next = 1.9;
      return;
    }
    next -= dt;
    if (next > 0) return;
    if (party > 0 || (t >= 0 && t < 90)) {
      volley();
      if (t > 76 && t < 90) { volley(); one(1.4); } // finale
      next = t > 76 && t < 90 ? 0.8 : between(0.8, 1.5);
    } else if (t >= 90 && t < 900) { if (Math.random() < 0.3) volley(); else { one(); if (Math.random() < 0.5) one(); } next = between(2.5, 5); }
    else if (t >= 900 && t < 43200) { one(); if (Math.random() < 0.25) one(); const calm = t / 43200; next = between(6, 11) + 26 * calm; }
    else if (name === 'nation' && clock().getHours() >= 21) { one(0.9); next = between(9, 18); }
    else next = 0.5;
  }

  /** Their light on the letters; called while only the letters can be coloured. */
  function light(ctx) {
    for (const l of lights) {
      const a = l.force * Math.min(1, l.t / 0.22) * Math.exp(-Math.max(0, l.t - 0.22) * 1.5), g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r), c = l.c.join(' ');
      g.addColorStop(0, `rgb(${c} / ${0.75 * a})`); g.addColorStop(1, `rgb(${c} / 0)`);
      ctx.fillStyle = g; ctx.fillRect(l.x - l.r, l.y - l.r, 2 * l.r, 2 * l.r);
    }
  }
  function drawFire(ctx, dt) {
    if (still) return;
    conduct(dt);
    for (let i = later.length - 1; i >= 0; i--) { later[i].wait -= dt; if (later[i].wait <= 0) { if (rockets.length < 24) rockets.push({ ...later[i], t: 0, px: later[i].from, py: H + 10 }); later.splice(i, 1); } }
    for (const l of lights) l.t += dt;
    lights = lights.filter((l) => l.t < 3.2);
    quiet = rockets.length || shells.length ? 0 : quiet + dt;
    if (quiet > 2.5) { if (fading >= 0) { sky.clearRect(0, 0, W, H); fading = -1; } return; }
    // Fades in steps that are big enough to really reach nothing.
    fading = Math.max(0, fading) + dt;
    if (fading > 0.03) { sky.globalCompositeOperation = 'destination-out'; sky.fillStyle = `rgb(0 0 0 / ${1 - Math.exp(-fading * 3)})`; sky.fillRect(0, 0, W, H); fading = 0; }
    sky.globalCompositeOperation = 'source-over';
    sky.lineCap = 'round';
    for (let i = rockets.length - 1; i >= 0; i--) {
      const f = rockets[i];
      f.t += dt / 1.1;
      const k = 1 - (1 - Math.min(1, f.t)) ** 2, x = f.from + (f.x - f.from) * k + Math.sin(f.t * 24) * 1.2, y = H + 10 + (f.y - H - 10) * k;
      sky.strokeStyle = 'rgb(255 214 150 / .8)'; sky.lineWidth = 2.4;
      sky.beginPath(); sky.moveTo(f.px, f.py); sky.lineTo(x, y); sky.stroke();
      f.px = x; f.py = y;
      if (f.t >= 1) { rockets.splice(i, 1); burst({ ...f, x, y }); }
    }
    for (let i = shells.length - 1; i >= 0; i--) {
      const s = shells[i], slow = Math.exp(-dt * s.drag);
      s.life -= dt * s.fade;
      if (s.life <= 0) { shells.splice(i, 1); continue; }
      sky.strokeStyle = `rgb(${s.c.map((v) => Math.round(v + (255 - v) * Math.max(0, s.life - 0.8) * 4)).join(' ')} / ${Math.min(1, s.life * 1.8)})`;
      sky.lineWidth = s.wide * (0.5 + 0.5 * s.life);
      sky.beginPath();
      for (const q of s.p) {
        sky.moveTo(q.x, q.y);
        q.vx *= slow; q.vy = q.vy * slow + s.fall * dt; q.x += q.vx * dt; q.y += q.vy * dt;
        sky.lineTo(q.x, q.y);
      }
      sky.stroke();
      if (s.crackle && s.life < 0.45) {
        s.crackle = false;
        const p = s.p.filter((_, n) => n % 2 === 0).flatMap((q) => Array.from({ length: 3 }, () => ({ x: q.x, y: q.y, vx: between(-60, 60), vy: between(-60, 60) })));
        if (sparks() + p.length < 2800) shells.push({ p, c: GLOW[6], drag: 2.4, fall: 30, life: 1, fade: 1.3, wide: 1.5 });
      }
    }
    // The words of the links stay clear.
    sky.globalCompositeOperation = 'destination-out';
    for (const t of keep) {
      const w = t.half + t.R * 1.25, h = t.R * 1.25, g = sky.createRadialGradient(0, 0, 0.55, 0, 0, 1);
      g.addColorStop(0, 'rgb(0 0 0 / .8)'); g.addColorStop(1, 'rgb(0 0 0 / 0)');
      sky.save(); sky.translate(t.x, t.y); sky.scale(w, h); sky.fillStyle = g; sky.fillRect(-1, -1, 2, 2); sky.restore();
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(skyCanvas, 0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---- Secrets: type pjam, or tap five times quickly ----
  let typed = '', taps = [];
  const celebrate = () => { party = 9; next = 0; };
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

  let shown;
  setInterval(() => { setDay(asked); const w = word(); if (w !== shown) { shown = w; changed(); } }, 100);
  return {
    dots, special, layout, place, tint, hourOf, setWeather, setDay, tap, behind, light, drawDots, drawWeather, drawFire, word, clock, eventOf, moonAngle, sinceNewYear,
    listen: (onDrop, onChange) => { drop = onDrop; changed = onChange; }, get event() { return event; }, get name() { return name; },
  };
})();
