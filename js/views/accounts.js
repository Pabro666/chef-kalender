// Urlaub & Konten (#/konten) – ersetzt die Excel-Zeilen 52–59 (Krankheitstage, Überstunden, Urlaub genommen /
// zu nehmen, Resturlaub Vorjahr, selbsternannt, tarifl. Anspruch), die Überstunden-Sondereintragungen (X67:CF80)
// und die Auflistungen (Zeilen 83–175) – ohne feste Listenlängen und ohne die Excel-Formelfehler.
import { h, modal, confirmDialog, toast, num, signed, download, field, input } from '../ui/dom.js';
import { codeChip, statNumber, emptyHint } from '../ui/common.js';
import * as E from '../core/engine.js';
import * as D from '../core/dates.js';
import { uid } from '../core/model.js';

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
const n2 = (v) => num(v, 2);
const csvNum = (v) => (Number(v) || 0).toLocaleString('de-DE', { maximumFractionDigits: 2, useGrouping: false });
function csvCell(v) {
  const s = String(v ?? '');
  return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function hoursCell(v, tag = 'td') {
  const x = Number(v) || 0;
  return h(tag + '.num.acc-hours' + (x > 0 ? '.acc-plus' : x < 0 ? '.acc-minus' : ''), x ? signed(x) : '0');
}
const SOURCE_LABEL = { kalender: 'Kalender', sonder: 'Sondereintrag', notdienst: 'Notdienst' };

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

// ---------- Kennzahlen je Person ----------
function rowsFor(ctx) {
  const { state, year } = ctx;
  return E.staffList(state, { pharmacyId: ctx.pharmacyId, year }).map((st) => {
    const a = E.accounts(state, st, year);
    return { st, a, name: st.name || '', role: roleShort(state, st) };
  });
}

const COLS = [
  { key: 'name', label: 'Mitarbeiter', get: (r) => r.name.toLowerCase(), text: true },
  { key: 'entitlement', label: 'Anspruch', title: 'Urlaubsanspruch im Jahr (berechnet oder manuell festgelegt)', get: (r) => r.a.entitlement },
  { key: 'carryOver', label: 'Rest Vorjahr', title: 'Resturlaub aus dem Vorjahr', get: (r) => r.a.carryOver },
  { key: 'available', label: 'Verfügbar', title: 'Anspruch + Resturlaub Vorjahr', get: (r) => r.a.vacAvailable },
  { key: 'taken', label: 'Genommen', title: 'Urlaubstage bis einschließlich heute', get: (r) => r.a.vacTaken },
  { key: 'planned', label: 'Geplant', title: 'Eingetragene Urlaubstage nach heute', get: (r) => r.a.vacPlanned },
  { key: 'requested', label: 'Anfragen', title: 'Offene Urlaubsanfragen (?) – noch nicht genehmigt', get: (r) => r.a.vacRequested },
  { key: 'remaining', label: 'Übrig', title: 'Verfügbar − genommen − geplant', get: (r) => r.a.vacRemaining },
  { key: 'remainingIf', label: 'Übrig mit Anfragen', title: 'Übrig, wenn alle offenen Anfragen genehmigt werden', get: (r) => r.a.vacRemainingIfApproved },
  { key: 'unpaid', label: 'ohne Berechn.', title: 'Urlaub ohne Berechnung (ul) – zählt nicht vom Anspruch ab', get: (r) => r.a.vacUnpaid },
  { key: 'sick', label: 'Krank', title: 'Krankheitstage (halbe Tage zählen 0,5)', get: (r) => r.a.sick },
  { key: 'overtime', label: 'Überstunden', title: 'Saldo aus Kalender-Stunden, Sondereintragungen und ggf. Notdiensten', get: (r) => r.a.overtime },
];

function warningsList(ctx, rows) {
  const { year } = ctx;
  const phase = yearPhase(year);
  const month = D.ymd(D.today()).m;
  const out = [];
  for (const { st, a } of rows) {
    const link = h('a', { href: `#/konten?id=${encodeURIComponent(st.id)}` }, st.name);
    if (a.vacRemaining < 0) out.push({ tone: 'bad', el: h('span', link, ` hat ${num(-a.vacRemaining)} Urlaubstag(e) mehr eingetragen als verfügbar.`) });
    else if (a.vacRemainingIfApproved < 0) out.push({ tone: 'warn', el: h('span', link, `: Werden alle offenen Anfragen genehmigt, fehlen ${num(-a.vacRemainingIfApproved)} Tag(e).`) });
    if (phase === 'current' && month >= 10 && a.vacRemaining > 5) out.push({ tone: 'warn', el: h('span', link, ` hat noch ${num(a.vacRemaining)} Tage Resturlaub – das Jahr ist bald zu Ende.`) });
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
  const tip = `Genommen ${num(a.vacTaken)} · geplant ${num(a.vacPlanned)} · Anfragen ${num(a.vacRequested)} · übrig ${num(a.vacRemaining)} von ${num(a.vacAvailable)}`;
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
    h('span', h('i.seg-request'), 'Anfrage'), h('span', h('i.seg-rest'), 'übrig'), h('span', h('i.seg-over'), 'zu viel'));
}

// ---------- Export / Druck ----------
function exportCSV(ctx, rows) {
  const head = ['Mitarbeiter', 'Rolle', ...COLS.slice(1).map((c) => c.label), 'Überstunden Kalender', 'Überstunden Sonder', 'Überstunden Notdienst'];
  const lines = [head.map(csvCell).join(';')];
  for (const r of rows) {
    lines.push([r.name, r.role, ...COLS.slice(1).map((c) => csvNum(c.get(r))), csvNum(r.a.overtimeCalendar), csvNum(r.a.overtimeExtra), csvNum(r.a.overtimeDuty)].map(csvCell).join(';'));
  }
  download(`chef-kalender_konten_${ctx.year}.csv`, '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  toast('CSV-Datei wurde erstellt.', { type: 'success' });
}
function printView() {
  document.body.classList.add('print-konten');
  const off = () => { document.body.classList.remove('print-konten'); window.removeEventListener('afterprint', off); };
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
            opts.overtime ? h('td.num', signed(d.a.overtime), ot ? h('small.warn', ' (ersetzt)') : null) : null);
        })))),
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
                if (ot) dr.overtimeExtra.push({ id: uid('ot'), staffId: d.st.id, date: `${next}-01-01`, hours: ot, note: `Übertrag Überstunden aus ${year}`, transfer: year });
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

// ---------- Sondereintragungen ----------
function overtimeDialog(ctx, st, existing) {
  const { store, year } = ctx;
  const dateIn = input({ type: 'date', value: existing?.date || (yearPhase(year) === 'current' ? D.today() : `${year}-01-01`), required: true });
  const hoursIn = input({ value: existing ? String(existing.hours).replace('.', ',') : '', placeholder: 'z. B. 2,5 oder -1', inputmode: 'decimal', autofocus: true });
  const noteIn = input({ value: existing?.note || '', placeholder: 'z. B. Inventur, Fortbildung, Korrektur' });
  const err = h('p.danger-text');
  modal({
    title: (existing ? 'Sondereintrag bearbeiten' : 'Sondereintrag hinzufügen') + ' – ' + st.name,
    body: h('div.stack',
      h('p.muted', 'Stunden, die keinem Kalendertag zugeordnet werden sollen (Korrekturen, Überträge, Fortbildung …). Plus = Überstunden, Minus = Minusstunden.'),
      h('div.form-grid', field('Datum', dateIn), field('Stunden (±)', hoursIn, 'Dezimal mit Komma, z. B. 3,5 = 3 Std. 30 Min.'), field('Notiz', noteIn)), err),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      {
        label: 'Speichern', kind: 'primary', onClick: () => {
          const hrs = parseNum(hoursIn.value);
          if (!dateIn.value) { err.textContent = 'Bitte ein Datum angeben.'; return false; }
          if (hrs === null || Number.isNaN(hrs) || hrs === 0) { err.textContent = 'Bitte eine Stundenzahl ungleich 0 eingeben (z. B. 2,5 oder -1).'; return false; }
          const rec = { staffId: st.id, date: dateIn.value, hours: Math.round(hrs * 100) / 100, note: noteIn.value.trim() };
          store.update((d) => {
            d.overtimeExtra = d.overtimeExtra || [];
            const i = existing ? d.overtimeExtra.findIndex((x) => x.id === existing.id) : -1;
            if (i >= 0) d.overtimeExtra[i] = { ...d.overtimeExtra[i], ...rec };
            else d.overtimeExtra.push({ id: uid('ot'), ...rec });
          }, existing ? 'Sondereintrag geändert' : 'Sondereintrag hinzugefügt');
          if (!dateIn.value.startsWith(String(year))) toast(`Gespeichert – der Eintrag zählt im Jahr ${dateIn.value.slice(0, 4)}.`, { type: 'warn' });
          return undefined;
        },
      },
    ],
  });
}

async function deleteOvertime(ctx, rec) {
  const ok = await confirmDialog(`Sondereintrag vom ${D.fmt(rec.date)} (${signed(rec.hours)} Std.) löschen?`, { ok: 'Löschen', danger: true });
  if (!ok) return;
  ctx.store.update((d) => { d.overtimeExtra = (d.overtimeExtra || []).filter((x) => x.id !== rec.id); }, 'Sondereintrag gelöscht');
}

// ---------- Übersicht ----------
function renderOverview(root, ctx) {
  const { state, year, params } = ctx;
  const rows = rowsFor(ctx);
  const sortKey = COLS.some((c) => c.key === params.sort) ? params.sort : null;
  const dir = params.dir === 'desc' ? -1 : 1;
  const sorted = sortKey ? rows.slice().sort((x, y) => {
    const c = COLS.find((k) => k.key === sortKey);
    const a = c.get(x), b = c.get(y);
    return (c.text ? String(a).localeCompare(String(b), 'de') : a - b) * dir;
  }) : rows;

  root.append(h('div.page-title.acc-head',
    h('h1', `Urlaub & Konten ${year}`),
    h('div.section-tools.acc-noprint',
      h('button.btn', { onclick: () => yearClosing(ctx), title: `Resturlaub ${year} nach ${year + 1} übertragen` }, '📦 Jahresabschluss'),
      h('button.btn', { onclick: () => exportCSV(ctx, sorted), title: 'Als CSV für Excel speichern' }, '⬇ CSV'),
      h('button.btn', { onclick: printView, title: 'Drucken' }, '🖨 Drucken'))));

  if (!rows.length) {
    root.append(emptyHint(`Für ${year} sind keine Mitarbeiter angelegt.`, h('button.btn.btn-primary', { onclick: () => ctx.nav('personal') }, 'Mitarbeiter anlegen')));
    return;
  }

  // Kennzahlen gesamt
  const sum = (f) => rows.reduce((s, r) => s + f(r), 0);
  const tRem = sum((r) => r.a.vacRemaining);
  root.append(h('div.stats.acc-stats',
    statNumber('Urlaub verfügbar', sum((r) => r.a.vacAvailable)),
    statNumber('genommen + geplant', sum((r) => r.a.vacTotal)),
    statNumber('noch übrig', tRem, { tone: tRem < 0 ? 'bad' : '' }),
    statNumber('offene Anfragen', sum((r) => r.a.vacRequested), { tone: sum((r) => r.a.vacRequested) ? 'warn' : '' }),
    statNumber('Krankheitstage', sum((r) => r.a.sick)),
    statNumber('Überstunden gesamt', signed(sum((r) => r.a.overtime)), { tone: sum((r) => r.a.overtime) < 0 ? 'bad' : sum((r) => r.a.overtime) > 0 ? 'good' : '' })));

  const warns = warningsList(ctx, rows);
  if (warns.length) {
    root.append(h('div.card.acc-warnings', h('h3', '⚠ Hinweise'), h('ul', warns.map((w) => h('li.acc-w-' + w.tone, w.el)))));
  }

  const th = (c) => {
    const active = sortKey === c.key;
    const next = active && dir === 1 ? 'desc' : 'asc';
    return h('th' + (c.text ? '' : '.num') + (active ? '.acc-sorted' : ''), { title: c.title || '', 'aria-sort': active ? (dir === 1 ? 'ascending' : 'descending') : 'none' },
      h('button.acc-sort', { type: 'button', onclick: () => ctx.setParams({ sort: active && dir === -1 ? '' : c.key, dir: active && dir === -1 ? '' : next }) },
        c.label, h('span.acc-sort-ind', active ? (dir === 1 ? ' ▲' : ' ▼') : '')));
  };
  const cell = (c, r) => {
    const v = c.get(r);
    if (c.key === 'overtime') return hoursCell(v);
    let cls = 'td.num';
    if (c.key === 'remaining' || c.key === 'remainingIf') cls += v < 0 ? '.acc-neg' : '';
    if (c.key === 'remaining') cls += '.acc-strong';
    if (c.key === 'requested' && v) cls += '.acc-req';
    const isOverride = c.key === 'entitlement' && r.st.vacation?.override?.[year] !== undefined && r.st.vacation?.override?.[year] !== '';
    return h(cls, { title: isOverride ? 'manuell festgelegt' : null }, num(v), isOverride ? h('sup.acc-manual', '✎') : null);
  };

  root.append(h('div.table-wrap.acc-table-wrap', h('table.table.acc-table',
    h('thead', h('tr', COLS.map(th), h('th.acc-bar-col', 'Urlaub'))),
    h('tbody', sorted.map((r) => h('tr.acc-row', {
      tabindex: 0, title: 'Details öffnen',
      onclick: () => ctx.nav('konten', { id: r.st.id }),
      onkeydown: (e) => { if (e.key === 'Enter') ctx.nav('konten', { id: r.st.id }); },
    },
    h('td.acc-name', h('span.person-label', r.st.color ? h('i.person-dot', { style: { background: r.st.color } }) : null, h('b', r.name || '(ohne Name)')), r.role ? h('small', ' ' + r.role) : null),
    COLS.slice(1).map((c) => cell(c, r)),
    h('td.acc-bar-col', vacBar(r.a))))),
    h('tfoot', h('tr.acc-sum', h('td', h('b', 'Summe')), COLS.slice(1).map((c) => c.key === 'overtime' ? hoursCell(sum(c.get)) : h('td.num', h('b', num(sum(c.get))))), h('td'))))));
  root.append(barLegend());
  root.append(h('p.muted.acc-foot', 'Klick auf eine Zeile zeigt Details, Monatswerte und alle Einträge. Urlaub und Krankheit trägst du im Planer ein (Kürzel u, uv, un, ul, ?, k, kv, kn, kh); ± Stunden ebenfalls im Planer oder hier als Sondereintrag.'));
}

// ---------- Detail ----------
function vacationBlocks(state, st, list) {
  // fasst aufeinanderfolgende Urlaubstage zu Zeiträumen zusammen (Lücken nur über arbeitsfreie Tage/Sonntage/Feiertage)
  const blocks = [];
  for (const v of list.filter((x) => x.value > 0 || x.code === 'ul' || x.request)) {
    const last = blocks[blocks.length - 1];
    const kind = v.request ? 'request' : v.code === 'ul' ? 'ul' : 'vac';
    if (last && last.kind === kind) {
      const gap = D.range(D.addDays(last.to, 1), D.addDays(v.iso, -1));
      if (gap.length <= 4 && gap.every((g) => D.weekday(g) === 6 || !E.plannedCode(state, st, g) || E.isClosedHoliday(state, g))) {
        last.to = v.iso; last.days += v.value; last.count++;
        continue;
      }
    }
    blocks.push({ from: v.iso, to: v.iso, days: v.value, count: 1, kind });
  }
  return blocks;
}

function monthTable(ctx, st, a) {
  const { year } = ctx;
  const m = Array.from({ length: 12 }, () => ({ vac: 0, req: 0, ul: 0, sick: 0, ot: 0 }));
  for (const v of a.vacationList) {
    const i = D.ymd(v.iso).m - 1;
    if (v.request) m[i].req += v.value; else if (v.code === 'ul') m[i].ul++; else m[i].vac += v.value;
  }
  for (const s of a.sickList) m[D.ymd(s.iso).m - 1].sick += s.value;
  for (const o of a.overtimeList) m[D.ymd(o.iso).m - 1].ot += o.hours;
  let run = 0, vrun = 0;
  const curM = D.today().slice(0, 7);
  return h('div.table-wrap', h('table.table.acc-month-table',
    h('thead', h('tr', h('th', 'Monat'), h('th.num', 'Urlaub'), h('th.num', 'Urlaub kumuliert'), h('th.num', 'Anfragen'), h('th.num', 'ohne Berechn.'), h('th.num', 'Krank'), h('th.num', 'Überstunden'), h('th.num', 'Stand'))),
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
      h('td.num', h('b', num(a.sick))), hoursCell(a.overtime), h('td')))));
}

function renderDetail(root, ctx, st) {
  const { state, store, year } = ctx;
  const a = E.accounts(state, st, year);
  const list = E.staffList(state, { pharmacyId: ctx.pharmacyId, year });
  const idx = list.findIndex((x) => x.id === st.id);
  const prev = idx > 0 ? list[idx - 1] : null;
  const next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;
  const role = E.getRole(state, st.roleId);

  root.append(h('div.acc-detail-nav.acc-noprint',
    h('button.btn.btn-ghost', { onclick: () => ctx.nav('konten', {}) }, '← Alle Mitarbeiter'),
    h('div.grow'),
    h('button.btn.btn-small', { disabled: !prev, onclick: () => ctx.nav('konten', { id: prev.id }), title: prev ? prev.name : '' }, '‹ ', prev ? prev.short || prev.name : 'Vorherige'),
    h('button.btn.btn-small', { disabled: !next, onclick: () => ctx.nav('konten', { id: next.id }), title: next ? next.name : '' }, next ? next.short || next.name : 'Nächste', ' ›'),
    h('button.btn.btn-small', { onclick: printView }, '🖨 Drucken')));

  root.append(h('div.page-title',
    h('h1', h('span.person-label', st.color ? h('i.person-dot', { style: { background: st.color } }) : null, st.name || '(ohne Name)')),
    h('span.muted', `${role ? role.name : ''} · Konto ${year}`),
    h('a.acc-noprint', { href: '#/personal?id=' + encodeURIComponent(st.id) }, 'Stammdaten bearbeiten')));

  // Kacheln
  root.append(h('div.stats.acc-tiles',
    statNumber('Anspruch', a.entitlement, { hint: 'Urlaubsanspruch ' + year }),
    statNumber('Rest Vorjahr', a.carryOver),
    statNumber('Verfügbar', a.vacAvailable),
    statNumber('Genommen', a.vacTaken, { hint: 'bis einschließlich heute' }),
    statNumber('Geplant', a.vacPlanned, { hint: 'nach heute' }),
    statNumber('Anfragen', a.vacRequested, { tone: a.vacRequested ? 'warn' : '' }),
    statNumber('Übrig', a.vacRemaining, { tone: a.vacRemaining < 0 ? 'bad' : 'good', hint: `mit Anfragen: ${num(a.vacRemainingIfApproved)}` }),
    statNumber('Krankheitstage', a.sick, { tone: a.sick ? 'warn' : '' }),
    statNumber('Überstunden', signed(a.overtime), { tone: a.overtime < 0 ? 'bad' : a.overtime > 0 ? 'good' : '', hint: `Kalender ${signed(a.overtimeCalendar)} · Sonder ${signed(a.overtimeExtra)} · Notdienst ${signed(a.overtimeDuty)}` })));
  root.append(h('div.card.acc-barcard', vacBar(a, { large: true }), barLegend(),
    a.vacRemaining < 0 ? h('p.danger-text', `⚠ Es sind ${num(-a.vacRemaining)} Tag(e) mehr Urlaub eingetragen als verfügbar.`) : null,
    a.vacRemaining >= 0 && a.vacRemainingIfApproved < 0 ? h('p.warn', `⚠ Werden alle Anfragen genehmigt, fehlen ${num(-a.vacRemainingIfApproved)} Tag(e).`) : null));

  // Bearbeitbare Felder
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
    class: 'acc-num-input', onchange: (e) => setVac(key, e.target.value, label),
  });
  root.append(h('div.grid-2',
    h('div.card.acc-edit',
      h('h3', `Anspruch & Übertrag ${year}`),
      h('div.form-grid',
        field('Resturlaub Vorjahr', numInput(co, 'carryOver', 'Resturlaub Vorjahr', '0'), `Übrig aus ${year - 1}. Wird beim Jahresabschluss automatisch gesetzt.`),
        field('Anspruch manuell', numInput(ov, 'override', 'Urlaubsanspruch', num(comp)), `Leer lassen = berechnet: ${num(st.vacation?.base ?? 0)} × ${num(dpw, 2)} Tage/Woche ÷ 6 = ${num(comp, 2)} Tage.`),
        field('Urlaub selbsternannt', numInput(sd, 'selfDeclared', 'Urlaub selbsternannt', ''), 'Angabe der Person selbst (z. B. „ich habe noch 8 Tage“) – nur zum Abgleich, wird nicht verrechnet.')),
      sd !== undefined && sd !== '' && sd !== null ? h('p' + (Number(sd) === a.vacRemaining ? '.muted' : '.warn'),
        Number(sd) === a.vacRemaining ? '✓ Angabe stimmt mit „Übrig“ überein.' : `Abgleich: Angabe ${num(sd)} – laut Kalender übrig ${num(a.vacRemaining)} (Unterschied ${signed(Number(sd) - a.vacRemaining)}).`) : null,
      ov !== undefined && ov !== '' && ov !== null ? h('p.muted', `✎ Anspruch ist manuell festgelegt (berechnet wären ${num(comp)}).`) : null),
    h('div.card.acc-codes',
      h('h3', 'Kürzel im Jahr'),
      Object.keys(a.codeCounts).length
        ? h('div.acc-code-list', Object.entries(a.codeCounts).sort((x, y) => y[1] - x[1]).map(([c, n]) => h('span.acc-code-count', codeChip(state, c, { small: true }), ' × ', n, h('small', ' ' + (E.getCode(state, c)?.label || '')))))
        : h('p.muted', 'Noch keine Kürzel eingetragen.'),
      h('p.muted', 'Urlaub ohne Berechnung (ul) und Urlaubsanfragen (?) werden nicht vom Anspruch abgezogen.'))));

  // Monatsübersicht
  root.append(h('div.section-head.acc-section', h('h2', 'Monatsübersicht')), monthTable(ctx, st, a));

  // Listen
  const blocks = vacationBlocks(state, st, a.vacationList);
  const today = D.today();
  const vacStatus = (v) => v.request ? h('span.pill.acc-pill-req', 'Anfrage') : v.code === 'ul' ? h('span.pill', 'ohne Berechnung') : v.iso <= today ? h('span.pill.acc-pill-done', 'genommen') : h('span.pill', 'geplant');
  const warnIcon = (iso) => {
    const w = E.warningsFor(state, st, iso);
    return w.length ? h('span.acc-warn-icon', { title: w.join('\n'), 'aria-label': w.join(' ') }, '⚠') : null;
  };

  const vacCard = h('div.card.acc-list',
    h('div.card-head', h('h3', `Urlaubstage (${num(a.vacTotal)} + ${num(a.vacRequested)} angefragt)`)),
    blocks.length ? h('div.acc-blocks', blocks.map((b) => h('span.acc-block.acc-block-' + b.kind, { title: `${b.count} Eintrag/Einträge` },
      b.from === b.to ? D.fmt(b.from, { short: true }) : `${D.fmt(b.from, { short: true })}–${D.fmt(b.to, { short: true })}`, ' ', h('b', b.kind === 'ul' ? `${b.count} T. o. B.` : num(b.days) + ' T.')))) : null,
    a.vacationList.length ? h('div.acc-scroll', h('table.mini-table',
      h('thead', h('tr', h('th', 'Datum'), h('th', 'Kürzel'), h('th.num', 'Tage'), h('th', 'Status'), h('th', ''))),
      h('tbody', a.vacationList.map((v) => h('tr', h('td.nowrap', D.fmt(v.iso, { weekday: true })), h('td', codeChip(state, v.code, { small: true })), h('td.num', num(v.value)), h('td', vacStatus(v)), h('td', warnIcon(v.iso))))))) : h('p.muted', 'Keine Urlaubseinträge in diesem Jahr.'));

  const sickCard = h('div.card.acc-list',
    h('div.card-head', h('h3', `Krankheitstage (${num(a.sick)})`)),
    a.sickList.length ? h('div.acc-scroll', h('table.mini-table',
      h('thead', h('tr', h('th', 'Datum'), h('th', 'Kürzel'), h('th.num', 'Tage'))),
      h('tbody', a.sickList.map((v) => h('tr', h('td.nowrap', D.fmt(v.iso, { weekday: true })), h('td', codeChip(state, v.code, { small: true })), h('td.num', num(v.value))))))) : h('p.muted', 'Keine Krankheitstage in diesem Jahr.'));

  let run = 0;
  const otCard = h('div.card.acc-list.acc-ot',
    h('div.card-head', h('h3', `Überstunden (${signed(a.overtime)} Std.)`),
      h('button.btn.btn-small.btn-primary.acc-noprint', { onclick: () => overtimeDialog(ctx, st, null) }, '+ Sondereintrag')),
    h('p.muted.acc-ot-sum', `Kalender ${signed(a.overtimeCalendar)} · Sondereintragungen ${signed(a.overtimeExtra)} · Notdienste ${signed(a.overtimeDuty)}`,
      state.settings.dutyCreditsOvertime ? '' : ' (Notdienst-Gutschrift ist ausgeschaltet)'),
    a.overtimeList.length ? h('div.acc-scroll', h('table.mini-table',
      h('thead', h('tr', h('th', 'Datum'), h('th.num', 'Stunden'), h('th.num', 'Stand'), h('th', 'Notiz'), h('th', 'Quelle'), h('th.acc-noprint', ''))),
      h('tbody', a.overtimeList.map((o) => {
        run += o.hours;
        const rec = o.source === 'sonder' ? (state.overtimeExtra || []).find((x) => x.id === o.id) : null;
        return h('tr',
          h('td.nowrap', D.fmt(o.iso, { weekday: true })), hoursCell(o.hours), hoursCell(run),
          h('td.acc-note', o.note || ''),
          h('td', h('span.acc-src.acc-src-' + o.source, SOURCE_LABEL[o.source] || o.source)),
          h('td.nowrap.acc-noprint',
            rec ? [h('button.icon-btn', { title: 'Bearbeiten', 'aria-label': 'Sondereintrag bearbeiten', onclick: () => overtimeDialog(ctx, st, rec) }, '✎'),
              h('button.icon-btn', { title: 'Löschen', 'aria-label': 'Sondereintrag löschen', onclick: () => deleteOvertime(ctx, rec) }, '🗑')]
              : o.source === 'kalender' ? h('a', { href: '#/planer?m=' + o.iso.slice(0, 7), title: 'Im Planer ändern' }, 'Planer →')
                : h('a', { href: '#/notdienste', title: 'Notdienste öffnen' }, 'Notdienste →')));
      })))) : h('p.muted', 'Keine Über- oder Minusstunden in diesem Jahr.'),
    h('p.muted.acc-hint', 'Stunden an einem bestimmten Tag trägst du im Planer ein (Tag anklicken → „± Stunden / Notiz“). Sondereintragungen sind für alles andere – z. B. Korrekturen oder Überträge aus dem Vorjahr.'));

  root.append(h('div.section-head.acc-section', h('h2', 'Einträge')), h('div.acc-lists', vacCard, sickCard, otCard));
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
