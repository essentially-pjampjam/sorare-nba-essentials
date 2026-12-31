/*
 * Everything around the letters: holidays, the weather, the ball that is the sun by day and the moon by night,
 * and the big hoop in front. name.js draws the letters and calls this in between.
 */
const scene = (() => {
  const TAU = Math.PI * 2, any = (list) => list[Math.floor(Math.random() * list.length)], between = (a, b) => a + (b - a) * Math.random();

  // ---- Holidays: each one has its own dot on the j. ----
  const EVENTS = {
    newyear: { dot: 'spark', colours: ['#ffe08a', '#fff4cf', '#ffd0f0'], text: 'Happy New Year' },
    christmas: { dot: 'bulb', colours: ['#ff5a52', '#ffd257', '#5fd38a', '#6db7ff'], text: 'Merry Christmas' },
    valentine: { dot: 'heart', colours: ['#ff6f91', '#ff9ab0', '#ffd0da'], text: 'Happy Valentine\'s Day', tint: [255, 120, 150] },
    easter: { dot: 'egg', colours: ['#ffc6e0', '#c9e7ff', '#fff0a8', '#c8f2cf', '#e0cffc'], text: 'Happy Easter', tint: [220, 235, 170] },
    midsummer: { dot: 'daisy', colours: ['#ffffff'], text: 'Happy Midsummer', tint: [250, 214, 120] },
    halloween: { dot: 'eyes', colours: ['#ffb02e'], text: 'Happy Halloween', tint: [255, 128, 32] },
    latvia: { dot: 'flag', colours: ['#a4343a'], text: 'Daudz laimes, Latvija', tint: [210, 60, 75] },
  };
  /** Easter Sunday (Gregorian computus). */
  function easter(year) {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = b >> 2, e = b % 4;
    const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 19 * l) / 433), n = h + l - 7 * m + 90;
    const month = Math.floor(n / 25);
    return new Date(year, month - 1, (n + 33 * month + 19) % 32);
  }
  function eventOf(date) {
    const day = (date.getMonth() + 1) * 100 + date.getDate();
    if (day >= 1231 || day === 101) return 'newyear';
    if (day >= 1218 && day <= 1230) return 'christmas';
    if (day === 214) return 'valentine';
    if (day === 623 || day === 624) return 'midsummer';
    if (day >= 1029 && day <= 1031) return 'halloween';
    if (day === 1118 && Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Riga') return 'latvia';
    const days = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - easter(date.getFullYear())) / 864e5);
    return days >= -2 && days <= 1 ? 'easter' : null;
  }

  // ---- State ----
  let W = 0, H = 0, u = 16, still = false, name = null, event = null, drop = () => {};
  let weather = { kind: 'clear', force: 0, wind: 0 }, sun = null;
  let shape = null, hoop = null, ball = { x: 0, y: 0, r: 0, night: false }, shot = null, keep = [], swish = 0, shots = 0;
  let flakes = [], stars = [], fire = [], sparks = [], flash = 0, bolt = null, nextBolt = 5, nextFire = 1.5, wet = 0, party = 0;
  const greet = document.querySelector('.greet'), credit = document.querySelector('.credit');

  /** WMO weather codes, as Open-Meteo gives them. */
  function fromCode(code) {
    if (code >= 95) return ['thunder', 1];
    if ([71, 73, 75, 77, 85, 86].includes(code)) return ['snow', { 71: 0.4, 73: 0.7, 75: 1, 77: 0.4, 85: 0.5, 86: 1 }[code]];
    if (code >= 51) return ['rain', { 51: 0.2, 53: 0.3, 55: 0.45, 56: 0.25, 57: 0.45, 61: 0.45, 63: 0.7, 65: 1, 66: 0.45, 67: 1, 80: 0.45, 81: 0.75, 82: 1 }[code] ?? 0.5];
    if (code === 45 || code === 48) return ['fog', 1];
    if (code === 2) return ['cloud', 0.5];
    return code === 3 ? ['cloud', 1] : ['clear', 0];
  }
  /** What the server said, or what the test page asks for. */
  function setWeather(w) {
    const [kind, force] = typeof w.code === 'number' ? fromCode(w.code) : [w.kind, w.kind === 'clear' ? 0 : 0.8];
    weather = { kind, force, wind: Math.max(-60, Math.min(60, w.wind ?? 12)) };
    sun = w.sunrise < w.sunset - 1 ? { up: w.sunrise, down: w.sunset } : null;
    flakes = [];
    if (credit) credit.hidden = typeof w.code !== 'number';
  }
  function setDay(wish) {
    name = wish && wish !== 'auto' ? wish : eventOf(new Date());
    event = EVENTS[name] ?? null;
    tell();
  }
  function tell() {
    if (!greet) return;
    let text = event?.text ?? '';
    const now = new Date();
    if (name === 'newyear' && now.getMonth() === 11) {
      const left = Math.max(0, Math.floor((new Date(now.getFullYear() + 1, 0, 1) - now) / 1000));
      const two = (n) => String(n).padStart(2, '0');
      text = `${now.getFullYear() + 1} in ${Math.floor(left / 3600)}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
    }
    if (greet.textContent !== text) {
      // Midnight: the clock turns into the greeting, with everything we have.
      if (/ in 0:00:0/.test(greet.textContent) && text === EVENTS.newyear.text) party = 20;
      greet.textContent = text;
    }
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
    let out = c;
    if (event?.tint) out = out.map((v, i) => (i < 2 ? pull(v, event.tint.map((t) => t * 0.2), 0.45) : pull(v, event.tint.map((t) => t * [0, 0, 1, 0.8, 0.45, 1][i]), 0.6)));
    const dull = { cloud: 0.35, rain: 0.42, thunder: 0.55, fog: 0.5, snow: 0.3 }[weather.kind] ?? 0;
    if (dull) out = out.map((v, i) => { const g = 0.3 * v[0] + 0.55 * v[1] + 0.15 * v[2]; return pull(v, [g * 0.94, g * 0.99, g * 1.08], dull * (i < 2 ? 0.8 : 0.7)).map((n) => n * (weather.kind === 'thunder' ? 0.82 : 0.94)); });
    return out;
  }

  // ---- The hoop and the trees ----
  function layout(w, h, unit, frozen, links) {
    keep = links;
    W = w; H = h; u = unit; still = frozen;
    const s = Math.min(W * 0.52, H * 0.46, 460), x = W * (W < 600 ? 0.7 : 0.8), y = H * (W < 600 ? 0.44 : 0.36);
    hoop = { x, y, w: s, h: s * 0.64, rim: { x, y: y + s * 0.27, r: s * 0.17 }, net: s * 0.25 };
    // Pines: tall at the sides, low behind the links. The same ones every time.
    shape = new Path2D();
    let seed = 7;
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const ground = (px) => H * (1 - 0.055 - 0.05 * (Math.abs(px / W - 0.5) * 2) ** 2 - 0.012 * Math.sin((px / W) * 9));
    shape.moveTo(-10, H + 10);
    for (let px = -20; px <= W + 20; px += 20) shape.lineTo(px, ground(px));
    shape.lineTo(W + 20, H + 10); shape.closePath();
    const size = Math.min(W * 0.2, H * 0.16);
    for (let px = -10; px < W + size * 0.2; px += size * (0.16 + 0.16 * next())) {
      const side = Math.abs(px / W - 0.5) * 2, t = size * (0.25 + 0.85 * Math.max(0, side - 0.42) * 1.5) * (0.65 + 0.6 * next());
      if (side < 0.42 && next() < 0.5) continue;
      const base = ground(px) + 3, half = t * 0.24;
      shape.moveTo(px, base - t);
      for (let i = 1; i <= 4; i++) { shape.lineTo(px + (half * i) / 4 + half * 0.15, base - t + (t * i) / 4); shape.lineTo(px + (half * i) / 4 - half * 0.12, base - t + (t * i) / 4); }
      for (let i = 4; i >= 1; i--) { shape.lineTo(px - (half * i) / 4 + half * 0.12, base - t + (t * i) / 4); shape.lineTo(px - (half * i) / 4 - half * 0.15, base - t + (t * i) / 4); }
      shape.closePath();
    }
    stars = Array.from({ length: Math.round((W * H) / 14000) }, () => ({ x: Math.random() * W, y: Math.random() * H * 0.8, r: between(0.5, 1.5), t: Math.random() * TAU }));
    flakes = [];
  }
  /** Moves a ball aside so that it is never behind or on the white words of a link. */
  function around(b, r) {
    for (const t of keep) {
      const qx = b.x - Math.max(t.x - t.half, Math.min(t.x + t.half, b.x)), qy = b.y - t.y, d = Math.hypot(qx, qy) || 1, room = t.R + r * 1.25;
      if (d < room) { b.x += (qx / d) * (room - d); b.y += (qy / d) * (room - d); }
    }
  }
  /** Where the ball is: rises on the left, and drops into the hoop at sunset. */
  function place(hour) {
    const night = hour < 6.5 || hour >= 18.7, way = night ? ((hour - 18.7 + 24) % 24) / 11.8 : (hour - 6.5) / 12.2;
    const from = { x: W * 0.06, y: H * 0.8 }, to = { x: hoop.rim.x, y: hoop.rim.y - hoop.w * 0.02 }, top = { x: W * 0.36, y: -H * 0.42 };
    const a = 1 - way;
    ball = { night, way, r: hoop.w * 0.115, x: a * a * from.x + 2 * a * way * top.x + way * way * to.x, y: a * a * from.y + 2 * a * way * top.y + way * way * to.y };
    around(ball, ball.r);
    return ball;
  }
  const moonAge = () => (((Date.now() / 864e5 - 10962.76) % 29.530589) + 29.530589) % 29.530589 / 29.530589;

  function drawBall(ctx, x, y, r, turn, paint) {
    ctx.save();
    ctx.translate(x, y);
    const { night } = ball;
    const halo = ctx.createRadialGradient(0, 0, r * 0.8, 0, 0, r * 3.2);
    halo.addColorStop(0, paint.sun(0.3)); halo.addColorStop(1, paint.sun(0));
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, 0, r * 3.2, 0, TAU); ctx.fill();
    ctx.fillStyle = paint.sun(night ? 0.9 : 0.95);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    ctx.clip();
    ctx.rotate(turn);
    ctx.strokeStyle = paint.dark(night ? 0.22 : 0.4); ctx.lineWidth = r * 0.09;
    ctx.beginPath();
    ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.moveTo(0, -r); ctx.lineTo(0, r);
    ctx.moveTo(-r * 0.72, -r); ctx.quadraticCurveTo(-r * 0.12, 0, -r * 0.72, r);
    ctx.moveTo(r * 0.72, -r); ctx.quadraticCurveTo(r * 0.12, 0, r * 0.72, r);
    ctx.stroke();
    if (night) {
      // Tonight's real phase: the shadow is as wide as on the sky.
      ctx.rotate(-turn);
      const age = moonAge(), k = Math.cos(age * TAU), side = age < 0.5 ? -1 : 1;
      ctx.fillStyle = paint.dark(0.72);
      ctx.beginPath(); ctx.arc(0, 0, r * 1.02, -Math.PI / 2, Math.PI / 2, side < 0);
      ctx.ellipse(0, 0, Math.abs(k) * r * 1.02, r * 1.02, 0, Math.PI / 2, -Math.PI / 2, (k > 0) === (side < 0));
      ctx.fill();
    }
    ctx.restore();
  }

  const disc = document.createElement('canvas'), dtx = disc.getContext('2d');
  /** Behind the letters, before the page colour goes under everything. */
  function behind(ctx, paint, time) {
    ctx.globalCompositeOperation = 'destination-over';
    const seen = weather.kind === 'clear' ? 1 : weather.kind === 'cloud' ? 0.55 : weather.kind === 'snow' ? 0.4 : 0.15;
    ctx.globalAlpha = seen;
    if (!shot) {
      // Painted on its own first: under the letters everything has to go down in one piece.
      const size = Math.ceil(ball.r * 6.4), scale = Math.min(devicePixelRatio || 1, 2);
      if (disc.height !== size * scale) disc.width = disc.height = size * scale;
      dtx.setTransform(scale, 0, 0, scale, 0, 0);
      dtx.clearRect(0, 0, size, size);
      drawBall(dtx, size / 2, size / 2, ball.r, still ? 0.3 : time * 0.12, paint);
      ctx.drawImage(disc, ball.x - size / 2, ball.y - size / 2, size, size);
    }
    if (ball.night) {
      ctx.fillStyle = '#fff';
      for (const s of stars) { ctx.globalAlpha = seen * (0.35 + 0.3 * Math.sin(time * 0.9 + s.t)); ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  /** The dot of a j on a holiday. */
  const dots = [];
  function drawDots(ctx, time) {
    if (!event) return;
    for (const { x, y, r, k } of dots) {
      const colour = event.colours[k % event.colours.length], beat = still ? 0.8 : 0.5 + 0.5 * Math.sin(time * 1.6 + k * 1.9);
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = colour;
      ctx.beginPath();
      if (event.dot === 'bulb') {
        ctx.globalAlpha = 0.16 + 0.2 * beat; ctx.arc(0, 0, r * 2.6, 0, TAU); ctx.fill();
        ctx.globalAlpha = 0.65 + 0.35 * beat; ctx.beginPath(); ctx.arc(0, 0, r * 1.25, 0, TAU);
      } else if (event.dot === 'spark') {
        const s = r * (1.5 + 1.1 * beat);
        for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8, d = i % 2 ? s * 0.28 : s; ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d); }
      } else if (event.dot === 'heart') {
        const s = r * (1.5 + 0.18 * beat);
        ctx.moveTo(0, s); ctx.bezierCurveTo(-s * 1.7, -s * 0.2, -s * 0.8, -s * 1.3, 0, -s * 0.4); ctx.bezierCurveTo(s * 0.8, -s * 1.3, s * 1.7, -s * 0.2, 0, s);
      } else if (event.dot === 'egg') {
        ctx.rotate(((k * 37) % 50 - 25) / 60); ctx.ellipse(0, 0, r * 1.2, r * 1.6, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgb(255 255 255 / .75)'; ctx.beginPath(); ctx.rect(-r * 1.12, -r * 0.3, r * 2.24, r * 0.5);
      } else if (event.dot === 'daisy') {
        for (let i = 0; i < 6; i++) { const a = (i * TAU) / 6 + k; ctx.moveTo(Math.cos(a) * r * 1.9, Math.sin(a) * r * 1.9); ctx.arc(Math.cos(a) * r * 1.15, Math.sin(a) * r * 1.15, r * 0.75, 0, TAU); }
        ctx.fill(); ctx.fillStyle = '#ffc531'; ctx.beginPath(); ctx.arc(0, 0, r * 0.75, 0, TAU);
      } else if (event.dot === 'eyes') {
        const open = !still && Math.sin(time * 0.7 + k * 2.3) > 0.96 ? 0.1 : 1;
        for (const s of [-1, 1]) { ctx.moveTo(s * r * 1.05 + r * 0.8, 0); ctx.ellipse(s * r * 1.05, 0, r * 0.8, r * 1.05 * open, 0, 0, TAU); }
        ctx.fill(); ctx.fillStyle = '#1a0d05'; ctx.beginPath();
        if (open === 1) for (const s of [-1, 1]) ctx.ellipse(s * r * 1.05, 0, r * 0.22, r * 0.8, 0, 0, TAU);
      } else {
        ctx.arc(0, 0, r * 1.45, 0, TAU); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.rect(-r * 1.42, -r * 0.28, r * 2.84, r * 0.56);
      }
      ctx.fill();
      ctx.restore();
    }
  }

  function drawHoop(ctx, paint, time) {
    const { x, y, w, h, rim, net } = hoop;
    ctx.fillStyle = ctx.strokeStyle = paint.dark(1);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.6;
    // Drawn as one shape, so that nothing is darker where parts overlap.
    const all = new Path2D(shape);
    all.rect(x - w * 0.035, y + h * 0.5 - 1, w * 0.07, H - y);
    ctx.fill(all);
    ctx.globalAlpha = 0.34;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, w * 0.035); ctx.fill();
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = w * 0.03;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, w * 0.035); ctx.stroke();
    ctx.lineWidth = w * 0.022;
    ctx.strokeRect(x - w * 0.14, y - h * 0.08, w * 0.28, h * 0.36);
    // Net: it swings when a ball goes through.
    const sway = Math.sin(time * 16) * swish * w * 0.03, long = net * (1 + 0.18 * swish);
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = Math.max(1, w * 0.008);
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = -1 + i / 3;
      for (const lean of [-1, 1]) {
        const b = Math.max(-1, Math.min(1, a + lean * 0.62));
        ctx.moveTo(rim.x + a * rim.r, rim.y); ctx.quadraticCurveTo(rim.x + (a + b) * 0.41 * rim.r, rim.y + long * 0.55, rim.x + b * rim.r * 0.56 + sway, rim.y + long);
      }
    }
    ctx.stroke();
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = w * 0.024;
    ctx.beginPath(); ctx.ellipse(rim.x, rim.y, rim.r, rim.r * 0.2, 0, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 1;
    if (weather.kind === 'snow') {
      ctx.fillStyle = 'rgb(240 246 255 / .8)';
      ctx.beginPath(); ctx.moveTo(x - w * 0.51, y - h / 2);
      for (let i = 0; i <= 10; i++) ctx.lineTo(x - w * 0.51 + (w * 1.02 * i) / 10, y - h / 2 - w * (0.022 + 0.014 * Math.sin(i * 1.7)));
      ctx.lineTo(x + w * 0.51, y - h / 2); ctx.fill();
    }
    if (name === 'christmas') {
      // A string of lights along the board.
      for (let i = 0; i <= 12; i++) {
        const k = i / 12, px = x - w / 2 + w * k, py = y - h / 2 + Math.abs(Math.sin(k * Math.PI * 3)) * h * 0.09;
        ctx.fillStyle = event.colours[i % 4]; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(time * 1.5 + i * 1.7);
        ctx.beginPath(); ctx.arc(px, py, w * 0.016, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (name === 'halloween') {
      ctx.fillStyle = paint.dark(0.85);
      for (let i = 0; i < 4; i++) {
        const s = w * (0.09 + 0.03 * i), bx = ((time * (26 + i * 9) + i * W * 0.31) % (W + 200)) - 100, by = H * (0.2 + 0.13 * i) + Math.sin(time * 1.3 + i) * 26, f = Math.sin(time * 9 + i) * 0.4;
        ctx.beginPath(); ctx.moveTo(bx, by + s * 0.2);
        for (const d of [1, -1]) { ctx.quadraticCurveTo(bx + d * s * 0.3, by - s * (0.3 + f), bx + d * s, by - s * (0.25 + f)); ctx.quadraticCurveTo(bx + d * s * 0.7, by + s * 0.1, bx, by + s * 0.2); }
        ctx.fill();
      }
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
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r), tone = fog ? '205 214 226' : '8 10 18', a = fog ? 0.2 : 0.3 * force;
        g.addColorStop(0, `rgb(${tone} / ${a})`); g.addColorStop(1, `rgb(${tone} / 0)`);
        ctx.save(); ctx.translate(x, y); ctx.scale(1, fog ? 0.3 : 0.45); ctx.fillStyle = g;
        ctx.fillRect(-r, -r, 2 * r, 2 * r); ctx.restore();
      }
    }
    if (still) return;
    if (kind === 'rain' || kind === 'thunder') {
      const n = Math.round(Math.min(260, (W * H) / 5500) * force);
      while (flakes.length < n) flakes.push({ x: Math.random(), y: Math.random(), z: between(0.6, 1.3) });
      const lean = wind * 0.006;
      ctx.strokeStyle = 'rgb(214 230 255 / .46)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const f of flakes) {
        f.y += (dt * f.z * 1050) / H;
        f.x += (dt * f.z * 1050 * lean) / W;
        if (f.y > 1.05) { f.y = -0.05; f.x = Math.random() * 1.2 - 0.1; f.z = between(0.6, 1.3); }
        const long = 34 * f.z, x = f.x * W, y = f.y * H;
        ctx.moveTo(x, y); ctx.lineTo(x - long * lean, y - long);
      }
      ctx.stroke();
      // Some drops land in the letters.
      wet -= dt * force;
      if (wet < 0) { wet = 0.35; drop(Math.random() * W, Math.random() * H, 0.35); }
    }
    if (kind === 'snow') {
      const n = Math.round(Math.min(190, (W * H) / 7500) * force);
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
        drop(...points.at(-1), 0.9);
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

  // ---- Fireworks, for New Year's Eve and for those who find the secrets ----
  const GLOW = ['#ffd76a', '#ff7ab8', '#7de3ff', '#b69bff', '#8df0a8', '#ffa36b'];
  const rocket = (x = between(0.12, 0.88) * W, y = between(0.14, 0.5) * H) => { if (fire.length < 6) fire.push({ x, y0: H, y, t: 0 }); };
  function burst(x, y, n = 46, colour = any(GLOW)) {
    const speed = between(0.75, 1.15) * Math.min(W, H, 800) * 0.68;
    for (let i = 0; i < n && sparks.length < 420; i++) {
      const a = (i / n) * TAU, v = speed * between(0.8, 1);
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, fade: between(0.55, 0.8), colour });
    }
    drop(x, y, 0.8);
  }
  function drawFire(ctx, dt, hour) {
    if (still) return;
    party = Math.max(0, party - dt);
    if (party > 0 || (name === 'newyear' && (hour >= 17.5 || hour < 4))) {
      nextFire -= dt;
      if (nextFire < 0) { rocket(); nextFire = party > 0 ? between(0.25, 0.6) : between(1.6, 4.2); }
    }
    ctx.lineCap = 'round';
    for (let i = fire.length - 1; i >= 0; i--) {
      const f = fire[i];
      f.t += dt / 0.95;
      const k = 1 - (1 - Math.min(1, f.t)) ** 2, y = f.y0 + (f.y - f.y0) * k;
      ctx.strokeStyle = 'rgb(255 232 190 / .7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(f.x, y); ctx.lineTo(f.x, y + 22 * (1 - k) + 4); ctx.stroke();
      if (f.t >= 1) { fire.splice(i, 1); burst(f.x, f.y); }
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i], slow = Math.exp(-dt * 1.9);
      s.vx *= slow; s.vy = s.vy * slow + 62 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt * s.fade;
      if (s.life <= 0) { sparks[i] = sparks.at(-1); sparks.pop(); continue; }
      ctx.globalAlpha = Math.min(1, s.life * 1.5); ctx.strokeStyle = s.colour; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.075, s.y - s.vy * 0.075); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ---- Secrets ----
  /** A click on the sun or the moon: it is a ball, and it wants to go in. */
  function shoot(x, y) {
    if (still || shot || Math.hypot(x - ball.x, y - ball.y) > Math.max(ball.r * 1.15, 26)) return false;
    shot = { x: ball.x, y: ball.y, t: 0, in: false };
    return true;
  }
  function drawShot(ctx, dt, paint) {
    swish *= Math.exp(-dt * 2.2);
    if (!shot) return;
    shot.t += dt;
    const { rim, net } = hoop, fly = 0.95, k = shot.t / fly;
    let x, y, a = 1;
    if (k < 1) {
      const top = Math.min(shot.y, rim.y) - H * 0.42, b = 1 - k;
      x = shot.x + (rim.x - shot.x) * k; y = b * b * shot.y + 2 * b * k * top + k * k * rim.y;
    } else {
      const f = shot.t - fly;
      if (!shot.in) { shot.in = true; swish = 1; shots++; drop(rim.x, rim.y + net, 0.9); if (shots % 3 === 0) party = 5; else burst(rim.x, rim.y + net * 0.6, 26); }
      x = rim.x; y = rim.y + 260 * f + 900 * f * f; a = Math.max(0, 1 - f / 0.55);
    }
    ctx.globalAlpha = a;
    const r = Math.min(ball.r, rim.r * 0.8);
    const at = { x, y };
    if (k < 0.9) around(at, r);
    drawBall(ctx, at.x, at.y, r, shot.t * 7, paint);
    ctx.globalAlpha = 1;
    if (a === 0) shot = null;
  }
  let typed = '', taps = [];
  addEventListener('keydown', (e) => {
    if (e.key.length !== 1) return;
    typed = (typed + e.key.toLowerCase()).slice(-4);
    if (typed === 'pjam') party = 6;
  });
  /** Five quick taps do the same as typing pjam, for phones. */
  function tap() {
    const t = performance.now();
    taps = [...taps.filter((v) => t - v < 1600), t];
    if (taps.length >= 5) { party = 6; taps = []; }
  }

  setInterval(tell, 1000);
  return {
    dots, layout, place, tint, hourOf, setWeather, setDay, shoot, tap, behind, drawDots, drawHoop, drawWeather, drawFire, drawShot,
    onDrop: (f) => { drop = f; }, get event() { return event; },
  };
})();
