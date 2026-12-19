// Werkzeuge: Kasse-Waage (Scheine/Münzen wiegen statt zählen), Urlaubsanspruch-Rechner, Datumsrechner.
import { h, input, select, field, num, modal, toast } from '../ui/dom.js';
import * as D from '../core/dates.js';
import * as E from '../core/engine.js';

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
  notes: {}, coins: {}, showWeights: false, showCoins: false,
  vac: { base: 34, dpw: 5, months: 12, rounding: null },
  d1: { from: '', to: '' }, d2: { from: '', to: '', sat: true }, d3: { from: '', n: 10, mode: 'cal' },
};

/** Rechnet Gramm in Stückzahl. Liefert {count, exact, off} – off = Abweichung vom ganzzahligen Wert in Stück. */
export function weighCount(grams, perPiece) {
  const g = Number(grams), w = Number(perPiece);
  if (!(g > 0) || !(w > 0)) return { count: 0, exact: 0, off: 0 };
  const exact = g / w;
  const count = Math.round(exact);
  return { count, exact, off: exact - count };
}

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
      futureTiles());
  },
};

// =====================================================================================
// Kasse-Waage
// =====================================================================================
function weightsOf(ctx, key, defaults) {
  return { ...defaults, ...(ctx.state.settings[key] || {}) };
}

function weighTable(ctx, { kind, units, weights, store, label, onChange }) {
  const rows = [];
  const totalEl = h('strong.tools-total-val', euro(0));
  const countEls = {}, euroEls = {}, hintEls = {};
  const recalc = () => {
    let total = 0;
    for (const u of units) {
      const g = parseNum(store[u]);
      const r = weighCount(g, weights[u]);
      const value = kind === 'notes' ? r.count * u : (r.count * u) / 100;
      total += value;
      countEls[u].textContent = g > 0 ? String(r.count) : '–';
      euroEls[u].textContent = g > 0 ? euro(value) : '–';
      const bad = g > 0 && Math.abs(r.off) > 0.25;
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
  const grand = h('strong', euro(0));
  const onChange = () => { grand.textContent = euro(sumAll(noteW, coinW)); };
  const notes = weighTable(ctx, { kind: 'notes', units: NOTES, weights: noteW, store: mem.notes, label: 'Schein', onChange });
  const coins = weighTable(ctx, { kind: 'coins', units: COINS, weights: coinW, store: mem.coins, label: 'Münze', onChange });

  const clear = h('button.btn.btn-small', { type: 'button', onclick: () => { mem.notes = {}; mem.coins = {}; ctx.refresh(); } }, 'Leeren');
  const weightsBox = h('div.tools-weights' + (mem.showWeights ? '' : '.hidden'),
    h('h3', 'Gewicht je Schein / Münze'),
    h('p.muted.tools-small', 'Am genauesten: wiege 10 oder 100 neue Scheine und klicke auf „aus Probe“.'),
    weightEditor(ctx, 'cashScale', NOTES, noteW, DEFAULT_NOTE_WEIGHTS, (u) => `${u} €`),
    mem.showCoins ? weightEditor(ctx, 'coinScale', COINS, coinW, DEFAULT_COIN_WEIGHTS, (u) => (u >= 100 ? `${u / 100} €` : `${u} ct`)) : null);

  return h('section.card.tools-card.tools-cash',
    h('div.card-head', h('h2', '⚖️ Kasse-Waage'), h('div.row', clear,
      h('button.btn.btn-small', { type: 'button', 'aria-expanded': String(mem.showWeights), onclick: () => { mem.showWeights = !mem.showWeights; ctx.refresh(); } }, mem.showWeights ? 'Gewichte ausblenden' : '⚙ Gewichte'))),
    h('p.tools-intro', 'Scheine wiegen statt zählen: Lege jede Scheinart einzeln auf die Waage und trag das Gewicht in Gramm ein. Die Anzahl wird auf ganze Scheine gerundet.'),
    h('p.tools-note', 'ℹ️ Die Gewichte gelten für die ', h('strong', 'neue Euro-Serie (Europa-Serie)'), '. Alte Scheine sind schwerer bzw. leichter – nicht mischen! 100 € und 200 € sind Schätzwerte (bitte einmal nachwiegen).'),
    notes.table,
    h('div.tools-coins-toggle',
      h('button.btn.btn-small.btn-ghost', { type: 'button', 'aria-expanded': String(mem.showCoins), onclick: () => { mem.showCoins = !mem.showCoins; ctx.refresh(); } }, mem.showCoins ? '▾ Münzen ausblenden' : '▸ Münzen / Münzrollen auch wiegen')),
    mem.showCoins ? h('div', h('p.tools-small.muted', 'Münzen nach Sorten getrennt wiegen. Gewichte laut Europäischer Zentralbank. Bei Münzrollen das Papier vorher abziehen (oder leere Rolle mitwiegen und abziehen).'), coins.table) : null,
    mem.showCoins ? h('p.tools-grand', 'Scheine + Münzen: ', grand) : null,
    weightsBox);
}

function sumAll(noteW, coinW) {
  let t = 0;
  for (const u of NOTES) t += weighCount(parseNum(mem.notes[u]), noteW[u]).count * u;
  for (const u of COINS) t += (weighCount(parseNum(mem.coins[u]), coinW[u]).count * u) / 100;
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
function vacationCard(ctx) {
  const v = mem.vac;
  if (!v.rounding) v.rounding = ctx.state.settings.vacationRounding || 'floor05';
  const base = input({ type: 'text', inputmode: 'decimal', value: String(v.base), 'aria-label': 'Basis-Urlaub' });
  const dpw = input({ type: 'text', inputmode: 'decimal', value: String(v.dpw).replace('.', ','), 'aria-label': 'Arbeitstage pro Woche' });
  const months = select(Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `${i + 1} ${i ? 'Monate' : 'Monat'}` })), v.months);
  const rnd = select(ROUNDINGS, v.rounding);
  const res = h('div.tools-result');
  const all = h('table.mini-table.tools-alltable');
  const recalc = () => {
    v.base = parseNum(base.value); v.dpw = parseNum(dpw.value); v.months = Number(months.value); v.rounding = rnd.value;
    if (!(v.base >= 0) || !(v.dpw >= 0) || v.dpw > 7) { res.replaceChildren(h('span.danger-text', 'Bitte gültige Zahlen eingeben (Tage/Woche 0–7).')); all.replaceChildren(); return; }
    const raw = (v.base * v.dpw / 6) * v.months / 12;
    res.replaceChildren(
      h('div.tools-big', num(E.roundVacation(raw, v.rounding), 2), h('small', ' Tage')),
      h('div.muted.tools-small', `${num(v.base, 2)} × ${num(v.dpw, 2)} ÷ 6${v.months < 12 ? ` × ${v.months}/12` : ''} = ${num(raw, 3)} (ungerundet)`));
    all.replaceChildren(h('tbody', ROUNDINGS.map((r) => h('tr' + (r.value === v.rounding ? '.tools-sel' : ''), h('td', r.label), h('td.num', num(E.roundVacation(raw, r.value), 2))))));
  };
  for (const el of [base, dpw]) el.addEventListener('input', recalc);
  for (const el of [months, rnd]) el.addEventListener('change', recalc);
  recalc();
  return h('section.card.tools-card',
    h('h2', '🏖️ Urlaubsanspruch-Rechner'),
    h('p.tools-intro', 'Wie in der Excel: Basis-Urlaub (bei 6-Tage-Woche) × Arbeitstage pro Woche ÷ 6. Bei Eintritt/Austritt im Laufe des Jahres anteilig (1/12 je vollem Monat).'),
    h('div.form-grid.tools-form',
      field('Basis (Tage bei 6-Tage-Woche)', base, 'z.B. 34, 33 oder 24'),
      field('Arbeitstage pro Woche', dpw, 'z.B. 5 · 2,5 · 4,25 (jeden 4. Sa = 0,25)'),
      field('Beschäftigt im Jahr', months),
      field('Rundung', rnd)),
    res,
    h('details.tools-details', h('summary', 'Alle Rundungsarten vergleichen'), all));
}

// =====================================================================================
// Datumsrechner
// =====================================================================================
/** Arbeitstage (ohne Sonntage und geschlossene Feiertage; optional ohne Samstage) zwischen a und b, beide inklusive */
export function workDaysBetween(state, a, b, { saturday = true } = {}) {
  if (!a || !b) return { days: 0, holidays: [] };
  if (b < a) [a, b] = [b, a];
  let n = 0;
  const holidays = [];
  for (const iso of D.range(a, b)) {
    const wd = D.weekday(iso);
    if (wd === 6 || (!saturday && wd === 5)) continue;
    if (E.isClosedHoliday(state, iso)) { holidays.push({ iso, names: E.holidaysOn(state, iso).filter((x) => x.closed).map((x) => x.name).join(', ') }); continue; }
    n++;
  }
  return { days: n, holidays };
}

/** Datum + n Arbeitstage (Mo–Sa ohne geschlossene Feiertage) */
export function addWorkDays(state, from, n) {
  let d = from, left = Math.abs(n);
  const step = n < 0 ? -1 : 1;
  let guard = 0;
  while (left > 0 && guard++ < 5000) {
    d = D.addDays(d, step);
    if (D.weekday(d) === 6 || E.isClosedHoliday(state, d)) continue;
    left--;
  }
  return d;
}

function dateCard(ctx) {
  const t = D.today();
  const { state } = ctx;
  // 1) Tage zwischen
  const a1 = input({ type: 'date', value: mem.d1.from || t, 'aria-label': 'Von' });
  const b1 = input({ type: 'date', value: mem.d1.to || D.addDays(t, 30), 'aria-label': 'Bis' });
  const r1 = h('div.tools-result');
  const c1 = () => {
    mem.d1 = { from: a1.value, to: b1.value };
    if (!a1.value || !b1.value) { r1.textContent = ''; return; }
    const d = D.diffDays(a1.value, b1.value);
    const abs = Math.abs(d);
    r1.replaceChildren(h('div.tools-big', String(abs), h('small', abs === 1 ? ' Tag' : ' Tage')),
      h('div.muted.tools-small', `${d < 0 ? 'rückwärts · ' : ''}mit End-Tag: ${abs + 1} · ${num(abs / 7, 1)} Wochen`));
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
    const res = workDaysBetween(state, a2.value, b2.value, { saturday: sat.checked });
    r2.replaceChildren(h('div.tools-big', String(res.days), h('small', ' Arbeitstage')),
      h('div.muted.tools-small', `${sat.checked ? 'Mo–Sa' : 'Mo–Fr'}, beide Tage mitgezählt, ohne Sonntage und Feiertage`),
      res.holidays.length ? h('div.tools-small', 'Feiertage im Zeitraum: ', res.holidays.slice(0, 8).map((x) => `${D.fmt(x.iso, { short: true })} ${x.names}`).join(' · '), res.holidays.length > 8 ? ' …' : '') : null);
  };
  // 3) Datum + n
  const a3 = input({ type: 'date', value: mem.d3.from || t, 'aria-label': 'Ausgangsdatum' });
  const n3 = input({ type: 'number', value: mem.d3.n, step: 1, 'aria-label': 'Anzahl Tage', style: { width: '100px' } });
  const m3 = select([{ value: 'cal', label: 'Kalendertage' }, { value: 'work', label: 'Arbeitstage (Mo–Sa)' }, { value: 'week', label: 'Wochen' }, { value: 'month', label: 'Monate' }], mem.d3.mode);
  const r3 = h('div.tools-result');
  const c3 = () => {
    mem.d3 = { from: a3.value, n: n3.value, mode: m3.value };
    const n = Math.trunc(Number(n3.value));
    if (!a3.value || !Number.isFinite(n) || Math.abs(n) > 20000) { r3.textContent = ''; return; }
    const res = m3.value === 'work' ? addWorkDays(state, a3.value, n) : m3.value === 'week' ? D.addDays(a3.value, n * 7) : m3.value === 'month' ? D.addMonths(a3.value, n) : D.addDays(a3.value, n);
    const hol = E.holidaysOn(state, res);
    r3.replaceChildren(h('div.tools-big.tools-big-date', D.fmt(res, { long: true })),
      h('div.muted.tools-small', `KW ${D.isoWeek(res)}`, hol.length ? ' · ' + hol.map((x) => x.name).join(', ') : '', D.weekday(res) === 6 ? ' · Sonntag' : ''));
  };
  for (const [els, fn] of [[[a1, b1], c1], [[a2, b2, sat], c2], [[a3, n3, m3], c3]]) for (const el of els) { el.addEventListener('input', fn); el.addEventListener('change', fn); }
  c1(); c2(); c3();
  return h('section.card.tools-card',
    h('h2', '📆 Datumsrechner'),
    h('div.tools-sub', h('h3', 'Tage zwischen zwei Daten'), h('div.row.tools-inline', a1, h('span', '→'), b1), r1),
    h('div.tools-sub', h('h3', 'Arbeitstage zwischen zwei Daten'), h('div.row.tools-inline', a2, h('span', '→'), b2, h('label.check', sat, h('span', 'Samstag ist Arbeitstag'))), r2),
    h('div.tools-sub', h('h3', 'Datum plus/minus'), h('div.row.tools-inline', a3, h('span', '+'), n3, m3), h('small.muted', 'Negative Zahl = zurückrechnen (z.B. −14).'), r3));
}

// =====================================================================================
// Künftige Werkzeuge
// =====================================================================================
function futureTiles() {
  const ideas = [
    ['💶', 'Notdienst-Vergütung', 'PTA-Zuschläge nach Tarif berechnen (1/173 Gehalt + 25–85 %)'],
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
