/**
 * pjampjam.com. Files are served as they are; only /sky runs code: it tells the page the weather where the visitor
 * roughly is. The place comes from Cloudflare (no permission question), is rounded to about 50 km, and
 * nothing about a visitor is kept: only the weather of an area, for a quarter of an hour.
 * The weather is what the nearest airport reports right now, from the public-domain feed of the US weather service.
 */
const RAD = Math.PI / 180;

/** Sunrise and sunset of today as times, or that it is always day or night there. */
export function sunTimes(lat, lon, now) {
  const day = Math.floor(now / 864e5 + 2440587.5 - 2451545 + 0.0008 + 0.5), noon = day - lon / 360;
  const M = (357.5291 + 0.98560028 * noon) % 360, C = 1.9148 * Math.sin(M * RAD) + 0.02 * Math.sin(2 * M * RAD);
  const L = (M + C + 282.9372) % 360, top = 2451545 + noon + 0.0053 * Math.sin(M * RAD) - 0.0069 * Math.sin(2 * L * RAD);
  const sin = Math.sin(L * RAD) * Math.sin(23.4397 * RAD), cos = Math.cos(Math.asin(sin));
  const h = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * sin) / (Math.cos(lat * RAD) * cos);
  if (h < -1 || h > 1) return { always: h < -1 ? 'day' : 'night' };
  const half = Math.acos(h) / RAD / 360, time = (jd) => Math.round((jd - 2440587.5) * 864e5);
  return { up: time(top - half), down: time(top + half) };
}

/** What an airport report means for the page. */
export function readReport({ wxString = '', cover = '', clouds = [], wdir, wspd }) {
  const wx = wxString ?? '', force = wx.includes('+') ? 1 : /(^|\s)-/.test(wx) ? 0.4 : 0.7;
  const speed = Number(wspd) * 1.852 || 0, wind = Number.isFinite(Number(wdir)) ? Math.round(-Math.sin(Number(wdir) * RAD) * speed) : 0;
  const covers = [cover, ...(clouds ?? []).map((c) => c.cover)];
  if (/(^|[\s+-])TS/.test(wx)) return { kind: 'thunder', force: 1, wind };
  if (/SN|SG|PL|IC/.test(wx)) return { kind: 'snow', force, wind };
  if (/RA|GR|GS|UP/.test(wx)) return { kind: 'rain', force, wind };
  if (/DZ/.test(wx)) return { kind: 'rain', force: 0.25, wind };
  if (/(^|\s|FZ)FG/.test(wx)) return { kind: 'fog', force: 1, wind };
  if (covers.includes('OVC') || covers.includes('OVX')) return { kind: 'cloud', force: 1, wind };
  return covers.includes('BKN') ? { kind: 'cloud', force: 0.6, wind } : { kind: 'clear', force: 0, wind };
}

async function nearest(lat, lon) {
  const box = [Math.max(-90, lat - 2.5), Math.max(-180, lon - 4), Math.min(90, lat + 2.5), Math.min(180, lon + 4)].map((v) => v.toFixed(1)).join(',');
  const answer = await fetch(`https://aviationweather.gov/api/data/metar?bbox=${box}&format=json`, { headers: { 'User-Agent': 'homepage-weather/1.0' }, signal: AbortSignal.timeout(5000) });
  if (!answer.ok) throw new Error(`weather ${answer.status}`);
  const text = await answer.text(), all = text ? JSON.parse(text) : [];
  const far = (r) => (r.lat - lat) ** 2 + ((r.lon - lon) * Math.cos(lat * RAD)) ** 2;
  const fresh = all.filter((r) => Date.now() / 1000 - r.obsTime < 3 * 3600).sort((a, b) => far(a) - far(b));
  return fresh.length ? readReport(fresh[0]) : { kind: 'clear', force: 0, wind: 0 };
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname !== '/sky') return env.ASSETS.fetch(request);
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    const half = (v) => (v === undefined || v === null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 2) / 2);
    const lat = half(request.cf?.latitude), lon = half(request.cf?.longitude);
    if (lat === null || lon === null) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

    const key = `https://sky.invalid/${lat}/${lon}`, kept = await caches.default.match(key);
    let weather = kept ? await kept.json() : null;
    if (!weather) {
      let keep = 900;
      try {
        weather = await nearest(lat, lon);
      } catch (error) {
        console.error(JSON.stringify({ at: 'sky', error: String(error) }));
        weather = { kind: 'clear', force: 0, wind: 0, failed: true };
        keep = 60; // try again soon
      }
      ctx.waitUntil(caches.default.put(key, new Response(JSON.stringify(weather), { headers: { 'Cache-Control': `public, max-age=${keep}` } })));
    }
    const sky = { ...weather, ...sunTimes(lat, lon, Date.now()), south: lat < 0, land: request.cf?.country ?? null };
    return Response.json(sky, { headers: { 'Cache-Control': `private, max-age=${weather.failed ? 60 : 600}`, 'X-Content-Type-Options': 'nosniff' } });
  },
};
