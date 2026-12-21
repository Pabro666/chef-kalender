// Urlaub & Konten (#/konten) – ersetzt die Excel-Zeilen 52–59 (Krankheitstage, Überstunden, Urlaub genommen /
// zu nehmen, Resturlaub Vorjahr, selbsternannt, tarifl. Anspruch), die Überstunden-Sondereintragungen (X67:CF80)
// und die Auflistungen (Zeilen 83–175) – ohne feste Listenlängen und ohne die Excel-Formelfehler.
//
// Routen-Parameter: id=<Mitarbeiter> (Detail), show=urlaub|stunden (Spalten der Übersicht), sort/dir (Sortierung),
// ot=plus|minus (Filter Stundenkonto), om=01..12 (Monat Stundenkonto), vv=zeitraum (Urlaub als Zeiträume).
import { h, modal, confirmDialog, toast, num, signed, download, field, input, select } from '../ui/dom.js';
import { codeChip, statNumber, emptyHint } from '../ui/common.js';
import * as E from '../core/engine.js';
import * as D from '../core/dates.js';
import { uid } from '../core/model.js';
import { parseDuration, formatDuration } from '../core/duration.js';

// ---------- Hilfen ----------
/** Deutsche Zahleneingabe: "3,5", "-1", "+2", "3:30" (Uhrzeit-Schreibweise → 3,5). Leer → null, ungültig → NaN */
export function parseNum(s) {
  if (s === null || s === undefined) return null;
  const t = String(s).trim().replace(/\s/g, '');
  if (t === '') return null;
  const hm = t.match(/^([+-]?)(\d+):(\d{1,2})$/);
  if (hm) return (hm[1] === '-' ? -1 : 1) * (Number(hm[2]) + Number(hm[3]) / 60);
  const v = Number(t.replace(',', '.'));
  return isFinite(v) ? v : NaN;
}
/** Stunden lesbar: „+1 h 30 min“, „−15 min“, „0 h“ */
const fmtH = (v, sign = true) => formatDuration(v, { signed: sign });
const csvNum = (v) => (Number(v) || 0).toLocaleString('de-DE', { maximumFractionDigits: 2, useGrouping: false });
function csvCell(v) {
  const s = String(v ?? '');
  return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function csvDownload(name, rows) {
  download(name, '\ufeff' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  toast('CSV-Datei wurde erstellt (öffnet sich in Excel).', { type: 'success' });
}
const toneOf = (x) => (x > 0 ? '.acc-plus' : x < 0 ? '.acc-minus' : '');
function hoursCell(v, tag = 'td', { sign = true, zero = '0 h' } = {}) {
  const x = Math.round((Number(v) || 0) * 10000) / 10000;
  return h(tag + '.num.acc-hours' + toneOf(x), x ? fmtH(x, sign) : zero);
}
const WD = (iso) => D.WEEKDAYS_SHORT[D.weekday(iso)];
const planerLink = (iso) => '#/planer?m=' + iso.slice(0, 7) + '&d=' + iso;
const fileSafe = (s) => String(s || 'mitarbeiter').normalize('NFKD').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();

const VAC_STATUS = { taken: 'genommen', planned: 'geplant', request: 'beantragt', unpaid: 'ohne Berechnung' };
const KIND_CLASS = { plus: 'plus', minus: 'minus', notdienst: 'duty', korrektur: 'corr', auszahlung: 'pay', abbau: 'reduce', uebertrag: 'carry' };

/** Scroll-Position beim Neuaufbau (Filterwechsel) behalten */
function keepScroll(fn) {
  const main = document.getElementById('main');
  const y = window.scrollY, my = main ? main.scrollTop : 0;
  fn();
  window.scrollTo(0, y);
  if (main) main.scrollTop = my;
}

function roleShort(state, st) {
  const r = E.getRole(state, st.roleId);
  return r ? r.short || r.name : '';
}

/** Anspruch ohne manuelle Festlegung (Vorschlag aus Basis × Tage/Woche ÷ 6) */
function computedEntitlement(state, st, year) {
  return E.vacationEntitlement({ ...st, vacation: { ...st.vacation, override: {} }, __rounding: state.settings.vacationRounding }, year);
}
function daysPerWeek(st, year) {
  const v = st.vacation || {};
  return v.daysPerWeek === null || v.daysPerWeek === undefined || v.daysPerWeek === '' ? E.workDaysPerWeek(st, `${year}-07-01`) : Number(v.daysPerWeek);
}

function yearPhase(year) {
  const t = D.today();
  const y = D.ymd(t).y;
  return year < y ? 'past' : year > y ? 'future' : 'current';
}
/** Stichtag für „genommen“: heute bzw. Jahresende (vergangenes Jahr) */
function asOfFor(year) {
  const p = yearPhase(year);
  return p === 'past' ? `${year}-12-31` : D.today();
}

// ---------- Kennzahlen je Person ----------
function rowsFor(ctx) {
  const { state, year } = ctx;
  return E.staffList(state, { pharmacyId: ctx.pharmacyId, year }).map((st) => {
    const a = E.accounts(state, st, year);
    const L = E.ledger(state, st, year);
    return { st, a, L, name: st.name || '', role: roleShort(state, st) };
  });
}

// Spalten der Übersicht. group: u = Urlaub (Tage), s = Stunden, k = Krank. in: in welchen Ansichten sichtbar.
const COLS = [
  { key: 'name', label: 'Mitarbeiter', get: (r) => r.name.toLowerCase(), text: true, in: 'aus' },
  { key: 'entitlement', group: 'u', label: 'Anspruch', title: 'Urlaubsanspruch im Jahr (berechnet oder manuell festgelegt)', get: (r) => r.a.entitlement, in: 'au' },
  { key: 'carryOver', group: 'u', label: 'Rest Vorjahr', title: 'Resturlaub aus dem Vorjahr', get: (r) => r.a.carryOver, in: 'au' },
  { key: 'available', group: 'u', label: 'Verfügbar', title: 'Anspruch + Resturlaub Vorjahr', get: (r) => r.a.vacAvailable, in: 'u' },
  { key: 'taken', group: 'u', label: 'Genommen', title: 'Urlaubstage bis einschließlich heute', get: (r) => r.a.vacTaken, in: 'au' },
  { key: 'planned', group: 'u', label: 'Geplant', title: 'Eingetragene Urlaubstage nach heute', get: (r) => r.a.vacPlanned, in: 'au' },
  { key: 'requested', group: 'u', label: 'Beantragt (?)', title: 'Offene Urlaubsanfragen (?) – noch nicht genehmigt', get: (r) => r.a.vacRequested, in: 'au' },
  { key: 'remaining', group: 'u', label: 'Rest', title: 'Verfügbar − genommen − geplant', get: (r) => r.a.vacRemaining, in: 'au' },
  { key: 'remainingIf', group: 'u', label: 'Rest mit Anfragen', title: 'Rest, wenn alle offenen Anfragen genehmigt werden', get: (r) => r.a.vacRemainingIfApproved, in: 'u' },
  { key: 'unpaid', group: 'u', label: 'ohne Berechn.', title: 'Urlaub ohne Berechnung (ul) – zählt nicht vom Anspruch ab', get: (r) => r.a.vacUnpaid, in: 'u' },
  { key: 'carry', group: 's', hours: true, label: 'Übertrag', title: 'Stunden-Übertrag aus dem Vorjahr', get: (r) => r.L.carry, in: 'as' },
  { key: 'plus', group: 's', hours: true, label: '+\u00a0Überstd.', title: 'Im Planer eingetragene Überstunden', get: (r) => r.L.plus, in: 'as' },
  { key: 'minus', group: 's', hours: true, label: '−\u00a0Minusstd.', title: 'Im Planer eingetragene Minusstunden', get: (r) => r.L.minus, in: 'as' },
  { key: 'duty', group: 's', hours: true, label: 'Notdienst', title: 'Gutgeschriebene Notdienst-Stunden (Einstellung „Notdienst-Stunden als Überstunden“)', get: (r) => r.L.duty, in: 'as' },
  { key: 'other', group: 's', hours: true, label: 'Korr./Ausz./Abbau', title: 'Korrekturen, Auszahlungen und Freizeitausgleich (hier in „Urlaub & Konten“ gebucht)', get: (r) => r.L.correction + r.L.payout + r.L.reduce, in: 'as' },
  { key: 'overtime', group: 's', hours: true, label: 'Saldo', title: 'Stunden-Saldo: Übertrag + Überstunden − Minusstunden + Notdienst ± Korrekturen − Auszahlung − Abbau', get: (r) => r.L.balance, in: 'as' },
  { key: 'sick', group: 'k', label: 'Krank', title: 'Krankheitstage (halbe Tage zählen 0,5)', get: (r) => r.a.sick, in: 'aus' },
];
const SHOW = { '': 'a', urlaub: 'u', stunden: 's' };
const GROUP_LABEL = { u: 'Urlaub (Tage)', s: 'Stunden', k: '' };

function warningsList(ctx, rows) {
  const { year } = ctx;
  const phase = yearPhase(year);
  const month = D.ymd(D.today()).m;
  const out = [];
  for (const { st, a, L } of rows) {
    const link = h('a', { href: `#/konten?id=${encodeURIComponent(st.id)}` }, st.name);
    if (a.vacRemaining < 0) out.push({ tone: 'bad', el: h('span', link, ` hat ${num(-a.vacRemaining)} Urlaubstag(e) mehr eingetragen als verfügbar.`) });
    else if (a.vacRemainingIfApproved < 0) out.push({ tone: 'warn', el: h('span', link, `: Werden alle offenen Anfragen genehmigt, fehlen ${num(-a.vacRemainingIfApproved)} Tag(e).`) });
    if (phase === 'current' && month >= 10 && a.vacRemaining > 5) out.push({ tone: 'warn', el: h('span', link, ` hat noch ${num(a.vacRemaining)} Tage Resturlaub – das Jahr ist bald zu Ende.`) });
    if (L.balance <= -8) out.push({ tone: 'warn', el: h('span', link, ` steht mit ${fmtH(L.balance)} im Minus.`) });
  }
  if (phase === 'past') {
    const open = rows.filter(({ st, a }) => a.vacRemaining !== 0 && (st.vacation?.carryOver?.[year + 1] === undefined || st.vacation?.carryOver?.[year + 1] === ''));
    if (open.length) out.push({ tone: 'info', el: h('span', `Bei ${open.length} Person(en) ist der Rest aus ${year} noch nicht als „Resturlaub Vorjahr“ in ${year + 1} eingetragen. Nutze „Jahresabschluss“.`) });
  }
  const req = rows.reduce((s, r) => s + r.a.vacRequested, 0);
  if (req) out.push({ tone: 'info', el: h('span', `${num(req)} Tag(e) offene Urlaubsanfragen in ${year} – genehmigen im Planer (Kürzel „?“ durch „u“ ersetzen).`) });
  return out;
}

function vacBar(a, { large = false } = {}) {
  const avail = Math.max(0, a.vacAvailable);
  const total = Math.max(avail, a.vacTaken + a.vacPlanned + a.vacRequested, 0.0001);
  const pct = (x) => (Math.max(0, x) / total) * 100 + '%';
  const rest = Math.max(0, a.vacRemaining - a.vacRequested);
  const over = Math.max(0, a.vacTaken + a.vacPlanned + a.vacRequested - avail);
  const tip = `Genommen ${num(a.vacTaken)} · geplant ${num(a.vacPlanned)} · beantragt ${num(a.vacRequested)} · Rest ${num(a.vacRemaining)} von ${num(a.vacAvailable)}`;
  return h('div.acc-bar' + (large ? '.acc-bar-large' : ''), { title: tip, role: 'img', 'aria-label': tip },
    h('span.acc-seg.seg-taken', { style: { width: pct(a.vacTaken) } }),
    h('span.acc-seg.seg-planned', { style: { width: pct(a.vacPlanned) } }),
    h('span.acc-seg.seg-request', { style: { width: pct(a.vacRequested) } }),
    h('span.acc-seg.seg-rest', { style: { width: pct(rest) } }),
    over > 0 ? h('span.acc-seg.seg-over', { style: { width: pct(over) } }) : null);
}

function barLegend() {
  return h('div.acc-legend',
    h('span', h('i.seg-taken'), 'genommen'), h('span', h('i.seg-planned'), 'geplant'),
    h('span', h('i.seg-request'), 'beantragt'), h('span', h('i.seg-rest'), 'Rest'), h('span', h('i.seg-over'), 'zu viel'));
}

/** Umschalter (Knopfgruppe) */
function toggle(options, value, onPick, label) {
  return h('div.acc-toggle', { role: 'group', 'aria-label': label },
    options.map(([v, text]) => h('button', { type: 'button', class: v === value ? 'on' : '', 'aria-pressed': v === value ? 'true' : 'false', onclick: () => onPick(v) }, text)));
}

// ---------- Export / Druck (Übersicht) ----------
function exportOverviewCSV(ctx, rows) {
  const cols = COLS.slice(1);
  const out = [[`Urlaub & Konten ${ctx.year}`, `Stand ${D.fmt(D.today())}`], [], ['Mitarbeiter', 'Rolle', ...cols.map((c) => c.label + (c.hours ? ' (Std.)' : ''))]];
  for (const r of rows) out.push([r.name, r.role, ...cols.map((c) => csvNum(c.get(r)))]);
  csvDownload(`chef-kalender_konten_${ctx.year}.csv`, out);
}
function printWith(cls, pageCss = '') {
  document.body.classList.add(cls);
  // Seitenformat nur für diesen Druck (überstimmt @page aus print.css, z. B. A4 hoch für das Stundenkonto-Blatt)
  const style = pageCss ? h('style', { id: 'acc-page-style' }, pageCss) : null;
  if (style) document.head.append(style);
  const off = () => { document.body.classList.remove(cls); style?.remove(); window.removeEventListener('afterprint', off); };
  window.addEventListener('afterprint', off);
  window.print();
  setTimeout(off, 2000);
}

// ---------- Jahresabschluss ----------
function yearClosing(ctx) {
  const { state, store, year } = ctx;
  const next = year + 1;
  const people = E.staffList(state, { pharmacyId: 'all', year }).filter((st) => E.staffList(state, { year: next, includeInactive: true }).some((x) => x.id === st.id));
  const data = people.map((st) => {
    const a = E.accounts(state, st, year);
    const existing = st.vacation?.carryOver?.[next];
    return { st, a, rest: a.vacRemaining, existing: existing === undefined || existing === '' ? null : Number(existing), take: true };
  });
  const opts = { mode: 'positive', overtime: false };
  const existingOT = (stId) => (state.overtimeExtra || []).find((x) => x.staffId === stId && x.date === `${next}-01-01` && x.transfer === year);
  const body = h('div.acc-closing');
  const draw = () => {
    body.replaceChildren(
      h('p', `Überträgt den übrigen Urlaub aus ${year} als „Resturlaub Vorjahr“ nach ${next}. Offene Anfragen (?) zählen dabei nicht als genommen.`),
      h('div.row.acc-closing-opts',
        h('label.check', h('input', { type: 'radio', name: 'cmode', checked: opts.mode === 'positive', onchange: () => { opts.mode = 'positive'; draw(); } }), h('span', 'nur positive Reste übertragen')),
        h('label.check', h('input', { type: 'radio', name: 'cmode', checked: opts.mode === 'all', onchange: () => { opts.mode = 'all'; draw(); } }), h('span', 'alle Reste übertragen (auch zu viel genommenen Urlaub als Minus)'))),
      h('label.check', h('input', { type: 'checkbox', checked: opts.overtime, onchange: (e) => { opts.overtime = e.target.checked; draw(); } }),
        h('span', `Überstunden-Saldo ${year} als Sondereintrag am 01.01.${next} übernehmen`)),
      h('div.table-wrap.acc-closing-table', h('table.table',
        h('thead', h('tr', h('th', ''), h('th', 'Mitarbeiter'), h('th.num', `Übrig ${year}`), h('th.num', `Bisher in ${next}`), h('th.num', `Neu in ${next}`), opts.overtime ? h('th.num', 'Überstunden') : null)),
        h('tbody', data.map((d) => {
          const val = opts.mode === 'positive' ? Math.max(0, d.rest) : d.rest;
          const ot = existingOT(d.st.id);
          return h('tr' + (d.take ? '' : '.acc-off'),
            h('td', h('input', { type: 'checkbox', checked: d.take, 'aria-label': 'Übernehmen für ' + d.st.name, onchange: (e) => { d.take = e.target.checked; draw(); } })),
            h('td', d.st.name),
            h('td.num' + (d.rest < 0 ? '.danger-text' : ''), num(d.rest)),
            h('td.num.muted', d.existing === null ? '–' : num(d.existing)),
            h('td.num', h('b', num(val)), d.existing !== null && d.existing !== val && d.take ? h('small.warn', ' (überschreibt)') : null),
            opts.overtime ? h('td.num', fmtH(d.a.overtime, true), ot ? h('small.warn', ' (ersetzt)') : null) : null);
        })))),
      opts.overtime && state.settings.overtimeAutoCarry ? h('p.warn', 'Hinweis: Der automatische Stunden-Übertrag ist eingeschaltet. Ein hier gebuchter Übertrag ersetzt ihn (es wird nicht doppelt gezählt).') : null,
      h('p.muted', 'Du kannst das jederzeit mit „Rückgängig“ (Strg+Z) zurücknehmen.'));
  };
  draw();
  modal({
    title: `Jahresabschluss ${year} → ${next}`, wide: true, body,
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      {
        label: 'Übertragen', kind: 'primary', onClick: () => {
          const chosen = data.filter((d) => d.take);
          if (!chosen.length) { toast('Niemand ausgewählt.', { type: 'warn' }); return false; }
          store.update((dr) => {
            for (const d of chosen) {
              const s = dr.staff.find((x) => x.id === d.st.id);
              if (!s) continue;
              s.vacation = s.vacation || {};
              s.vacation.carryOver = { ...(s.vacation.carryOver || {}) };
              s.vacation.carryOver[next] = Math.round((opts.mode === 'positive' ? Math.max(0, d.rest) : d.rest) * 100) / 100;
              if (opts.overtime) {
                dr.overtimeExtra = (dr.overtimeExtra || []).filter((x) => !(x.staffId === d.st.id && x.date === `${next}-01-01` && x.transfer === year));
                const ot = Math.round(d.a.overtime * 100) / 100;
                if (ot) dr.overtimeExtra.push({ id: uid('ot'), staffId: d.st.id, date: `${next}-01-01`, hours: ot, note: `Übertrag Überstunden aus ${year}`, transfer: year, kind: 'uebertrag' });
              }
            }
          }, `Jahresabschluss ${year} → ${next}`);
          toast(`Resturlaub für ${chosen.length} Person(en) nach ${next} übertragen.`, { type: 'success' });
          return undefined;
        },
      },
    ],
  });
}

// ---------- Buchungen ohne Planer (Korrektur, Auszahlung, Freizeitausgleich, Übertrag) ----------
const MANUAL_KINDS = Object.entries(E.LEDGER_KINDS).filter(([, k]) => k.manual);

function bookingDialog(ctx, st, existing, presetKind) {
  const { store, year } = ctx;
  let kind = existing ? E.extraKind(existing) : presetKind || 'korrektur';
  const defDate = (k) => (k === 'uebertrag' ? `${year}-01-01` : yearPhase(year) === 'current' ? D.today() : `${year}-01-01`);
  const kindSel = select(MANUAL_KINDS.map(([id, k]) => ({ value: id, label: k.label })), kind, { 'aria-label': 'Art der Buchung' });
  const dateIn = input({ type: 'date', value: existing?.date || defDate(kind), required: true });
  const startVal = existing ? (E.LEDGER_KINDS[kind].sign === -1 ? Math.abs(existing.hours) : existing.hours) : null;
  const hoursIn = input({ value: startVal === null ? '' : formatDuration(startVal).replace('−', '-'), placeholder: 'z. B. 1h, 30 min, 0,5h, -1:30', autofocus: true, autocomplete: 'off' });
  const noteIn = input({ value: existing?.note || '', placeholder: 'z. B. Inventur, mit Lohn Mai ausgezahlt …' });
  const kindHint = h('small.field-hint');
  const preview = h('p.acc-preview', { 'aria-live': 'polite' });
  const err = h('p.danger-text');
  const effect = () => {
    const v = parseDuration(hoursIn.value);
    if (v === null) return null;
    return E.LEDGER_KINDS[kind].sign === -1 ? -Math.abs(v) : v;
  };
  const upd = () => {
    kindHint.textContent = E.LEDGER_KINDS[kind].hint || '';
    const v = effect();
    preview.className = 'acc-preview' + (v > 0 ? ' acc-plus' : v < 0 ? ' acc-minus' : '');
    preview.textContent = hoursIn.value.trim() === '' ? 'Wirkung auf den Saldo: –' : v === null ? 'Nicht lesbar – Beispiele: 1h · 30 min · 0,5h · 15 min · -1:30' : `Wirkung auf den Saldo: ${fmtH(v)}`;
  };
  kindSel.addEventListener('change', () => {
    const was = kind; kind = kindSel.value;
    if (!existing && (kind === 'uebertrag' || was === 'uebertrag') && dateIn.value === defDate(was)) dateIn.value = defDate(kind);
    upd();
  });
  hoursIn.addEventListener('input', upd);
  upd();
  modal({
    title: (existing ? 'Buchung bearbeiten' : 'Stunden buchen') + ' – ' + st.name,
    body: h('div.stack',
      h('p.muted', 'Für Stunden ohne festen Planer-Tag: Korrekturen, Auszahlungen, Freizeitausgleich oder den Übertrag aus dem Vorjahr. Über-/Minusstunden an einem bestimmten Tag trägst du im Planer ein.'),
      h('div.form-grid.acc-book-grid',
        h('label.field', h('span.field-label', 'Art'), kindSel, kindHint),
        field('Datum', dateIn),
        field('Stunden', hoursIn, 'Frei eingeben: 1h · 30 min · 0,5h · 1h 15min · 1:30 – Minus mit „-“ (nur bei Korrektur/Übertrag nötig).'),
        field('Notiz', noteIn)),
      preview, err),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      {
        label: 'Speichern', kind: 'primary', onClick: () => {
          const v = effect();
          if (!dateIn.value) { err.textContent = 'Bitte ein Datum angeben.'; return false; }
          if (v === null || v === 0) { err.textContent = 'Bitte eine Stundenzahl ungleich 0 eingeben (z. B. 1h, 30 min, 0,5h oder -1:30).'; hoursIn.focus(); return false; }
          const rec = { staffId: st.id, date: dateIn.value, hours: Math.round(v * 10000) / 10000, note: noteIn.value.trim(), kind };
          store.update((d) => {
            d.overtimeExtra = d.overtimeExtra || [];
            const i = existing ? d.overtimeExtra.findIndex((x) => x.id === existing.id) : -1;
            if (i >= 0) {
              const next = { ...d.overtimeExtra[i], ...rec };
              if (kind !== 'uebertrag') delete next.transfer;
              d.overtimeExtra[i] = next;
            } else d.overtimeExtra.push({ id: uid('ot'), ...rec });
          }, `${E.LEDGER_KINDS[kind].label} ${existing ? 'geändert' : 'gebucht'} (${st.name})`);
          toast(`${E.LEDGER_KINDS[kind].label} ${fmtH(v)} gespeichert.`, { type: 'success' });
          if (!dateIn.value.startsWith(String(year))) toast(`Hinweis: Die Buchung zählt im Jahr ${dateIn.value.slice(0, 4)}.`, { type: 'warn' });
          return undefined;
        },
      },
    ],
  });
}

async function deleteBooking(ctx, rec) {
  const k = E.LEDGER_KINDS[E.extraKind(rec)].label;
  const ok = await confirmDialog(`${k} vom ${D.fmt(rec.date)} (${fmtH(rec.hours)}) löschen?`, { ok: 'Löschen', danger: true });
  if (!ok) return;
  ctx.store.update((d) => { d.overtimeExtra = (d.overtimeExtra || []).filter((x) => x.id !== rec.id); }, `${k} gelöscht`);
  toast(`${k} gelöscht.`, { action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
}

// ---------- Übersicht ----------
function renderOverview(root, ctx) {
  const { state, year, params } = ctx;
  const rows = rowsFor(ctx);
  const show = SHOW[params.show] ? params.show : '';
  const cols = COLS.filter((c) => c.in.includes(SHOW[show]));
  const sortKey = cols.some((c) => c.key === params.sort) ? params.sort : null;
  const dir = params.dir === 'desc' ? -1 : 1;
  const sorted = sortKey ? rows.slice().sort((x, y) => {
    const c = COLS.find((k) => k.key === sortKey);
    const a = c.get(x), b = c.get(y);
    return (c.text ? String(a).localeCompare(String(b), 'de') : a - b) * dir;
  }) : rows;

  root.append(h('div.page-title.acc-head',
    h('h1', `Urlaub & Konten ${year}`),
    h('div.section-tools.acc-noprint',
      h('button.btn', { onclick: () => yearClosing(ctx), title: `Resturlaub (und auf Wunsch Stunden) ${year} nach ${year + 1} übertragen` }, '📦 Jahresabschluss'),
      h('button.btn', { onclick: () => exportOverviewCSV(ctx, sorted), title: 'Als CSV-Datei für Excel speichern' }, '⬇ CSV'),
      h('button.btn', { onclick: () => printWith('print-konten'), title: 'Übersicht drucken' }, '🖨 Drucken'))));

  if (!rows.length) {
    root.append(emptyHint(`Für ${year} sind keine Mitarbeiter angelegt.`, h('button.btn.btn-primary', { onclick: () => ctx.nav('personal') }, 'Mitarbeiter anlegen')));
    return;
  }

  // Kennzahlen gesamt
  const sum = (f) => rows.reduce((s, r) => s + f(r), 0);
  const tRem = sum((r) => r.a.vacRemaining);
  const tReq = sum((r) => r.a.vacRequested);
  const tBal = sum((r) => r.L.balance);
  root.append(h('div.stats.acc-stats',
    statNumber('Urlaub verfügbar', sum((r) => r.a.vacAvailable)),
    statNumber('genommen + geplant', sum((r) => r.a.vacTotal)),
    statNumber('Resturlaub', tRem, { tone: tRem < 0 ? 'bad' : '' }),
    statNumber('beantragt (?)', tReq, { tone: tReq ? 'warn' : '' }),
    statNumber('Überstunden (+)', fmtH(sum((r) => r.L.plusTotal)), { tone: 'good', hint: 'Alle Plus-Buchungen ohne Übertrag' }),
    statNumber('Minusstunden (−)', fmtH(sum((r) => r.L.minusTotal)), { tone: sum((r) => r.L.minusTotal) ? 'bad' : '', hint: 'Alle Minus-Buchungen inkl. Auszahlung/Abbau' }),
    statNumber('Stunden-Saldo gesamt', fmtH(tBal), { tone: tBal < 0 ? 'bad' : tBal > 0 ? 'good' : '' }),
    statNumber('Krankheitstage', sum((r) => r.a.sick))));

  const warns = warningsList(ctx, rows);
  if (warns.length) {
    const order = { bad: 0, warn: 1, info: 2 };
    warns.sort((x, y) => order[x.tone] - order[y.tone]);
    const li = (w) => h('li.acc-w-' + w.tone, w.el);
    const first = warns.length > 4 ? warns.slice(0, 3) : warns;
    const rest = warns.length > 4 ? warns.slice(3) : [];
    root.append(h('div.card.acc-warnings', h('h3', `⚠ Hinweise (${warns.length})`), h('ul', first.map(li)),
      rest.length ? h('details.acc-more', h('summary', `${rest.length} weitere Hinweise anzeigen`), h('ul', rest.map(li))) : null));
  }

  root.append(h('div.acc-tablebar.acc-noprint',
    toggle([['', 'Alles'], ['urlaub', 'Urlaub'], ['stunden', 'Stunden']], show, (v) => keepScroll(() => ctx.setParams({ show: v })), 'Spalten'),
    h('span.muted.acc-tablebar-hint', 'Zeile anklicken → genaue Auflistung zum Abgleich mit dem Mitarbeiter')));

  const th = (c) => {
    const active = sortKey === c.key;
    const next = active && dir === 1 ? 'desc' : 'asc';
    return h('th' + (c.text ? '' : '.num') + (active ? '.acc-sorted' : '') + (c.key === 'overtime' ? '.acc-col-bal' : '') + (c.key === 'remaining' ? '.acc-col-rest' : ''), { title: c.title || '', 'aria-sort': active ? (dir === 1 ? 'ascending' : 'descending') : 'none' },
      h('button.acc-sort', { type: 'button', onclick: () => keepScroll(() => ctx.setParams({ sort: active && dir === -1 ? '' : c.key, dir: active && dir === -1 ? '' : next })) },
        c.label, h('span.acc-sort-ind', active ? (dir === 1 ? ' ▲' : ' ▼') : '')));
  };
  const cell = (c, r) => {
    const v = c.get(r);
    if (c.key === 'overtime') return h('td.num.acc-col-bal', h('span.acc-bal' + toneOf(Math.round(v * 10000)), v ? fmtH(v) : '0 h'));
    if (c.hours) return hoursCell(v, 'td', { zero: '·' });
    let cls = 'td.num';
    if (c.key === 'remaining' || c.key === 'remainingIf') cls += v < 0 ? '.acc-neg' : c.key === 'remaining' && v <= 2 && r.a.vacAvailable > 0 ? '.acc-low' : '';
    if (c.key === 'remaining') cls += '.acc-strong.acc-col-rest';
    if (c.key === 'requested' && v) cls += '.acc-req';
    const isOverride = c.key === 'entitlement' && r.st.vacation?.override?.[year] !== undefined && r.st.vacation?.override?.[year] !== '';
    return h(cls, { title: isOverride ? 'manuell festgelegt' : null }, (c.key === 'requested' || c.key === 'sick' || c.key === 'unpaid' || c.key === 'carryOver') && !v ? '·' : num(v), isOverride ? h('sup.acc-manual', '✎') : null);
  };
  const groups = [];
  for (const c of cols.slice(1)) {
    const g = c.group;
    if (groups.length && groups[groups.length - 1].g === g) groups[groups.length - 1].n++; else groups.push({ g, n: 1 });
  }
  const showBar = show === 'urlaub';
  root.append(h('div.table-wrap.acc-table-wrap', h('table.table.acc-table' + (show ? '.acc-show-' + show : ''),
    h('thead',
      h('tr.acc-group-row', h('th', ''), groups.map((g) => h('th.acc-group.acc-group-' + g.g, { colSpan: g.n }, GROUP_LABEL[g.g])), showBar ? h('th') : null),
      h('tr', cols.map(th), showBar ? h('th.acc-bar-col', 'Urlaub') : null)),
    h('tbody', sorted.map((r) => h('tr.acc-row', {
      tabindex: 0, title: 'Genaue Auflistung öffnen',
      onclick: () => ctx.nav('konten', { id: r.st.id }),
      onkeydown: (e) => { if (e.key === 'Enter') ctx.nav('konten', { id: r.st.id }); },
    },
    h('td.acc-name', h('span.person-label', r.st.color ? h('i.person-dot', { style: { background: r.st.color } }) : null, h('b', r.name || '(ohne Name)')), r.role ? h('small', ' ' + r.role) : null),
    cols.slice(1).map((c) => cell(c, r)),
    showBar ? h('td.acc-bar-col', vacBar(r.a)) : null))),
    h('tfoot', h('tr.acc-sum', h('td', h('b', 'Summe')), cols.slice(1).map((c) => (c.hours ? hoursCell(sum(c.get)) : h('td.num', h('b', num(sum(c.get)))))), showBar ? h('td') : null)))));
  if (showBar) root.append(barLegend());
  root.append(h('p.muted.acc-foot', 'Urlaub und Krankheit trägst du im Planer ein (Kürzel u, uv, un, ul, ?, k, kv, kn, kh). Über- und Minusstunden ebenfalls im Planer am jeweiligen Tag; Korrekturen, Auszahlungen, Freizeitausgleich und Überträge buchst du in der Detailansicht eines Mitarbeiters.'));
}

// ---------- Detail ----------
function monthTable(ctx, st, a, L) {
  const { year } = ctx;
  const m = Array.from({ length: 12 }, () => ({ vac: 0, req: 0, ul: 0, sick: 0, ot: 0 }));
  for (const v of a.vacationList) {
    const i = D.ymd(v.iso).m - 1;
    if (v.request) m[i].req += v.value; else if (v.code === 'ul') m[i].ul++; else m[i].vac += v.value;
  }
  for (const s of a.sickList) m[D.ymd(s.iso).m - 1].sick += s.value;
  L.byMonth.forEach((x, i) => { m[i].ot = x; });
  let run = 0, vrun = 0;
  const curM = D.today().slice(0, 7);
  return h('div.table-wrap', h('table.table.acc-month-table',
    h('thead', h('tr', h('th', 'Monat'), h('th.num', 'Urlaub'), h('th.num', 'Urlaub kumuliert'), h('th.num', 'beantragt'), h('th.num', 'ohne Berechn.'), h('th.num', 'Krank'), h('th.num', 'Stunden'), h('th.num', 'Saldo'))),
    h('tbody', m.map((x, i) => {
      run += x.ot; vrun += x.vac;
      const key = `${year}-${String(i + 1).padStart(2, '0')}`;
      const empty = !x.vac && !x.req && !x.ul && !x.sick && !x.ot;
      return h('tr' + (empty ? '.acc-empty' : '') + (key === curM ? '.acc-current' : ''),
        h('td', h('a', { href: '#/planer?m=' + key, title: 'Im Planer öffnen' }, D.MONTHS[i])),
        h('td.num', x.vac ? num(x.vac) : '·'), h('td.num.muted', num(vrun)),
        h('td.num' + (x.req ? '.acc-req' : ''), x.req ? num(x.req) : '·'), h('td.num', x.ul ? num(x.ul) : '·'),
        h('td.num', x.sick ? num(x.sick) : '·'),
        x.ot ? hoursCell(x.ot) : h('td.num', '·'), hoursCell(run));
    })),
    h('tfoot', h('tr.acc-sum', h('td', h('b', 'Jahr')), h('td.num', h('b', num(a.vacTotal))), h('td'), h('td.num', h('b', num(a.vacRequested))), h('td.num', h('b', num(a.vacUnpaid))),
      h('td.num', h('b', num(a.sick))), hoursCell(L.balance), h('td')))));
}

/** Aufschlüsselung des Saldos als Rechenzeile */
function breakdown(L, { compact = false } = {}) {
  const parts = [
    ['carry', 'Übertrag', L.carry],
    ['plus', 'Überstunden', L.plus],
    ['minus', 'Minusstunden', L.minus],
    ['duty', 'Notdienst', L.duty],
    ['corr', 'Korrektur', L.correction],
    ['pay', 'Auszahlung', L.payout],
    ['reduce', 'Freizeitausgleich', L.reduce],
  ].filter(([k, , v]) => v || (!compact && (k === 'plus' || k === 'minus')));
  return h('div.acc-breakdown',
    parts.map(([k, label, v], i) => h('span.acc-bd.acc-k-' + k, i ? h('i.acc-op', v < 0 ? '−' : '+') : null,
      h('small', label), h('b' + toneOf(v), formatDuration(i ? Math.abs(v) : v, { signed: !i })))),
    h('span.acc-bd.acc-bd-sum', h('i.acc-op', '='), h('small', 'Saldo'), h('b' + toneOf(L.balance), fmtH(L.balance))));
}

function exportDetailCSV(ctx, st, a, L, V) {
  const { year } = ctx;
  const out = [[`Konto ${st.name} – ${year}`, `Stand ${D.fmt(D.today())}`], []];
  out.push(['STUNDENKONTO'], ['Datum', 'Wochentag', 'Art', 'Stunden (dezimal)', 'Stunden', 'Notiz', 'Saldo (dezimal)', 'Saldo']);
  for (const r of L.rows) out.push([D.fmt(r.iso), WD(r.iso), r.label, csvNum(r.hours), fmtH(r.hours), r.note, csvNum(r.balance), fmtH(r.balance)]);
  out.push([], ['Übertrag', csvNum(L.carry)], ['Überstunden', csvNum(L.plus)], ['Minusstunden', csvNum(L.minus)], ['Notdienst', csvNum(L.duty)],
    ['Korrektur', csvNum(L.correction)], ['Auszahlung', csvNum(L.payout)], ['Freizeitausgleich', csvNum(L.reduce)], ['Saldo', csvNum(L.balance)], []);
  out.push(['URLAUB'], ['Anspruch', csvNum(a.entitlement)], ['Resturlaub Vorjahr', csvNum(a.carryOver)], ['Genommen', csvNum(a.vacTaken)], ['Geplant', csvNum(a.vacPlanned)],
    ['Beantragt', csvNum(a.vacRequested)], ['Rest', csvNum(a.vacRemaining)], [], ['Datum', 'Wochentag', 'Kürzel', 'zählt', 'Status', 'Rest danach']);
  for (const d of V.days) out.push([D.fmt(d.iso), WD(d.iso), d.code, csvNum(d.status === 'unpaid' ? 0 : d.value), VAC_STATUS[d.status], csvNum(d.rest)]);
  out.push([], ['KRANKHEITSTAGE', csvNum(a.sick)], ['Datum', 'Wochentag', 'Kürzel', 'zählt']);
  for (const s of a.sickList) out.push([D.fmt(s.iso), WD(s.iso), s.code, csvNum(s.value)]);
  csvDownload(`konto_${fileSafe(st.short || st.name)}_${year}.csv`, out);
}

/** Druckblatt „Stundenkonto Name – Jahr“ mit Unterschriftszeilen */
function buildSheet(ctx, st, a, L, V, parts) {
  const { state, year } = ctx;
  const role = E.getRole(state, st.roleId);
  const ph = E.getPharmacy(state, st.homePharmacyId || st.pharmacyIds?.[0]);
  const title = parts.hours ? `Stundenkonto ${st.name} – ${year}` : `Urlaubskonto ${st.name} – ${year}`;
  return h('section.acc-sheet', { 'aria-hidden': 'true' },
    h('header.acc-sheet-head', h('h1', title), h('div', [role?.name, ph?.name].filter(Boolean).join(' · '), h('span', `Stand: ${D.fmt(D.today())}`))),
    parts.hours ? [
      h('h2', 'Über- und Minusstunden'),
      breakdown(L),
      L.rows.length ? h('table.acc-sheet-table',
        h('thead', h('tr', h('th', 'Datum'), h('th', 'Tag'), h('th', 'Art'), h('th.num', 'Stunden'), h('th', 'Notiz'), h('th.num', 'Saldo'))),
        h('tbody', L.rows.map((r) => h('tr', h('td', D.fmt(r.iso)), h('td', WD(r.iso)), h('td', r.label), h('td.num', fmtH(r.hours)), h('td', r.note), h('td.num', fmtH(r.balance))))),
        h('tfoot', h('tr', h('td', { colSpan: 3 }, h('b', 'Saldo ' + year)), h('td.num', h('b', fmtH(L.balance))), h('td'), h('td')))) : h('p', 'Keine Buchungen in diesem Jahr.'),
    ] : null,
    parts.vac ? [
      h('h2', 'Urlaub'),
      h('p.acc-sheet-sum', `Anspruch ${num(a.entitlement)} + Rest Vorjahr ${num(a.carryOver)} = ${num(a.vacAvailable)} Tage · genommen ${num(a.vacTaken)} · geplant ${num(a.vacPlanned)} · beantragt ${num(a.vacRequested)} · `, h('b', `Rest ${num(a.vacRemaining)} Tage`)),
      V.periods.length ? h('table.acc-sheet-table',
        h('thead', h('tr', h('th', 'Zeitraum'), h('th.num', 'Tage'), h('th', 'Kürzel'), h('th', 'Status'), h('th.num', 'Rest danach'))),
        h('tbody', V.periods.map((p) => h('tr', h('td', p.from === p.to ? D.fmt(p.from, { weekday: true }) : `${D.fmt(p.from)} – ${D.fmt(p.to)}`), h('td.num', p.status === 'unpaid' ? `${p.count} (o. B.)` : num(p.days)), h('td', p.codes.join(', ')), h('td', VAC_STATUS[p.status]), h('td.num', num(p.rest)))))) : h('p', 'Keine Urlaubstage eingetragen.'),
    ] : null,
    parts.sick ? [
      h('h2', `Krankheitstage (${num(a.sick)})`),
      a.sickList.length ? h('p.acc-sheet-sick', a.sickList.map((s) => `${D.fmt(s.iso)} (${s.code}${s.value !== 1 ? ', ' + num(s.value) : ''})`).join(' · ')) : h('p', 'Keine.'),
    ] : null,
    h('p.acc-sheet-confirm', 'Die oben aufgeführten Angaben wurden gemeinsam geprüft und sind richtig.'),
    h('div.acc-sign',
      h('div', h('span.acc-sign-line'), h('small', 'Ort, Datum')),
      h('div', h('span.acc-sign-line'), h('small', `Mitarbeiter/in (${st.name})`)),
      h('div', h('span.acc-sign-line'), h('small', 'Arbeitgeber'))));
}

async function printSheet(ctx, root, st, a, L, V) {
  const parts = { hours: true, vac: true, sick: false };
  const box = (key, label) => h('label.check', h('input', { type: 'checkbox', checked: parts[key], onchange: (e) => { parts[key] = e.target.checked; } }), h('span', label));
  const go = await modal({
    title: 'Konto drucken',
    body: h('div.stack', h('p.muted', `Druckt ein Blatt „Stundenkonto ${st.name} – ${ctx.year}“ (A4 hoch) mit Unterschriftszeilen für Mitarbeiter/in und Arbeitgeber.`),
      box('hours', 'Über- und Minusstunden (alle Buchungen mit Saldo)'), box('vac', 'Urlaub (Zeiträume mit Rest)'), box('sick', 'Krankheitstage')),
    actions: [{ label: 'Abbrechen', kind: 'ghost' }, { label: '🖨 Drucken', kind: 'primary', value: true }],
  });
  if (!go) return;
  if (!parts.hours && !parts.vac && !parts.sick) { toast('Nichts ausgewählt.', { type: 'warn' }); return; }
  root.querySelectorAll('.acc-sheet').forEach((x) => x.remove());
  const sheet = buildSheet(ctx, st, a, L, V, parts);
  root.append(sheet);
  setTimeout(() => { printWith('print-acc-sheet', '@page { size: A4 portrait; margin: 14mm 14mm 16mm; }'); setTimeout(() => sheet.remove(), 2500); }, 200);
}

function renderDetail(root, ctx, st) {
  const { state, store, year, params } = ctx;
  const asOf = asOfFor(year);
  const a = E.accounts(state, st, year);
  const L = E.ledger(state, st, year);
  const V = E.vacationLedger(state, st, year);
  const list = E.staffList(state, { pharmacyId: ctx.pharmacyId, year });
  const idx = list.findIndex((x) => x.id === st.id);
  const prev = idx > 0 ? list[idx - 1] : null;
  const next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;
  const role = E.getRole(state, st.roleId);
  const keep = (p) => ({ id: p.id, ot: params.ot || '', om: params.om || '', vv: params.vv || '' });

  root.append(h('div.acc-detail-nav.acc-noprint',
    h('button.btn.btn-ghost', { onclick: () => ctx.nav('konten', {}) }, '← Alle Mitarbeiter'),
    h('div.grow'),
    h('button.btn.btn-small', { disabled: !prev, onclick: () => ctx.nav('konten', keep(prev)), title: prev ? prev.name : '', 'aria-label': 'Vorherige Person' }, '‹ ', h('span.acc-hide-s', prev ? prev.short || prev.name : 'Vorherige')),
    h('button.btn.btn-small', { disabled: !next, onclick: () => ctx.nav('konten', keep(next)), title: next ? next.name : '', 'aria-label': 'Nächste Person' }, h('span.acc-hide-s', next ? next.short || next.name : 'Nächste'), ' ›'),
    h('button.btn.btn-small', { onclick: () => exportDetailCSV(ctx, st, a, L, V), title: 'Stundenkonto, Urlaub und Krankheitstage als CSV für Excel' }, '⬇ CSV'),
    h('button.btn.btn-small', { onclick: () => printSheet(ctx, root, st, a, L, V), title: 'Stundenkonto zum Unterschreiben drucken' }, '🖨 Drucken')));

  root.append(h('div.page-title',
    h('h1', h('span.person-label', st.color ? h('i.person-dot', { style: { background: st.color } }) : null, st.name || '(ohne Name)')),
    h('span.muted', `${role ? role.name : ''} · Konto ${year}`),
    h('a.acc-noprint', { href: '#/personal?id=' + encodeURIComponent(st.id) }, 'Stammdaten bearbeiten')));

  // Kacheln: Urlaub | Stunden | Krank
  root.append(h('div.acc-tilegroups',
    h('section.card.acc-tg.acc-tg-vac', h('h3', `🏖️ Urlaub ${year}`),
      h('div.stats',
        statNumber('Anspruch', a.vacAvailable, { hint: `Anspruch ${num(a.entitlement)} + Rest Vorjahr ${num(a.carryOver)}` }),
        statNumber('genommen', a.vacTaken, { hint: 'bis einschließlich ' + D.fmt(asOf) }),
        statNumber('geplant', a.vacPlanned, { hint: 'nach ' + D.fmt(asOf) }),
        a.vacRequested ? statNumber('beantragt', a.vacRequested, { tone: 'warn', hint: 'offene Anfragen (?)' }) : null,
        statNumber('Rest', a.vacRemaining, { tone: a.vacRemaining < 0 ? 'bad' : a.vacRemaining <= 2 && a.vacAvailable > 0 ? 'warn' : 'good', hint: `mit Anfragen: ${num(a.vacRemainingIfApproved)}` })),
      a.carryOver ? h('small.muted', `davon Rest Vorjahr: ${num(a.carryOver)} Tag(e)`) : null),
    h('section.card.acc-tg.acc-tg-hours', h('h3', `⏱ Stunden ${year}`),
      h('div.stats',
        statNumber('Saldo', fmtH(L.balance), { tone: L.balance < 0 ? 'bad' : L.balance > 0 ? 'good' : '', hint: 'Stand Jahresende inkl. aller Buchungen' }),
        statNumber('Summe Plus', fmtH(L.plusTotal), { tone: L.plusTotal ? 'good' : '', hint: 'Überstunden, Notdienst und positive Korrekturen (ohne Übertrag)' }),
        statNumber('Summe Minus', fmtH(L.minusTotal), { tone: L.minusTotal ? 'bad' : '', hint: 'Minusstunden, Auszahlung, Freizeitausgleich und negative Korrekturen' }),
        L.carry ? statNumber('Übertrag', fmtH(L.carry), { hint: L.carryAuto ? 'automatisch aus dem Vorjahr' : 'gebucht' }) : null),
      L.balanceAsOf !== L.balance ? h('small.muted', `Stand heute (${D.fmt(asOf)}): ${fmtH(L.balanceAsOf)}`) : null),
    h('section.card.acc-tg.acc-tg-sick', h('h3', '🤒 Krank'),
      h('div.stats', statNumber('Tage', a.sick, { tone: a.sick ? 'warn' : '', hint: 'halbe Tage zählen 0,5' })))));

  root.append(h('div.card.acc-barcard', vacBar(a, { large: true }), barLegend(),
    a.vacRemaining < 0 ? h('p.danger-text', `⚠ Es sind ${num(-a.vacRemaining)} Tag(e) mehr Urlaub eingetragen als verfügbar.`) : null,
    a.vacRemaining >= 0 && a.vacRemainingIfApproved < 0 ? h('p.warn', `⚠ Werden alle Anfragen genehmigt, fehlen ${num(-a.vacRemainingIfApproved)} Tag(e).`) : null));

  // ----- Stundenkonto -----
  const otF = params.ot === 'plus' || params.ot === 'minus' ? params.ot : '';
  const om = /^(0[1-9]|1[0-2])$/.test(params.om || '') ? params.om : '';
  const shown = L.rows.filter((r) => (!otF || (otF === 'plus' ? r.hours > 0 : r.hours < 0)) && (!om || r.iso.slice(5, 7) === om));
  const recOf = (r) => (r.id ? (state.overtimeExtra || []).find((x) => x.id === r.id) : null);
  const hasExplicitCarry = L.rows.some((r) => r.kind === 'uebertrag' && r.source !== 'uebertrag-auto');
  const autoOn = !!state.settings.overtimeAutoCarry;
  const shownSum = shown.reduce((s, r) => s + r.hours, 0);
  const otCard = h('section.card.acc-list.acc-ot',
    h('div.card-head', h('h3', 'Stundenkonto – Über- und Minusstunden'),
      h('div.acc-ot-actions.acc-noprint',
        h('button.btn.btn-small.btn-primary', { onclick: () => bookingDialog(ctx, st, null, 'korrektur') }, '+ Korrektur'),
        h('button.btn.btn-small', { onclick: () => bookingDialog(ctx, st, null, 'auszahlung') }, 'Auszahlung'),
        h('button.btn.btn-small', { onclick: () => bookingDialog(ctx, st, null, 'abbau') }, 'Freizeitausgleich'),
        h('button.btn.btn-small', { onclick: () => bookingDialog(ctx, st, null, 'uebertrag') }, 'Übertrag'))),
    breakdown(L),
    h('div.acc-filterbar.acc-noprint',
      toggle([['', 'Alle'], ['plus', 'Nur Plus'], ['minus', 'Nur Minus']], otF, (v) => keepScroll(() => ctx.setParams({ ot: v })), 'Filter Plus/Minus'),
      select([{ value: '', label: 'Ganzes Jahr' }, ...D.MONTHS.map((m, i) => ({ value: String(i + 1).padStart(2, '0'), label: m }))], om,
        { 'aria-label': 'Monat', class: 'acc-month-sel', onchange: (e) => keepScroll(() => ctx.setParams({ om: e.target.value })) }),
      h('label.check.acc-autocarry', { title: 'Saldo am 31.12. des Vorjahres automatisch als Übertrag übernehmen – nur wenn kein eigener Übertrag gebucht ist' },
        h('input', { type: 'checkbox', checked: autoOn, onchange: (e) => store.update((d) => { d.settings.overtimeAutoCarry = e.target.checked; }, e.target.checked ? 'Stunden-Übertrag automatisch an' : 'Stunden-Übertrag automatisch aus') }),
        h('span', 'Übertrag aus Vorjahr automatisch'))),
    autoOn && hasExplicitCarry ? h('p.muted.acc-hint', `Für ${year} ist ein eigener Übertrag gebucht – der automatische Übertrag ruht (kein doppeltes Zählen).`) : null,
    shown.length ? h('div.acc-scroll', h('table.mini-table.acc-ledger',
      h('thead', h('tr', h('th', 'Datum'), h('th', 'Tag'), h('th', 'Art'), h('th.num', 'Stunden'), h('th', 'Notiz'), h('th.num', 'Saldo'), h('th.acc-noprint', h('span.sr-only', 'Aktionen')))),
      h('tbody', shown.map((r) => {
        const rec = recOf(r);
        return h('tr.acc-k-row-' + KIND_CLASS[r.kind],
          h('td.nowrap', D.fmt(r.iso, { short: true }), h('span.acc-y', r.iso.slice(0, 4))), h('td', WD(r.iso)),
          h('td', h('span.acc-kind.acc-k-' + KIND_CLASS[r.kind], r.label), r.note ? h('small.acc-note-m', r.note) : null),
          hoursCell(r.hours), h('td.acc-note', r.note || ''), hoursCell(r.balance),
          h('td.nowrap.acc-noprint.acc-actions',
            rec ? [h('button.icon-btn', { title: 'Bearbeiten', 'aria-label': `${r.label} vom ${D.fmt(r.iso)} bearbeiten`, onclick: () => bookingDialog(ctx, st, rec) }, '✎'),
              h('button.icon-btn', { title: 'Löschen', 'aria-label': `${r.label} vom ${D.fmt(r.iso)} löschen`, onclick: () => deleteBooking(ctx, rec) }, '🗑')]
              : r.source === 'kalender' ? h('a', { href: planerLink(r.iso), title: 'Diesen Tag im Planer öffnen', 'aria-label': 'Im Planer öffnen' }, h('span.acc-hide-s', 'Planer '), '→')
                : r.source === 'notdienst' ? h('a', { href: '#/notdienste', title: 'Notdienste öffnen' }, 'Notdienste →')
                  : h('small.muted', { title: 'Automatisch berechnet – abschaltbar oben' }, 'auto')));
      })),
      otF || om ? h('tfoot', h('tr', h('td', { colSpan: 3 }, h('b', `Summe Auswahl (${shown.length})`)), hoursCell(shownSum), h('td', { colSpan: 3 }))) : null))
      : h('p.muted', L.rows.length ? 'Keine Buchungen für diese Auswahl.' : 'Noch keine Über- oder Minusstunden in diesem Jahr.'),
    h('p.muted.acc-hint', 'Über-/Minusstunden an einem Tag: im Planer Feld anklicken → „Über-/Minusstunden“ (z. B. 1h, 30 min, -15 min). Notdienst-Stunden zählen, wenn „Notdienst-Stunden als Überstunden gutschreiben“ eingeschaltet ist',
      state.settings.dutyCreditsOvertime ? ' (eingeschaltet).' : ' (zurzeit ausgeschaltet).'));

  // ----- Urlaub -----
  const vv = params.vv === 'zeitraum' ? 'zeitraum' : '';
  const warnIcon = (iso) => {
    const w = E.warningsFor(state, st, iso);
    return w.length ? h('span.acc-warn-icon', { title: w.join('\n'), 'aria-label': w.join(' ') }, '⚠') : null;
  };
  const pill = (status) => h('span.pill.acc-pill-' + status, VAC_STATUS[status]);
  const vacTable = vv === 'zeitraum'
    ? h('table.mini-table.acc-vac',
      h('thead', h('tr', h('th', 'Zeitraum'), h('th.num', 'Tage'), h('th', 'Kürzel'), h('th', 'Status'), h('th.num', 'Rest'))),
      h('tbody', V.periods.map((p) => h('tr',
        h('td.nowrap', h('a', { href: planerLink(p.from), title: 'Im Planer öffnen' }, p.from === p.to ? `${WD(p.from)} ${D.fmt(p.from)}` : `${D.fmt(p.from, { short: true })} – ${D.fmt(p.to)}`)),
        h('td.num', p.status === 'unpaid' ? h('span', { title: 'zählt nicht' }, `${p.count} × 0`) : num(p.days)),
        h('td', p.codes.map((c) => codeChip(state, c, { small: true }))), h('td', pill(p.status)), h('td.num.acc-strong' + (p.rest < 0 ? '.acc-neg' : ''), num(p.rest))))))
    : h('table.mini-table.acc-vac',
      h('thead', h('tr', h('th', 'Datum'), h('th', 'Tag'), h('th', 'Kürzel'), h('th.num', 'zählt'), h('th', 'Status'), h('th.num', 'Rest'), h('th', ''))),
      h('tbody', V.days.map((d) => h('tr',
        h('td.nowrap', h('a', { href: planerLink(d.iso), title: 'Im Planer öffnen' }, D.fmt(d.iso))), h('td', WD(d.iso)),
        h('td', codeChip(state, d.code, { small: true })),
        h('td.num', d.status === 'unpaid' ? '0' : num(d.value)), h('td', pill(d.status)),
        h('td.num.acc-strong' + (d.rest < 0 ? '.acc-neg' : ''), num(d.rest)), h('td', warnIcon(d.iso))))));
  const vacCard = h('section.card.acc-list.acc-vaccard',
    h('div.card-head', h('h3', `Urlaubstage (${num(a.vacTotal)}${a.vacRequested ? ` + ${num(a.vacRequested)} beantragt` : ''})`),
      h('div.acc-noprint', toggle([['', 'Einzeltage'], ['zeitraum', 'Zeiträume']], vv, (v) => keepScroll(() => ctx.setParams({ vv: v })), 'Darstellung Urlaub'))),
    h('p.muted.acc-hint.acc-hint-top', `Start: ${num(a.vacAvailable)} Tage (Anspruch ${num(a.entitlement)} + Rest Vorjahr ${num(a.carryOver)}). Beantragte (?) und „ohne Berechnung“ (ul) verringern den Rest nicht.`),
    V.days.length ? h('div.acc-scroll', vacTable) : h('p.muted', 'Keine Urlaubseinträge in diesem Jahr.'));

  const sickCard = h('section.card.acc-list',
    h('div.card-head', h('h3', `Krankheitstage (${num(a.sick)})`)),
    a.sickList.length ? h('div.acc-scroll', h('table.mini-table',
      h('thead', h('tr', h('th', 'Datum'), h('th', 'Tag'), h('th', 'Kürzel'), h('th.num', 'zählt'))),
      h('tbody', a.sickList.map((v) => h('tr', h('td.nowrap', h('a', { href: planerLink(v.iso), title: 'Im Planer öffnen' }, D.fmt(v.iso))), h('td', WD(v.iso)), h('td', codeChip(state, v.code, { small: true })), h('td.num', num(v.value))))))) : h('p.muted', 'Keine Krankheitstage in diesem Jahr.'));

  root.append(h('div.section-head.acc-section', h('h2', 'Genaue Auflistung')), otCard, h('div.acc-lists', vacCard, sickCard));

  // ----- Bearbeitbare Felder -----
  const comp = computedEntitlement(state, st, year);
  const dpw = daysPerWeek(st, year);
  const ov = st.vacation?.override?.[year];
  const co = st.vacation?.carryOver?.[year];
  const sd = st.vacation?.selfDeclared?.[year];
  const setVac = (key, raw, label) => {
    const v = parseNum(raw);
    if (Number.isNaN(v)) { toast('Bitte eine Zahl eingeben (z. B. 2,5).', { type: 'error' }); ctx.refresh(); return; }
    store.update((d) => {
      const s = d.staff.find((x) => x.id === st.id);
      s.vacation = s.vacation || {};
      s.vacation[key] = { ...(s.vacation[key] || {}) };
      if (v === null) delete s.vacation[key][year]; else s.vacation[key][year] = v;
    }, `${label} ${year} (${st.name})`);
  };
  const numInput = (value, key, label, placeholder) => input({
    value: value === undefined || value === null || value === '' ? '' : String(value).replace('.', ','), placeholder: placeholder || '', inputmode: 'decimal',
    class: 'acc-num-input', 'aria-label': label, onchange: (e) => setVac(key, e.target.value, label),
  });
  root.append(h('div.section-head.acc-section', h('h2', 'Anspruch & Monatswerte')), h('div.grid-2',
    h('div.card.acc-edit',
      h('h3', `Anspruch & Übertrag ${year}`),
      h('div.form-grid',
        field('Resturlaub Vorjahr', numInput(co, 'carryOver', 'Resturlaub Vorjahr', '0'), `Übrig aus ${year - 1}. Wird beim Jahresabschluss automatisch gesetzt.`),
        field('Anspruch manuell', numInput(ov, 'override', 'Urlaubsanspruch', num(comp)), `Leer lassen = berechnet: ${num(st.vacation?.base ?? 0)} × ${num(dpw, 2)} Tage/Woche ÷ 6 = ${num(comp, 2)} Tage.`),
        field('Urlaub selbsternannt', numInput(sd, 'selfDeclared', 'Urlaub selbsternannt', ''), 'Angabe der Person selbst (z. B. „ich habe noch 8 Tage“) – nur zum Abgleich, wird nicht verrechnet.')),
      sd !== undefined && sd !== '' && sd !== null ? h('p' + (Number(sd) === a.vacRemaining ? '.muted' : '.warn'),
        Number(sd) === a.vacRemaining ? '✓ Angabe stimmt mit „Rest“ überein.' : `Abgleich: Angabe ${num(sd)} – laut Kalender Rest ${num(a.vacRemaining)} (Unterschied ${signed(Number(sd) - a.vacRemaining)}).`) : null,
      ov !== undefined && ov !== '' && ov !== null ? h('p.muted', `✎ Anspruch ist manuell festgelegt (berechnet wären ${num(comp)}).`) : null),
    h('div.card.acc-codes',
      h('h3', 'Kürzel im Jahr'),
      Object.keys(a.codeCounts).length
        ? h('div.acc-code-list', Object.entries(a.codeCounts).sort((x, y) => y[1] - x[1]).map(([c, n]) => h('span.acc-code-count', codeChip(state, c, { small: true }), ' × ', n, h('small', ' ' + (E.getCode(state, c)?.label || '')))))
        : h('p.muted', 'Noch keine Kürzel eingetragen.'),
      h('p.muted', 'Urlaub ohne Berechnung (ul) und Urlaubsanfragen (?) werden nicht vom Anspruch abgezogen.'))));

  root.append(monthTable(ctx, st, a, L));
}

export default {
  id: 'konten',
  title: 'Urlaub & Konten',
  icon: '🏖️',
  render(root, ctx) {
    const wrap = h('div.acc-view');
    root.append(wrap);
    const id = ctx.params.id;
    if (id) {
      const st = E.getStaff(ctx.state, id);
      if (st) { renderDetail(wrap, ctx, st); return; }
      wrap.append(h('p.warn', 'Diese Person wurde nicht gefunden.'));
    }
    renderOverview(wrap, ctx);
  },
};
