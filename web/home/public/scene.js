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

  // New moon in Beijing, sometimes minutes from midnight: too close for the calendar of the browser.
  const LUNAR = { 2027: 206, 2028: 126, 2029: 213, 2030: 203, 2031: 123, 2032: 211 };
  const ORTHODOX = ['GR', 'CY', 'UA', 'RO', 'BG', 'RS', 'MK', 'ME', 'GE', 'MD', 'BY', 'RU'];

  /** Easter Sunday: the Gregorian computus, or the Julian one for Orthodox countries. */
  function easter(year, land) {
    if (ORTHODOX.includes(land)) {
      const a = year % 4, b = year % 7, c = year % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7, n = d + e + 114;
      return new Date(year, Math.floor(n / 31) - 1, (n % 31) + 1 + 13);
    }
    const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = b >> 2, e = b % 4;
    const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 19 * l) / 433), n = h + l - 7 * m + 90;
    const month = Math.floor(n / 25);
    return new Date(year, month - 1, (n - 90 + 33 * month + 19) % 32);
  }
  const calendars = {};
  /** Month and day in another calendar, where the browser knows it. */
  function inCalendar(name, date) {
    try {
      const format = calendars[name] ??= new Intl.DateTimeFormat(`en-u-ca-${name}`, { day: 'numeric', month: 'numeric' });
      if (format.resolvedOptions().calendar !== name) return { month: '', day: 0 };
      const parts = format.formatToParts(date), get = (type) => parts.find((p) => p.type === type)?.value;
      return { month: get('month'), day: Number(get('day')) };
    } catch { return { month: '', day: 0 }; }
  }
  function eventOf(date, land) {
    const y = date.getFullYear(), m = date.getMonth() + 1, d = date.getDate(), day = m * 100 + d, week = date.getDay();
    if (day === 1231 || day === 101) return 'newyear';
    if (LANDS[land]?.[0].includes(day)) return 'nation';
    if (day >= 1224 && day <= 1226) return 'christmas';
    const moon = LUNAR[y] ? { month: '1', day: day - LUNAR[y] + 1 } : inCalendar('chinese', date);
    if (moon.month === '1' && moon.day >= 1 && moon.day <= 2) return 'lunar';
    if (day === 214) return 'valentine';
    if (day === 308) return 'women';
    if (day === 317) return 'patrick';
    if (day === HOLI[y]) return 'holi';
    const days = Math.round((new Date(y, m - 1, d) - easter(y, land)) / 864e5);
    if (days >= -2 && days <= 1) return 'easter';
    const islam = inCalendar('islamic-umalqura', date);
    if ((islam.month === '10' && islam.day <= 2) || (islam.month === '12' && islam.day >= 10 && islam.day <= 11)) return 'eid';
    if (day === 422) return 'earth';
    if (land === 'MX' && day === 510) return 'mother';
    if (m === 5 && week === 0 && d >= 8 && d <= 14 && !['GB', 'IE', 'FR', 'SE', 'PL', 'ES', 'PT', 'HU', 'LT', 'NO', 'MX', 'AR', 'KR'].includes(land)) return 'mother'; // these have another day
    if (day === 623 || day === 624) return 'midsummer';
    if (day === 1031) return 'halloween';
    if (day === 1101 || day === 1102) return 'muertos';
    if (day === DIWALI[y]) return 'diwali';
    if (land === 'US' && m === 11 && week === 4 && d >= 22 && d <= 28) return 'thanks';
    for (const year of [y, y - 1]) { const k = Math.round((new Date(y, m - 1, d) - hanukkah(year)) / 864e5); if (k >= 0 && k < 8) return 'hanukkah'; }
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
  let W = 0, H = 0, still = () => false, name = null, event = null, asked = 'auto', known = '', drop = () => {}, changed = () => {};
  let weather = { kind: 'clear', force: 0, wind: 0 }, sun = null, south = false;
  let land = Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Riga' ? 'LV' : null;
  let keep = [], ball = { x: 0, y: 0, r: 0, night: false, home: { x: 0, y: 0 } };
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
    const today = `${asked} ${land} ${clock().toDateString()}`;
    if (today === known) return;
    known = today;
    name = asked === 'auto' ? eventOf(clock(), land) : asked;
    if (name === 'nation') { const [, colours, up] = LANDS[land] ?? LANDS.LV; event = { dot: 'flag', colours, up }; } else event = EVENTS[name] ?? null;
    changed(true);
  }
  /** Seconds since the last New Year, or, in December, below zero until the next. By the visitor's own clock. */
  function sinceNewYear() {
    const now = clock(), y = now.getFullYear() + (now.getMonth() === 11 ? 1 : 0);
    return (now - new Date(y, 0, 1)) / 1000;
  }
  /*
   * Seconds of the show. Before midnight it is the time left, below zero. After midnight it runs from 00:00; who
   * opens the page (or wakes the laptop) in the first quarter of an hour still gets the whole show from the start.
   */
  let started = null, before = null;
  function showTime() {
    if (name !== 'newyear') return null;
    const t = sinceNewYear(), now = performance.now() / 1000;
    if (t < 0) { started = null; before = { t, now }; return t; }
    if (started === null && document.hidden) return 1e9; // nobody is looking: the show waits
    if (started === null) {
      const live = before && t < 2 && now - before.now < 2;
      if (!live && t >= 900) started = now - t; else { started = now - (live ? t : 0); if (!live && !still()) fireworks.salute(now + 1.1); }
    }
    return now - started;
  }
  /** What stands in the pattern in place of names: the time left on 31 December, the new year on 1 January. */
  function word() {
    const t = showTime();
    if (t === null) return null;
    if (t >= 0) return t > 7.5 || still() ? String(clock().getFullYear()) : null;
    const left = Math.ceil(-t), two = (n) => String(n).padStart(2, '0');
    return left > 86399 || left <= 60 ? null : `${two(Math.floor(left / 3600))}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
  }

  /** The hour the colours should show: the visitor's own sunrise is always at 6:30 and sunset at 18:42. */
  function hourOf(date) {
    const h = date.getHours() + date.getMinutes() / 60;
    if (!sun) return h;
    // Where the sun does not set (or rise) it goes round once a day all the same.
    if (sun.always === 'day') return 6.5 + (h / 24) * 12.2;
    if (sun.always === 'night') return (18.7 + (((h + 12) % 24) / 24) * 11.8) % 24;
    const since = (h - sun.up + 24) % 24;
    return since < sun.len ? 6.5 + (since / sun.len) * 12.2 : (18.7 + ((since - sun.len) / (24 - sun.len)) * 11.8) % 24;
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
  /**
   * As big as the room between the links allows. It comes in from the left edge, stands in the middle at midday
   * and at midnight, and leaves on the right.
   */
  function place(hour) {
    const night = hour < 6.5 || hour >= 18.7, way = night ? ((hour - 18.7 + 24) % 24) / 11.8 : (hour - 6.5) / 12.2;
    const high = keep.length > 1 ? keep[0].y + keep[0].R * 1.35 : H * 0.2, low = keep.length > 1 ? keep[keep.length - 1].y - keep[keep.length - 1].R * 1.9 : H * 0.85;
    const r = Math.max(60, Math.min((low - high) / 2, W * 0.43));
    ball = { night, r, low: Math.abs(2 * way - 1) ** 2.2, x: -r * 0.72 + (W + r * 1.44) * way, y: (high + low) / 2 + (1 - Math.sin(way * Math.PI)) * r * 0.22 };
    ball.home = { x: ball.x, y: ball.y };
    aim();
    return ball;
  }
  /** For the last ten minutes of the year the moon comes to the middle of the page, behind the countdown. */
  function aim() {
    const t = name === 'newyear' ? sinceNewYear() : null, ease = (k) => { const v = Math.max(0, Math.min(1, k)); return v * v * (3 - 2 * v); };
    const k = t === null || !ball.night ? 0 : t < 0 ? ease((t + 600) / 590) : 1 - ease((t - 600) / 600);
    ball.x = ball.home.x + (W / 2 - ball.home.x) * k; ball.y = ball.home.y + (middle() - ball.home.y) * k;
  }
  const middle = () => (keep.length > 1 ? (keep[0].y + keep[keep.length - 1].y) / 2 : H / 2);
  /** Tonight's moon: how far it is from the sun (0 new, half a turn full). Meeus' short series, good to about 1 %. */
  function moonAngle() {
    const T = (clock().getTime() / 864e5 + 2440587.5 - 2451545) / 36525, rad = Math.PI / 180;
    const D = (297.8501921 + 445267.1114034 * T) * rad, M = (357.5291092 + 35999.0502909 * T) * rad, N = (134.9633964 + 477198.8675055 * T) * rad;
    const e = D + (6.289 * Math.sin(N) - 2.1 * Math.sin(M) + 1.274 * Math.sin(2 * D - N) + 0.658 * Math.sin(2 * D) + 0.214 * Math.sin(2 * N) + 0.11 * Math.sin(D)) * rad;
    return ((e % TAU) + TAU) % TAU;
  }
  /** The lit part, with the centre at 0,0. `more` moves the edge between light and dark a little. */
  function litPath(r, more = 0) {
    const p = new Path2D();
    if (!ball.night) { p.arc(0, 0, r, 0, TAU); return p; }
    const angle = moonAngle(), k = Math.max(-1, Math.min(1, Math.cos(angle) + more));
    p.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); p.ellipse(0, 0, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0);
    if ((angle < Math.PI) !== south) return p; // growing: lit on the right, seen from the north
    const turned = new Path2D(); turned.addPath(p, new DOMMatrix([-1, 0, 0, 1, 0, 0]));
    return turned;
  }
  function drawBall(ctx, r, paint) {
    const { night } = ball, lit = night ? (1 - Math.cos(moonAngle())) / 2 : 1;
    const halo = ctx.createRadialGradient(0, 0, r * 0.9, 0, 0, r * GLOWS);
    halo.addColorStop(0, paint.sun(0.05 + 0.2 * lit)); halo.addColorStop(0.35, paint.sun(0.02 + 0.07 * lit)); halo.addColorStop(1, paint.sun(0));
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, 0, r * GLOWS, 0, TAU); ctx.arc(0, 0, r, 0, TAU, true); ctx.fill();
    // Light in the middle, a little warmer towards the edge, like a real ball of light.
    const face = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    face.addColorStop(0, paint.pale(0.86)); face.addColorStop(0.72, paint.pale(0.6)); face.addColorStop(1, paint.pale(0.24));
    if (night) {
      // The dark side is just visible, and the light ends softly where it really ends tonight.
      ctx.fillStyle = paint.sun(0.07); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.fillStyle = face;
      const soft = 9;
      for (let i = 0; i < soft; i++) { ctx.globalAlpha = 1 / (soft - i); ctx.fill(litPath(r, (soft / 2 - i) * -0.012)); }
      ctx.globalAlpha = 1;
    } else { ctx.fillStyle = face; ctx.fill(litPath(r)); }
  }

  const GLOWS = 1.75, disc = document.createElement('canvas'), dtx = disc.getContext('2d');
  let painted = '';
  const seen = () => ({ clear: 0.94, cloud: 0.8, snow: 0.3, fog: 0.24 })[weather.kind] ?? 0.16;
  /** Letters that stand on the bright ball turn dark. Called while only the letters can be coloured. */
  function shade(ctx, paint) {
    aim();
    if (seen() < 0.5) return;
    ctx.save(); ctx.translate(ball.x, ball.y); ctx.fillStyle = paint.ground; ctx.globalAlpha = 0.9;
    ctx.fill(litPath(ball.r)); ctx.restore();
  }
  /** Behind the letters, before the page colour goes under everything. */
  function behind(ctx, paint, time) {
    ctx.globalCompositeOperation = 'destination-over';
    ctx.globalAlpha = seen();
    // Painted once and kept: under the letters everything has to go down in one piece.
    const size = Math.ceil(ball.r * 2 * GLOWS), scale = Math.min(devicePixelRatio || 1, 1.5), key = `${size} ${scale} ${ball.night} ${south} ${ball.night ? moonAngle().toFixed(2) : ''} ${paint.sun(1)} ${paint.pale(0.5)}`;
    if (key !== painted) {
      painted = key;
      const px = Math.round(size * scale);
      if (disc.width !== px || disc.height !== px) disc.width = disc.height = px; else { dtx.setTransform(1, 0, 0, 1, 0, 0); dtx.clearRect(0, 0, px, px); }
      dtx.setTransform(scale, 0, 0, scale, (size / 2) * scale, (size / 2) * scale);
      drawBall(dtx, ball.r, paint);
    }
    ctx.drawImage(disc, ball.x - size / 2, ball.y - size / 2, size, size);
    if (ball.night) {
      ctx.fillStyle = '#fff';
      for (const { x: sx, y: sy, ...s } of stars) {
        s.x = sx * W; s.y = sy * H;
        if ((s.x - ball.x) ** 2 + (s.y - ball.y) ** 2 < (ball.r * 1.04) ** 2) continue; // no stars in front of the moon
        // Mostly quiet; now and then one of them lights up.
        const wink = still() ? 0 : Math.max(0, Math.sin(time * s.s + s.t)) ** 24;
        ctx.globalAlpha = Math.min(1, seen()) * (0.22 + 0.7 * wink);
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
    const spark = event.dot === 'spark', round = spark ? 7 + 6 * scatter(id + 0.7) : 13 + 9 * scatter(id + 0.7), stay = spark ? 0.5 : round * 0.52, turn = spark ? 0.55 : 0.9;
    const t = (time + scatter(id + 0.25) * round) % round, ease = (k) => { const v = Math.max(0, Math.min(1, k)); return v * v * (3 - 2 * v); };
    return ease(t / turn) * (1 - ease((t - turn - stay) / (turn * 1.5)));
  }
  function drawDots(ctx, time) {
    if (!event) return;
    for (const { x, y, r: full, id, m } of dots) {
      if (m < 0.01) continue;
      // Light first, then the new shape grows out of it.
      const shine = still() ? 0 : 4 * m * (1 - m), r = full * (0.35 + 0.65 * m + 0.3 * shine * m);
      if (shine > 0.03) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, full * 6);
        g.addColorStop(0, `rgb(255 250 235 / ${0.75 * shine})`); g.addColorStop(0.25, `rgb(255 244 220 / ${0.22 * shine})`); g.addColorStop(1, 'rgb(255 244 220 / 0)');
        ctx.fillStyle = g; ctx.fillRect(x - full * 6, y - full * 6, full * 12, full * 12);
      }
      const pick = Math.floor(scatter(id + 0.5) * event.colours.length), phase = scatter(id + 0.25) * TAU, beat = still() ? 0.8 : 0.5 + 0.5 * Math.sin(time * 1.3 + phase);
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
          const a = (i * TAU) / 48 + m * 0.25, k = (i % 12) / 6, point = full * (0.42 + 3.6 * Math.abs(1 - k) ** 5);
          ctx.lineTo(Math.cos(a) * (full * (1 - m) + point * m), Math.sin(a) * (full * (1 - m) + point * m));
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

  // ---- The night of the year ----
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
    const evening = name === 'nation' && clock().getHours() >= 21;
    if (t === null || t >= 0 || t < -1.2) fireworks.conduct(t ?? -1e9, t !== null ? sinceNewYear() : -1e9, evening);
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
    dots, special, morph, layout, place, tint, hourOf, setWeather, setDay, tap, behind, shade, light: fireworks.light, drawDots, drawWeather, drawFire, word, clock, eventOf, moonAngle, sinceNewYear, showTime, middle, easter,
    listen: (onDrop, onChange) => { drop = onDrop; changed = onChange; fireworks.listen(onDrop); }, get event() { return event; }, get name() { return name; },
  };
})();
