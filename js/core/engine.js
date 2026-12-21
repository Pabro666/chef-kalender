// Rechenkern: Schichten aus Wochenplan, Tagesstatus, Besetzung (Ist/Soll), Konten (Urlaub/Krank/Überstunden),
// Tagesinformationen (Feiertage, Ferien, Geburtstage, Termine, Notdienste).
// Reine Funktionen – kein DOM. Ergebnisse werden pro Zustand (Objekt-Identität) zwischengespeichert.
import * as D from './dates.js';
import { specialDays } from './holidays.js';
import { METRICS } from './model.js';

const caches = new WeakMap();
function cache(state) {
  let c = caches.get(state);
  if (!c) { c = { special: new Map(), codes: null, roles: null, staffing: new Map(), dayInfo: new Map(), accounts: new Map() }; caches.set(state, c); }
  return c;
}

// ---------- Stammdaten-Zugriffe ----------
export function codeMap(state) {
  const c = cache(state);
  if (!c.codes) c.codes = new Map(state.codes.map((x) => [x.id, x]));
  return c.codes;
}
export function getCode(state, id) { return id ? codeMap(state).get(String(id).toLowerCase()) || codeMap(state).get(id) || null : null; }
export function roleMap(state) {
  const c = cache(state);
  if (!c.roles) c.roles = new Map(state.roles.map((x) => [x.id, x]));
  return c.roles;
}
export function getRole(state, id) { return roleMap(state).get(id) || null; }
export function getStaff(state, id) { return state.staff.find((s) => s.id === id) || null; }
export function getPharmacy(state, id) { return state.pharmacies.find((p) => p.id === id) || null; }

/** Ist die Person an dem Tag beschäftigt (Eintritt/Austritt) und aktiv? */
export function isEmployed(st, iso) {
  if (st.active === false && !st.endDate) return false;
  return D.within(iso, st.startDate || null, st.endDate || null);
}

/** Sortierte Personalliste, optional gefiltert nach Apotheke */
export function staffList(state, { pharmacyId = 'all', includeInactive = false, year = null } = {}) {
  const y0 = year ? `${year}-01-01` : null, y1 = year ? `${year}-12-31` : null;
  const roleOrder = new Map(state.roles.map((r, i) => [r.id, i]));
  return state.staff
    .filter((s) => includeInactive || s.active !== false || (y0 && s.endDate && s.endDate >= y0))
    .filter((s) => !y0 || ((!s.startDate || s.startDate <= y1) && (!s.endDate || s.endDate >= y0)))
    .filter((s) => pharmacyId === 'all' || (s.pharmacyIds || []).includes(pharmacyId))
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (roleOrder.get(a.roleId) ?? 99) - (roleOrder.get(b.roleId) ?? 99) || a.name.localeCompare(b.name));
}

// ---------- Wochenplan ----------
/** Der am Tag gültige Wochenplan (Plan mit dem spätesten validFrom <= Tag) */
export function scheduleFor(st, iso) {
  const list = (st.schedules || []).slice().sort((a, b) => (a.validFrom || '').localeCompare(b.validFrom || ''));
  let cur = null;
  for (const s of list) if (!s.validFrom || s.validFrom <= iso) cur = s;
  return cur || list[0] || null;
}

/** Gilt eine Wochenregel in dieser Woche? every=2 → jede 2. Woche ab der Woche von anchor */
export function ruleActive(rule, iso) {
  if (!rule || !rule.code) return false;
  const every = Math.max(1, Number(rule.every) || 1);
  if (every === 1) return true;
  const anchor = rule.anchor || `${D.ymd(iso).y}-01-01`;
  const weeks = Math.round(D.diffDays(D.mondayOf(anchor), D.mondayOf(iso)) / 7);
  return ((weeks % every) + every) % every === 0;
}

/** Geplanter Schichtcode laut Wochenplan ('t' | 'v' | 'n' | '') */
export function plannedCode(state, st, iso) {
  if (!isEmployed(st, iso)) return '';
  const sc = scheduleFor(st, iso);
  if (!sc) return '';
  const rule = sc.week[D.weekday(iso)];
  return ruleActive(rule, iso) ? rule.code : '';
}

export function entryFor(state, staffId, iso) {
  return state.entries?.[staffId]?.[iso] || null;
}

const HALVES = { full: { vm: true, nm: true }, vm: { vm: true, nm: false }, nm: { vm: false, nm: true } };

function workHalves(code) {
  if (code === 't') return { vm: true, nm: true };
  if (code === 'v') return { vm: true, nm: false };
  if (code === 'n') return { vm: false, nm: true };
  return { vm: false, nm: false };
}

/**
 * Status einer Person an einem Tag.
 * @returns {{planned, code, codeDef, entry, vm, nm, pharmacyId, absent, request, hours, display}}
 */
export function dayStatus(state, st, iso, opts = {}) {
  const planned = plannedCode(state, st, iso);
  const entry = entryFor(state, st.id, iso);
  const code = entry?.code || '';
  const def = code ? getCode(state, code) : null;
  let pres = workHalves(planned);
  let request = false;
  if (def) {
    if (def.work) pres = { ...HALVES[def.work] };
    else if (def.absent) {
      request = !!def.request;
      const treatAbsent = !def.request || opts.requestsAbsent || state.settings.requestCountsAsAbsent;
      if (treatAbsent) {
        if (def.absent === 'full' || !state.settings.partialAbsenceKeepsRest) pres = { vm: false, nm: false };
        else pres = { vm: def.absent === 'vm' ? false : pres.vm, nm: def.absent === 'nm' ? false : pres.nm };
      }
    }
  }
  if (!isEmployed(st, iso)) pres = { vm: false, nm: false };
  return {
    planned,
    code,
    codeDef: def,
    entry,
    vm: pres.vm,
    nm: pres.nm,
    pharmacyId: entry?.pharmacyId || st.homePharmacyId || st.pharmacyIds?.[0],
    request,
    hours: Number(entry?.hours) || 0,
    display: code || planned, // was im Raster angezeigt wird
  };
}

// ---------- Besondere Tage ----------
export function specialDaysOfYear(state, year) {
  const c = cache(state);
  if (!c.special.has(year)) c.special.set(year, specialDays(year, state.settings));
  return c.special.get(year);
}
export function holidaysOn(state, iso) {
  return specialDaysOfYear(state, D.ymd(iso).y).get(iso) || [];
}
export function isClosedHoliday(state, iso) {
  return holidaysOn(state, iso).some((h) => h.closed);
}
export function schoolHolidayOn(state, iso) {
  return (state.schoolHolidays || []).find((f) => f.start && iso >= f.start && iso <= (f.end || f.start)) || null;
}

// ---------- Besetzung ----------
function targetFor(state, pharmacyId, metric, iso) {
  const ov = state.targetOverrides?.[iso]?.[pharmacyId];
  if (ov && metric in ov) return ov[metric];
  const t = state.targets?.[pharmacyId]?.[metric];
  if (!t) return null;
  const v = t[D.weekday(iso)];
  return v === undefined || v === null || v < 0 ? null : v;
}

export const STATUS_ORDER = { under: 4, relaxed: 3, ok: 2, over: 1, none: 0, closed: 0 };

/**
 * Besetzung eines Tages.
 * pharmacyId: konkrete Apotheke oder 'all' (Summe aller aktiven Apotheken)
 * @returns {{iso, closed, holidays, school, metrics:{[id]:{ist,soll,diff,status}}, status, present:{vm:[], nm:[]}, absent:[], requests:[], riskIfApproved:boolean}}
 */
export function staffingDay(state, iso, pharmacyId = 'all') {
  const key = iso + '|' + pharmacyId;
  const c = cache(state);
  if (c.staffing.has(key)) return c.staffing.get(key);

  const pharmacies = pharmacyId === 'all' ? state.pharmacies.filter((p) => p.active !== false) : state.pharmacies.filter((p) => p.id === pharmacyId);
  const pIds = new Set(pharmacies.map((p) => p.id));
  const hol = holidaysOn(state, iso);
  const closed = state.settings.holidaysClosed && hol.some((h) => h.closed);
  const school = schoolHolidayOn(state, iso);

  const ist = Object.fromEntries(METRICS.map((m) => [m.id, 0]));
  const istIfApproved = { ...ist };
  const present = { vm: [], nm: [] };
  const absent = [], requests = [];

  for (const st of state.staff) {
    if (!isEmployed(st, iso)) continue;
    const role = getRole(state, st.roleId);
    const ds = dayStatus(state, st, iso);
    if (!pIds.has(ds.pharmacyId)) continue;
    if (ds.codeDef?.absent && !ds.request) absent.push({ staff: st, status: ds });
    if (ds.request) requests.push({ staff: st, status: ds });
    const dsA = ds.request ? dayStatus(state, st, iso, { requestsAbsent: true }) : ds;
    for (const [target, s] of [[ist, ds], [istIfApproved, dsA]]) {
      for (const half of ['vm', 'nm']) {
        if (!s[half]) continue;
        if (role?.inTotal) target[half === 'vm' ? 'vm' : 'nm']++;
        if (role?.staffing === 'pta') target[half === 'vm' ? 'vPta' : 'nPta']++;
        if (role?.staffing === 'apo') target[half === 'vm' ? 'vApo' : 'nApo']++;
      }
    }
    if (ds.vm) present.vm.push(st);
    if (ds.nm) present.nm.push(st);
  }

  const metrics = {};
  let worst = 'none';
  let riskIfApproved = false;
  for (const m of METRICS) {
    let soll = null;
    for (const p of pharmacies) {
      const t = targetFor(state, p.id, m.id, iso);
      if (t !== null && t !== undefined) soll = (soll || 0) + t;
    }
    let status;
    if (closed) status = 'closed';
    else if (soll === null) status = 'none';
    else {
      const diff = ist[m.id] - soll;
      if (diff < 0) status = school && state.settings.schoolHolidayRelaxVm && m.half === 'vm' ? 'relaxed' : 'under';
      else status = diff === 0 ? 'ok' : 'over';
      if (istIfApproved[m.id] < soll && diff >= 0) riskIfApproved = true;
    }
    metrics[m.id] = { ist: ist[m.id], soll, diff: soll === null ? null : ist[m.id] - soll, status };
    if (STATUS_ORDER[status] > STATUS_ORDER[worst]) worst = status;
  }
  if (closed) worst = 'closed';
  const res = { iso, closed, holidays: hol, school, metrics, status: worst, present, absent, requests, riskIfApproved };
  c.staffing.set(key, res);
  return res;
}

/** Zusammenfassung über einen Zeitraum: Anzahl Tage je Status + Liste der Problemtage */
export function staffingRange(state, from, to, pharmacyId = 'all') {
  const days = D.range(from, to).map((iso) => staffingDay(state, iso, pharmacyId));
  const count = { under: 0, relaxed: 0, ok: 0, over: 0, none: 0, closed: 0 };
  for (const d of days) count[d.status]++;
  return { days, count, problems: days.filter((d) => d.status === 'under' || d.riskIfApproved) };
}

// ---------- Konten ----------
function round05(x) { return Math.round(x * 2) / 2; }
/** Rundung des Urlaubsanspruchs. Standard 'floor05' (auf halbe Tage abrunden) entspricht den Excel-Werten (28,33→28; 30,25→30; 17,875→17,5). */
export function roundVacation(x, mode = 'floor05') {
  const v = Math.round(x * 1000) / 1000;
  if (mode === 'nearest05') return round05(v);
  if (mode === 'up1') return Math.ceil(v);
  if (mode === 'law') return v % 1 >= 0.5 ? Math.ceil(v) : Math.floor(v * 100) / 100; // BUrlG §5 Abs. 2
  if (mode === 'none') return Math.round(v * 100) / 100;
  return Math.floor(v * 2) / 2;
}

/** Arbeitstage pro Woche laut Wochenplan (Excel-Regel: jede n-te Woche zählt 1/n; Mo–Sa) */
export function workDaysPerWeek(st, iso) {
  const sc = scheduleFor(st, iso || D.today());
  if (!sc) return 0;
  let n = 0;
  for (const r of sc.week) if (r && r.code) n += 1 / Math.max(1, Number(r.every) || 1);
  return Math.round(n * 100) / 100;
}

/** Urlaubsanspruch für ein Jahr: manuell > berechnet (Basis × Tage/Woche ÷ 6, auf 0,5 gerundet, anteilig bei Ein-/Austritt) */
export function vacationEntitlement(st, year) {
  const v = st.vacation || {};
  if (v.override && v.override[year] !== undefined && v.override[year] !== null && v.override[year] !== '') return Number(v.override[year]);
  const dpw = v.daysPerWeek === null || v.daysPerWeek === undefined || v.daysPerWeek === '' ? workDaysPerWeek(st, `${year}-07-01`) : Number(v.daysPerWeek);
  const full = ((Number(v.base) || 0) * dpw) / 6;
  let months = 12;
  const y0 = `${year}-01-01`, y1 = `${year}-12-31`;
  const s = st.startDate && st.startDate > y0 ? st.startDate : y0;
  const e = st.endDate && st.endDate < y1 ? st.endDate : y1;
  if (s > y1 || e < y0) return 0;
  if (s !== y0 || e !== y1) {
    // volle Monate der Beschäftigung (BUrlG §5: 1/12 je vollem Monat)
    const sm = D.ymd(s), em = D.ymd(e);
    months = 0;
    for (let m = 1; m <= 12; m++) {
      const first = D.makeISO(year, m, 1), last = D.makeISO(year, m, D.daysInMonth(year, m - 1));
      if (s <= first && e >= last) months++;
    }
    void sm; void em;
  }
  return roundVacation((full * months) / 12, st.__rounding);
}

/**
 * Jahreskonto einer Person.
 */
export function accounts(state, st, year, asOf = D.today()) {
  const key = st.id + '|' + year + '|' + asOf;
  const c = cache(state);
  if (c.accounts.has(key)) return c.accounts.get(key);
  const ent = state.entries?.[st.id] || {};
  const res = {
    year, sick: 0, vacTaken: 0, vacPlanned: 0, vacRequested: 0, vacUnpaid: 0, overtimeCalendar: 0, overtimeExtra: 0, overtimeDuty: 0,
    vacationList: [], sickList: [], overtimeList: [], codeCounts: {},
  };
  const prefix = String(year);
  for (const [iso, e] of Object.entries(ent)) {
    if (!iso.startsWith(prefix)) continue;
    const def = e.code ? getCode(state, e.code) : null;
    if (def) {
      res.codeCounts[def.id] = (res.codeCounts[def.id] || 0) + 1;
      if (def.request) { res.vacRequested += def.vacation || 0; res.vacationList.push({ iso, code: def.id, value: def.vacation || 0, request: true }); }
      else if (def.vacation) {
        if (iso <= asOf) res.vacTaken += def.vacation; else res.vacPlanned += def.vacation;
        res.vacationList.push({ iso, code: def.id, value: def.vacation });
      } else if (def.id === 'ul') { res.vacUnpaid++; res.vacationList.push({ iso, code: def.id, value: 0 }); }
      if (def.sick) { res.sick += def.sick; res.sickList.push({ iso, code: def.id, value: def.sick }); }
    }
    const h = Number(e.hours) || 0;
    if (h) { res.overtimeCalendar += h; res.overtimeList.push({ iso, hours: h, note: e.note || '', source: 'kalender' }); }
  }
  for (const x of state.overtimeExtra || []) {
    if (x.staffId === st.id && String(x.date || '').startsWith(prefix)) {
      res.overtimeExtra += Number(x.hours) || 0;
      res.overtimeList.push({ iso: x.date, hours: Number(x.hours) || 0, note: x.note || '', source: 'sonder', id: x.id, kind: extraKind(x) });
    }
  }
  if (state.settings.dutyCreditsOvertime) {
    for (const d of state.duties || []) {
      if (!String(d.date).startsWith(prefix)) continue;
      if (d.apoId !== st.id && d.ptaId !== st.id && d.driverId !== st.id) continue;
      const t = (state.settings.dutyTypes || []).find((x) => x.id === d.typeId);
      const h = Number(d.hours ?? t?.hours) || 0;
      if (h) { res.overtimeDuty += h; res.overtimeList.push({ iso: d.date, hours: h, note: 'Notdienst ' + (t?.label || ''), source: 'notdienst' }); }
    }
  }
  res.vacationList.sort((a, b) => a.iso.localeCompare(b.iso));
  res.sickList.sort((a, b) => a.iso.localeCompare(b.iso));
  res.overtimeList.sort((a, b) => a.iso.localeCompare(b.iso));
  res.entitlement = vacationEntitlement({ ...st, __rounding: state.settings.vacationRounding }, year);
  res.carryOver = Number(st.vacation?.carryOver?.[year]) || 0;
  res.selfDeclared = Number(st.vacation?.selfDeclared?.[year]) || 0;
  res.vacTotal = res.vacTaken + res.vacPlanned;
  res.vacAvailable = res.entitlement + res.carryOver;
  res.vacRemaining = res.vacAvailable - res.vacTotal; // Excel: Anspruch − genommen + Resturlaub Vorjahr
  res.vacRemainingIfApproved = res.vacRemaining - res.vacRequested;
  // Automatischer Übertrag aus dem Vorjahr (nur wenn eingeschaltet und kein eigener Übertrag gebucht ist)
  res.overtimeCarryAuto = autoCarry(state, st, year);
  if (res.overtimeCarryAuto) res.overtimeList.unshift({ iso: `${year}-01-01`, hours: res.overtimeCarryAuto, note: `Saldo Ende ${year - 1} (automatisch)`, source: 'uebertrag-auto', kind: 'uebertrag' });
  res.overtime = res.overtimeCalendar + res.overtimeExtra + res.overtimeDuty + res.overtimeCarryAuto;
  c.accounts.set(key, res);
  return res;
}

// ---------- Stundenkonto (Buchungsliste) ----------
/**
 * Arten von Stunden-Buchungen. Bei Sondereintragungen (state.overtimeExtra[].kind) ist `hours` immer die
 * WIRKUNG auf den Saldo (Auszahlung/Abbau werden negativ gespeichert).
 */
export const LEDGER_KINDS = {
  plus: { label: 'Überstunde', short: '+', manual: false },
  minus: { label: 'Minusstunde', short: '−', manual: false },
  notdienst: { label: 'Notdienst', short: 'ND', manual: false },
  korrektur: { label: 'Korrektur', short: 'K', manual: true, sign: 0, hint: 'Plus oder Minus, wie eingegeben' },
  auszahlung: { label: 'Auszahlung', short: 'A', manual: true, sign: -1, hint: 'ausgezahlte Stunden – werden abgezogen' },
  abbau: { label: 'Freizeitausgleich', short: 'F', manual: true, sign: -1, hint: 'Abbau durch freie Zeit – wird abgezogen' },
  uebertrag: { label: 'Übertrag Vorjahr', short: 'Ü', manual: true, sign: 0, hint: 'Saldo aus dem Vorjahr (Plus oder Minus)' },
};

/** Art einer Sondereintragung (alte Einträge ohne `kind`: Jahresabschluss-Überträge → 'uebertrag', sonst 'korrektur') */
export function extraKind(x) {
  if (x && LEDGER_KINDS[x.kind]?.manual) return x.kind;
  return x && x.transfer !== undefined && x.transfer !== null ? 'uebertrag' : 'korrektur';
}

/** Frühestes Jahr, in dem die Person Stunden-Daten hat (Grenze für den automatischen Übertrag) */
function firstHoursYear(state, st) {
  let min = Infinity;
  for (const [iso, e] of Object.entries(state.entries?.[st.id] || {})) if (Number(e?.hours)) min = Math.min(min, Number(iso.slice(0, 4)));
  for (const x of state.overtimeExtra || []) if (x.staffId === st.id && x.date) min = Math.min(min, Number(String(x.date).slice(0, 4)));
  if (state.settings?.dutyCreditsOvertime) {
    for (const d of state.duties || []) if (d.date && (d.apoId === st.id || d.ptaId === st.id || d.driverId === st.id)) min = Math.min(min, Number(String(d.date).slice(0, 4)));
  }
  return min;
}

/**
 * Automatischer Übertrag für `year` = Saldo am 31.12. des Vorjahres.
 * Nur aktiv bei settings.overtimeAutoCarry === true UND wenn im Jahr noch keine Übertrag-Buchung
 * (overtimeExtra mit kind 'uebertrag' bzw. aus dem Jahresabschluss) existiert – so wird nie doppelt gezählt.
 * Rekursiv: der Vorjahres-Saldo enthält seinerseits den Übertrag aus dem Jahr davor.
 */
export function autoCarry(state, st, year) {
  if (!state.settings?.overtimeAutoCarry) return 0;
  const prefix = String(year);
  const explicit = (state.overtimeExtra || []).some((x) => x.staffId === st.id && String(x.date || '').startsWith(prefix) && extraKind(x) === 'uebertrag');
  if (explicit) return 0;
  if (year - 1 < firstHoursYear(state, st)) return 0;
  const prev = accounts(state, st, year - 1, `${year - 1}-12-31`).overtime;
  return Math.round(prev * 10000) / 10000;
}

/**
 * Stundenkonto eines Jahres: alle Buchungen chronologisch mit laufendem Saldo.
 * @returns {{year, rows:[{iso, weekday, kind, label, hours, note, source, id?, balance}], carry, plus, minus, duty,
 *   correction, payout, reduce, plusTotal, minusTotal, balance, balanceAsOf, byKind, byMonth:number[12]}}
 *   plus/minus = im Planer eingetragene Über-/Minusstunden (minus ist negativ); plusTotal/minusTotal = alle
 *   positiven/negativen Buchungen ohne Übertrag. balance entspricht accounts().overtime.
 */
export function ledger(state, st, year, asOf = D.today()) {
  const a = accounts(state, st, year, asOf);
  const rows = a.overtimeList.map((o) => {
    let kind;
    if (o.source === 'kalender') kind = o.hours >= 0 ? 'plus' : 'minus';
    else if (o.source === 'notdienst') kind = 'notdienst';
    else kind = o.kind || 'korrektur';
    return { iso: o.iso, weekday: D.weekday(o.iso), kind, label: LEDGER_KINDS[kind].label, hours: o.hours, note: o.note || '', source: o.source, id: o.id || null };
  });
  // Übertrag zuerst, sonst nach Datum (stabil)
  const order = (r) => (r.kind === 'uebertrag' ? 0 : 1);
  rows.sort((x, y) => x.iso.localeCompare(y.iso) || order(x) - order(y));
  const byKind = Object.fromEntries(Object.keys(LEDGER_KINDS).map((k) => [k, 0]));
  const byMonth = Array(12).fill(0);
  let run = 0, plusTotal = 0, minusTotal = 0, balanceAsOf = 0;
  for (const r of rows) {
    run = Math.round((run + r.hours) * 10000) / 10000;
    r.balance = run;
    byKind[r.kind] += r.hours;
    byMonth[D.ymd(r.iso).m - 1] += r.hours;
    if (r.kind !== 'uebertrag') { if (r.hours > 0) plusTotal += r.hours; else minusTotal += r.hours; }
    if (r.iso <= asOf) balanceAsOf = run;
  }
  return {
    year, rows,
    carry: byKind.uebertrag, carryAuto: a.overtimeCarryAuto,
    plus: byKind.plus, minus: byKind.minus, duty: byKind.notdienst,
    correction: byKind.korrektur, payout: byKind.auszahlung, reduce: byKind.abbau,
    plusTotal, minusTotal, balance: run, balanceAsOf, byKind, byMonth,
  };
}

/**
 * Urlaubskonto: jede Urlaubsbuchung mit Status und laufendem Rest; zusätzlich zusammenhängende Zeiträume.
 * Anfragen (?) und „ohne Berechnung“ (ul) verändern den Rest nicht.
 * @returns {{available, days:[{iso, weekday, code, value, status:'taken'|'planned'|'request'|'unpaid', rest}],
 *   periods:[{from, to, days, count, status, codes:[], rest}]}}
 */
export function vacationLedger(state, st, year, asOf = D.today()) {
  const a = accounts(state, st, year, asOf);
  let rest = a.vacAvailable;
  const days = a.vacationList.map((v) => {
    const status = v.request ? 'request' : v.code === 'ul' ? 'unpaid' : v.iso <= asOf ? 'taken' : 'planned';
    if (status === 'taken' || status === 'planned') rest = Math.round((rest - v.value) * 1000) / 1000;
    return { iso: v.iso, weekday: D.weekday(v.iso), code: v.code, value: status === 'unpaid' || status === 'request' ? (status === 'request' ? v.value : 0) : v.value, status, rest };
  });
  // Zeiträume: gleicher Status, Lücken nur über Sonntage, arbeitsfreie Tage laut Plan oder geschlossene Feiertage (max. 4 Tage)
  const periods = [];
  for (const d of days) {
    const last = periods[periods.length - 1];
    if (last && last.status === d.status) {
      const gap = D.range(D.addDays(last.to, 1), D.addDays(d.iso, -1));
      if (gap.length <= 4 && gap.every((g) => D.weekday(g) === 6 || !plannedCode(state, st, g) || isClosedHoliday(state, g))) {
        last.to = d.iso; last.days += d.value; last.count++; last.rest = d.rest;
        if (!last.codes.includes(d.code)) last.codes.push(d.code);
        continue;
      }
    }
    periods.push({ from: d.iso, to: d.iso, days: d.value, count: 1, status: d.status, codes: [d.code], rest: d.rest });
  }
  return { available: a.vacAvailable, days, periods };
}

// ---------- Tagesinformationen ----------
export function birthdayMatches(date, iso) {
  if (!date) return false;
  const md = date.startsWith('--') ? date.slice(2) : date.slice(5);
  if (md === '02-29' && !iso.endsWith('02-29')) {
    const y = D.ymd(iso).y;
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    return !leap && iso.endsWith('02-28');
  }
  return iso.slice(5) === md;
}

export function eventOccursOn(ev, iso) {
  const start = ev.date;
  if (!start) return false;
  const end = ev.endDate || start;
  const repeat = ev.repeat || 'none';
  if (repeat === 'none') return iso >= start && iso <= end;
  if (Array.isArray(ev.exDates) && ev.exDates.includes(iso)) return false; // einzelne Wiederholung ausgelassen
  if (iso < start) return false;
  if (ev.repeatUntil && iso > ev.repeatUntil) return false;
  const len = D.diffDays(start, end);
  for (let back = 0; back <= len; back++) {
    const probe = D.addDays(iso, -back);
    if (probe < start) break;
    if (repeat === 'yearly' && probe.slice(5) === start.slice(5)) return true;
    if (repeat === 'monthly' && probe.slice(8) === start.slice(8)) return true;
    if (repeat === 'weekly' && D.diffDays(start, probe) % 7 === 0) return true;
    if (repeat === 'daily') return true;
  }
  return false;
}

/** Alle Informationen zu einem Tag (für Kalender, Tooltips, Tagesdetails) */
export function dayInfo(state, iso) {
  const c = cache(state);
  if (c.dayInfo.has(iso)) return c.dayInfo.get(iso);
  const holidays = holidaysOn(state, iso);
  const school = schoolHolidayOn(state, iso);
  const birthdays = [];
  for (const st of state.staff) {
    if (st.birthday && st.active !== false && birthdayMatches(st.birthday, iso)) {
      birthdays.push({ name: st.name, staffId: st.id, age: st.birthday.startsWith('--') ? null : D.ageOn(st.birthday, iso), kind: 'personal', wishes: st.wishes });
    }
  }
  for (const b of state.birthdays || []) {
    if (birthdayMatches(b.date, iso)) birthdays.push({ name: b.name, id: b.id, age: b.date.startsWith('--') ? null : D.ageOn(b.date, iso), kind: b.kind || 'privat', note: b.note });
  }
  const events = (state.events || []).filter((e) => eventOccursOn(e, iso)).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const duties = (state.duties || []).filter((d) => d.date === iso);
  const infos = (state.infos || []).filter((i) => (i.from || i.to) && D.within(iso, i.from, i.to));
  const note = state.dayNotes?.[iso] || '';
  const res = { iso, weekday: D.weekday(iso), holidays, school, birthdays, events, duties, infos, note };
  c.dayInfo.set(iso, res);
  return res;
}

/** Nächste Ereignisse ab heute (für Übersicht) */
export function upcoming(state, from, days = 30) {
  const out = [];
  for (const iso of D.range(from, D.addDays(from, days - 1))) {
    const i = dayInfo(state, iso);
    for (const h of i.holidays) out.push({ iso, type: 'holiday', title: h.name, item: h });
    for (const b of i.birthdays) out.push({ iso, type: 'birthday', title: b.name + (b.age ? ` (${b.age})` : ''), item: b });
    for (const e of i.events) out.push({ iso, type: 'event', title: e.title, item: e });
    for (const d of i.duties) out.push({ iso, type: 'duty', title: 'Notdienst', item: d });
  }
  return out;
}

/** Konflikte/Hinweise für eine Person an einem Tag (z.B. Urlaub an Feiertag, Notdienst trotz Urlaub) */
export function warningsFor(state, st, iso) {
  const w = [];
  const ds = dayStatus(state, st, iso);
  if (ds.codeDef?.vacation && isClosedHoliday(state, iso)) w.push('Urlaub an einem Feiertag – zählt trotzdem als Urlaubstag.');
  if (ds.codeDef?.vacation && !ds.planned) w.push('Urlaub an einem Tag, an dem laut Wochenplan nicht gearbeitet wird.');
  const duty = (state.duties || []).find((d) => d.date === iso && (d.apoId === st.id || d.ptaId === st.id || d.driverId === st.id));
  if (duty && ds.codeDef?.absent && !ds.request) w.push('Notdienst eingeteilt, aber abwesend.');
  return w;
}

/** Markierung (Person + Tag) → {id, color, label} oder null */
export function markFor(state, staffId, iso) {
  const id = state.entries?.[staffId]?.[iso]?.mark;
  if (!id) return null;
  return (state.settings.markColors || []).find((m) => m.id === id) || null;
}

/** Statusfarben (für Ampel) */
export const STATUS_LABEL = {
  under: 'Unterbesetzt', relaxed: 'Unterbesetzt (Ferien – erlaubt)', ok: 'Genau besetzt (kein Puffer)', over: 'Gut besetzt (Puffer)', none: 'Kein Bedarf', closed: 'Geschlossen',
};

/** Leert die Zwischenspeicher (nach direkter Mutation) */
export function invalidate(state) { caches.delete(state); }
