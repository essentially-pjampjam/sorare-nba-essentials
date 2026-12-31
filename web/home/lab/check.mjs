// Checks web/home/public/events.js and prints the days of the next year: node web/home/lab/check.mjs [country]
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const site = join(import.meta.dirname, '..', 'public'), text = async (f) => readFile(join(site, f), 'utf8');
const { days, EVENTS, FIGURES } = new Function(`${await text('days.js')}\n${await text('events.js')}\n${await text('figures.js')}\nreturn { days, EVENTS, FIGURES };`)();
const page = await text('index.html');
const shapes = [...(await text('scene.js')).matchAll(/event\.dot === '(\w+)'/g)].map((m) => m[1]);
const land = process.argv[2]?.toUpperCase() ?? 'LV', wrong = [], soon = [], today = days.ofDate(new Date()), year = new Date().getFullYear();
const KEYS = ['id', 'when', 'only', 'not', 'dot', 'figure', 'pen', 'colours', 'tint', 'fire', 'evening', 'up', 'hat', 'show'], SHOW = ['before', 'on', 'at', 'text', 'rockets', 'stay'];
const colour = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i, time = /^([01]\d|2[0-3]):[0-5]\d$/, seen = new Set();

for (const e of EVENTS) {
  const bad = (what) => wrong.push(`${e.id ?? '(no id)'}: ${what}`);
  if (!e.id || seen.has(e.id)) bad('needs an id of its own');
  seen.add(e.id);
  for (const k of Object.keys(e)) if (!KEYS.includes(k)) bad(`"${k}" is not known`);
  for (const k of Object.keys(e.show ?? {})) if (!SHOW.includes(k)) bad(`show: "${k}" is not known`);
  if (!e.when && !e.show) bad('needs `when` or `show`');
  if (e.show && !e.show.on) bad('show needs a day: on');
  const all = [e.when, e.show?.on].flat().filter(Boolean).map((w) => (typeof w === 'string' ? { on: w } : w));
  for (const w of all) try { days.read(w.on); } catch (error) { bad(error.message); }
  for (const o of [e, ...all]) for (const c of [...(o.only ?? []), ...(o.not ?? [])]) if (!/^[A-Z]{2}$/.test(c)) bad(`country "${c}"`);
  if (!e.dot || (/^\w+$/.test(e.dot) && !shapes.includes(e.dot) && !FIGURES[e.dot])) bad(`dot "${e.dot}" does not exist; there are ${[...new Set(shapes)].join(', ')}, or an emoji`);
  if (e.figure && !FIGURES[e.figure]) bad(`figure "${e.figure}" does not exist; there are ${Object.keys(FIGURES).join(', ')}`);
  if (e.hat && !page.includes(`data-id="${e.hat}"`)) bad(`hat: no project "${e.hat}" in index.html`);
  if (!e.colours?.length) bad('needs colours');
  for (const c of [...(e.colours ?? []), ...(e.fire ?? []), ...(e.pen ?? []), ...(e.tint ? [e.tint] : [])]) if (!colour.test(c)) bad(`colour "${c}"`);
  if (e.evening && !time.test(e.evening)) bad(`evening "${e.evening}"`);
  if (e.show) {
    const { at = '00:00', text: words, stay = 24, rockets = 12, before = 24 } = e.show;
    if (!time.test(at.replace(/ UTC$/, ''))) bad(`at "${at}"`);
    if (words !== undefined && !/^[\d:]{1,8}$/.test(words.replace('{year}', '2027'))) bad(`text "${words}": digits and ':' only, up to 8`);
    if (!(stay > 0 && stay <= 24)) bad('stay is 1 to 24 hours');
    if (!(before > 0 && before <= 24)) bad('before is 1 to 24 hours');
    if (!(rockets >= 0 && rockets <= stay)) bad('rockets cannot be longer than stay');
  }
  // Days that were looked up run out one day.
  if (all.length && all.every((w) => /^\d{4}-/.test(w.on))) {
    const last = Math.max(...all.map((w) => Number(w.on.slice(0, 4))));
    if (last <= year + 1) soon.push(`${e.id}: no days after ${last}`);
  }
}

let before = null;
for (let n = today; n < today + 366; n++) {
  const p = days.parts(n), e = days.eventOn(EVENTS, new Date(p.y, p.m - 1, p.d), land);
  if (e && e !== before) console.log(`${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}  ${e.id}`);
  before = e;
}
for (const e of EVENTS) for (const at of days.starts(e, Date.now(), Date.now() + 366 * 864e5, land)) console.log(`show        ${e.id}: ${new Date(at).toLocaleString('sv')}`);
if (soon.length) console.log(`\nLook up new days soon:\n  ${soon.join('\n  ')}`);
console.log(wrong.length ? `\nWRONG:\n  ${wrong.join('\n  ')}` : `\n${EVENTS.length} events, all fine (days for a visitor from ${land})`);
process.exitCode = wrong.length ? 1 : 0;
