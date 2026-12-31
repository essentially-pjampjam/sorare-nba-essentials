/*
 * EVERY CELEBRATION OF THE PAGE. All days are calculated, so the list works for every year to come and never has to be
 * brought up to date. To add one, add a line to the list. Then run: node web/home/lab/check.mjs
 * It finds mistakes and prints the days of the next year. The lab page shows every event right away.
 *
 * id       a short name, used once.
 * when     the day, or a list of days. The first event in the list that fits a day wins.
 *            '03-08'                    every year            '2027-05-20'              once
 *            '2nd sun of may'           also 1st to 5th, last 'easter-2'                also lunar, holi, diwali; -2 and +1 are days before and after
 *            'islamic 10-1'             also chinese, hebrew kislev-25
 *            '12-18 for 13 days'        a longer time         '03-08 from 2030'         only from that year on
 *            { on: '05-10', only: ['MX'] }                    a day for some countries only
 * only, not   countries (two letters) that get it, or that do not.
 * dot      what some dots of the j turn into: spark, heart, tulip, clover, powder, egg, crescent, leaf, daisy,
 *          marigold, eyes, flame, bulb, lantern, flag (stripes; up: true for standing ones), or any name
 *          from figures.js. No emoji: they look foreign here, and are slow to draw.
 * figure   a drawing that some letters flow into now and then: the names are in figures.js.
 * pen      the colours of the lines of the drawing, one after another. Without it: `colours`.
 * colours  the colours of those dots.
 * tint     a colour that is mixed into the whole page, softly.
 * fire     colours of the fireworks, two or more. Without it they use their own.
 * hat      a project that wears a party hat that day, whatever else is on: its data-id in index.html, such as 'nba'.
 * evening  '21:00': single rockets from then until midnight.
 * show     the big one, like New Year: the time left stands in the pattern for a day, the last minute fills the page,
 *          then come the fireworks. The event is on the whole time, so `when` is not needed.
 *            on       the day, written like `when`
 *            at       '18:00' on the clock of the visitor, or '18:00 UTC' for the same moment everywhere
 *            text     what is written in light after it: digits and ':', up to 8, or '{year}'. Can be left out.
 *            before   hours the time left is shown before it (24, not more)
 *            rockets  hours with fireworks after it (12), stay: hours until the text goes away (24, not more)
 *
 * A party for one evening, the same moment for everybody:
 *   { id: 'launch', dot: 'basketball', colours: ['#ff9a3c'], fire: ['#ff9a3c', '#6db7ff'], show: { on: '2027-10-20', at: '18:00 UTC', text: '2027', rockets: 3 } },
 */
const EVENTS = (() => {
  const xmas = { dot: 'bulb', colours: ['#ff5a52', '#ffd257', '#5fd38a', '#6db7ff'] };

  /** National days, only for visitors from there: [days, colours of the flag, standing stripes]. */
  const LANDS = {
    LV: [['05-04', '11-18'], ['#a4343a', '#fff', '#a4343a']], LT: ['02-16', ['#fdb913', '#006a44', '#c1272d']], EE: ['02-24', ['#2f7fd6', '#111', '#fff']],
    FI: ['12-06', ['#fff', '#2a5db0', '#fff']], SE: ['06-06', ['#2f77b5', '#fecc02', '#2f77b5']], NO: ['05-17', ['#d4304a', '#fff', '#2a4b9b']],
    DK: ['06-05', ['#d4304a', '#fff', '#d4304a']], PL: [['05-03', '11-11'], ['#fff', '#dc3050']], DE: ['10-03', ['#111', '#dd2020', '#ffce00']],
    FR: ['07-14', ['#2a52be', '#fff', '#ef4135'], true], BE: ['07-21', ['#111', '#fdda24', '#ef3340'], true], NL: ['04-27', ['#ff8c1a']],
    IT: ['06-02', ['#1fa055', '#fff', '#d8313c'], true], ES: ['10-12', ['#d02030', '#f6c100', '#d02030']], PT: ['06-10', ['#1a8a3a', '#e8303a'], true],
    CH: ['08-01', ['#e0302a', '#fff', '#e0302a']], AT: ['10-26', ['#e0303a', '#fff', '#e0303a']], CZ: ['10-28', ['#fff', '#d8202a']],
    HU: ['08-20', ['#d04050', '#fff', '#4a8a5a']], GR: ['03-25', ['#2a6fc0', '#fff', '#2a6fc0']], UA: ['08-24', ['#2f77d0', '#ffd700']],
    TR: ['10-29', ['#e0303a']], US: ['07-04', ['#d0364a', '#fff', '#3f63b8']], CA: ['07-01', ['#e0303a', '#fff', '#e0303a'], true],
    MX: ['09-16', ['#1a8a5a', '#fff', '#d8303a'], true], BR: ['09-07', ['#20a050', '#ffdf00', '#2a4fa0']], AR: [['05-25', '07-09'], ['#8cc6f0', '#fff', '#8cc6f0']],
    IN: [['01-26', '08-15'], ['#ff9933', '#fff', '#20903a']], JP: ['02-11', ['#fff', '#d0304a', '#fff']], KR: ['08-15', ['#d0364a', '#3f63b8']],
  };

  const cloth = (colours, lines) => Array.from({ length: lines }, (_, i) => colours[Math.floor((i * colours.length) / lines)]);
  const TREE = ['#4fc27a', '#c98a56'];

  return [
    { id: 'newyear', when: '12-31 for 2 days', dot: 'spark', colours: ['#ffe9b0', '#ffffff', '#ffd9f2'], show: { on: '01-01', at: '00:00', text: '{year}', rockets: 12 } },
    ...Object.entries(LANDS).map(([land, [when, colours, up]]) => ({ id: `nation-${land}`, when, only: [land], dot: 'flag', figure: up ? 'flagup' : 'flag', pen: ['#c9ccd6', ...cloth(colours, up ? 18 : 12)], colours, up, fire: colours, evening: '21:00' })),
    { id: 'pjampjam', figure: 'cake', when: '10-02', pen: ['#ff9ac0', '#fff1dc', '#8fd0ff', '#8fd0ff', '#8fd0ff', '#ffd25a', '#ffd25a', '#ffd25a'], dot: 'spark', colours: ['#ffd25a', '#ff9ac0', '#8fd0ff'], show: { on: '10-02', at: '00:00', before: 1, rockets: 3 } },
    // The first release was on 18 November 2026: from then on it wears a hat once a year.
    { id: 'nba-birthday', hat: 'nba', figure: 'hat', when: '11-18 from 2027', pen: ['#ff7ab0', '#ffd25a', '#7fe3ff', '#ffd25a'], dot: 'spark', colours: ['#ffd25a', '#ff7ab0', '#7fe3ff'], evening: '20:00' },
    { id: 'christmas', figure: 'tree', pen: TREE, when: '12-24 for 3 days', ...xmas },
    { id: 'lunar', figure: 'lantern', pen: ['#f04a38', '#ffcf5a', '#f04a38', '#ffcf5a'], when: 'lunar for 2 days', dot: 'lantern', colours: ['#e8402f'], tint: '#ff7846' },
    { id: 'valentine', figure: 'heart', when: '02-14', dot: 'heart', colours: ['#ff6f91', '#ff9ab0'], tint: '#ff7896' },
    { id: 'women', figure: 'tulip', pen: ['#ffd34d', '#6fcf8a', '#6fcf8a'], when: '03-08', dot: 'tulip', colours: ['#ffd34d', '#ff8fb3', '#ff6b6b', '#c79bff'] },
    { id: 'patrick', figure: 'clover', when: '03-17', dot: 'clover', colours: ['#4fd07f'], tint: '#5ad782' },
    { id: 'holi', figure: 'drop', when: 'holi', dot: 'powder', colours: ['#ff4fa0', '#ffc52e', '#39d0c3', '#8f6bff', '#6fdc4b'] },
    { id: 'easter', figure: 'egg', when: 'easter-2 for 4 days', dot: 'egg', colours: ['#ffc6e0', '#c9e7ff', '#fff0a8', '#c8f2cf', '#e0cffc'] },
    { id: 'eid', figure: 'crescent', when: ['islamic 10-1 for 2 days', 'islamic 12-10 for 2 days'], dot: 'crescent', colours: ['#ffe3a0'], tint: '#f0d282' },
    { id: 'earth', figure: 'leaf', when: '04-22', dot: 'leaf', colours: ['#6ddc8b', '#a8e063'], tint: '#6edc96' },
    // Family days are on another date nearly everywhere: first the countries of their own, then all the others.
    { id: 'mother', figure: 'bouquet', pen: ['#ff8fb3', '#6fcf8a', '#ffc3d4', '#6fcf8a', '#ffd98a', '#6fcf8a'], when: [
      { on: 'easter-21', only: ['GB', 'IE'] }, { on: '2nd sun of feb', only: ['NO'] }, { on: '1st sun of may', only: ['ES', 'PT', 'HU', 'LT', 'RO'] }, { on: '05-08', only: ['KR'] },
      { on: '05-10', only: ['MX'] }, { on: '05-26', only: ['PL'] }, { on: 'last sun of may', only: ['FR', 'SE'] }, { on: '3rd sun of oct', only: ['AR'] },
      { on: '2nd sun of may', not: ['GB', 'IE', 'FR', 'SE', 'PL', 'ES', 'PT', 'HU', 'LT', 'RO', 'NO', 'MX', 'AR', 'KR'] },
    ], dot: 'tulip', colours: ['#ff8fb3', '#ffb3c8', '#ffd1dc'] },
    { id: 'father', figure: 'tie', when: [
      { on: '03-19', only: ['IT', 'ES', 'PT', 'HR'] }, { on: 'easter+39', only: ['DE'] }, { on: '1st sun of jun', only: ['LT', 'CH'] }, { on: '2nd sun of jun', only: ['AT', 'BE'] }, { on: '06-23', only: ['PL'] },
      { on: '2nd sun of aug', only: ['BR'] }, { on: '1st sun of sep', only: ['AU', 'NZ'] }, { on: '2nd sun of sep', only: ['LV'] }, { on: '2nd sun of nov', only: ['EE', 'FI', 'SE', 'NO', 'IS'] },
      { on: '3rd sun of jun', not: ['IT', 'ES', 'PT', 'HR', 'DE', 'LT', 'CH', 'AT', 'BE', 'PL', 'BR', 'AU', 'NZ', 'LV', 'EE', 'FI', 'SE', 'NO', 'IS', 'DK', 'KR'] },
    ], dot: 'tie', colours: ['#7fb2ff', '#ffd27a'] },
    { id: 'midsummer', figure: 'sun', when: '06-23 for 2 days', dot: 'daisy', colours: ['#ffffff'], tint: '#fad678' },
    { id: 'halloween', figure: 'ghost', pen: ['#fff1dc', '#ffb02e'], when: '10-31', dot: 'eyes', colours: ['#ffb02e'], tint: '#ff8020' },
    { id: 'muertos', figure: 'skull', pen: ['#fff1dc', '#ff9a1f', '#ff9a1f', '#fff1dc'], when: '11-01 for 2 days', dot: 'marigold', colours: ['#ff9a1f', '#ffb93b'], tint: '#ff963c' },
    { id: 'diwali', figure: 'lamp', pen: ['#e0803a', '#ffd25a'], when: 'diwali', dot: 'flame', colours: ['#ffb43a'], tint: '#ffaa46' },
    { id: 'thanks', figure: 'leaf', when: '4th thu of nov', only: ['US'], dot: 'leaf', colours: ['#e8782f', '#d9a02b', '#c4482b'], tint: '#f09646' },
    { id: 'hanukkah', figure: 'menorah', pen: ['#bcd9ff', '#bcd9ff', '#bcd9ff', '#bcd9ff', '#bcd9ff', '#ffd98a', '#ffd98a', '#ffd98a'], when: 'hebrew kislev-25 for 8 days', dot: 'flame', colours: ['#bcd9ff'], tint: '#8cb9ff' },
    // Small days, only when nothing bigger is on.
    { id: 'pi', figure: 'pi', when: '03-14', dot: 'pi', colours: ['#8fd0ff', '#ffd98a'] },
    { id: 'fools', figure: 'smile', when: '04-01', dot: 'smile', colours: ['#ffd95a'] },
    { id: 'music', figure: 'note', when: '06-21', dot: 'note', colours: ['#c79bff', '#7fe3ff'] },
    { id: 'moonday', figure: 'rocket', when: '07-20', dot: 'spark', colours: ['#e6ecff', '#ff9d6b'] },
    { id: 'cats', figure: 'cat', when: '08-08', dot: 'cat', colours: ['#ffc58a', '#ffe9d0'] },
    { id: 'coffee', figure: 'cup', when: '10-01', dot: 'cup', colours: ['#e0b088', '#fff0dc'] },
    { id: 'basketball', figure: 'basketball', when: '12-21', dot: 'basketball', colours: ['#ff9a4a', '#ffc98f'] },
    { id: 'christmas-time', figure: 'tree', pen: TREE, when: '12-18 for 13 days', ...xmas },
  ];
})();
