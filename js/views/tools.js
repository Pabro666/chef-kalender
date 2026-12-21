// Werkzeuge: Kasse-Waage (Scheine/Münzen wiegen statt zählen), Urlaubsanspruch-Rechner, Datumsrechner, Notdienst-Vergütung.
// Jeder Rechner hat einen Bereich „⚙ Anpassen“: dort legt der Chef fest, WIE gerechnet wird (gespeichert in state.settings,
// neue Felder unter settings.tools.<rechner> bzw. settings.dutyComp – Standardwerte in js/core/model.js).
import { h, input, select, field, num, modal, toast, confirmDialog } from '../ui/dom.js';
import * as D from '../core/dates.js';
import * as E from '../core/engine.js';
import { DEFAULT_TOOL_SETTINGS, DEFAULT_DUTY_COMP, normalizeToolSettings, normalizeDutyComp } from '../core/model.js';
import { dutyCredit, dutyCreditForDate, dutyOverview, fmtMin, DUTY_ROW_LABELS, ROUNDING_OPTIONS } from '../core/dutycomp.js';
import { formatDuration, formatHoursDec, parseDuration } from '../core/duration.js';

/** Standardgewichte (Gramm je Schein, Europa-Serie). 100/200 € sind Schätzungen. */
export const DEFAULT_NOTE_WEIGHTS = { 200: 1.1, 100: 1.0, 50: 0.941, 20: 0.864, 10: 0.76, 5: 0.717 };
const ESTIMATED = new Set(['200', '100']);
/** Münzgewichte laut EZB (Gramm je Münze); Schlüssel in Cent */
export const DEFAULT_COIN_WEIGHTS = { 200: 8.5, 100: 7.5, 50: 7.8, 20: 5.74, 10: 4.1, 5: 3.92, 2: 3.06, 1: 2.3 };
const NOTES = [200, 100, 50, 20, 10, 5];
const COINS = [200, 100, 50, 20, 10, 5, 2, 1];
const ROUNDINGS = [
  { value: 'floor05', label: 'Auf halbe Tage abrunden (wie Excel)' },
  { value: 'nearest05', label: 'Auf halbe Tage runden' },
  { value: 'up1', label: 'Auf ganze Tage aufrunden' },
  { value: 'law', label: 'Gesetzlich (BUrlG §5)' },
  { value: 'none', label: 'Nicht runden' },
];

// Eingaben überleben ein Neu-Zeichnen der Ansicht (nur bis zum Neuladen der Seite)
const mem = {
  notes: {}, coins: {}, showCoins: false,
  open: { cash: false, vac: false, date: false, duty: false }, // „⚙ Anpassen“ aufgeklappt?
  vac: { base: null, dpw: null, months: 12, rounding: null },
  d1: { from: '', to: '' }, d2: { from: '', to: '', sat: null }, d3: { from: '', n: 10, mode: 'cal' },
  duty: { date: '', wd: '', staffId: '' },
};

/** Rechnet Gramm in Stückzahl. Liefert {count, exact, off} – off = Abweichung vom ganzzahligen Wert in Stück. mode: round | floor */
export function weighCount(grams, perPiece, mode = 'round') {
  const g = Number(grams), w = Number(perPiece);
  if (!(g > 0) || !(w > 0)) return { count: 0, exact: 0, off: 0 };
  const exact = g / w;
  const count = mode === 'floor' ? Math.floor(exact + 1e-9) : Math.round(exact);
  return { count, exact, off: exact - Math.round(exact) };
}

const toolCfg = (ctx) => normalizeToolSettings(ctx.state.settings.tools);
function saveTool(ctx, key, patch, label) {
  ctx.store.update((s) => { s.settings.tools = normalizeToolSettings(s.settings.tools); Object.assign(s.settings.tools[key], patch); }, label);
}

/** Aufklappbarer Bereich „⚙ Anpassen“ mit „↺ Standard“ */
function adjustBox(key, body, onReset) {
  const d = h('details.tools-adjust', { open: !!mem.open[key] },
    h('summary', h('span', '⚙ Anpassen'), h('small.muted', ' – bestimmen, wie gerechnet wird')),
    h('div.tools-adjust-body', body,
      h('div.row.tools-adjust-foot',
        h('button.btn.btn-small', { type: 'button', title: 'Alle Werte dieses Rechners auf die Standardwerte zurücksetzen', onclick: async () => {
          if (await confirmDialog('Alle Einstellungen dieses Rechners auf die Standardwerte zurücksetzen? (Rückgängig mit Strg+Z möglich)', { ok: '↺ Standard' })) onReset();
        } }, '↺ Standard'))));
  d.addEventListener('toggle', () => { mem.open[key] = d.open; });
  return d;
}
/** „So wird gerechnet: …“ */
const formula = (...text) => h('p.tools-formula', h('strong', 'So wird gerechnet: '), ...text);
const dec = (v) => String(v ?? '').replace('.', ',');

const euro = (v) => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const parseNum = (s) => { const v = Number(String(s ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(v) ? v : NaN; };

export default {
  id: 'werkzeuge',
  title: 'Werkzeuge',
  icon: '🧰',
  render(root, ctx) {
    root.append(
      h('div.page-title', h('h1', 'Werkzeuge'), h('span.muted', 'Kleine Helfer für den Apothekenalltag')),
      h('div.tools-grid',
        cashCard(ctx),
        h('div.tools-col', vacationCard(ctx), dateCard(ctx))),
      dutyCard(ctx),
      futureTiles());
  },
};

// =====================================================================================
// Kasse-Waage
// =====================================================================================
function weightsOf(ctx, key, defaults) {
  return { ...defaults, ...(ctx.state.settings[key] || {}) };
}

function weighTable(ctx, { kind, units, weights, store, label, onChange, cfg }) {
  const rows = [];
  const totalEl = h('strong.tools-total-val', euro(0));
  const countEls = {}, euroEls = {}, hintEls = {};
  const recalc = () => {
    let total = 0;
    for (const u of units) {
      const g = parseNum(store[u]);
      const r = weighCount(g, weights[u], cfg.countMode);
      const value = kind === 'notes' ? r.count * u : (r.count * u) / 100;
      total += value;
      countEls[u].textContent = g > 0 ? String(r.count) : '–';
      euroEls[u].textContent = g > 0 ? euro(value) : '–';
      const bad = g > 0 && Math.abs(r.off) > (Number(cfg.tolerance) || 0.25);
      hintEls[u].textContent = g > 0 && (bad || (r.count === 0)) ? (r.count === 0 ? 'zu leicht für 1 Stück' : `≈ ${num(r.exact, 2)} Stück – bitte nachzählen`) : '';
      hintEls[u].parentElement.classList.toggle('tools-warn-row', !!bad);
    }
    totalEl.textContent = euro(total);
    onChange?.();
  };
  for (const u of units) {
    const name = kind === 'notes' ? `${u} €` : u >= 100 ? `${u / 100} €` : `${u} ct`;
    const inp = input({ type: 'text', inputmode: 'decimal', value: store[u] ?? '', placeholder: '0', 'aria-label': `Gewicht ${name} in Gramm`, class: 'tools-gram' });
    inp.addEventListener('input', () => { store[u] = inp.value; recalc(); });
    countEls[u] = h('td.num.tools-count');
    euroEls[u] = h('td.num.tools-euro');
    hintEls[u] = h('small.tools-hint');
    rows.push(h('tr',
      h('th', { scope: 'row' }, h('span.tools-denom.tools-denom-' + kind, name)),
      h('td', h('div.tools-gram-wrap', inp, h('span.muted', 'g'))),
      countEls[u], euroEls[u],
      h('td.tools-hint-cell', hintEls[u])));
  }
  const table = h('div.table-wrap', h('table.table.tools-table',
    h('thead', h('tr', h('th', label), h('th', 'Gewicht'), h('th.num', 'Stück'), h('th.num', 'Betrag'), h('th', h('span.hidden', 'Hinweis')))),
    h('tbody', rows),
    h('tfoot', h('tr', h('th', { colspan: 3 }, 'Summe'), h('td.num', totalEl), h('td')))));
  recalc();
  return { table, recalc };
}

function cashCard(ctx) {
  const noteW = weightsOf(ctx, 'cashScale', DEFAULT_NOTE_WEIGHTS);
  const coinW = weightsOf(ctx, 'coinScale', DEFAULT_COIN_WEIGHTS);
  const cfg = toolCfg(ctx).cash;
  const grand = h('strong', euro(0));
  const onChange = () => { grand.textContent = euro(sumAll(noteW, coinW, cfg.countMode)); };
  const notes = weighTable(ctx, { kind: 'notes', units: NOTES, weights: noteW, store: mem.notes, label: 'Schein', onChange, cfg });
  const coins = weighTable(ctx, { kind: 'coins', units: COINS, weights: coinW, store: mem.coins, label: 'Münze', onChange, cfg });

  const clear = h('button.btn.btn-small', { type: 'button', onclick: () => { mem.notes = {}; mem.coins = {}; ctx.refresh(); } }, 'Leeren');
  const tol = input({ type: 'text', inputmode: 'decimal', value: dec(cfg.tolerance), 'aria-label': 'Warnung ab Abweichung in Stück', class: 'tools-short' });
  tol.addEventListener('change', () => {
    const v = parseNum(tol.value);
    if (!(v > 0 && v < 0.5)) { toast('Bitte einen Wert zwischen 0,05 und 0,49 eingeben', { type: 'warn' }); tol.value = dec(cfg.tolerance); return; }
    saveTool(ctx, 'cash', { tolerance: v }, 'Kasse-Waage: Warnschwelle geändert');
  });
  const mode = select([{ value: 'round', label: 'auf ganze Stück runden (kaufmännisch)' }, { value: 'floor', label: 'immer abrunden (vorsichtig)' }], cfg.countMode, { 'aria-label': 'Anzahl ermitteln' });
  mode.addEventListener('change', () => saveTool(ctx, 'cash', { countMode: mode.value }, 'Kasse-Waage: Zählweise geändert'));
  const adjust = adjustBox('cash', h('div.stack',
    h('div.form-grid', field('Anzahl ermitteln', mode), field('Warnung ab Abweichung (Stück)', tol, 'Standard 0,25 – liegt das Ergebnis weiter als so viele Stück neben einer ganzen Zahl, erscheint „bitte nachzählen“.')),
    h('h3', 'Gewicht je Schein'),
    h('p.muted.tools-small', 'Am genauesten: wiege 10 oder 100 neue Scheine und klicke auf „aus Probe“.'),
    weightEditor(ctx, 'cashScale', NOTES, noteW, DEFAULT_NOTE_WEIGHTS, (u) => `${u} €`),
    h('h3', 'Gewicht je Münze'),
    weightEditor(ctx, 'coinScale', COINS, coinW, DEFAULT_COIN_WEIGHTS, (u) => (u >= 100 ? `${u / 100} €` : `${u} ct`))),
  () => ctx.store.update((s) => {
    s.settings.cashScale = { ...DEFAULT_NOTE_WEIGHTS }; s.settings.coinScale = { ...DEFAULT_COIN_WEIGHTS };
    s.settings.tools = normalizeToolSettings(s.settings.tools); s.settings.tools.cash = { ...DEFAULT_TOOL_SETTINGS.cash };
  }, 'Kasse-Waage auf Standard zurückgesetzt'));

  return h('section.card.tools-card.tools-cash',
    h('div.card-head', h('h2', '⚖️ Kasse-Waage'), h('div.row', clear)),
    h('p.tools-intro', 'Scheine wiegen statt zählen: Lege jede Scheinart einzeln auf die Waage und trag das Gewicht in Gramm ein. Die Anzahl wird auf ganze Scheine gerundet.'),
    h('p.tools-note', 'ℹ️ Die Gewichte gelten für die ', h('strong', 'neue Euro-Serie (Europa-Serie)'), '. Alte Scheine sind schwerer bzw. leichter – nicht mischen! 100 € und 200 € sind Schätzwerte (bitte einmal nachwiegen).'),
    notes.table,
    h('div.tools-coins-toggle',
      h('button.btn.btn-small.btn-ghost', { type: 'button', 'aria-expanded': String(mem.showCoins), onclick: () => { mem.showCoins = !mem.showCoins; ctx.refresh(); } }, mem.showCoins ? '▾ Münzen ausblenden' : '▸ Münzen / Münzrollen auch wiegen')),
    mem.showCoins ? h('div', h('p.tools-small.muted', 'Münzen nach Sorten getrennt wiegen. Gewichte laut Europäischer Zentralbank. Bei Münzrollen das Papier vorher abziehen (oder leere Rolle mitwiegen und abziehen).'), coins.table) : null,
    mem.showCoins ? h('p.tools-grand', 'Scheine + Münzen: ', grand) : null,
    formula(`Anzahl = Gewicht ÷ Gewicht je Stück, ${cfg.countMode === 'floor' ? 'immer abgerundet' : 'auf ganze Stück gerundet'}; Betrag = Anzahl × Wert. `,
      `Weicht das Ergebnis mehr als ±${num(cfg.tolerance, 2)} Stück von einer ganzen Zahl ab, kommt der Hinweis „bitte nachzählen“.`),
    adjust);
}

function sumAll(noteW, coinW, mode) {
  let t = 0;
  for (const u of NOTES) t += weighCount(parseNum(mem.notes[u]), noteW[u], mode).count * u;
  for (const u of COINS) t += (weighCount(parseNum(mem.coins[u]), coinW[u], mode).count * u) / 100;
  return t;
}

function weightEditor(ctx, key, units, current, defaults, name) {
  const save = (u, v, label) => ctx.store.update((s) => { s.settings[key] = { ...defaults, ...(s.settings[key] || {}), [u]: v }; }, label);
  return h('div.table-wrap', h('table.table.tools-wtable',
    h('thead', h('tr', h('th', ''), h('th', 'g je Stück'), h('th', 'Standard'), h('th', h('span.hidden', 'Aktion')))),
    h('tbody', units.map((u) => {
      const inp = input({ type: 'text', inputmode: 'decimal', value: String(current[u]).replace('.', ','), 'aria-label': `Gewicht ${name(u)}`, class: 'tools-gram' });
      inp.addEventListener('change', () => {
        const v = parseNum(inp.value);
        if (!(v > 0 && v < 50)) { toast('Bitte ein Gewicht in Gramm eingeben, z.B. 0,941', { type: 'warn' }); inp.value = String(current[u]).replace('.', ','); return; }
        save(u, v, `Gewicht ${name(u)} geändert`);
      });
      const changed = Number(current[u]) !== Number(defaults[u]);
      return h('tr',
        h('th', { scope: 'row' }, name(u), key === 'cashScale' && ESTIMATED.has(String(u)) ? h('small.tools-est', ' Schätzung') : null),
        h('td', inp),
        h('td.muted', num(defaults[u], 3)),
        h('td.nowrap',
          h('button.btn.btn-small', { type: 'button', onclick: () => calibrate(name(u), (v) => save(u, v, `Gewicht ${name(u)} aus Probe`)) }, 'aus Probe'),
          changed ? h('button.icon-btn', { type: 'button', title: 'Standard wiederherstellen', 'aria-label': 'Standard wiederherstellen', onclick: () => save(u, defaults[u], `Gewicht ${name(u)} zurückgesetzt`) }, '↺') : null));
    }))));
}

function calibrate(name, onSave) {
  const cnt = input({ type: 'number', min: 1, value: 10, autofocus: true });
  const g = input({ type: 'text', inputmode: 'decimal', placeholder: 'z.B. 9,41' });
  const out = h('p.tools-result');
  const upd = () => { const c = Number(cnt.value), w = parseNum(g.value); out.textContent = c > 0 && w > 0 ? `= ${num(w / c, 4)} g je Stück` : ''; };
  cnt.addEventListener('input', upd); g.addEventListener('input', upd);
  modal({
    title: `Gewicht ${name} aus Probe`,
    body: h('div.stack', h('p.muted', 'Zähle eine bekannte Anzahl ab (je mehr, desto genauer) und wiege sie.'), h('div.form-grid', field('Anzahl', cnt), field('Gewicht in Gramm', g)), out),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Übernehmen', kind: 'primary', onClick: () => {
        const c = Number(cnt.value), w = parseNum(g.value);
        if (!(c > 0 && w > 0)) { out.textContent = 'Bitte Anzahl und Gewicht eingeben.'; return false; }
        onSave(Math.round((w / c) * 10000) / 10000);
        return true;
      } },
    ],
  });
}

// =====================================================================================
// Urlaubsanspruch
// =====================================================================================
/** Urlaubsanspruch nach den Einstellungen des Rechners (ungerundet) */
export function vacationRaw({ base, dpw, months = 12, basisDays = 6, prorate = true }) {
  const full = (base * dpw) / (basisDays || 6);
  return prorate ? (full * months) / 12 : full;
}

function vacationCard(ctx) {
  const cfg = toolCfg(ctx).vacation;
  const v = mem.vac;
  if (v.base === null) v.base = cfg.base;
  if (v.dpw === null) v.dpw = cfg.dpw;
  if (!v.rounding) v.rounding = ctx.state.settings.vacationRounding || 'floor05';
  const base = input({ type: 'text', inputmode: 'decimal', value: dec(v.base), 'aria-label': 'Basis-Urlaub' });
  const dpw = input({ type: 'text', inputmode: 'decimal', value: dec(v.dpw), 'aria-label': 'Arbeitstage pro Woche' });
  const months = select(Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `${i + 1} ${i ? 'volle Monate' : 'voller Monat'}` })), v.months);
  const rnd = select(ROUNDINGS, v.rounding);
  const res = h('div.tools-result');
  const all = h('table.mini-table.tools-alltable');
  const recalc = () => {
    v.base = parseNum(base.value); v.dpw = parseNum(dpw.value); v.months = Number(months.value); v.rounding = rnd.value;
    if (!(v.base >= 0) || !(v.dpw >= 0) || v.dpw > 7) { res.replaceChildren(h('span.danger-text', 'Bitte gültige Zahlen eingeben (Tage/Woche 0–7).')); all.replaceChildren(); return; }
    const raw = vacationRaw({ base: v.base, dpw: v.dpw, months: v.months, basisDays: cfg.basisDays, prorate: cfg.prorate });
    const partial = cfg.prorate && v.months < 12;
    res.replaceChildren(
      h('div.tools-big', num(E.roundVacation(raw, v.rounding), 2), h('small', ' Tage')),
      h('div.muted.tools-small', `${num(v.base, 2)} × ${num(v.dpw, 2)} ÷ ${num(cfg.basisDays, 2)}${partial ? ` × ${v.months}/12` : ''} = ${num(raw, 3)} (ungerundet)`));
    all.replaceChildren(h('tbody', ROUNDINGS.map((r) => h('tr' + (r.value === v.rounding ? '.tools-sel' : ''), h('td', r.label), h('td.num', num(E.roundVacation(raw, r.value), 2))))));
  };
  for (const el of [base, dpw]) el.addEventListener('input', recalc);
  for (const el of [months, rnd]) el.addEventListener('change', recalc);
  recalc();

  // ⚙ Anpassen
  const numIn = (val, label, key, min, max, msg) => {
    const el = input({ type: 'text', inputmode: 'decimal', value: dec(val), 'aria-label': label, class: 'tools-short' });
    el.addEventListener('change', () => {
      const x = parseNum(el.value);
      if (!(x >= min && x <= max)) { toast(msg, { type: 'warn' }); el.value = dec(val); return; }
      if (key === 'base') v.base = x;
      if (key === 'dpw') v.dpw = x;
      saveTool(ctx, 'vacation', { [key]: x }, `Urlaubsrechner: ${label} geändert`);
    });
    return el;
  };
  const prorate = h('input', { type: 'checkbox', checked: !!cfg.prorate, onchange: (e) => saveTool(ctx, 'vacation', { prorate: e.target.checked }, 'Urlaubsrechner: anteilige Berechnung geändert') });
  const gRnd = select(ROUNDINGS, ctx.state.settings.vacationRounding || 'floor05', { 'aria-label': 'Rundung' });
  gRnd.addEventListener('change', () => { v.rounding = gRnd.value; ctx.store.update((s) => { s.settings.vacationRounding = gRnd.value; }, 'Urlaubs-Rundung geändert'); });
  const adjust = adjustBox('vac', h('div.stack',
    h('div.form-grid',
      field('Grundanspruch (Tage)', numIn(cfg.base, 'Grundanspruch', 'base', 0, 60, 'Bitte 0–60 Tage eingeben.'), 'Wird im Rechner vorausgefüllt.'),
      field('… bezogen auf eine Woche mit (Tagen)', numIn(cfg.basisDays, 'Tage-Woche', 'basisDays', 1, 7, 'Bitte 1–7 Tage eingeben.'), 'Excel/Tarif: 6-Tage-Woche (Mo–Sa). Bei Anspruch in einer 5-Tage-Woche: 5.'),
      field('Arbeitstage pro Woche (Vorgabe)', numIn(cfg.dpw, 'Arbeitstage pro Woche', 'dpw', 0, 7, 'Bitte 0–7 eingeben.')),
      field('Rundung (gilt auch für die Urlaubskonten)', gRnd)),
    h('label.check', prorate, h('span', 'Bei Eintritt/Austritt im Jahr anteilig rechnen (1/12 je vollem Monat)')),
    h('p.muted.tools-small', 'Hinweis: Die Urlaubskonten der Mitarbeiter rechnen wie die Excel mit der 6-Tage-Woche; Basis-Woche und Vorgaben hier gelten nur für diesen Rechner. Die Rundung gilt für beide.')),
  () => {
    v.base = DEFAULT_TOOL_SETTINGS.vacation.base; v.dpw = DEFAULT_TOOL_SETTINGS.vacation.dpw; v.rounding = 'floor05';
    ctx.store.update((s) => { s.settings.tools = normalizeToolSettings(s.settings.tools); s.settings.tools.vacation = { ...DEFAULT_TOOL_SETTINGS.vacation }; s.settings.vacationRounding = 'floor05'; }, 'Urlaubsrechner auf Standard zurückgesetzt');
  });
  const rLabel = ROUNDINGS.find((r) => r.value === (ctx.state.settings.vacationRounding || 'floor05'))?.label || '';
  const rText = rLabel ? rLabel[0].toLowerCase() + rLabel.slice(1) : '';

  return h('section.card.tools-card',
    h('h2', '🏖️ Urlaubsanspruch-Rechner'),
    h('p.tools-intro', `Basis-Urlaub (bei ${num(cfg.basisDays, 2)}-Tage-Woche) × Arbeitstage pro Woche ÷ ${num(cfg.basisDays, 2)}.`),
    h('div.form-grid.tools-form',
      field(`Basis (Tage bei ${num(cfg.basisDays, 2)}-Tage-Woche)`, base, 'z.B. 34, 33 oder 24'),
      field('Arbeitstage pro Woche', dpw, 'z.B. 5 · 2,5 · 4,25 (jeden 4. Sa = 0,25)'),
      cfg.prorate ? field('Beschäftigt im Jahr', months) : null,
      field('Rundung', rnd)),
    res,
    h('details.tools-details', h('summary', 'Alle Rundungsarten vergleichen'), all),
    formula(`Anspruch = Grundanspruch × Arbeitstage pro Woche ÷ ${num(cfg.basisDays, 2)}`,
      cfg.prorate ? ' × volle Beschäftigungsmonate ÷ 12' : ' (immer voller Jahresanspruch)', `; danach ${rText}.`),
    adjust);
}

// =====================================================================================
// Datumsrechner
// =====================================================================================
function isOffHoliday(state, iso, holidays) {
  if (holidays === 'none') return false;
  const list = E.holidaysOn(state, iso);
  return holidays === 'legal' ? list.some((x) => x.kind === 'gesetzlich' && x.closed) : list.some((x) => x.closed);
}

/** Arbeitstage (ohne Sonntage und Feiertage; optional ohne Samstage) zwischen a und b, beide inklusive.
 *  holidays: 'closed' (alle geschlossenen Feiertage) | 'legal' (nur gesetzliche) | 'none' (Feiertage zählen mit) */
export function workDaysBetween(state, a, b, { saturday = true, holidays = 'closed' } = {}) {
  if (!a || !b) return { days: 0, holidays: [] };
  if (b < a) [a, b] = [b, a];
  let n = 0;
  const hol = [];
  for (const iso of D.range(a, b)) {
    const wd = D.weekday(iso);
    if (wd === 6 || (!saturday && wd === 5)) continue;
    if (isOffHoliday(state, iso, holidays)) { hol.push({ iso, names: E.holidaysOn(state, iso).filter((x) => x.closed).map((x) => x.name).join(', ') }); continue; }
    n++;
  }
  return { days: n, holidays: hol };
}

/** Datum + n Arbeitstage (Standard Mo–Sa ohne geschlossene Feiertage) */
export function addWorkDays(state, from, n, { saturday = true, holidays = 'closed' } = {}) {
  let d = from, left = Math.abs(n);
  const step = n < 0 ? -1 : 1;
  let guard = 0;
  while (left > 0 && guard++ < 5000) {
    d = D.addDays(d, step);
    const wd = D.weekday(d);
    if (wd === 6 || (!saturday && wd === 5) || isOffHoliday(state, d, holidays)) continue;
    left--;
  }
  return d;
}

const HOLIDAY_MODES = [
  { value: 'closed', label: 'alle Feiertage abziehen, an denen geschlossen ist' },
  { value: 'legal', label: 'nur gesetzliche Feiertage abziehen' },
  { value: 'none', label: 'Feiertage zählen als Arbeitstag' },
];

function dateCard(ctx) {
  const t = D.today();
  const { state } = ctx;
  const cfg = toolCfg(ctx).date;
  if (mem.d2.sat === null) mem.d2.sat = !!cfg.saturday;
  const days = cfg.saturday ? 'Mo–Sa' : 'Mo–Fr';
  // 1) Tage zwischen
  const a1 = input({ type: 'date', value: mem.d1.from || t, 'aria-label': 'Von' });
  const b1 = input({ type: 'date', value: mem.d1.to || D.addDays(t, 30), 'aria-label': 'Bis' });
  const r1 = h('div.tools-result');
  const c1 = () => {
    mem.d1 = { from: a1.value, to: b1.value };
    if (!a1.value || !b1.value) { r1.textContent = ''; return; }
    const d = D.diffDays(a1.value, b1.value);
    const abs = Math.abs(d);
    const main = cfg.inclusive ? abs + 1 : abs;
    r1.replaceChildren(h('div.tools-big', String(main), h('small', main === 1 ? ' Tag' : ' Tage')),
      h('div.muted.tools-small', `${d < 0 ? 'rückwärts · ' : ''}${cfg.inclusive ? `ohne End-Tag: ${abs}` : `mit End-Tag: ${abs + 1}`} · ${num(abs / 7, 1)} Wochen`));
  };
  // 2) Arbeitstage
  const a2 = input({ type: 'date', value: mem.d2.from || t, 'aria-label': 'Von' });
  const b2 = input({ type: 'date', value: mem.d2.to || D.addDays(t, 30), 'aria-label': 'Bis' });
  const sat = h('input', { type: 'checkbox', checked: mem.d2.sat });
  const r2 = h('div.tools-result');
  const c2 = () => {
    mem.d2 = { from: a2.value, to: b2.value, sat: sat.checked };
    if (!a2.value || !b2.value) { r2.textContent = ''; return; }
    const span = Math.abs(D.diffDays(a2.value, b2.value));
    if (span > 3700) { r2.textContent = 'Zeitraum zu groß (max. 10 Jahre).'; return; }
    const res = workDaysBetween(state, a2.value, b2.value, { saturday: sat.checked, holidays: cfg.holidays });
    r2.replaceChildren(h('div.tools-big', String(res.days), h('small', ' Arbeitstage')),
      h('div.muted.tools-small', `${sat.checked ? 'Mo–Sa' : 'Mo–Fr'}, beide Tage mitgezählt, ohne Sonntage${cfg.holidays === 'none' ? ' (Feiertage zählen mit)' : cfg.holidays === 'legal' ? ' und gesetzliche Feiertage' : ' und Feiertage'}`),
      res.holidays.length ? h('div.tools-small', 'Feiertage im Zeitraum: ', res.holidays.slice(0, 8).map((x) => `${D.fmt(x.iso, { short: true })} ${x.names}`).join(' · '), res.holidays.length > 8 ? ' …' : '') : null);
  };
  // 3) Datum + n
  const a3 = input({ type: 'date', value: mem.d3.from || t, 'aria-label': 'Ausgangsdatum' });
  const n3 = input({ type: 'number', value: mem.d3.n, step: 1, 'aria-label': 'Anzahl Tage', style: { width: '100px' } });
  const m3 = select([{ value: 'cal', label: 'Kalendertage' }, { value: 'work', label: `Arbeitstage (${days})` }, { value: 'week', label: 'Wochen' }, { value: 'month', label: 'Monate' }], mem.d3.mode);
  const r3 = h('div.tools-result');
  const c3 = () => {
    mem.d3 = { from: a3.value, n: n3.value, mode: m3.value };
    const n = Math.trunc(Number(n3.value));
    if (!a3.value || !Number.isFinite(n) || Math.abs(n) > 20000) { r3.textContent = ''; return; }
    const res = m3.value === 'work' ? addWorkDays(state, a3.value, n, { saturday: cfg.saturday, holidays: cfg.holidays }) : m3.value === 'week' ? D.addDays(a3.value, n * 7) : m3.value === 'month' ? D.addMonths(a3.value, n) : D.addDays(a3.value, n);
    const hol = E.holidaysOn(state, res);
    r3.replaceChildren(h('div.tools-big.tools-big-date', D.fmt(res, { long: true })),
      h('div.muted.tools-small', `KW ${D.isoWeek(res)}`, hol.length ? ' · ' + hol.map((x) => x.name).join(', ') : '', D.weekday(res) === 6 ? ' · Sonntag' : ''));
  };
  for (const [els, fn] of [[[a1, b1], c1], [[a2, b2, sat], c2], [[a3, n3, m3], c3]]) for (const el of els) { el.addEventListener('input', fn); el.addEventListener('change', fn); }
  c1(); c2(); c3();

  const satCfg = h('input', { type: 'checkbox', checked: !!cfg.saturday, onchange: (e) => { mem.d2.sat = e.target.checked; saveTool(ctx, 'date', { saturday: e.target.checked }, 'Datumsrechner: Samstag geändert'); } });
  const incCfg = h('input', { type: 'checkbox', checked: !!cfg.inclusive, onchange: (e) => saveTool(ctx, 'date', { inclusive: e.target.checked }, 'Datumsrechner: End-Tag geändert') });
  const holCfg = select(HOLIDAY_MODES, cfg.holidays, { 'aria-label': 'Feiertage' });
  holCfg.addEventListener('change', () => saveTool(ctx, 'date', { holidays: holCfg.value }, 'Datumsrechner: Feiertage geändert'));
  const adjust = adjustBox('date', h('div.stack',
    h('label.check', satCfg, h('span', 'Samstag ist Arbeitstag (Vorgabe für Arbeitstage)')),
    h('label.check', incCfg, h('span', '„Tage zwischen“: End-Tag mitzählen')),
    field('Feiertage bei Arbeitstagen', holCfg, 'Welche Feiertage gelten, steht unter Einstellungen → Feiertage (Bundesland, Brauchtumstage).')),
  () => { mem.d2.sat = DEFAULT_TOOL_SETTINGS.date.saturday; ctx.store.update((s) => { s.settings.tools = normalizeToolSettings(s.settings.tools); s.settings.tools.date = { ...DEFAULT_TOOL_SETTINGS.date }; }, 'Datumsrechner auf Standard zurückgesetzt'); });

  return h('section.card.tools-card',
    h('h2', '📆 Datumsrechner'),
    h('div.tools-sub', h('h3', 'Tage zwischen zwei Daten'), h('div.row.tools-inline', a1, h('span', '→'), b1), r1),
    h('div.tools-sub', h('h3', 'Arbeitstage zwischen zwei Daten'), h('div.row.tools-inline', a2, h('span', '→'), b2, h('label.check', sat, h('span', 'Samstag ist Arbeitstag'))), r2),
    h('div.tools-sub', h('h3', 'Datum plus/minus'), h('div.row.tools-inline', a3, h('span', '+'), n3, m3), h('small.muted', 'Negative Zahl = zurückrechnen (z.B. −14).'), r3),
    formula(`Tage zwischen = Enddatum − Startdatum${cfg.inclusive ? ' + 1 (End-Tag mitgezählt)' : ''}. `,
      `Arbeitstage = ${days}, Start- und End-Tag mitgezählt, ohne Sonntage`,
      cfg.holidays === 'none' ? '; Feiertage zählen als Arbeitstag.' : cfg.holidays === 'legal' ? ' und ohne gesetzliche Feiertage.' : ' und ohne Feiertage, an denen geschlossen ist.'),
    adjust);
}

// =====================================================================================
// Notdienst-Vergütung
// =====================================================================================
const dutyRules = (ctx) => normalizeDutyComp(ctx.state.settings.dutyComp);
function saveDuty(ctx, fn, label) {
  ctx.store.update((s) => { s.settings.dutyComp = normalizeDutyComp(s.settings.dutyComp); fn(s.settings.dutyComp); }, label);
}
const fmtH = (x) => formatDuration(x);
const pad = (t) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
const spanText = (res) => `${fmtMin(res.start)} – ${fmtMin(res.end)}${res.end > 1440 ? ' (Folgetag)' : ''}`;

function partsTable(res) {
  return h('div.table-wrap', h('table.mini-table.tools-duty-parts',
    h('thead', h('tr', h('th', 'Posten'), h('th', 'Zeit / Rechnung'), h('th.num', 'Stunden'))),
    h('tbody', res.parts.map((p) => h('tr' + (p.info ? '.tools-muted-row' : ''),
      h('td', p.label), h('td', p.detail, p.info && p.minutes ? ` (${fmtH(p.minutes / 60)})` : ''),
      h('td.num.nowrap', p.info ? '–' : (p.hours < 0 ? '' : p.label === 'Rundung' ? '+' : '') + formatDuration(p.hours))))),
    h('tfoot', h('tr', h('th', { colspan: 2 }, 'Gutschrift'), h('td.num.nowrap', h('strong', fmtH(res.hours)))))));
}

function dutyCard(ctx) {
  const { state } = ctx;
  const R = dutyRules(ctx);
  const m = mem.duty;
  if (!m.date) {
    const next = (state.duties || []).filter((d) => d.date >= D.today()).sort((a, b) => a.date.localeCompare(b.date))[0];
    m.date = next?.date || D.today();
  }
  // ---------- Einzelrechnung ----------
  const dateIn = input({ type: 'date', value: m.date, 'aria-label': 'Notdienst beginnt am' });
  const wdSel = select([{ value: '', label: '– nach Datum –' }, ...DUTY_ROW_LABELS.map((l, i) => ({ value: String(i), label: l })), { value: 'hol', label: 'Feiertag → Folgetag' }], m.wd, { 'aria-label': 'oder Wochentag' });
  const people = E.staffList(state, { year: ctx.year });
  const stSel = select([{ value: '', label: '– ohne –' }, ...people.map((p) => ({ value: p.id, label: p.name }))], m.staffId, { 'aria-label': 'Mitarbeiter/in' });
  const theirDuties = m.staffId ? (state.duties || []).filter((d) => [d.apoId, d.ptaId, d.driverId].includes(m.staffId) && String(d.date).startsWith(String(ctx.year))).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const dutySel = theirDuties.length ? select([{ value: '', label: `– Notdienst ${ctx.year} wählen (${theirDuties.length}) –` }, ...theirDuties.map((d) => ({ value: d.date, label: D.fmt(d.date, { weekday: true }) }))], theirDuties.some((d) => d.date === m.date) ? m.date : '', { 'aria-label': 'Notdienst aus der Liste' }) : null;
  const out = h('div.tools-duty-result');
  const calc = () => {
    m.date = dateIn.value; m.wd = wdSel.value; m.staffId = stSel.value;
    dateIn.disabled = !!m.wd;
    let res, title, badges = [];
    if (m.wd === 'hol') { res = dutyCredit(R, { weekday: 0, isHoliday: true }); title = 'Notdienst an einem Feiertag'; }
    else if (m.wd !== '') { res = dutyCredit(R, { weekday: Number(m.wd) }); title = `Notdienst ${DUTY_ROW_LABELS[Number(m.wd)]}`; }
    else if (m.date) {
      res = dutyCreditForDate(R, m.date, state.settings);
      title = `Notdienst ab ${D.fmt(m.date, { weekday: true })}`;
      if (res.isHoliday) badges.push(h('span.pill.tools-hol', `Feiertag: ${res.holidays.join(', ')}`));
      if (res.nextIsHoliday) badges.push(h('span.pill.tools-hol', `Folgetag Feiertag: ${res.nextHolidays.join(', ')}`));
    } else { out.replaceChildren(h('p.muted', 'Bitte ein Datum oder einen Wochentag wählen.')); return; }
    const who = people.find((p) => p.id === m.staffId);
    out.replaceChildren(
      h('div.tools-duty-title', h('strong', title), who ? h('span.muted', ` · ${who.name}`) : null, ' ', ...badges),
      h('div.muted.tools-small', `Dienstzeit ${spanText(res)}${res.rowKey === 'hol' ? ' · Regel „Feiertag“' : ''}`),
      h('div.tools-big', fmtH(res.hours), h('small', ` Gutschrift (${formatHoursDec(res.hours)})`)),
      h('details.tools-details', { open: true }, h('summary', 'So kommt es zustande'), partsTable(res)));
  };
  dateIn.addEventListener('change', calc);
  wdSel.addEventListener('change', calc);
  stSel.addEventListener('change', () => { m.staffId = stSel.value; ctx.refresh(); });
  dutySel?.addEventListener('change', () => { if (dutySel.value) { m.date = dutySel.value; m.wd = ''; ctx.refresh(); } });
  calc();

  // ---------- Übersicht ----------
  const rows = dutyOverview(R);
  const overview = h('div.table-wrap.tools-duty-ovwrap', h('table.table.tools-duty-ov',
    h('thead', h('tr', h('th', 'Notdienst'), h('th', 'Dienstzeit'), h('th.num.tools-ovd', 'Regulär'), h('th.num.tools-ovd', 'Aktiv'), h('th.num.tools-ovd', 'Bereitschaft'), h('th.num.tools-ovd', 'Zuschläge'), h('th.num', 'Gutschrift'))),
    h('tbody', rows.map((r) => {
      const x = r.res;
      const pick = () => { m.wd = r.key === 'pre' ? '' : r.key; if (r.key === 'pre') toast('Für „Vortag Feiertag“ bitte oben ein Datum wählen, z. B. den Tag vor Christi Himmelfahrt.'); ctx.refresh(); };
      return h('tr.tools-duty-ovrow', { tabindex: 0, title: 'Anklicken: oben im Detail ansehen', onclick: pick, onkeydown: (e) => { if (e.key === 'Enter') pick(); } },
        h('th', { scope: 'row' }, r.label),
        h('td.nowrap', spanText(x)),
        x.flat !== null ? h('td.muted.tools-ovd', { colspan: 4 }, 'Pauschale') : [
          h('td.num.nowrap.muted.tools-ovd', x.totals.regular ? fmtH(x.totals.regular) : '–'),
          h('td.num.nowrap.tools-ovd', x.totals.active ? fmtH(x.totals.active) : '–'),
          h('td.num.nowrap.tools-ovd', x.totals.standby ? `${fmtH(x.totals.standby)} → ${fmtH(x.totals.standby * R.standbyPct / 100)}` : '–'),
          h('td.num.nowrap.tools-ovd', x.totals.surcharge ? '+' + fmtH(x.totals.surcharge) : '–')],
        h('td.num.nowrap', h('strong', fmtH(x.hours))));
    }))));

  const printBtn = h('button.btn.btn-small', { type: 'button', title: 'Übersicht drucken', onclick: () => {
    document.body.classList.add('print-tools-duty');
    const off = () => { document.body.classList.remove('print-tools-duty'); window.removeEventListener('afterprint', off); };
    window.addEventListener('afterprint', off);
    window.print();
    setTimeout(off, 2000);
  } }, '🖨 Drucken');

  const rLabel = ROUNDING_OPTIONS.find((o) => o.value === R.rounding)?.label || '';
  const surText = [R.night.pct ? `Nacht ${R.night.from}–${R.night.to} +${num(R.night.pct)} %` : '', R.satPct ? `Samstag +${num(R.satPct)} %` : '', R.sunPct ? `Sonntag +${num(R.sunPct)} %` : '', R.holPct ? `Feiertag +${num(R.holPct)} %` : ''].filter(Boolean).join(', ') || 'keine';

  return h('section.card.tools-card.tools-duty',
    h('div.card-head', h('h2', '💶 Notdienst-Vergütung (Stunden-Gutschrift)'), h('div.row', printBtn)),
    h('p.tools-intro', 'Wie viele Stunden bekommt jemand für einen Notdienst gutgeschrieben (z. B. als Freizeitausgleich)? Wähle das Datum, an dem der Notdienst beginnt – Feiertage (NRW bzw. dein Bundesland) werden automatisch erkannt.'),
    h('p.tools-note.tools-duty-warn', '⚠️ ', h('strong', 'Beispielwerte – bitte an Tarif/Arbeitsvertrag anpassen. '), 'Die voreingestellten Zeiten, Prozente und Zuschläge sind nur ein Vorschlag und keine Tarif- oder Rechtsauskunft. Unter „⚙ Anpassen“ kannst du alles ändern.'),
    h('div.tools-duty-grid',
      h('div.tools-duty-single',
        h('h3', 'Einzelrechnung'),
        h('div.form-grid.tools-form', field('Notdienst beginnt am', dateIn), field('oder Wochentag', wdSel), field('Mitarbeiter/in (optional)', stSel), dutySel ? field('Notdienst aus der Liste', dutySel) : null),
        out),
      h('div.tools-duty-overview',
        h('div.print-only.tools-print-head', h('strong', 'Notdienst-Vergütung – Übersicht'), h('span', ` Stand ${D.fmt(D.today())} · Beispielwerte, an Tarif/Arbeitsvertrag anpassen`)),
        h('h3', 'Übersicht je Wochentag und Feiertag'),
        overview,
        h('p.muted.tools-small', 'Bereitschaft: Zeit → bewertete Zeit. Zeile anklicken = oben im Detail.'))),
    formula(`Gezählt wird die Zeit des Notdienstes außerhalb der Öffnungszeit. Aktiver Dienst zählt 100 %, Bereitschaft ${num(R.standbyPct)} %. `,
      `Zuschläge: ${surText}${R.stack === 'sum' ? ' (addiert)' : ' (nur der höchste)'}${R.surchargeStandby ? ', auch auf Bereitschaft' : ', nur auf aktiven Dienst'}. `,
      `Danach ${rLabel}. An Feiertagen entfällt die Öffnungszeit. Ist eine Pauschale eingetragen, gilt nur sie.`),
    dutyAdjust(ctx, R),
    dutyTransfer(ctx, R));
}

function dutyAdjust(ctx, R) {
  const pctIn = (val, label, set) => {
    const el = input({ type: 'text', inputmode: 'decimal', value: dec(val), 'aria-label': label, class: 'tools-short' });
    el.addEventListener('change', () => {
      const x = parseNum(el.value);
      if (!(x >= 0 && x <= 500)) { toast('Bitte eine Zahl zwischen 0 und 500 eingeben', { type: 'warn' }); el.value = dec(val); return; }
      saveDuty(ctx, (r) => set(r, x), `Notdienst-Rechner: ${label} geändert`);
    });
    return el;
  };
  const timeIn = (val, label, set, allowEmpty = false) => {
    const el = input({ type: 'time', value: pad(val), 'aria-label': label, class: 'tools-time' });
    el.addEventListener('change', () => {
      if (!el.value && !allowEmpty) { toast('Bitte eine Uhrzeit eingeben', { type: 'warn' }); el.value = pad(val); return; }
      saveDuty(ctx, (r) => set(r, el.value), `Notdienst-Rechner: ${label} geändert`);
    });
    return el;
  };
  const flatIn = (val, label, set) => {
    const el = input({ type: 'text', value: val === null || val === undefined || val === '' ? '' : formatDuration(val), placeholder: 'rechnen', 'aria-label': label, class: 'tools-flat', title: 'Leer = berechnen. Sonst feste Stunden, z. B. 9,5 oder 9 h 30 min' });
    el.addEventListener('change', () => {
      const t = el.value.trim();
      const x = t ? parseDuration(t) : null;
      if (t && !(x >= 0 && x <= 48)) { toast('Pauschale bitte als Stunden eingeben, z. B. 9,5 oder 9 h 30 min – leer = berechnen', { type: 'warn' }); el.value = val ?? ''; return; }
      saveDuty(ctx, (r) => set(r, x), `Notdienst-Rechner: ${label} geändert`);
    });
    return el;
  };
  const stack = select([{ value: 'max', label: 'nur den höchsten Zuschlag' }, { value: 'sum', label: 'alle Zuschläge addieren' }], R.stack, { 'aria-label': 'Zuschläge kombinieren' });
  stack.addEventListener('change', () => saveDuty(ctx, (r) => { r.stack = stack.value; }, 'Notdienst-Rechner: Zuschläge kombinieren'));
  const rnd = select(ROUNDING_OPTIONS, R.rounding, { 'aria-label': 'Rundung' });
  rnd.addEventListener('change', () => saveDuty(ctx, (r) => { r.rounding = rnd.value; }, 'Notdienst-Rechner: Rundung geändert'));
  const sb = h('input', { type: 'checkbox', checked: !!R.surchargeStandby, onchange: (e) => saveDuty(ctx, (r) => { r.surchargeStandby = e.target.checked; }, 'Notdienst-Rechner: Zuschläge auf Bereitschaft') });

  const rowsDays = R.days.map((d, i) => h('tr',
    h('th', { scope: 'row' }, DUTY_ROW_LABELS[i]),
    h('td', timeIn(d.start, `Beginn ${DUTY_ROW_LABELS[i]}`, (r, v) => { r.days[i].start = v; })),
    h('td', timeIn(d.end, `Ende ${DUTY_ROW_LABELS[i]}`, (r, v) => { r.days[i].end = v; })),
    h('td', timeIn(d.openFrom, `Öffnung ${D.WEEKDAYS_SHORT[i]} von`, (r, v) => { r.days[i].openFrom = v; }, true)),
    h('td', timeIn(d.openTo, `Öffnung ${D.WEEKDAYS_SHORT[i]} bis`, (r, v) => { r.days[i].openTo = v; }, true)),
    h('td', timeIn(d.standbyFrom, `Bereitschaft ${DUTY_ROW_LABELS[i]} von`, (r, v) => { r.days[i].standbyFrom = v; }, true)),
    h('td', timeIn(d.standbyTo, `Bereitschaft ${DUTY_ROW_LABELS[i]} bis`, (r, v) => { r.days[i].standbyTo = v; }, true)),
    h('td', flatIn(d.flat, `Pauschale ${DUTY_ROW_LABELS[i]}`, (r, v) => { r.days[i].flat = v; }))));
  const hd = R.holiday;
  rowsDays.push(h('tr.tools-hol-row',
    h('th', { scope: 'row' }, 'Feiertag → Folgetag'),
    h('td', timeIn(hd.start, 'Beginn Feiertag', (r, v) => { r.holiday.start = v; })),
    h('td', timeIn(hd.end, 'Ende Feiertag', (r, v) => { r.holiday.end = v; })),
    h('td.muted', { colspan: 2 }, 'geschlossen'),
    h('td', timeIn(hd.standbyFrom, 'Bereitschaft Feiertag von', (r, v) => { r.holiday.standbyFrom = v; }, true)),
    h('td', timeIn(hd.standbyTo, 'Bereitschaft Feiertag bis', (r, v) => { r.holiday.standbyTo = v; }, true)),
    h('td', flatIn(hd.flat, 'Pauschale Feiertag', (r, v) => { r.holiday.flat = v; }))));

  return adjustBox('duty', h('div.stack',
    h('p.tools-note.tools-duty-warn', 'Beispielwerte – bitte an Tarif/Arbeitsvertrag anpassen. Jede Änderung wirkt sofort auf Einzelrechnung und Übersicht (Rückgängig mit Strg+Z).'),
    h('h3', 'Bewertung und Zuschläge'),
    h('div.form-grid.tools-duty-globals',
      field('Bereitschaft zählt zu (%)', pctIn(R.standbyPct, 'Bereitschaft %', (r, x) => { r.standbyPct = x; }), 'z. B. 25 % oder 50 %. Aktiver Dienst zählt immer 100 %.'),
      field('Nachtzuschlag (%)', pctIn(R.night.pct, 'Nachtzuschlag %', (r, x) => { r.night.pct = x; })),
      field('Nacht von', timeIn(R.night.from, 'Nacht von', (r, v) => { r.night.from = v; })),
      field('Nacht bis', timeIn(R.night.to, 'Nacht bis', (r, v) => { r.night.to = v; })),
      field('Samstagszuschlag (%)', pctIn(R.satPct, 'Samstagszuschlag %', (r, x) => { r.satPct = x; })),
      field('Sonntagszuschlag (%)', pctIn(R.sunPct, 'Sonntagszuschlag %', (r, x) => { r.sunPct = x; })),
      field('Feiertagszuschlag (%)', pctIn(R.holPct, 'Feiertagszuschlag %', (r, x) => { r.holPct = x; })),
      field('Mehrere Zuschläge gleichzeitig', stack),
      field('Rundung der Gutschrift', rnd)),
    h('label.check', sb, h('span', 'Zuschläge auch auf Bereitschaftszeit rechnen')),
    h('h3', 'Zeiten je Notdienst'),
    h('p.muted.tools-small', 'Zeile = Tag, an dem der Notdienst beginnt. Öffnung = reguläre Arbeitszeit an diesem Wochentag (zählt nicht extra; leer = geschlossen). Die Öffnung des Folgetags wird automatisch abgezogen. Bereitschaft = Zeitfenster, in dem nur Bereitschaft ist (z. B. 22:00–9:00), sonst zählt die Zeit als aktiver Dienst. Pauschale = feste Stunden statt Berechnung.'),
    h('div.table-wrap', h('table.table.tools-duty-rules',
      h('thead', h('tr', h('th', 'Notdienst'), h('th', 'Beginn'), h('th', 'Ende'), h('th', 'Öffnung von'), h('th', 'Öffnung bis'), h('th', 'Bereitschaft von'), h('th', 'Bereitschaft bis'), h('th', 'Pauschale'))),
      h('tbody', rowsDays)))),
  () => saveDuty(ctx, (r) => { Object.assign(r, structuredClone(DEFAULT_DUTY_COMP)); }, 'Notdienst-Rechner auf Standard zurückgesetzt'));
}

/** Ergebnis als Stunden in die Notdienst-Liste übernehmen (nur Notdienste ohne eigene Stunden) */
function dutyTransfer(ctx, R) {
  const { state } = ctx;
  const year = String(ctx.year);
  const typeOf = (id) => (state.settings.dutyTypes || []).find((t) => t.id === id) || null;
  const noOwn = (d) => d.hours === undefined || d.hours === null || d.hours === '';
  const list = (state.duties || []).filter((d) => String(d.date).startsWith(year) && noOwn(d) && (ctx.pharmacyId === 'all' || d.pharmacyId === ctx.pharmacyId))
    .sort((a, b) => a.date.localeCompare(b.date));
  const open = () => {
    const rows = list.map((d) => ({ d, res: dutyCreditForDate(R, d.date, state.settings), t: typeOf(d.typeId), on: true }));
    const body = h('div.stack',
      h('p', `${rows.length === 1 ? 'Dieser Notdienst' : `Diese ${rows.length} Notdienste`} ${year} ${rows.length === 1 ? 'hat' : 'haben'} noch keine eigenen Stunden (es gilt bisher die Stundenzahl des Notdienst-Typs). Angehakte Zeilen bekommen die berechnete Gutschrift als eigene Stunden.`),
      h('p.warn.tools-small', 'Der Rechner geht vom kompletten Notdienst laut deinen Regeln aus. Notdienste mit Teil-Typen (z. B. nur Abend) bitte abhaken.'),
      h('div.table-wrap.tools-transfer-wrap', h('table.mini-table.tools-transfer',
        h('thead', h('tr', h('th', ''), h('th', 'Datum'), h('th', 'Typ'), h('th.num', 'bisher'), h('th.num', 'neu'))),
        h('tbody', rows.map((r) => h('tr',
          h('td', h('input', { type: 'checkbox', checked: true, 'aria-label': 'übernehmen', onchange: (e) => { r.on = e.target.checked; } })),
          h('td.nowrap', D.fmt(r.d.date, { weekday: true }), r.res.isHoliday ? ' 🎉' : ''),
          h('td', r.t?.label || '–'),
          h('td.num.nowrap', formatHoursDec(Number(r.t?.hours) || 0)),
          h('td.num.nowrap', h('strong', formatHoursDec(r.res.hours)))))))),
      h('p.muted.tools-small', state.settings.dutyCreditsOvertime
        ? 'Die Notdienst-Stunden werden automatisch auf die Überstundenkonten gebucht (Notdienste → Stunden & Einstellungen).'
        : 'Hinweis: Auf die Überstundenkonten wirken die Stunden erst, wenn unter Notdienste → „Stunden & Einstellungen“ die automatische Gutschrift eingeschaltet ist.'));
    modal({
      title: 'Gutschrift in die Notdienst-Liste übernehmen', wide: true, body,
      actions: [
        { label: 'Abbrechen', kind: 'ghost' },
        { label: 'Übernehmen', kind: 'primary', onClick: () => {
          const pick = new Map(rows.filter((r) => r.on).map((r) => [r.d.id, Math.round(r.res.hours * 100) / 100]));
          if (!pick.size) { toast('Keine Zeile ausgewählt.', { type: 'warn' }); return false; }
          ctx.store.update((s) => { for (const d of s.duties || []) if (pick.has(d.id) && noOwn(d)) d.hours = pick.get(d.id); }, `Notdienst-Gutschrift bei ${pick.size} Notdiensten übernommen`);
          toast(`Stunden bei ${pick.size} Notdiensten eingetragen (Rückgängig mit Strg+Z).`, { type: 'success' });
          return true;
        } },
      ],
    });
  };
  return h('div.tools-transfer-box',
    h('h3', 'Als Stunden-Gutschrift nutzen'),
    h('p.tools-small', list.length
      ? `${list.length} ${list.length === 1 ? 'Notdienst' : 'Notdienste'} ${year} ${list.length === 1 ? 'hat' : 'haben'} noch keine eigenen Stunden. Du kannst die berechnete Gutschrift dort eintragen – mit Vorschau, nichts wird ohne Bestätigung geändert.`
      : `Alle Notdienste ${year} haben bereits eigene Stunden (oder es gibt keine). Einzelne Notdienste änderst du unter „Notdienste“.`),
    h('div.row',
      h('button.btn.btn-small', { type: 'button', disabled: !list.length, onclick: open }, 'Vorschau & übernehmen …'),
      h('a.btn.btn-small.btn-ghost', { href: '#/notdienste' }, 'Zu den Notdiensten')));
}

// =====================================================================================
// Künftige Werkzeuge
// =====================================================================================
function futureTiles() {
  const ideas = [
    ['⏱️', 'Stundenzettel', 'Arbeitszeiten erfassen und Monatssumme drucken'],
    ['🧾', 'Inventur-Helfer', 'Zähllisten und Stichtagswerte'],
    ['🌡️', 'Kühlschrank-Protokoll', 'Temperaturen täglich dokumentieren'],
    ['📋', 'Übergabe-Notizen', 'Was die nächste Schicht wissen muss'],
    ['💊', 'Rezeptur-Rechner', 'Mengen und Preise nach Arzneimittelpreisverordnung'],
  ];
  return h('section.tools-future',
    h('h2', 'Demnächst – Ideen für weitere Werkzeuge'),
    h('div.tools-tiles', ideas.map(([icon, title, text]) => h('div.tools-tile', { title: 'Noch nicht verfügbar – Idee für später' },
      h('span.tools-tile-icon', { 'aria-hidden': 'true' }, icon),
      h('div', h('strong', title), h('small', text)),
      h('span.pill.tools-soon', 'geplant')))));
}
