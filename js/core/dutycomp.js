// Notdienst-Vergütung: wie viele Stunden (Gutschrift/Freizeitausgleich) bekommt jemand für einen Notdienst?
// Reine Funktionen, ohne DOM – getestet in tests/dutycomp.test.js.
// Die Regeln (settings.dutyComp, Standard: DEFAULT_DUTY_COMP in model.js) sind BEISPIELWERTE und frei änderbar.
//
// Rechenweg je Minute des Notdienstes:
//   1. Liegt die Minute in der Öffnungszeit des Kalendertages (nicht an Feiertagen) → „regulär“, zählt nicht.
//   2. Sonst: im Bereitschafts-Fenster → Bereitschaft (zählt zu standbyPct %), sonst aktiver Dienst (zählt 100 %).
//   3. Zuschlag (Nacht / Samstag / Sonntag / Feiertag) in % auf die gezählte Zeit – je nach stack nur der höchste oder alle addiert;
//      auf Bereitschaft nur, wenn surchargeStandby gesetzt ist.
//   4. Summe runden (rounding). Ist für die Zeile eine Pauschale (flat) gesetzt, gilt nur die Pauschale.
import { addDays, weekday as wdOf } from './dates.js';
import { specialDays } from './holidays.js';
import { normalizeDutyComp } from './model.js';

export const DUTY_ROW_LABELS = ['Mo → Di', 'Di → Mi', 'Mi → Do', 'Do → Fr', 'Fr → Sa', 'Sa → So', 'So → Mo'];
export const ROUNDING_OPTIONS = [
  { value: 'n15', label: 'auf 15 min runden (kaufmännisch)' },
  { value: 'u15', label: 'auf 15 min aufrunden' },
  { value: 'd15', label: 'auf 15 min abrunden' },
  { value: 'n30', label: 'auf 30 min runden (kaufmännisch)' },
  { value: 'u30', label: 'auf 30 min aufrunden' },
  { value: 'd30', label: 'auf 30 min abrunden' },
  { value: 'none', label: 'nicht runden (auf die Minute)' },
];

/** 'HH:MM' → Minuten seit Mitternacht; leer/ungültig → null */
export function toMin(t) {
  const m = String(t ?? '').trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!m) return null;
  const hh = Number(m[1]), mm = Number(m[2] || 0);
  if (hh > 24 || mm > 59 || (hh === 24 && mm)) return null;
  return hh * 60 + mm;
}
/** Minuten → 'H:MM' (24:00 → 0:00) */
export function fmtMin(min) {
  const v = ((min % 1440) + 1440) % 1440;
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
}
/** liegt Uhrzeit tod (Minuten) im Fenster [from, to)? Fenster darf über Mitternacht gehen; from = to = leer → nie */
function inWindow(tod, from, to) {
  if (from === null || to === null || from === to) return false;
  return from < to ? tod >= from && tod < to : tod >= from || tod < to;
}

const dec = (x) => (Math.round(x * 100) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 });

/** Stunden runden nach Modus */
export function roundHours(hours, mode = 'n15') {
  const m = String(mode || 'none').match(/^([nud])(15|30)$/);
  if (!m) return Math.round(hours * 60) / 60;
  const step = Number(m[2]) / 60;
  const x = Math.round((hours / step) * 1e6) / 1e6; // Gleitkomma-Reste entfernen
  const r = m[1] === 'u' ? Math.ceil(x) : m[1] === 'd' ? Math.floor(x) : Math.round(x);
  return r * step;
}

/** Regel-Zeile: 0..6 = Start Mo..So, 'hol' = Start an einem Feiertag */
export function dutyRow(rules, key) {
  const r = normalizeDutyComp(rules);
  return key === 'hol' ? { ...r.holiday, openFrom: '', openTo: '' } : r.days[key];
}

/**
 * Gutschrift für einen Notdienst.
 * @param rules settings.dutyComp
 * @param opts {startIso?, weekday? (0=Mo, wenn kein Datum), isHoliday, nextIsHoliday}
 * @returns {hours, raw, flat, rowKey, start, end, segments:[{kind, from, to, min}], parts:[{label, detail, hours}], totals:{regular, active, standby, surcharge}}
 */
export function dutyCredit(rules, { startIso = null, weekday = null, isHoliday = false, nextIsHoliday = false } = {}) {
  const R = normalizeDutyComp(rules);
  const wd = startIso ? wdOf(startIso) : Number(weekday) || 0;
  const nextWd = (wd + 1) % 7;
  const rowKey = isHoliday ? 'hol' : wd;
  const row = dutyRow(R, rowKey);
  const start = toMin(row.start) ?? 540;
  let end = toMin(row.end) ?? start;
  if (end <= start) end += 1440; // über Nacht (gleiche Uhrzeit = 24 Stunden)
  const res = { hours: 0, raw: 0, flat: null, rowKey, start, end, segments: [], parts: [], totals: { regular: 0, active: 0, standby: 0, surcharge: 0 } };

  const flat = row.flat === null || row.flat === undefined || row.flat === '' ? null : Number(row.flat);
  if (flat !== null && Number.isFinite(flat)) {
    res.flat = flat; res.hours = flat; res.raw = flat;
    res.parts.push({ label: 'Pauschale', detail: 'fester Wert für diesen Tag, keine Einzelberechnung', hours: flat });
    return res;
  }

  // Öffnungszeit je Kalendertag (Starttag/Folgetag); an Feiertagen geschlossen
  const open = (dayIdx) => {
    const hol = dayIdx === 0 ? isHoliday : nextIsHoliday;
    if (hol) return [null, null];
    const d = R.days[dayIdx === 0 ? wd : nextWd];
    return [toMin(d.openFrom), toMin(d.openTo)];
  };
  const opens = [open(0), open(1)];
  const sbFrom = toMin(row.standbyFrom), sbTo = toMin(row.standbyTo);
  const nFrom = toMin(R.night.from), nTo = toMin(R.night.to);
  const pct = { night: Number(R.night.pct) || 0, sat: Number(R.satPct) || 0, sun: Number(R.sunPct) || 0, hol: Number(R.holPct) || 0 };
  const standbyFactor = (Number(R.standbyPct) || 0) / 100;
  const sur = { night: 0, sat: 0, sun: 0, hol: 0 }; // Zuschlag-Stunden (bereits bewertet)
  const surMin = { night: 0, sat: 0, sun: 0, hol: 0 }; // betroffene Minuten
  let regular = 0, active = 0, standby = 0;
  let seg = null;

  for (let t = start; t < end; t++) {
    const dayIdx = t >= 1440 ? 1 : 0;
    const tod = t % 1440;
    const [oF, oT] = opens[dayIdx];
    const kind = oF !== null && oT !== null && tod >= oF && tod < oT ? 'regular' : inWindow(tod, sbFrom, sbTo) ? 'standby' : 'active';
    if (!seg || seg.kind !== kind) { seg = { kind, from: t, to: t + 1 }; res.segments.push(seg); } else seg.to = t + 1;
    if (kind === 'regular') { regular++; continue; }
    const value = kind === 'standby' ? standbyFactor : 1;
    if (kind === 'standby') standby++; else active++;
    if (kind === 'standby' && !R.surchargeStandby) continue;
    // anwendbare Zuschläge
    const dayWd = dayIdx === 0 ? wd : nextWd;
    const dayHol = dayIdx === 0 ? isHoliday : nextIsHoliday;
    const cand = [];
    if (pct.night && inWindow(tod, nFrom, nTo)) cand.push('night');
    if (pct.hol && dayHol) cand.push('hol');
    else if (pct.sun && dayWd === 6) cand.push('sun');
    else if (pct.sat && dayWd === 5) cand.push('sat');
    if (!cand.length) continue;
    const use = R.stack === 'sum' ? cand : [cand.reduce((a, b) => (pct[b] > pct[a] ? b : a))];
    for (const k of use) { sur[k] += (value * pct[k]) / 100 / 60; surMin[k]++; }
  }
  for (const s of res.segments) s.min = s.to - s.from;

  const H = (m) => m / 60;
  const ranges = (kind) => res.segments.filter((s) => s.kind === kind).map((s) => `${fmtMin(s.from)}–${fmtMin(s.to)}`).join(', ');
  res.totals = { regular: H(regular), active: H(active), standby: H(standby), surcharge: 0 };
  if (regular) res.parts.push({ label: 'Reguläre Arbeitszeit (Öffnungszeit)', detail: `${ranges('regular')} – zählt nicht extra`, hours: 0, minutes: regular, info: true });
  if (active) res.parts.push({ label: 'Aktiver Dienst', detail: `${ranges('active')} × 100 %`, hours: H(active), minutes: active });
  if (standby) res.parts.push({ label: 'Bereitschaft', detail: `${ranges('standby')} × ${R.standbyPct} %`, hours: H(standby) * standbyFactor, minutes: standby });
  const names = { night: `Nachtzuschlag (${R.night.from}–${R.night.to})`, sat: 'Samstagszuschlag', sun: 'Sonntagszuschlag', hol: 'Feiertagszuschlag' };
  for (const k of ['night', 'sat', 'sun', 'hol']) {
    if (!surMin[k]) continue;
    res.totals.surcharge += sur[k];
    res.parts.push({ label: names[k], detail: `${pct[k]} % auf ${dec(surMin[k] / 60)} Std.${R.surchargeStandby ? '' : ' aktiven Dienst'}`, hours: sur[k], minutes: surMin[k] });
  }
  res.raw = Math.round((H(active) + H(standby) * standbyFactor + res.totals.surcharge) * 1e6) / 1e6;
  res.hours = roundHours(res.raw, R.rounding);
  const diff = Math.round((res.hours - res.raw) * 1e6) / 1e6;
  if (diff) res.parts.push({ label: 'Rundung', detail: ROUNDING_OPTIONS.find((o) => o.value === R.rounding)?.label || '', hours: diff });
  return res;
}

/** Ist der Tag ein (geschlossener) Feiertag? Nutzt holidays.js (Bundesland aus settings, Standard NRW). */
export function isHolidayIso(iso, settings = {}, cache = new Map()) {
  const y = Number(iso.slice(0, 4));
  if (!cache.has(y)) cache.set(y, specialDays(y, settings));
  return (cache.get(y).get(iso) || []).some((x) => x.closed);
}
/** Namen der Feiertage an einem Tag */
export function holidayNames(iso, settings = {}) {
  return (specialDays(Number(iso.slice(0, 4)), settings).get(iso) || []).filter((x) => x.closed).map((x) => x.name);
}

/** Gutschrift für einen Notdienst, der an startIso beginnt – Feiertage (Start- und Folgetag) werden erkannt. */
export function dutyCreditForDate(rules, startIso, settings = {}) {
  const cache = new Map();
  const isHoliday = isHolidayIso(startIso, settings, cache);
  const next = addDays(startIso, 1);
  const nextIsHoliday = isHolidayIso(next, settings, cache);
  return { ...dutyCredit(rules, { startIso, isHoliday, nextIsHoliday }), isHoliday, nextIsHoliday, holidays: holidayNames(startIso, settings), nextHolidays: holidayNames(next, settings) };
}

/** Übersicht: je Wochentag + Feiertag + Vortag eines Feiertags (Beispiel Mi → Do-Feiertag wie Christi Himmelfahrt) */
export function dutyOverview(rules) {
  const rows = DUTY_ROW_LABELS.map((label, i) => ({ key: String(i), label, res: dutyCredit(rules, { weekday: i }) }));
  rows.push({ key: 'hol', label: 'Feiertag → Folgetag', res: dutyCredit(rules, { weekday: 0, isHoliday: true }) });
  rows.push({ key: 'pre', label: 'Vortag Feiertag (z. B. Mi → Do-Feiertag)', res: dutyCredit(rules, { weekday: 2, nextIsHoliday: true }) });
  return rows;
}
