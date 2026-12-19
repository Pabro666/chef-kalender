// Notdienste (#/notdienste) – ersetzt Excel G40:L55 (Notdienst Apotheker, Notdienstliste, Stundenrechnung)
// und den Tarifauszug „NUR für PTA-Notdienste“. Unbegrenzte Liste statt 14 Zeilen, PTA und Fahrer inklusive.
import { h, modal, confirmDialog, toast, num, download, field, input, select } from '../ui/dom.js';
import { statNumber, emptyHint } from '../ui/common.js';
import * as E from '../core/engine.js';
import * as D from '../core/dates.js';
import { uid, DEFAULT_DUTY_TYPES } from '../core/model.js';

// ---------- Hilfen ----------
function parseNum(s) {
  if (s === null || s === undefined) return null;
  const t = String(s).trim().replace(/\s/g, '');
  if (t === '') return null;
  const hm = t.match(/^(\d+):(\d{1,2})$/);
  if (hm) return Number(hm[1]) + Number(hm[2]) / 60;
  const v = Number(t.replace(',', '.'));
  return isFinite(v) ? v : NaN;
}
const n2 = (v) => num(v, 2);
const money = (v) => (Number(v) || 0).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const csvNum = (v) => (v === null || v === undefined || v === '' ? '' : (Number(v) || 0).toLocaleString('de-DE', { maximumFractionDigits: 2, useGrouping: false }));
function csvCell(v) {
  const s = String(v ?? '');
  return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

const types = (state) => state.settings.dutyTypes || [];
const typeOf = (state, id) => types(state).find((t) => t.id === id) || null;
const dutyHours = (state, d) => {
  if (d.hours !== undefined && d.hours !== null && d.hours !== '') return Number(d.hours) || 0;
  return Number(typeOf(state, d.typeId)?.hours) || 0;
};
const ROLES = [['apoId', 'Apotheker/in'], ['ptaId', 'PTA'], ['driverId', 'Fahrer/in']];
const personName = (state, id) => (id ? E.getStaff(state, id)?.name || '(gelöscht)' : '');
const personShort = (state, id) => { const s = id ? E.getStaff(state, id) : null; return s ? s.short || s.name : ''; };

/** Vorschlag Notdienst-Typ für ein Datum: an Feiertagen wie Sonntag; sonst der längste passende Typ (= kompletter Dienst) */
export function suggestType(state, iso) {
  let wd = D.weekday(iso);
  if (E.isClosedHoliday(state, iso)) wd = 6;
  const list = types(state).filter((t) => (t.days || []).includes(wd));
  if (!list.length) return types(state)[0]?.id || '';
  return list.slice().sort((a, b) => (Number(b.hours) || 0) - (Number(a.hours) || 0))[0].id;
}

/** Kandidaten je Funktion: passende zuerst, danach alle anderen */
function candidates(state, role, year) {
  const all = E.staffList(state, { year });
  const fits = (st) => {
    const r = E.getRole(state, st.roleId);
    if (role === 'apoId') return r?.staffing === 'apo' || st.canDoDuty;
    if (role === 'ptaId') return st.roleId === 'pta' || (r?.staffing === 'pta' && st.roleId !== 'pka');
    return st.roleId === 'fahrer';
  };
  return { fit: all.filter(fits), other: all.filter((s) => !fits(s)) };
}
function personSelect(state, role, value, year, attrs = {}) {
  const { fit, other } = candidates(state, role, year);
  const s = h('select.input', attrs, h('option', { value: '' }, '– niemand –'));
  const opt = (st) => h('option', { value: st.id, selected: st.id === value }, st.name);
  if (fit.length) s.append(h('optgroup', { label: 'Passend' }, fit.map(opt)));
  if (other.length) s.append(h('optgroup', { label: 'Andere Mitarbeiter' }, other.map(opt)));
  if (value && ![...fit, ...other].some((x) => x.id === value)) s.append(h('option', { value, selected: true }, personName(state, value)));
  return s;
}
function typeSelect(state, value, iso, attrs = {}) {
  const wd = iso ? D.weekday(iso) : null;
  const hol = iso ? E.isClosedHoliday(state, iso) : false;
  const s = h('select.input', attrs);
  const list = types(state);
  const match = list.filter((t) => wd === null || (t.days || []).includes(hol ? 6 : wd) || (t.days || []).includes(wd));
  const rest = list.filter((t) => !match.includes(t));
  const opt = (t) => h('option', { value: t.id, selected: t.id === value }, `${t.label} (${n2(t.hours)} Std.)`);
  if (match.length) s.append(h('optgroup', { label: iso ? `Passend für ${hol ? 'Feiertag' : D.WEEKDAYS_LONG[wd]}` : 'Typen' }, match.map(opt)));
  if (rest.length) s.append(h('optgroup', { label: 'Andere' }, rest.map(opt)));
  return s;
}

// ---------- Konflikte ----------
/** Hinweise zu einem Notdienst: [{tone:'bad'|'warn'|'info', text}] */
export function dutyWarnings(state, d, all = state.duties || []) {
  const out = [];
  if (!d.date) return out;
  const hol = E.holidaysOn(state, d.date).filter((x) => x.closed || x.kind === 'gesetzlich');
  if (hol.length) out.push({ tone: 'info', text: `Feiertag: ${hol.map((x) => x.name).join(', ')}` });
  if (!d.apoId) out.push({ tone: 'warn', text: 'Kein Apotheker eingeteilt.' });
  const t = typeOf(state, d.typeId);
  if (!t) out.push({ tone: 'warn', text: 'Kein gültiger Notdienst-Typ gewählt.' });
  else if (!(t.days || []).includes(D.weekday(d.date)) && !(hol.length && (t.days || []).includes(6))) out.push({ tone: 'info', text: `Typ „${t.label}“ passt nicht zum ${D.WEEKDAYS_LONG[D.weekday(d.date)]}.` });
  const dup = all.filter((x) => x.id !== d.id && x.date === d.date && (x.pharmacyId || '') === (d.pharmacyId || ''));
  if (dup.length) out.push({ tone: 'warn', text: 'Am selben Tag gibt es schon einen Notdienst für diese Apotheke.' });
  const seen = new Set();
  for (const [key, label] of ROLES) {
    const id = d[key];
    if (!id) continue;
    const st = E.getStaff(state, id);
    if (!st) { out.push({ tone: 'warn', text: `${label}: Person wurde gelöscht.` }); continue; }
    if (seen.has(id)) out.push({ tone: 'warn', text: `${st.name} ist mehrfach eingeteilt.` });
    seen.add(id);
    if (!E.isEmployed(st, d.date)) out.push({ tone: 'bad', text: `${st.name} ist an dem Tag nicht beschäftigt.` });
    const ds = E.dayStatus(state, st, d.date);
    if (ds.codeDef?.absent && !ds.request) out.push({ tone: 'bad', text: `${st.name} ist an dem Tag abwesend (${ds.codeDef.label}).` });
    else if (ds.request) out.push({ tone: 'warn', text: `${st.name} hat an dem Tag eine Urlaubsanfrage.` });
    for (const o of all) {
      if (o.id === d.id || !o.date) continue;
      if (o.apoId !== id && o.ptaId !== id && o.driverId !== id) continue;
      const gap = Math.abs(D.diffDays(o.date, d.date));
      if (gap > 0 && gap < 7) out.push({ tone: 'warn', text: `${st.name} hat schon am ${D.fmt(o.date, { short: true })} Notdienst (${gap} Tag${gap === 1 ? '' : 'e'} Abstand).` });
    }
  }
  return out;
}
const toneIcon = { bad: '⛔', warn: '⚠', info: 'ℹ' };
function warnList(ws) {
  return ws.length ? h('ul.dut-warns', ws.map((w) => h('li.dut-w-' + w.tone, toneIcon[w.tone] + ' ' + w.text))) : null;
}

function defaultPharmacy(ctx) {
  if (ctx.pharmacyId !== 'all') return ctx.pharmacyId;
  return ctx.state.pharmacies.find((p) => p.active !== false)?.id || ctx.state.pharmacies[0]?.id || '';
}
function dutiesOfYear(ctx) {
  const y = String(ctx.year);
  return (ctx.state.duties || [])
    .filter((d) => String(d.date || '').startsWith(y))
    .filter((d) => ctx.pharmacyId === 'all' || !d.pharmacyId || d.pharmacyId === ctx.pharmacyId)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.pharmacyId || '').localeCompare(b.pharmacyId || ''));
}

// ---------- Dialoge ----------
function dutyDialog(ctx, existing, presetDate) {
  const { state, store } = ctx;
  const d = existing ? { ...existing } : { id: null, date: presetDate || (D.ymd(D.today()).y === ctx.year ? D.today() : `${ctx.year}-01-01`), pharmacyId: defaultPharmacy(ctx), typeId: '', hours: null, apoId: '', ptaId: '', driverId: '', note: '' };
  if (!d.typeId) d.typeId = suggestType(state, d.date);
  let typeTouched = !!existing;
  const body = h('div.stack.dut-dialog');
  const draw = () => {
    const year = d.date ? D.ymd(d.date).y : ctx.year;
    const t = typeOf(state, d.typeId);
    const dateIn = input({ type: 'date', value: d.date, required: true, onchange: (e) => { d.date = e.target.value; if (!typeTouched && d.date) d.typeId = suggestType(state, d.date); draw(); } });
    const tSel = typeSelect(state, d.typeId, d.date, { onchange: (e) => { d.typeId = e.target.value; typeTouched = true; draw(); } });
    const hoursIn = input({ value: d.hours === null || d.hours === undefined || d.hours === '' ? '' : String(d.hours).replace('.', ','), placeholder: t ? `Standard: ${n2(t.hours)}` : '', inputmode: 'decimal', onchange: (e) => { d.hours = e.target.value; } });
    const noteIn = input({ value: d.note || '', placeholder: 'z. B. Tausch mit …', oninput: (e) => { d.note = e.target.value; } });
    body.replaceChildren(
      h('div.form-grid',
        field('Datum', dateIn, d.date ? D.fmt(d.date, { long: true }) : ''),
        ctx.multiPharmacy || state.pharmacies.length > 1 ? field('Apotheke', select(state.pharmacies.map((p) => ({ value: p.id, label: p.name })), d.pharmacyId, { onchange: (e) => { d.pharmacyId = e.target.value; draw(); } })) : null,
        field('Notdienst-Typ', tSel),
        field('Stunden', hoursIn, 'Leer = Standard des Typs. Nur ausfüllen, wenn abweichend.')),
      h('div.form-grid', ROLES.map(([key, label]) => field(label, personSelect(state, key, d[key], year, { onchange: (e) => { d[key] = e.target.value; draw(); } })))),
      field('Notiz', noteIn),
      warnList(dutyWarnings(state, { ...d, hours: parseNum(d.hours) })) || h('p.dut-ok', '✓ Keine Konflikte gefunden.'));
  };
  draw();
  const actions = [{ label: 'Abbrechen', kind: 'ghost' }];
  if (existing) actions.unshift({ label: 'Löschen', kind: 'danger', onClick: async (close) => { close(); await deleteDuty(ctx, existing); return false; } });
  actions.push({
    label: 'Speichern', kind: 'primary', onClick: () => {
      if (!d.date) { toast('Bitte ein Datum angeben.', { type: 'error' }); return false; }
      const hrs = parseNum(d.hours);
      if (Number.isNaN(hrs)) { toast('Stunden bitte als Zahl eingeben (z. B. 9,5).', { type: 'error' }); return false; }
      const rec = { date: d.date, pharmacyId: d.pharmacyId || defaultPharmacy(ctx), typeId: d.typeId, hours: hrs === null ? null : Math.round(hrs * 100) / 100, apoId: d.apoId || '', ptaId: d.ptaId || '', driverId: d.driverId || '', note: (d.note || '').trim() };
      store.update((dr) => {
        dr.duties = dr.duties || [];
        const i = existing ? dr.duties.findIndex((x) => x.id === existing.id) : -1;
        if (i >= 0) dr.duties[i] = { ...dr.duties[i], ...rec };
        else dr.duties.push({ id: uid('nd'), ...rec });
      }, existing ? 'Notdienst geändert' : 'Notdienst hinzugefügt');
      if (!d.date.startsWith(String(ctx.year))) toast(`Gespeichert – der Notdienst liegt im Jahr ${d.date.slice(0, 4)}.`, { type: 'warn' });
      return undefined;
    },
  });
  modal({ title: existing ? 'Notdienst bearbeiten' : 'Notdienst hinzufügen', wide: true, body, actions });
}

async function deleteDuty(ctx, d) {
  const ok = await confirmDialog(`Notdienst am ${D.fmt(d.date, { weekday: true })} löschen?`, { ok: 'Löschen', danger: true });
  if (!ok) return;
  ctx.store.update((dr) => { dr.duties = (dr.duties || []).filter((x) => x.id !== d.id); }, 'Notdienst gelöscht');
}

/** Datumsangaben aus beliebigem Text (Kammer-Plan, Liste „11.02., 25.03.“, ISO) */
export function parseDateList(text, defaultYear) {
  const out = new Set();
  const src = String(text || '');
  const re = /(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}|\d{2})(?!\d))?/g;
  let m;
  while ((m = re.exec(src))) {
    let y, mo, d;
    if (m[1]) { y = +m[1]; mo = +m[2]; d = +m[3]; } else { d = +m[4]; mo = +m[5]; y = m[6] ? +m[6] : defaultYear; if (y < 100) y += 2000; }
    if (mo < 1 || mo > 12 || d < 1 || d > D.daysInMonth(y, mo - 1)) continue;
    out.add(D.makeISO(y, mo, d));
  }
  return [...out].sort();
}

function bulkDialog(ctx) {
  const { state, store } = ctx;
  const cfg = { text: '', apoId: '', ptaId: '', driverId: '', pharmacyId: defaultPharmacy(ctx), skipDup: true };
  const body = h('div.stack.dut-bulk');
  const preview = h('div');
  const drawPreview = () => {
    const dates = parseDateList(cfg.text, ctx.year);
    if (!dates.length) { preview.replaceChildren(h('p.muted', 'Noch keine Daten erkannt. Beispiele: „11.02., 25.03., 07.05.“ oder Text aus dem Kammer-Plan einfügen.')); return dates; }
    const rows = dates.map((iso) => {
      const dup = (state.duties || []).some((x) => x.date === iso && (x.pharmacyId || '') === (cfg.pharmacyId || ''));
      const t = typeOf(state, suggestType(state, iso));
      const ws = dutyWarnings(state, { id: '__new', date: iso, typeId: t?.id, pharmacyId: cfg.pharmacyId, apoId: cfg.apoId, ptaId: cfg.ptaId, driverId: cfg.driverId })
        .filter((w) => !/schon einen Notdienst/.test(w.text));
      return h('tr' + (dup && cfg.skipDup ? '.dut-off' : ''),
        h('td.nowrap', D.fmt(iso, { weekday: true })), h('td', t ? `${t.label} (${n2(t.hours)} Std.)` : '–'),
        h('td', dup ? h('span.warn', 'schon vorhanden') : null, ws.length ? h('span.dut-mini-warn', { title: ws.map((w) => w.text).join('\n') }, ` ${toneIcon[ws[0].tone]} ${ws.length} Hinweis${ws.length > 1 ? 'e' : ''}`) : null));
    });
    const other = dates.filter((x) => !x.startsWith(String(ctx.year))).length;
    preview.replaceChildren(h('p', h('b', `${dates.length} Termin(e) erkannt`), other ? h('span.warn', ` – davon ${other} nicht in ${ctx.year}`) : null),
      h('div.table-wrap.dut-bulk-table', h('table.table', h('thead', h('tr', h('th', 'Datum'), h('th', 'Typ (Vorschlag)'), h('th', 'Hinweise'))), h('tbody', rows))));
    return dates;
  };
  const ta = h('textarea.input', { rows: 5, placeholder: 'z. B. 11.02., 25.03., 07.05.2028\noder den Notdienstplan der Apothekerkammer hier einfügen', oninput: (e) => { cfg.text = e.target.value; drawPreview(); } });
  body.append(
    h('p.muted', `Füge eine Liste von Daten ein – Komma, Zeilen oder ganzer Text. Ohne Jahreszahl gilt ${ctx.year}. Der Typ wird passend zum Wochentag vorgeschlagen (an Feiertagen wie Sonntag) und kann danach einzeln geändert werden.`),
    ta,
    h('div.form-grid',
      state.pharmacies.length > 1 ? field('Apotheke', select(state.pharmacies.map((p) => ({ value: p.id, label: p.name })), cfg.pharmacyId, { onchange: (e) => { cfg.pharmacyId = e.target.value; drawPreview(); } })) : null,
      ROLES.map(([key, label]) => field(label + ' (für alle)', personSelect(state, key, '', ctx.year, { onchange: (e) => { cfg[key] = e.target.value; drawPreview(); } })))),
    h('label.check', h('input', { type: 'checkbox', checked: true, onchange: (e) => { cfg.skipDup = e.target.checked; drawPreview(); } }), h('span', 'Tage überspringen, an denen schon ein Notdienst eingetragen ist')),
    preview);
  drawPreview();
  modal({
    title: 'Mehrere Notdienste hinzufügen', wide: true, body,
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      {
        label: 'Hinzufügen', kind: 'primary', onClick: () => {
          let dates = parseDateList(cfg.text, ctx.year);
          if (cfg.skipDup) dates = dates.filter((iso) => !(state.duties || []).some((x) => x.date === iso && (x.pharmacyId || '') === (cfg.pharmacyId || '')));
          if (!dates.length) { toast('Keine neuen Termine zum Hinzufügen.', { type: 'warn' }); return false; }
          store.update((dr) => {
            dr.duties = dr.duties || [];
            for (const iso of dates) dr.duties.push({ id: uid('nd'), date: iso, pharmacyId: cfg.pharmacyId, typeId: suggestType(state, iso), hours: null, apoId: cfg.apoId, ptaId: cfg.ptaId, driverId: cfg.driverId, note: '' });
          }, `${dates.length} Notdienste hinzugefügt`);
          toast(`${dates.length} Notdienst(e) hinzugefügt.`, { type: 'success' });
          return undefined;
        },
      },
    ],
  });
}

// ---------- Export ----------
function icsEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1'); }
function icsFold(line) {
  const out = [];
  let l = line;
  while (l.length > 74) { out.push(l.slice(0, 74)); l = ' ' + l.slice(74); }
  out.push(l);
  return out.join('\r\n');
}
function exportICS(ctx, list) {
  const { state } = ctx;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Chef-Kalender//Notdienste//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:Notdienste ${ctx.year}`];
  for (const d of list) {
    const t = typeOf(state, d.typeId);
    const ph = E.getPharmacy(state, d.pharmacyId);
    const people = ROLES.map(([k, l]) => (d[k] ? `${l}: ${personName(state, d[k])}` : null)).filter(Boolean);
    const start = d.date.replace(/-/g, '');
    const end = D.addDays(d.date, 1).replace(/-/g, '');
    const summary = `Notdienst${ctx.multiPharmacy && ph ? ' ' + (ph.short || ph.name) : ''}${d.apoId ? ' – ' + personShort(state, d.apoId) : ''}`;
    const desc = [t ? `${t.label} (${n2(dutyHours(state, d))} Std.)` : '', ...people, d.note || ''].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${d.id}@chef-kalender`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`,
      icsFold('SUMMARY:' + icsEscape(summary)), icsFold('DESCRIPTION:' + icsEscape(desc)), ph ? icsFold('LOCATION:' + icsEscape(ph.name)) : null, 'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  download(`chef-kalender_notdienste_${ctx.year}.ics`, lines.filter(Boolean).join('\r\n') + '\r\n', 'text/calendar;charset=utf-8');
  toast('Kalenderdatei (.ics) erstellt – lässt sich in Outlook/Handy importieren.', { type: 'success' });
}
function exportCSV(ctx, list) {
  const { state } = ctx;
  const head = ['Datum', 'Wochentag', 'Apotheke', 'Typ', 'Stunden', 'Apotheker/in', 'PTA', 'Fahrer/in', 'Notiz'];
  const rows = list.map((d) => [D.fmt(d.date), D.WEEKDAYS_LONG[D.weekday(d.date)], E.getPharmacy(state, d.pharmacyId)?.name || '', typeOf(state, d.typeId)?.label || '', csvNum(dutyHours(state, d)),
    personName(state, d.apoId), personName(state, d.ptaId), personName(state, d.driverId), d.note || '']);
  download(`chef-kalender_notdienste_${ctx.year}.csv`, '\ufeff' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  toast('CSV-Datei erstellt.', { type: 'success' });
}

// ---------- Tab: Liste ----------
function renderList(root, ctx, list) {
  const { state } = ctx;
  const today = D.today();
  const nextDuty = list.find((d) => d.date >= today);
  const showPh = ctx.multiPharmacy && ctx.pharmacyId === 'all';
  if (!list.length) {
    root.append(emptyHint(`Für ${ctx.year} sind noch keine Notdienste eingetragen.`, h('div.row.dut-center',
      h('button.btn.btn-primary', { onclick: () => dutyDialog(ctx) }, '+ Notdienst'),
      h('button.btn', { onclick: () => bulkDialog(ctx) }, '+ Mehrere Termine einfügen'))));
    return;
  }
  const allWarn = list.map((d) => dutyWarnings(state, d));
  const conflicts = allWarn.filter((w) => w.some((x) => x.tone !== 'info')).length;
  if (conflicts) root.append(h('div.card.dut-alert', `⚠ ${conflicts} Notdienst(e) mit Konflikten – siehe Spalte „Hinweise“.`));
  root.append(h('div.table-wrap', h('table.table.dut-table',
    h('thead', h('tr', h('th', 'Datum'), showPh ? h('th', 'Apotheke') : null, h('th', 'Typ'), h('th', 'Apotheker/in'), h('th', 'PTA'), h('th', 'Fahrer/in'), h('th.num', 'Std.'), h('th', 'Notiz'), h('th', 'Hinweise'), h('th.dut-noprint', ''))),
    h('tbody', list.map((d, i) => {
      const t = typeOf(state, d.typeId);
      const ws = allWarn[i];
      const custom = d.hours !== undefined && d.hours !== null && d.hours !== '';
      const ph = E.getPharmacy(state, d.pharmacyId);
      return h('tr.dut-row' + (d.date < today ? '.dut-past' : '') + (d === nextDuty ? '.dut-next' : '') + (E.isClosedHoliday(state, d.date) || D.weekday(d.date) === 6 ? '.dut-sun' : ''), {
        tabindex: 0, onclick: (e) => { if (!e.target.closest('button')) dutyDialog(ctx, d); }, onkeydown: (e) => { if (e.key === 'Enter') dutyDialog(ctx, d); },
      },
      h('td.nowrap', h('b', D.fmt(d.date, { weekday: true })), d === nextDuty ? h('span.dut-next-tag', 'nächster') : null),
      showPh ? h('td', ph ? ph.short || ph.name : '–') : null,
      h('td', t ? t.label : h('span.warn', 'unbekannt')),
      ROLES.map(([k]) => h('td.nowrap', d[k] ? personName(state, d[k]) : h('span.muted', '–'))),
      h('td.num', n2(dutyHours(state, d)), custom ? h('sup.dut-custom', { title: 'abweichend vom Standard' }, '✎') : null),
      h('td.dut-note', d.note || ''),
      h('td.dut-hints', ws.length ? ws.map((w) => h('span.dut-hint.dut-w-' + w.tone, { title: w.text }, toneIcon[w.tone])) : h('span.dut-okmark', { title: 'Keine Konflikte' }, '✓'),
        ws.filter((w) => w.tone !== 'info').length ? h('small.dut-hint-text', ' ' + ws.filter((w) => w.tone !== 'info')[0].text) : null),
      h('td.nowrap.dut-noprint',
        h('button.icon-btn', { title: 'Bearbeiten', 'aria-label': 'Notdienst bearbeiten', onclick: () => dutyDialog(ctx, d) }, '✎'),
        h('button.icon-btn', { title: 'Löschen', 'aria-label': 'Notdienst löschen', onclick: () => deleteDuty(ctx, d) }, '🗑')));
    })),
    h('tfoot', h('tr.dut-sum', h('td', h('b', `${list.length} Notdienste`)), showPh ? h('td') : null, h('td'), h('td'), h('td'), h('td'),
      h('td.num', h('b', n2(list.reduce((s, d) => s + dutyHours(state, d), 0)))), h('td'), h('td'), h('td.dut-noprint'))))));
}

// ---------- Tab: Jahresübersicht ----------
function miniMonth(ctx, m0, byDate) {
  const { state, year } = ctx;
  const days = D.monthDays(year, m0);
  const lead = D.weekday(days[0]);
  const today = D.today();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(h('span.dut-mc-empty'));
  for (const iso of days) {
    const ds = byDate.get(iso) || [];
    const hol = E.isClosedHoliday(state, iso);
    const cls = '.dut-mc-day' + (ds.length ? '.dut-mc-duty' : '') + (hol ? '.dut-mc-hol' : '') + (D.weekday(iso) === 6 ? '.dut-mc-sun' : '') + (iso === today ? '.dut-mc-today' : '');
    const tip = D.fmt(iso, { weekday: true }) + (hol ? ' · ' + E.holidaysOn(state, iso).map((x) => x.name).join(', ') : '') +
      ds.map((d) => `\nNotdienst: ${typeOf(state, d.typeId)?.label || ''}${d.apoId ? ' · ' + personName(state, d.apoId) : ''}${d.ptaId ? ' · ' + personName(state, d.ptaId) : ''}`).join('');
    cells.push(h('button' + cls, { type: 'button', title: tip, 'aria-label': tip, onclick: () => (ds.length ? dutyDialog(ctx, ds[0]) : dutyDialog(ctx, null, iso)) }, String(D.ymd(iso).d)));
  }
  const count = days.reduce((s, iso) => s + (byDate.get(iso)?.length || 0), 0);
  return h('div.dut-month',
    h('div.dut-month-head', h('b', D.MONTHS[m0]), count ? h('span.dut-count', String(count)) : null),
    h('div.dut-mc', D.WEEKDAYS_SHORT.map((w) => h('span.dut-mc-wd', w)), cells));
}

function renderYear(root, ctx, list) {
  const { state, year } = ctx;
  const byDate = new Map();
  for (const d of list) { if (!byDate.has(d.date)) byDate.set(d.date, []); byDate.get(d.date).push(d); }
  root.append(h('div.card',
    h('div.card-head', h('h3', `Notdienste ${year}`), h('span.muted', 'Tag anklicken: Notdienst eintragen oder bearbeiten')),
    h('div.dut-year', Array.from({ length: 12 }, (_, m) => miniMonth(ctx, m, byDate))),
    h('div.dut-legend', h('span', h('i.dut-lg-duty'), 'Notdienst'), h('span', h('i.dut-lg-hol'), 'Feiertag'), h('span', h('i.dut-lg-sun'), 'Sonntag'))));

  // Verteilung je Person
  const stats = new Map();
  const add = (id, role, hrs, special) => {
    if (!id) return;
    const s = stats.get(id) || { id, total: 0, apo: 0, pta: 0, drv: 0, hours: 0, special: 0 };
    s.total++; s[role]++; s.hours += hrs; if (special) s.special++;
    stats.set(id, s);
  };
  for (const d of list) {
    const hrs = dutyHours(state, d);
    const special = D.weekday(d.date) === 6 || E.isClosedHoliday(state, d.date);
    add(d.apoId, 'apo', hrs, special); add(d.ptaId, 'pta', hrs, special); add(d.driverId, 'drv', hrs, special);
  }
  const rows = [...stats.values()].sort((a, b) => b.total - a.total || b.hours - a.hours);
  const maxH = Math.max(1, ...rows.map((r) => r.hours));
  const groups = [['apo', 'Apotheker/innen'], ['pta', 'PTA'], ['drv', 'Fahrer/innen']];
  const avgText = groups.map(([g, l]) => {
    const r = rows.filter((x) => x[g] > 0);
    return r.length > 1 ? `${l}: Ø ${num(r.reduce((s, x) => s + x[g], 0) / r.length)} Dienste` : null;
  }).filter(Boolean).join(' · ');
  const perMonth = Array.from({ length: 12 }, (_, m) => list.filter((d) => D.ymd(d.date).m === m + 1).length);
  const maxM = Math.max(1, ...perMonth);
  root.append(h('div.grid-2',
    h('div.card',
      h('h3', 'Verteilung je Person (Fairness)'),
      rows.length ? h('table.mini-table.dut-dist',
        h('thead', h('tr', h('th', 'Person'), h('th.num', 'Dienste'), h('th.num', 'Apo'), h('th.num', 'PTA'), h('th.num', 'Fahrer'), h('th.num', 'So/Feiert.'), h('th.num', 'Stunden'), h('th', ''))),
        h('tbody', rows.map((r) => h('tr', h('td.nowrap', personName(state, r.id)), h('td.num', h('b', r.total)), h('td.num', r.apo || '·'), h('td.num', r.pta || '·'), h('td.num', r.drv || '·'), h('td.num', r.special || '·'), h('td.num', n2(r.hours)),
          h('td.dut-bar-cell', h('span.dut-bar', { style: { width: (r.hours / maxH) * 100 + '%' } }))))))
        : h('p.muted', 'Noch keine Personen eingeteilt.'),
      avgText ? h('p.muted.dut-small', avgText) : null),
    h('div.card',
      h('h3', 'Notdienste je Monat'),
      h('div.dut-months-chart', perMonth.map((c, m) => h('div.dut-mbar', { title: `${D.MONTHS[m]}: ${c}` },
        h('span.dut-mbar-val', c ? String(c) : ''), h('span.dut-mbar-fill', { style: { height: (c / maxM) * 100 + '%' } }), h('span.dut-mbar-lbl', D.MONTHS_SHORT[m])))),
      h('p.muted.dut-small', `Gesamt ${list.length} Notdienste, ${n2(list.reduce((s, d) => s + dutyHours(state, d), 0))} Stunden.`))));
}

// ---------- Tab: Stunden & Einstellungen ----------
function renderTypes(root, ctx) {
  const { state, store } = ctx;
  const list = types(state);
  const upd = (fn, label) => store.update((d) => { d.settings.dutyTypes = (d.settings.dutyTypes || []).map((t) => ({ ...t, days: [...(t.days || [])] })); fn(d.settings.dutyTypes); }, label);
  const used = (id) => (state.duties || []).filter((d) => d.typeId === id).length;
  root.append(h('div.card.dut-types',
    h('div.card-head', h('h3', 'Stundenrechnung (Notdienst-Typen)'),
      h('div.row',
        h('button.btn.btn-small', { onclick: () => upd((l) => l.push({ id: uid('nt'), label: 'Neuer Typ', days: [], hours: 0 }), 'Notdienst-Typ hinzugefügt') }, '+ Typ'),
        h('button.btn.btn-small.btn-ghost', {
          onclick: async () => {
            if (!(await confirmDialog('Die Stundentabelle auf die Werte aus der Excel zurücksetzen? Eigene Typen gehen verloren (bereits eingetragene Notdienste behalten ihren Typ, wenn er im Standard vorkommt).', { ok: 'Zurücksetzen' }))) return;
            store.update((d) => { d.settings.dutyTypes = structuredClone(DEFAULT_DUTY_TYPES); }, 'Notdienst-Typen zurückgesetzt');
          },
        }, 'Standard wiederherstellen'))),
    h('p.muted.dut-small', 'Regel aus der Excel: tatsächliche Stunden bis 22:00 Uhr + pauschal 6 Stunden für die Nacht (22:00–8:30). Die Wochentage steuern den Vorschlag beim Eintragen.'),
    h('div.table-wrap', h('table.table.dut-types-table',
      h('thead', h('tr', h('th', 'Bezeichnung'), h('th', 'Wochentage'), h('th.num', 'Stunden'), h('th.num', 'genutzt'), h('th', ''))),
      h('tbody', list.map((t, i) => h('tr',
        h('td', input({ value: t.label, 'aria-label': 'Bezeichnung', class: 'dut-label-input', onchange: (e) => upd((l) => { l[i].label = e.target.value.trim() || l[i].label; }, 'Notdienst-Typ umbenannt') })),
        h('td', h('div.dut-wd-toggle', D.WEEKDAYS_SHORT.map((w, wd) => h('button.dut-wd' + ((t.days || []).includes(wd) ? '.on' : ''), {
          type: 'button', 'aria-pressed': String((t.days || []).includes(wd)), title: D.WEEKDAYS_LONG[wd],
          onclick: () => upd((l) => { const s = new Set(l[i].days); if (s.has(wd)) s.delete(wd); else s.add(wd); l[i].days = [...s].sort(); }, 'Notdienst-Wochentage geändert'),
        }, w)))),
        h('td.num', input({ value: String(t.hours ?? '').replace('.', ','), inputmode: 'decimal', 'aria-label': 'Stunden', class: 'dut-hours-input', onchange: (e) => {
          const v = parseNum(e.target.value);
          if (v === null || Number.isNaN(v) || v < 0) { toast('Bitte eine Stundenzahl eingeben (z. B. 9,5).', { type: 'error' }); ctx.refresh(); return; }
          upd((l) => { l[i].hours = Math.round(v * 100) / 100; }, 'Notdienst-Stunden geändert');
        } })),
        h('td.num.muted', String(used(t.id) || '–')),
        h('td', h('button.icon-btn', {
          title: 'Löschen', 'aria-label': 'Typ löschen',
          onclick: async () => {
            const n = used(t.id);
            if (!(await confirmDialog(n ? `„${t.label}“ wird von ${n} Notdienst(en) verwendet. Trotzdem löschen? Diese behalten ihre Stunden nur, wenn sie abweichend eingetragen sind.` : `„${t.label}“ löschen?`, { ok: 'Löschen', danger: true }))) return;
            upd((l) => { l.splice(i, 1); }, 'Notdienst-Typ gelöscht');
          },
        }, '🗑')))))))));

  root.append(h('div.card.dut-credit',
    h('h3', 'Überstunden'),
    h('label.check', h('input', { type: 'checkbox', checked: !!state.settings.dutyCreditsOvertime, onchange: (e) => store.update((d) => { d.settings.dutyCreditsOvertime = e.target.checked; }, e.target.checked ? 'Notdienst-Gutschrift eingeschaltet' : 'Notdienst-Gutschrift ausgeschaltet') }),
      h('span', h('b', 'Notdienst-Stunden automatisch als Überstunden gutschreiben'))),
    h('p.muted', 'Eingeschaltet: Jede eingeteilte Person (Apotheker/in, PTA, Fahrer/in) bekommt die Stunden des Notdienstes auf ihr Überstundenkonto unter „Urlaub & Konten“ – mit Quelle „Notdienst“.'),
    h('p.muted', 'Ausgeschaltet (wie in der Excel): Stunden werden nicht automatisch gebucht. Du kannst sie bei Bedarf im Planer am Tag oder als Sondereintrag erfassen.'),
    h('p.warn.dut-small', 'Achtung: Nicht beides gleichzeitig – sonst zählen die Stunden doppelt.')));
}

// ---------- Tab: Tarif ----------
const calc = { tarif: '', weekly: 40, divisor: '', typeId: '', total: '', night: '', sunday: '', holiday: '', ot25: '', ot50: '', pOt25: 25, pOt50: 50, pNight: 50, pSun: 85, pHol: 85 };
function renderTarif(root, ctx) {
  const { state } = ctx;
  const out = h('div.dut-calc-out');
  const val = (k) => { const v = parseNum(calc[k]); return v === null || Number.isNaN(v) ? 0 : v; };
  const compute = () => {
    const divisor = val('divisor') || (val('weekly') ? Math.round(173 * val('weekly') / 40 * 10) / 10 : 173);
    const tarif = val('tarif');
    if (!tarif) { out.replaceChildren(h('p.muted', 'Gib das Monats-Tarifgehalt ein, um Stundensatz und Zuschläge zu sehen.')); return; }
    const rate = tarif / divisor;
    const lines = [
      ['Grundvergütung', val('total'), 100],
      [`Nachtarbeit (+${num(val('pNight'))} %)`, val('night'), val('pNight')],
      [`Sonntagsarbeit (+${num(val('pSun'))} %)`, val('sunday'), val('pSun')],
      [`Feiertagsarbeit (+${num(val('pHol'))} %)`, val('holiday'), val('pHol')],
      [`Mehrarbeit 41.–50. Std. (+${num(val('pOt25'))} %)`, val('ot25'), val('pOt25')],
      [`Mehrarbeit ab 51. Std. (+${num(val('pOt50'))} %)`, val('ot50'), val('pOt50')],
    ];
    let total = 0;
    const rows = lines.filter(([, hrs], i) => i === 0 || hrs).map(([label, hrs, p]) => {
      const amount = hrs * rate * p / 100;
      total += amount;
      return h('tr', h('td', label), h('td.num', n2(hrs) + ' Std.'), h('td.num', money(rate * p / 100) + '/Std.'), h('td.num', money(amount)));
    });
    out.replaceChildren(
      h('div.stats', statNumber('Stundensatz (Grundvergütung)', money(rate), { hint: `${money(tarif)} ÷ ${num(divisor, 1)}` }), statNumber('Summe für diesen Notdienst', money(total), { tone: 'good' })),
      h('table.mini-table.dut-calc-table', h('thead', h('tr', h('th', 'Posten'), h('th.num', 'Stunden'), h('th.num', 'Satz'), h('th.num', 'Betrag'))), h('tbody', rows),
        h('tfoot', h('tr', h('td', h('b', 'Summe')), h('td'), h('td'), h('td.num', h('b', money(total)))))),
      h('p.muted.dut-small', `Teiler ${num(divisor, 1)} (bei 40 Std./Woche = 173). Zuschläge werden auf die Grundvergütung gerechnet und addiert. Ob Zuschläge sich überlagern (z. B. Nacht + Sonntag), regelt der Tarifvertrag – bitte prüfen.`));
  };
  const inp = (k, attrs = {}) => input({ value: String(calc[k] ?? '').replace('.', ','), inputmode: 'decimal', oninput: (e) => { calc[k] = e.target.value; compute(); }, ...attrs });
  // Vorlage: ein Notdienst-Typ oder ein konkreter Notdienst des Jahres (dann werden Sonn-/Feiertagsstunden erkannt)
  const ptaDuties = dutiesOfYear(ctx);
  const tSel = h('select.input', {
    onchange: (e) => {
      calc.typeId = e.target.value;
      const duty = calc.typeId.startsWith('d:') ? ptaDuties.find((x) => x.id === calc.typeId.slice(2)) : null;
      const t = duty ? typeOf(state, duty.typeId) : typeOf(state, calc.typeId);
      if (t || duty) {
        const total = duty ? dutyHours(state, duty) : Number(t.hours) || 0;
        calc.total = String(total).replace('.', ',');
        const sun = duty ? D.weekday(duty.date) === 6 : (t.days || []).length > 0 && (t.days || []).every((d) => d === 6);
        const hol = duty ? E.isClosedHoliday(state, duty.date) && !sun : false;
        calc.sunday = sun ? calc.total : '';
        calc.holiday = hol ? calc.total : '';
        calc.night = t && /8:30|komplett|ab /i.test(t.label) && total >= 6 ? '6' : '';
      }
      ctx.refresh();
    },
  },
  h('option', { value: '' }, '– Vorlage wählen –'),
  h('optgroup', { label: 'Notdienst-Typen' }, types(state).map((t) => h('option', { value: t.id, selected: calc.typeId === t.id }, `${t.label} (${n2(t.hours)} Std.)`))),
  ptaDuties.length ? h('optgroup', { label: `Notdienste ${ctx.year}` }, ptaDuties.map((d) => h('option', { value: 'd:' + d.id, selected: calc.typeId === 'd:' + d.id },
    `${D.fmt(d.date, { weekday: true })} – ${typeOf(state, d.typeId)?.label || ''}${d.ptaId ? ' – PTA ' + personShort(state, d.ptaId) : ''}`))) : null);
  const tField = field('Vorlage (Typ oder Notdienst)', tSel, 'Füllt die Stunden vor – bitte prüfen.');
  tField.classList.add('dut-calc-template');
  root.append(h('div.grid-2',
    h('div.card.dut-tarif-info',
      h('h3', 'Tarif-Zuschläge (nur PTA-Notdienste)'),
      h('p', 'Aus dem in der Excel eingebetteten Tarifauszug:'),
      h('blockquote.dut-quote', '„Die Grundvergütung beträgt bei einer regelmäßigen Wochenarbeitszeit von 40 Stunden 1/173 des Tarifgehalts. Die Zuschläge betragen für Mehrarbeit ab 41. bis 50. Stunde: 25 %, für Mehrarbeit ab 51. Stunde: 50 %, für Nachtarbeit: 50 %, für Sonntagsarbeit: 85 %, für Feiertagsarbeit: 85 % der Grundvergütung.“'),
      h('table.mini-table', h('tbody',
        [['Grundvergütung je Stunde', 'Monatstarif ÷ 173'], ['Mehrarbeit 41.–50. Stunde', '+25 %'], ['Mehrarbeit ab 51. Stunde', '+50 %'], ['Nachtarbeit', '+50 %'], ['Sonntagsarbeit', '+85 %'], ['Feiertagsarbeit', '+85 %']]
          .map(([a, b]) => h('tr', h('td', a), h('td.num', h('b', b)))))),
      h('p.warn.dut-small', '⚠ Bitte mit dem aktuellen Tarifvertrag prüfen – Sätze und Teiler können sich geändert haben. Im Rechner kannst du die Prozentsätze anpassen.')),
    h('div.card.dut-calc',
      h('h3', 'Rechner für einen Notdienst'),
      h('div.form-grid',
        field('Monats-Tarifgehalt (€)', inp('tarif', { placeholder: 'z. B. 2.850,00', autofocus: false, oninput: (e) => { calc.tarif = e.target.value.replace(/\.(?=\d{3})/g, ''); compute(); } })),
        field('Wochenstunden', inp('weekly'), 'Teiler wird daraus berechnet (40 → 173).'),
        field('Teiler (optional)', inp('divisor', { placeholder: 'automatisch' })),
        tField),
      h('div.form-grid',
        field('Stunden gesamt', inp('total')), field('davon Nacht', inp('night')), field('davon Sonntag', inp('sunday')), field('davon Feiertag', inp('holiday')),
        field('Mehrarbeit 41.–50. Std.', inp('ot25')), field('Mehrarbeit ab 51. Std.', inp('ot50'))),
      h('details.dut-perc', h('summary', 'Prozentsätze anpassen (lokal im Rechner)'),
        h('div.form-grid', field('Nacht %', inp('pNight')), field('Sonntag %', inp('pSun')), field('Feiertag %', inp('pHol')), field('Mehrarbeit 41.–50. %', inp('pOt25')), field('Mehrarbeit ab 51. %', inp('pOt50'))),
        h('button.btn.btn-small.btn-ghost', { onclick: () => { Object.assign(calc, { pOt25: 25, pOt50: 50, pNight: 50, pSun: 85, pHol: 85 }); ctx.refresh(); } }, 'Standardwerte')),
      out)));
  compute();
}

// ---------- Ansicht ----------
const TABS = [['liste', 'Liste'], ['jahr', 'Jahresübersicht'], ['stunden', 'Stunden & Einstellungen'], ['tarif', 'Tarif-Rechner']];

function printView() {
  document.body.classList.add('print-notdienste');
  const off = () => { document.body.classList.remove('print-notdienste'); window.removeEventListener('afterprint', off); };
  window.addEventListener('afterprint', off);
  window.print();
  setTimeout(off, 2000);
}

export default {
  id: 'notdienste',
  title: 'Notdienste',
  icon: '🌙',
  render(root, ctx) {
    const { state, year } = ctx;
    const tab = TABS.some(([k]) => k === ctx.params.tab) ? ctx.params.tab : 'liste';
    const list = dutiesOfYear(ctx);
    const wrap = h('div.dut-view');
    root.append(wrap);
    const today = D.today();
    const nextDuty = (state.duties || []).filter((d) => d.date >= today && (ctx.pharmacyId === 'all' || d.pharmacyId === ctx.pharmacyId)).sort((a, b) => a.date.localeCompare(b.date))[0];
    wrap.append(h('div.page-title.dut-head',
      h('h1', `Notdienste ${year}`),
      h('div.section-tools.dut-noprint',
        h('button.btn.btn-primary', { onclick: () => dutyDialog(ctx) }, '+ Notdienst'),
        h('button.btn', { onclick: () => bulkDialog(ctx), title: 'Mehrere Daten auf einmal, z. B. aus dem Kammer-Plan' }, '+ Mehrere Termine'),
        h('button.btn', { onclick: () => exportICS(ctx, list), disabled: !list.length, title: 'Für Outlook, Google- oder Handy-Kalender' }, '📅 iCal'),
        h('button.btn', { onclick: () => exportCSV(ctx, list), disabled: !list.length }, '⬇ CSV'),
        h('button.btn', { onclick: printView, title: 'Drucken' }, '🖨'))));
    const hours = list.reduce((s, d) => s + dutyHours(state, d), 0);
    wrap.append(h('div.stats.dut-stats',
      statNumber('Notdienste', list.length),
      statNumber('Stunden', n2(hours)),
      statNumber('Sonn-/Feiertage', list.filter((d) => D.weekday(d.date) === 6 || E.isClosedHoliday(state, d.date)).length),
      statNumber('nächster Notdienst', nextDuty ? D.fmt(nextDuty.date, { weekday: true }) : '–', { hint: nextDuty ? `in ${D.diffDays(today, nextDuty.date)} Tagen` : '' }),
      statNumber('Gutschrift als Überstunden', state.settings.dutyCreditsOvertime ? 'an' : 'aus', { tone: state.settings.dutyCreditsOvertime ? 'good' : '' })));
    wrap.append(h('div.tabs.dut-noprint', { role: 'tablist' }, TABS.map(([k, l]) => h('button.tab' + (k === tab ? '.active' : ''), { role: 'tab', 'aria-selected': String(k === tab), onclick: () => ctx.setParams({ tab: k === 'liste' ? '' : k }) }, l))));
    const body = h('div.dut-body');
    wrap.append(body);
    if (tab === 'liste') renderList(body, ctx, list);
    else if (tab === 'jahr') renderYear(body, ctx, list);
    else if (tab === 'stunden') renderTypes(body, ctx);
    else renderTarif(body, ctx);
  },
};
