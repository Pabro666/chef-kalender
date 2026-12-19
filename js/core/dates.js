// Datums-Hilfen. Alle Tage werden als ISO-Strings "YYYY-MM-DD" (lokale Zeit) gehandhabt.

export const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

const pad = (n) => String(n).padStart(2, '0');

/** Date -> "YYYY-MM-DD" */
export function iso(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM-DD" -> Date (lokal, 12:00 Uhr, damit Sommerzeit nie stört) */
export function parse(s) {
  if (s instanceof Date) return new Date(s.getFullYear(), s.getMonth(), s.getDate(), 12);
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12);
}

export function today() { return iso(new Date()); }

export function addDays(s, n) {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return iso(d);
}

export function addMonths(s, n) {
  const d = parse(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, daysInMonth(d.getFullYear(), d.getMonth())));
  return iso(d);
}

/** 0 = Montag … 6 = Sonntag */
export function weekday(s) {
  return (parse(s).getDay() + 6) % 7;
}

export function isWeekend(s) { return weekday(s) >= 5; }

export function mondayOf(s) { return addDays(s, -weekday(s)); }

/** Ganze Tage zwischen a und b (b - a) */
export function diffDays(a, b) {
  return Math.round((parse(b) - parse(a)) / 86400000);
}

export function daysInMonth(year, month0) {
  return new Date(year, month0 + 1, 0).getDate();
}

export function ymd(s) {
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d };
}

export function makeISO(y, m1, d) { return `${y}-${pad(m1)}-${pad(d)}`; }

/** Liste aller ISO-Tage von a bis b (inklusive) */
export function range(a, b) {
  const out = [];
  let cur = a;
  let guard = 0;
  while (cur <= b && guard++ < 4000) { out.push(cur); cur = addDays(cur, 1); }
  return out;
}

export function monthDays(year, month0) {
  const n = daysInMonth(year, month0);
  const out = [];
  for (let d = 1; d <= n; d++) out.push(makeISO(year, month0 + 1, d));
  return out;
}

export function yearDays(year) { return range(`${year}-01-01`, `${year}-12-31`); }

/** ISO-8601-Kalenderwoche (wie Excel KALENDERWOCHE(...;21)) */
export function isoWeek(s) {
  const d = parse(s);
  const target = new Date(d.valueOf());
  const dayNr = (d.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = new Date(target.getFullYear(), 0, 4, 12);
  const diff = (target - firstThursday) / 86400000;
  return 1 + Math.round((diff - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
}

/** Excel WEEKNUM(datum; 2): Woche beginnt Montag, Woche 1 enthält den 1. Januar. */
export function excelWeekNum2(s) {
  const { y } = ymd(s);
  const jan1 = `${y}-01-01`;
  return Math.floor(diffDays(mondayOf(jan1), s) / 7) + 1;
}

export function fmt(s, opts = {}) {
  if (!s) return '';
  const { y, m, d } = ymd(s);
  if (opts.short) return `${pad(d)}.${pad(m)}.`;
  if (opts.weekday) return `${WEEKDAYS_SHORT[weekday(s)]}, ${pad(d)}.${pad(m)}.${y}`;
  if (opts.long) return `${WEEKDAYS_LONG[weekday(s)]}, ${d}. ${MONTHS[m - 1]} ${y}`;
  return `${pad(d)}.${pad(m)}.${y}`;
}

/** Deutsche Eingabe "24.12.2028" oder "24.12." -> ISO */
export function parseGerman(str, defaultYear) {
  const m = String(str).trim().match(/^(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?$/);
  if (!m) return null;
  let y = m[3] ? Number(m[3]) : defaultYear;
  if (y < 100) y += 2000;
  return makeISO(y, Number(m[2]), Number(m[1]));
}

/** Liegt s im Intervall [from, to]? (leere Grenzen = offen) */
export function within(s, from, to) {
  return (!from || s >= from) && (!to || s <= to);
}

/** Alter am Datum s für Geburtsdatum b */
export function ageOn(birth, s) {
  const a = ymd(birth), b = ymd(s);
  let age = b.y - a.y;
  if (b.m < a.m || (b.m === a.m && b.d < a.d)) age--;
  return age;
}
