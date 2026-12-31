/*
 * Reads the days in events.js: says which event a day has, and when the next show starts. No page, no drawing,
 * so lab/check.mjs can test it.
 */
const days = (() => {
  const DAY = 864e5, NTH = { '1st': 1, '2nd': 2, '3rd': 3, '4th': 4, '5th': 5, last: 0 };
  const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const CALENDARS = { chinese: 'chinese', islamic: 'islamic-umalqura', hebrew: 'hebrew' };
  const ORTHODOX = ['GR', 'CY', 'UA', 'RO', 'BG', 'RS', 'MK', 'ME', 'GE', 'MD', 'BY', 'RU'];

  // Days are counted as whole numbers, so that summer time never moves one.
  const number = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / DAY);
  const ofDate = (date) => number(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const parts = (n) => { const d = new Date(n * DAY); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), week: d.getUTCDay() }; };

  /** Easter Sunday: the Gregorian computus, or the Julian one for Orthodox countries. */
  function easter(year, land) {
    if (ORTHODOX.includes(land)) {
      const a = year % 4, b = year % 7, c = year % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7, n = d + e + 114;
      return number(year, Math.floor(n / 31), (n % 31) + 1 + 13);
    }
    const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = b >> 2, e = b % 4;
    const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 19 * l) / 433), n = h + l - 7 * m + 90;
    const month = Math.floor(n / 25);
    return number(year, month, (n - 90 + 33 * month + 19) % 32);
  }

  const formats = {};
  /** "month-day" in another calendar, or nothing where the browser does not know it. */
  function inCalendar(name, n) {
    try {
      const format = formats[name] ??= new Intl.DateTimeFormat(`en-u-ca-${name}`, { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
      if (format.resolvedOptions().calendar !== name) return '';
      const all = format.formatToParts(new Date((n + 0.5) * DAY)), get = (type) => all.find((p) => p.type === type)?.value;
      return `${get('month')}-${get('day')}`.toLowerCase();
    } catch { return ''; }
  }

  // ---- Days that follow the moon, calculated, so that no list ever runs out ----
  const RAD = Math.PI / 180, sin = (deg) => Math.sin(deg * RAD), HOUR = 1 / 24;
  /** New moon k (k + 0.5: full moon) counted from January 2000, as days since 1970. Meeus, chapter 49: good to about two minutes. */
  function moon(k) {
    const T = k / 1236.85, E = 1 - 0.002516 * T, full = k % 1 !== 0;
    const M = 2.5534 + 29.1053567 * k, N = 201.5643 + 385.81693528 * k + 0.0107582 * T * T, F = 160.7108 + 390.67050284 * k - 0.0016118 * T * T, O = 124.7746 - 1.56375588 * k;
    let d = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T;
    d += full
      ? -0.40614 * sin(N) + 0.17302 * E * sin(M) + 0.01614 * sin(2 * N) + 0.01043 * sin(2 * F) + 0.00734 * E * sin(N - M) - 0.00515 * E * sin(N + M) + 0.00209 * E * E * sin(2 * M)
      : -0.4072 * sin(N) + 0.17241 * E * sin(M) + 0.01608 * sin(2 * N) + 0.01039 * sin(2 * F) + 0.00739 * E * sin(N - M) - 0.00514 * E * sin(N + M) + 0.00208 * E * E * sin(2 * M);
    d += -0.00111 * sin(N - 2 * F) - 0.00057 * sin(N + 2 * F) + 0.00056 * E * sin(2 * N + M) - 0.00042 * sin(3 * N) + 0.00042 * E * sin(M + 2 * F) + 0.00038 * E * sin(M - 2 * F) - 0.00024 * E * sin(2 * N - M) - 0.00017 * sin(O);
    d += 0.000325 * sin(299.77 + 0.107408 * k) + 0.000165 * sin(251.88 + 0.016321 * k) + 0.000164 * sin(251.83 + 26.651886 * k) + 0.000126 * sin(349.42 + 36.412478 * k) + 0.00011 * sin(84.66 + 18.206239 * k);
    return d - 2440587.5 - 0.0008; // minus the difference between astronomers' time and the clock
  }
  const moonNear = (n) => Math.round((n - 10962.6) / 29.530588861);
  /** Where the sun stands among the stars, in degrees, the way the calendars of India count. */
  function sunOfIndia(t) {
    const d = t - 10957.5, g = 357.529 + 0.98560028 * d;
    return ((280.459 + 0.98564736 * d + 1.915 * sin(g) + 0.02 * sin(2 * g) - 23.853 - (0.013969 * d) / 365.25) % 360 + 360) % 360;
  }
  /** The last day in India that had reached this hour before a moment. */
  const lastDay = (t, hour) => Math.floor(t + (5.5 - hour) * HOUR);
  /** The new moons from `from` to `to` (month, day) while the sun is in one sign. */
  function newMoons(year, from, to, sign) {
    const a = moonNear(number(year, ...from)), found = [];
    for (let k = a - 1; moon(k) < number(year, ...to); k++) if (moon(k) > number(year, ...from) && Math.floor(sunOfIndia(moon(k)) / 30) === sign) found.push(k);
    return found;
  }
  const kept = {}, keep = (name, find) => (year) => kept[name + year] ??= find(year);
  /** Days with a name of their own, for a year and a country. */
  const NAMED = {
    easter,
    // The evening with the new moon while the sun is in Libra.
    diwali: keep('diwali', (y) => lastDay(moon(newMoons(y, [10, 5], [11, 25], 6)[0]), 18.5)),
    // The day after the evening with the full moon that follows the new moon in Aquarius.
    holi: keep('holi', (y) => lastDay(moon(newMoons(y, [2, 1], [3, 25], 10).at(-1) + 0.5), 17) + 1),
    // The browser knows the month; the day itself is the new moon in Beijing, sometimes minutes from midnight.
    lunar: keep('lunar', (y) => {
      for (let n = number(y, 1, 19); n < number(y, 2, 23); n++) if (inCalendar('chinese', n) === '1-1') return Math.floor(moon(moonNear(n)) + 8 * HOUR);
      return NaN;
    }),
  };

  const rules = {};
  /** A text such as "12-18 for 13 days" as { starts(day, country), long }. Throws when it cannot be read. */
  function read(text) {
    if (rules[text]) return rules[text];
    const whole = /^(.+?)(?: for (\d+) days?)?(?: from (\d{4}))?$/.exec(text.trim().toLowerCase());
    const rule = whole?.[1] ?? '', long = Number(whole?.[2] ?? 1), since = Number(whole?.[3] ?? 0);
    let starts = null, hit;
    if ((hit = /^(?:(\d{4})-)?(\d\d)-(\d\d)$/.exec(rule))) {
      const [y, m, d] = hit.slice(1).map(Number), check = parts(number(y || 2028, m, d));
      if (check.m === m && check.d === d) starts = (p) => p.m === m && p.d === d && (!y || p.y === y);
    } else if ((hit = /^([a-z]+)(?:([+-])(\d+))?$/.exec(rule)) && Object.hasOwn(NAMED, hit[1])) {
      const move = Number(hit[3] ?? 0) * (hit[2] === '-' ? -1 : 1), named = NAMED[hit[1]];
      starts = (p, n, land) => n === named(p.y, land) + move;
    } else if ((hit = /^(\w+) (\w{3})\w* of (\w{3})\w*$/.exec(rule)) && hit[1] in NTH && WEEK.includes(hit[2]) && MONTHS.includes(hit[3])) {
      const nth = NTH[hit[1]], week = WEEK.indexOf(hit[2]), month = MONTHS.indexOf(hit[3]) + 1;
      starts = (p, n) => p.m === month && p.week === week && (nth ? Math.ceil(p.d / 7) === nth : parts(n + 7).m !== month);
    } else if ((hit = /^(\w+) (\w+-\d+)$/.exec(rule)) && hit[1] in CALENDARS) {
      starts = (p, n) => inCalendar(CALENDARS[hit[1]], n) === hit[2];
    }
    if (!starts || long < 1) throw new Error(`Cannot read the day "${text}"`);
    return rules[text] = { long, starts: (n, land) => { const p = parts(n); return p.y >= since && starts(p, n, land); } };
  }

  const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
  const here = (o, land) => (!o.only || o.only.includes(land)) && !o.not?.includes(land);
  /** Is one of these days today? A mistake in one of them only switches that one off. */
  function matches(when, n, land) {
    return list(when).some((one) => {
      const { on, ...where } = typeof one === 'string' ? { on: one } : one;
      if (!here(where, land)) return false;
      try {
        const { long, starts } = read(on);
        for (let k = 0; k < long; k++) if (starts(n - k, land)) return true;
      } catch { /* lab/check.mjs tells about it */ }
      return false;
    });
  }
  /** The event of a day: the first one in the list that fits. */
  const eventOn = (events, date, land) => { const n = ofDate(date); return events.find((e) => here(e, land) && matches(e.when, n, land)) ?? null; };

  /** The projects that wear a party hat on a day. */
  const hatsOn = (events, date, land) => { const n = ofDate(date); return events.filter((e) => e.hat && here(e, land) && matches(e.when, n, land)); };

  /** Every start of the shows of an event from `from` to `to`, in milliseconds. */
  function starts(event, from, to, land) {
    const hit = /^(\d\d):(\d\d)( UTC)?$/.exec(event.show?.at ?? '00:00'), found = [];
    if (!event.show || !hit || !here(event, land)) return found;
    const [h, min] = [Number(hit[1]), Number(hit[2])];
    for (let n = Math.floor(from / DAY) - 1; n <= Math.floor(to / DAY) + 1; n++) {
      if (!matches(event.show.on, n, land)) continue;
      const p = parts(n), at = hit[3] ? Date.UTC(p.y, p.m - 1, p.d, h, min) : new Date(p.y, p.m - 1, p.d, h, min).getTime();
      if (at >= from && at <= to) found.push(at);
    }
    return found;
  }
  /** The show of this moment: from up to a day before it until its text goes away. The nearest one wins. */
  function showAt(events, now, land) {
    let best = null;
    for (const event of events) {
      for (const at of starts(event, now - (event.show?.stay ?? 24) * 36e5 + 1, now + (event.show?.before ?? 24) * 36e5, land)) if (!best || Math.abs(at - now) < Math.abs(best.at - now)) best = { event, at };
    }
    return best;
  }
  return { read, eventOn, hatsOn, starts, showAt, named: NAMED, parts, ofDate };
})();
