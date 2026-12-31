/**
 * pjampjam.com. Files are served as they are; only /sky runs code: it tells the page the weather where the visitor
 * roughly is. The place comes from Cloudflare (no permission question), is rounded to about 50 km, is never sent to
 * the page and never stored. Open-Meteo sees only the rounded place, not the visitor.
 */
const hours = (text) => { const [h, m] = String(text).slice(11, 16).split(':').map(Number); return h + m / 60; };

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname !== '/sky') return env.ASSETS.fetch(request);
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    const none = new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    const near = (v) => (v === undefined || v === null || !Number.isFinite(Number(v)) ? null : (Math.round(Number(v) * 2) / 2).toFixed(1));
    const lat = near(request.cf?.latitude), lon = near(request.cf?.longitude);
    if (lat === null || lon === null) return none;

    const ask = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=weather_code,wind_speed_10m,wind_direction_10m&daily=sunrise,sunset&forecast_days=1&timezone=auto`;
    const kept = await caches.default.match(ask);
    let sky = kept ? await kept.json() : null;
    if (!sky) {
      try {
        const answer = await fetch(ask, { signal: AbortSignal.timeout(4000) });
        if (!answer.ok) throw new Error(`Open-Meteo ${answer.status}`);
        const { current, daily } = await answer.json();
        // Wind from the west blows to the right.
        const wind = Math.round(-Math.sin((current.wind_direction_10m * Math.PI) / 180) * current.wind_speed_10m);
        sky = { code: current.weather_code, wind, sunrise: hours(daily.sunrise[0]), sunset: hours(daily.sunset[0]) };
      } catch (error) {
        console.error(JSON.stringify({ at: 'sky', error: String(error) }));
        return none;
      }
      ctx.waitUntil(caches.default.put(ask, new Response(JSON.stringify(sky), { headers: { 'Cache-Control': 'public, max-age=900' } })));
    }
    return Response.json(sky, { headers: { 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff' } });
  },
};
