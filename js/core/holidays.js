// Feiertage (gesetzlich, je Bundesland) und Brauchtumstage.
import { makeISO, addDays } from './dates.js';

/** Ostersonntag (Gauß/Meeus, gregorianisch) */
export function easterSunday(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return makeISO(y, month, day);
}

// Regel-Typen: {fixed:'MM-DD'} oder {easter:+n}
// Bundesländer: Kürzel nach ISO 3166-2:DE
export const LEGAL_HOLIDAYS = [
  { id: 'neujahr', name: 'Neujahr', fixed: '01-01', states: 'ALL' },
  { id: 'hl3k', name: 'Heilige Drei Könige', fixed: '01-06', states: ['BW', 'BY', 'ST'] },
  { id: 'frauentag', name: 'Internationaler Frauentag', fixed: '03-08', states: ['BE', 'MV'] },
  { id: 'karfreitag', name: 'Karfreitag', easter: -2, states: 'ALL' },
  { id: 'ostersonntag', name: 'Ostersonntag', easter: 0, states: ['BB'] },
  { id: 'ostermontag', name: 'Ostermontag', easter: 1, states: 'ALL' },
  { id: 'maifeiertag', name: 'Tag der Arbeit', fixed: '05-01', states: 'ALL' },
  { id: 'himmelfahrt', name: 'Christi Himmelfahrt', easter: 39, states: 'ALL' },
  { id: 'pfingstsonntag', name: 'Pfingstsonntag', easter: 49, states: ['BB'] },
  { id: 'pfingstmontag', name: 'Pfingstmontag', easter: 50, states: 'ALL' },
  { id: 'fronleichnam', name: 'Fronleichnam', easter: 60, states: ['BW', 'BY', 'HE', 'NW', 'RP', 'SL'] },
  { id: 'friedensfest', name: 'Augsburger Friedensfest', fixed: '08-08', states: [] },
  { id: 'mariae', name: 'Mariä Himmelfahrt', fixed: '08-15', states: ['SL'] },
  { id: 'weltkindertag', name: 'Weltkindertag', fixed: '09-20', states: ['TH'] },
  { id: 'einheit', name: 'Tag der Deutschen Einheit', fixed: '10-03', states: 'ALL' },
  { id: 'reformation', name: 'Reformationstag', fixed: '10-31', states: ['BB', 'HB', 'HH', 'MV', 'NI', 'SN', 'ST', 'SH', 'TH'] },
  { id: 'allerheiligen', name: 'Allerheiligen', fixed: '11-01', states: ['BW', 'BY', 'NW', 'RP', 'SL'] },
  { id: 'busstag', name: 'Buß- und Bettag', bussUndBettag: true, states: ['SN'] },
  { id: 'weihnacht1', name: '1. Weihnachtstag', fixed: '12-25', states: 'ALL' },
  { id: 'weihnacht2', name: '2. Weihnachtstag', fixed: '12-26', states: 'ALL' },
];

export const STATES = {
  BW: 'Baden-Württemberg', BY: 'Bayern', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen', HH: 'Hamburg',
  HE: 'Hessen', MV: 'Mecklenburg-Vorpommern', NI: 'Niedersachsen', NW: 'Nordrhein-Westfalen',
  RP: 'Rheinland-Pfalz', SL: 'Saarland', SN: 'Sachsen', ST: 'Sachsen-Anhalt', SH: 'Schleswig-Holstein', TH: 'Thüringen',
};

/** Standard-Brauchtumstage (wie in der Excel: Rosenmontag, Fettdonnerstag, Heiligabend, Silvester) */
export const DEFAULT_CUSTOM_DAYS = [
  { id: 'weiberfastnacht', name: 'Fettdonnerstag', rule: { easter: -52 }, kind: 'brauchtum', closed: false },
  { id: 'rosenmontag', name: 'Rosenmontag', rule: { easter: -48 }, kind: 'brauchtum', closed: false },
  { id: 'heiligabend', name: 'Heiligabend', rule: { fixed: '12-24' }, kind: 'brauchtum', closed: false },
  { id: 'silvester', name: 'Silvester', rule: { fixed: '12-31' }, kind: 'brauchtum', closed: false },
];

export function ruleDate(rule, y) {
  if (!rule) return null;
  if (rule.fixed) { const [m, d] = rule.fixed.split('-').map(Number); return makeISO(y, m, d); }
  if (typeof rule.easter === 'number') return addDays(easterSunday(y), rule.easter);
  if (rule.date) return rule.date.startsWith(String(y)) ? rule.date : null;
  return null;
}

function bussUndBettag(y) {
  // Mittwoch vor dem 23. November
  let d = makeISO(y, 11, 22);
  while (new Date(d + 'T12:00').getDay() !== 3) d = addDays(d, -1);
  return d;
}

/**
 * Alle besonderen Tage eines Jahres.
 * @returns Map<iso, Array<{name, kind:'gesetzlich'|'brauchtum', closed:boolean, id}>>
 */
export function specialDays(year, settings = {}) {
  const state = settings.state || 'NW';
  const disabled = new Set(settings.disabledHolidays || []);
  const map = new Map();
  const add = (iso, item) => {
    if (!iso) return;
    if (!map.has(iso)) map.set(iso, []);
    map.get(iso).push(item);
  };
  for (const h of LEGAL_HOLIDAYS) {
    if (disabled.has(h.id)) continue;
    if (h.states !== 'ALL' && !h.states.includes(state)) continue;
    const date = h.bussUndBettag ? bussUndBettag(year) : ruleDate(h, year);
    add(date, { id: h.id, name: h.name, kind: 'gesetzlich', closed: true });
  }
  for (const c of settings.customDays || DEFAULT_CUSTOM_DAYS) {
    if (c.active === false) continue;
    add(ruleDate(c.rule, year), { id: c.id, name: c.name, kind: c.kind || 'brauchtum', closed: !!c.closed });
  }
  return map;
}
