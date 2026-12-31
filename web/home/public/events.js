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
 *          marigold, eyes, flame, bulb, lantern, flag (stripes; up: true for standing ones), or any emoji: '🏀'.
 * colours  the colours of those dots.
 * tint     a colour that is mixed into the whole page, softly.
 * fire     colours of the fireworks, two or more. Without it they use their own.
 * evening  '21:00': single rockets from then until midnight.
 * show     the big one, like New Year: the time left stands in the pattern for a day, the last minute fills the page,
 *          then come the fireworks. The event is on the whole time, so `when` is not needed.
 *            on       the day, written like `when`
 *            at       '18:00' on the clock of the visitor, or '18:00 UTC' for the same moment everywhere
 *            text     what is written in light after it: digits and ':', up to 8, or '{year}'. Can be left out.
 *            rockets  hours with fireworks after it (12), stay: hours until the text goes away (24, not more)
 *
 * A party for one evening, the same moment for everybody:
 *   { id: 'launch', dot: '🏀', colours: ['#ff9a3c'], fire: ['#ff9a3c', '#6db7ff'], show: { on: '2027-10-20', at: '18:00 UTC', text: '2027', rockets: 3 } },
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

  return [
    { id: 'newyear', when: '12-31 for 2 days', dot: 'spark', colours: ['#ffe9b0', '#ffffff', '#ffd9f2'], show: { on: '01-01', at: '00:00', text: '{year}', rockets: 12 } },
    ...Object.entries(LANDS).map(([land, [when, colours, up]]) => ({ id: `nation-${land}`, when, only: [land], dot: 'flag', colours, up, fire: colours, evening: '21:00' })),
    { id: 'christmas', when: '12-24 for 3 days', ...xmas },
    { id: 'lunar', when: 'lunar for 2 days', dot: 'lantern', colours: ['#e8402f'], tint: '#ff7846' },
    { id: 'valentine', when: '02-14', dot: 'heart', colours: ['#ff6f91', '#ff9ab0'], tint: '#ff7896' },
    { id: 'women', when: '03-08', dot: 'tulip', colours: ['#ffd34d', '#ff8fb3', '#ff6b6b', '#c79bff'] },
    { id: 'patrick', when: '03-17', dot: 'clover', colours: ['#4fd07f'], tint: '#5ad782' },
    { id: 'holi', when: 'holi', dot: 'powder', colours: ['#ff4fa0', '#ffc52e', '#39d0c3', '#8f6bff', '#6fdc4b'] },
    { id: 'easter', when: 'easter-2 for 4 days', dot: 'egg', colours: ['#ffc6e0', '#c9e7ff', '#fff0a8', '#c8f2cf', '#e0cffc'] },
    { id: 'eid', when: ['islamic 10-1 for 2 days', 'islamic 12-10 for 2 days'], dot: 'crescent', colours: ['#ffe3a0'], tint: '#f0d282' },
    { id: 'earth', when: '04-22', dot: 'leaf', colours: ['#6ddc8b', '#a8e063'], tint: '#6edc96' },
    // The countries under `not` have another day.
    { id: 'mother', when: [{ on: '05-10', only: ['MX'] }, { on: '2nd sun of may', not: ['GB', 'IE', 'FR', 'SE', 'PL', 'ES', 'PT', 'HU', 'LT', 'NO', 'MX', 'AR', 'KR'] }], dot: 'tulip', colours: ['#ff8fb3', '#ffb3c8', '#ffd1dc'] },
    { id: 'midsummer', when: '06-23 for 2 days', dot: 'daisy', colours: ['#ffffff'], tint: '#fad678' },
    { id: 'halloween', when: '10-31', dot: 'eyes', colours: ['#ffb02e'], tint: '#ff8020' },
    { id: 'muertos', when: '11-01 for 2 days', dot: 'marigold', colours: ['#ff9a1f', '#ffb93b'], tint: '#ff963c' },
    { id: 'diwali', when: 'diwali', dot: 'flame', colours: ['#ffb43a'], tint: '#ffaa46' },
    { id: 'thanks', when: '4th thu of nov', only: ['US'], dot: 'leaf', colours: ['#e8782f', '#d9a02b', '#c4482b'], tint: '#f09646' },
    { id: 'hanukkah', when: 'hebrew kislev-25 for 8 days', dot: 'flame', colours: ['#bcd9ff'], tint: '#8cb9ff' },
    { id: 'christmas-time', when: '12-18 for 13 days', ...xmas },
  ];
})();
