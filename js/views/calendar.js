// Kalender: Monat / Woche / Jahr / Liste – Arbeitszeiten, Abwesenheiten, Notdienste, Feiertage, Ferien,
// Geburtstage und Termine (privat + Apotheke) in einer Ansicht. Dazu Termin- und Abwesenheits-Dialog und iCal-Export.
// Routen-Parameter: view=month|week|year|agenda, d=YYYY-MM-DD, aus=<ausgeblendete Filter, kommagetrennt>, p=<Person>, n=<Tage in der Liste>
import { h, modal, confirmDialog, toast, field, input, select, checkbox, formValues, download, num } from '../ui/dom.js';
import { dayDetails, statusBadge } from '../ui/common.js';
import * as C from '../ui/common.js';
import * as E from '../core/engine.js';
import * as D from '../core/dates.js';
import { uid, METRICS } from '../core/model.js';

// ---------- Konstanten ----------
export const CATEGORIES = [
  { id: 'privat', label: 'Privat' },
  { id: 'apotheke', label: 'Apotheke' },
  { id: 'personal', label: 'Personal / Team' },
  { id: 'extern', label: 'Extern (Lieferant, Behörde …)' },
];
const CAT_IDS = new Set(CATEGORIES.map((c) => c.id));
export const REPEATS = [
  { value: 'none', label: 'keine' },
  { value: 'daily', label: 'täglich' },
  { value: 'weekly', label: 'wöchentlich' },
  { value: 'monthly', label: 'monatlich' },
  { value: 'yearly', label: 'jährlich' },
];
const FILTERS = [
  { id: 'abs', label: 'Abwesenheiten', sw: 'sw-abs' },
  { id: 'shift', label: 'Schichten', sw: 'sw-shift' },
  { id: 'duty', label: 'Notdienste', sw: 'sw-duty' },
  { id: 'hol', label: 'Feiertage', sw: 'sw-hol' },
  { id: 'school', label: 'Ferien', sw: 'sw-school' },
  { id: 'bday', label: 'Geburtstage', sw: 'sw-bday' },
  { id: 'evPriv', label: 'Termine privat', sw: 'sw-privat' },
  { id: 'evApo', label: 'Termine Apotheke & Team', sw: 'sw-apotheke' },
  { id: 'note', label: 'Tagesinfos', sw: 'sw-note' },
  { id: 'mark', label: 'Markierungen', sw: 'sw-mark' },
];
const VIEWS = [
  { id: 'month', label: 'Monat' },
  { id: 'week', label: 'Woche' },
  { id: 'year', label: 'Jahr' },
  { id: 'agenda', label: 'Liste' },
];
const MAX_ITEMS = 4; // Einträge je Tag in der Monatsansicht, danach "+n weitere"

const catOf = (ev) => (CAT_IDS.has(ev.category) ? ev.category : 'apotheke');
const isPrivateEv = (ev) => !!ev.private || ev.category === 'privat';
const shortName = (st) => st?.short || st?.name || '?';
const ownerOf = (state) => state.staff.find((s) => s.isOwner) || null;

// ---------- Tastatur (einmalig registriert, wirkt nur im Kalender) ----------
let live = null;
document.addEventListener('keydown', (e) => {
  if (!live || !location.hash.startsWith('#/kalender')) return;
  if (document.querySelector('.modal-backdrop, .popover')) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); live.go(-1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); live.go(1); }
  else if (e.key === 'h' || e.key === 'H') { live.today(); }
});

// ---------- Hilfen ----------
function readFilters(params) {
  const off = new Set(String(params.aus || '').split(',').filter(Boolean));
  return Object.fromEntries(FILTERS.map((f) => [f.id, !off.has(f.id)]));
}

function currentDate(ctx) {
  const t = D.today();
  let d = /^\d{4}-\d{2}-\d{2}$/.test(ctx.params.d || '') ? ctx.params.d : null;
  if (d && D.ymd(d).y !== ctx.year) d = null; // Jahr in der Kopfzeile wurde gewechselt
  if (!d) d = D.ymd(t).y === ctx.year ? t : `${ctx.year}-01-01`;
  return d;
}

/** Läuft eine Person an diesem Tag unter dem Personenfilter? */
function eventVisible(state, ev, F, p) {
  const priv = isPrivateEv(ev);
  if (priv && !F.evPriv) return false;
  if (!priv && !F.evApo) return false;
  if (p) {
    const owner = ownerOf(state);
    if (ev.staffId) return ev.staffId === p;
    return !!owner && owner.id === p; // Termine ohne Person gehören dem Chef
  }
  return true;
}

/**
 * Alle sichtbaren Einträge eines Tages (für Monat, Woche, Liste, Tagesdetail).
 * kind: hol | school | duty | abs | bday | event
 */
function collect(state, iso, ph, F, p) {
  const info = E.dayInfo(state, iso);
  const items = [];
  if (F.note && info.note) items.push({ kind: 'note', label: info.note });
  const marks = F.mark ? marksOn(state, iso, ph, p) : [];
  const markOf = new Map(marks.map((x) => [x.staff.id, x.mark]));
  if (F.hol) for (const x of info.holidays) items.push({ kind: 'hol', sub: x.kind, label: x.name, closed: x.closed });
  if (F.school && info.school) items.push({ kind: 'school', label: info.school.name || 'Schulferien', school: info.school });
  if (F.duty) {
    for (const d of info.duties) {
      if (ph !== 'all' && d.pharmacyId && d.pharmacyId !== ph) continue;
      if (p && d.apoId !== p && d.ptaId !== p && d.driverId !== p) continue;
      const apo = E.getStaff(state, d.apoId), pta = E.getStaff(state, d.ptaId), drv = E.getStaff(state, d.driverId);
      const type = (state.settings.dutyTypes || []).find((t) => t.id === d.typeId);
      items.push({ kind: 'duty', label: 'Notdienst' + (apo ? ' ' + shortName(apo) : ''), duty: d, type, apo, pta, drv,
        detail: [type?.label, apo && 'Apo: ' + apo.name, pta && 'PTA: ' + pta.name, drv && 'Fahrer: ' + drv.name, d.note].filter(Boolean).join(' · ') });
    }
  }
  if (F.abs) {
    const s = E.staffingDay(state, iso, ph);
    for (const a of [...s.absent, ...s.requests]) {
      if (p && a.staff.id !== p) continue;
      items.push({ kind: 'abs', staff: a.staff, code: a.status.code, def: a.status.codeDef, request: a.status.request, mark: markOf.get(a.staff.id) || null,
        label: `${shortName(a.staff)} ${a.status.codeDef?.label || a.status.code}` });
      markOf.delete(a.staff.id);
    }
  }
  // Markierte Personen ohne eigenen Abwesenheits-Chip
  for (const x of marks) if (markOf.has(x.staff.id)) items.push({ kind: 'mark', staff: x.staff, mark: x.mark, label: `${shortName(x.staff)} – ${x.mark.label || 'Markierung'}` });
  if (F.bday) for (const b of info.birthdays) items.push({ kind: 'bday', label: b.name + (b.age ? ` (${b.age})` : ''), b });
  for (const ev of info.events) {
    if (!eventVisible(state, ev, F, p)) continue;
    if (ph !== 'all' && ev.pharmacyId && ev.pharmacyId !== ph) continue;
    items.push({ kind: 'event', ev, time: ev.time || '', label: ev.title || '(ohne Titel)' });
  }
  return items;
}

/** Schlimmster Status der Kennzahlen eines Halbtags */
function halfStatus(s, half) {
  let worst = 'none';
  const metrics = METRICS.filter((m) => m.half === half);
  for (const m of metrics) {
    const st = s.metrics[m.id].status;
    if ((E.STATUS_ORDER[st] ?? 0) > (E.STATUS_ORDER[worst] ?? 0)) worst = st;
  }
  if (s.closed) worst = 'closed';
  return worst;
}

/**
 * Zusammenhängende Abwesenheiten einer Person (z. B. Urlaub 13.07.–24.07.).
 * Sonntage, Feiertage und Tage ohne geplante Schicht dazwischen unterbrechen nicht.
 * pred(def) entscheidet, welche Kürzel zählen (Standard: alle Abwesenheiten inkl. Anfragen).
 */
export function absenceRuns(state, st, from, to, pred = (def) => !!def?.absent) {
  const ent = state.entries?.[st.id] || {};
  const days = Object.keys(ent).filter((iso) => iso >= from && iso <= to && ent[iso]?.code && pred(E.getCode(state, ent[iso].code))).sort();
  const groupKey = (def) => (def.request ? 'req' : def.vacation || def.id === 'ul' ? 'vac' : def.sick ? 'sick' : 'x_' + def.id);
  const groupLabel = { req: 'Urlaubsanfrage', vac: 'Urlaub', sick: 'Krank' };
  const bridge = (a, b) => {
    let x = D.addDays(a, 1), guard = 0;
    while (x < b && guard++ < 60) {
      if (ent[x]?.code) return false;
      const free = D.weekday(x) === 6 || E.isClosedHoliday(state, x) || !E.plannedCode(state, st, x);
      if (!free) return false;
      x = D.addDays(x, 1);
    }
    return guard < 60;
  };
  const runs = [];
  let cur = null;
  for (const iso of days) {
    const def = E.getCode(state, ent[iso].code);
    const key = groupKey(def);
    const value = def.vacation || def.sick || (def.absent === 'full' ? 1 : 0.5);
    if (cur && cur.key === key && bridge(cur.end, iso)) {
      cur.end = iso; cur.days.push(iso); cur.value += value;
      if (cur.codes.indexOf(def.id) < 0) cur.codes.push(def.id);
    } else {
      cur = { staff: st, key, def, label: groupLabel[key] || def.label, start: iso, end: iso, days: [iso], value, codes: [def.id] };
      runs.push(cur);
    }
  }
  return runs;
}

function rangeText(a, b) {
  if (a === b) return D.fmt(a, { weekday: true });
  const ya = D.ymd(a).y, yb = D.ymd(b).y;
  return ya === yb ? `${D.fmt(a, { short: true })}–${D.fmt(b)}` : `${D.fmt(a)}–${D.fmt(b)}`;
}

function codeStyle(def) {
  return def ? { background: def.color, color: def.text || '#000' } : {};
}

// ---------- Tagesinfo & Markierungen ----------
const NOTE_MAX = 300;

/** Markierte Personen eines Tages → [{staff, mark:{id,color,label}}] */
export function marksOn(state, iso, ph = 'all', p = '') {
  const out = [];
  for (const st of E.staffList(state, { pharmacyId: ph })) {
    if (p && st.id !== p) continue;
    const m = E.markFor(state, st.id, iso);
    if (m) out.push({ staff: st, mark: m });
  }
  return out;
}

/** Kleiner Farbpunkt einer Markierung (mit Tooltip) */
export function markDot(mark, who = '') {
  const t = (who ? who + ': ' : '') + (mark.label || 'Markierung');
  return h('i.cal-mark', { style: { background: mark.color }, title: t, 'aria-label': 'Markierung ' + t, role: 'img' });
}

/** Tagesinfo speichern (leerer Text = löschen) */
export function saveDayNote(store, iso, text) {
  const t = String(text || '').trim().slice(0, NOTE_MAX);
  store.update((d) => { d.dayNotes ||= {}; if (t) d.dayNotes[iso] = t; else delete d.dayNotes[iso]; }, t ? 'Tagesinfo gespeichert' : 'Tagesinfo gelöscht');
  toast(t ? 'Tagesinfo gespeichert.' : 'Tagesinfo gelöscht.', { type: 'success', timeout: 1800 });
}

/** Eigener kleiner Editor (falls common.editDayNote nicht vorhanden ist) */
function localDayNoteEditor(state, store, iso) {
  const cur = state.dayNotes?.[iso] || '';
  const ta = h('textarea.input.cal-notearea', { rows: 3, maxlength: String(NOTE_MAX), autofocus: true, placeholder: 'z. B. Inventur, Lieferung kommt später, Chef ab 14 Uhr weg …' }, cur);
  return modal({
    title: 'Tagesinfo · ' + D.fmt(iso, { long: true }),
    body: h('div.stack', field('Kurze Info zu diesem Tag (für alle sichtbar)', ta, `höchstens ${NOTE_MAX} Zeichen · Strg+Enter speichert`)),
    actions: [
      ...(cur ? [{ label: 'Löschen', kind: 'danger', onClick: () => saveDayNote(store, iso, '') }] : []),
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Speichern', kind: 'primary', onClick: () => { if (ta.value.trim() !== cur) saveDayNote(store, iso, ta.value); } },
    ],
  });
}

/** Tagesinfo bearbeiten – nutzt den gemeinsamen Editor, wenn vorhanden */
export function editDayNote(ctx, iso, anchor) {
  const state = ctx.store?.get?.() || ctx.state;
  return (C.editDayNote || localDayNoteEditor)(state, ctx.store, iso, anchor);
}

// ---------- Ansicht ----------
export default {
  id: 'kalender',
  title: 'Kalender',
  icon: '📆',
  render(root, ctx) {
    const state = ctx.state;
    const view = VIEWS.some((v) => v.id === ctx.params.view) ? ctx.params.view : 'month';
    const d = currentDate(ctx);
    const F = readFilters(ctx.params);
    const p = state.staff.some((s) => s.id === ctx.params.p) ? ctx.params.p : '';
    const ph = ctx.pharmacyId;
    const env = { ctx, state, view, d, F, p, ph };

    const setD = (nd) => {
      const ny = D.ymd(nd).y;
      ctx.setParams({ d: nd });
      if (ny !== ctx.year) ctx.setYear(ny);
    };
    const step = (dir) => {
      if (view === 'month') return D.addMonths(D.makeISO(D.ymd(d).y, D.ymd(d).m, 1), dir);
      if (view === 'week') return D.addDays(d, 7 * dir);
      if (view === 'year') return D.makeISO(D.ymd(d).y + dir, D.ymd(d).m, 1);
      return D.addDays(d, 30 * dir);
    };
    env.setD = setD;
    live = { go: (dir) => setD(step(dir)), today: () => setD(D.today()) };

    root.classList.add('cal-root');
    root.append(toolbar(env, step), filterBar(env));
    const body = h('div.cal-body');
    root.append(body);
    if (view === 'month') body.append(monthView(env));
    else if (view === 'week') body.append(weekView(env));
    else if (view === 'year') body.append(yearView(env));
    else body.append(agendaView(env));
    root.append(legend(env));
  },
};

function titleFor(view, d) {
  const { y, m } = D.ymd(d);
  if (view === 'month') return `${D.MONTHS[m - 1]} ${y}`;
  if (view === 'week') {
    const mo = D.mondayOf(d), su = D.addDays(mo, 6);
    return `KW ${D.isoWeek(mo)} · ${rangeText(mo, su)}`;
  }
  if (view === 'year') return String(y);
  return 'Ab ' + D.fmt(d, { long: true });
}

function toolbar(env, step) {
  const { ctx, view, d, setD } = env;
  return h('div.cal-toolbar',
    h('div.cal-nav',
      h('button.icon-btn.cal-arrow', { 'aria-label': 'Zurück', title: 'Zurück (←)', onclick: () => setD(step(-1)) }, '‹'),
      h('button.btn.btn-small', { title: 'Zu heute springen (H)', onclick: () => setD(D.today()) }, 'Heute'),
      h('button.icon-btn.cal-arrow', { 'aria-label': 'Weiter', title: 'Weiter (→)', onclick: () => setD(step(1)) }, '›'),
      h('h1.cal-title', titleFor(view, d)),
      h('input.input.input-compact.cal-jump', { type: 'date', value: d, title: 'Zu Datum springen', 'aria-label': 'Zu Datum springen',
        onchange: (e) => { if (e.target.value) setD(e.target.value); } })),
    h('div.cal-tools',
      h('div.btn-group', { role: 'group', 'aria-label': 'Ansicht' }, VIEWS.map((v) => h('button.btn.btn-small', {
        'aria-pressed': String(v.id === view), onclick: () => ctx.setParams({ view: v.id }),
      }, v.label))),
      h('button.btn.btn-small.btn-primary', { onclick: () => openEventDialog(ctx, null, { date: d }) }, '+ Termin'),
      h('button.btn.btn-small', { onclick: () => openAbsenceDialog(ctx, { from: d, staffId: env.p }) }, '+ Abwesenheit'),
      h('button.btn.btn-small', { title: `Kurze Info zum ${D.fmt(d)} (gewähltes Datum)`, onclick: (e) => editDayNote(ctx, d, e.currentTarget) }, '+ Tagesinfo'),
      h('button.btn.btn-small', { title: 'Termine, Notdienste und Feiertage für Outlook / Handy', onclick: () => openIcsDialog(ctx, D.ymd(d).y) }, '⤓ iCal')));
}

function filterBar(env) {
  const { ctx, state, F, p } = env;
  const owner = ownerOf(state);
  const toggle = (id, on) => {
    const off = FILTERS.filter((f) => (f.id === id ? !on : !F[f.id])).map((f) => f.id);
    ctx.setParams({ aus: off.join(',') });
  };
  const people = E.staffList(state, { pharmacyId: env.ph });
  return h('div.cal-filters', { role: 'group', 'aria-label': 'Filter' },
    FILTERS.map((f) => h('label.check.cal-filter', h('input', { type: 'checkbox', checked: F[f.id], onchange: (e) => toggle(f.id, e.target.checked) }),
      h('i.cal-sw.' + f.sw, { 'aria-hidden': 'true' }), h('span', f.label))),
    h('span.grow'),
    owner ? h('button.btn.btn-small' + (p === owner.id ? '.active' : ''), {
      'aria-pressed': String(p === owner.id), title: 'Nur deine eigenen Termine, Dienste und Abwesenheiten',
      onclick: () => ctx.setParams({ p: p === owner.id ? '' : owner.id }),
    }, 'Nur meine') : null,
    select([{ value: '', label: 'Alle Personen' }, ...people.map((s) => ({ value: s.id, label: s.name + (s.isOwner ? ' (ich)' : '') }))], p,
      { class: 'input-compact cal-personsel', 'aria-label': 'Person', onchange: (e) => ctx.setParams({ p: e.target.value }) }));
}

function legend(env) {
  const item = (cls, text) => h('span.cal-legend-item', h('i.cal-dot.' + cls), text);
  return h('div.cal-legend',
    h('strong', 'Ampel: '),
    item('st-under', 'rot = unterbesetzt'),
    item('st-relaxed', 'orange = unterbesetzt in den Ferien (erlaubt)'),
    item('st-ok', 'gelb = genau besetzt (kein Puffer)'),
    item('st-over', 'grün = Puffer'),
    env.view !== 'year' ? h('span.muted', ' · Tastatur: ← → blättern, H = heute') : null);
}

// ---------- Monat ----------
function itemNode(env, it, iso, { compact = true } = {}) {
  const { ctx } = env;
  if (it.kind === 'event') {
    const ev = it.ev;
    return h('button.cal-chip.cal-ev.cat-' + catOf(ev), {
      type: 'button',
      title: [ev.time ? ev.time + (ev.endTime ? '–' + ev.endTime : '') : 'ganztägig', ev.title, ev.note].filter(Boolean).join(' · '),
      onclick: (e) => { e.stopPropagation(); openEventDialog(ctx, ev, { date: iso }); },
    }, it.time ? h('b.cal-time', it.time) : null, isPrivateEv(ev) ? '🔒 ' : '', (ev.repeat && ev.repeat !== 'none') ? '↻ ' : '', it.label);
  }
  if (it.kind === 'abs') {
    return h('span.cal-chip.cal-abs' + (it.request ? '.is-request' : ''), { style: codeStyle(it.def), title: `${it.staff.name}: ${it.def?.label || it.code}${it.request ? ' (noch nicht genehmigt)' : ''}${it.mark ? ' · Markierung: ' + (it.mark.label || '') : ''}` },
      it.mark ? markDot(it.mark, it.staff.name) : null, h('b', shortName(it.staff)), ' ', compact ? (it.def?.label || it.code) : (it.def?.label || it.code));
  }
  if (it.kind === 'mark') {
    return h('span.cal-markpill', { title: `${it.staff.name}: ${it.mark.label || 'Markierung'}` }, markDot(it.mark, it.staff.name), shortName(it.staff));
  }
  if (it.kind === 'note') {
    return h('button.cal-note', { type: 'button', title: 'Tagesinfo: ' + it.label + ' (Klick zum Bearbeiten)',
      onclick: (e) => { e.stopPropagation(); editDayNote(ctx, iso, e.currentTarget); } }, h('span.cal-note-ic', { 'aria-hidden': 'true' }, '📝'), h('span.cal-note-tx', it.label));
  }
  if (it.kind === 'duty') {
    const style = it.apo?.color ? { borderLeftColor: it.apo.color } : null;
    return h('span.cal-chip.cal-duty', { title: it.detail, style }, '🌙 ', it.label);
  }
  if (it.kind === 'bday') return h('span.cal-chip.cal-bday', { title: it.b.wishes ? 'Wunsch: ' + it.b.wishes : it.label }, '🎂 ', it.label);
  if (it.kind === 'hol') return h('span.cal-chip.cal-hol.' + (it.sub === 'gesetzlich' ? 'is-legal' : 'is-custom'), it.label);
  if (it.kind === 'school') return h('span.cal-chip.cal-school', '🎒 ', it.label);
  return h('span.cal-chip', it.label);
}

function shiftLine(env, iso, s) {
  const { state, p } = env;
  if (p) {
    const st = E.getStaff(state, p);
    if (!st) return null;
    const ds = E.dayStatus(state, st, iso);
    const txt = ds.vm && ds.nm ? 'ganztags' : ds.vm ? 'vormittags' : ds.nm ? 'nachmittags' : '';
    return txt ? h('div.cal-shift', h('span.cal-shift-me', '🕘 ' + txt)) : null;
  }
  if (s.closed) return null;
  const parts = [];
  for (const [id, lab] of [['vm', 'VM'], ['nm', 'NM']]) {
    const m = s.metrics[id];
    if (m.status === 'none' || m.status === 'closed') continue;
    parts.push(h('span.metric.status-' + halfStatus(s, id), { title: `${lab === 'VM' ? 'Vormittag' : 'Nachmittag'}: Ist ${m.ist} / Soll ${m.soll}` }, `${lab} ${m.ist}/${m.soll}`));
  }
  return parts.length ? h('div.cal-shift', parts) : null;
}

function statusDot(s) {
  if (!['under', 'relaxed', 'ok', 'over'].includes(s.status)) return null;
  const t = E.STATUS_LABEL[s.status] + (s.riskIfApproved ? ' – knapp, wenn Anfragen genehmigt werden' : '');
  return h('i.cal-dot.st-' + s.status + (s.riskIfApproved ? '.is-risk' : ''), { title: t, 'aria-label': t, role: 'img' });
}

function monthView(env) {
  const { state, d } = env;
  const { y, m } = D.ymd(d);
  const first = D.makeISO(y, m, 1);
  const start = D.mondayOf(first);
  const last = D.makeISO(y, m, D.daysInMonth(y, m - 1));
  const end = D.addDays(D.mondayOf(last), 6);
  const today = D.today();
  const grid = h('div.cal-month', { role: 'grid', 'aria-label': `${D.MONTHS[m - 1]} ${y}` },
    h('div.cal-mhead', { role: 'row' }, h('div.cal-kw-h', 'KW'), D.WEEKDAYS_SHORT.map((w, i) => h('div.cal-wd' + (i === 6 ? '.is-sun' : ''), { role: 'columnheader' }, w))));
  for (let wk = start; wk <= end; wk = D.addDays(wk, 7)) {
    const row = h('div.cal-mrow', { role: 'row' },
      h('button.cal-kw', { type: 'button', title: 'Wochenansicht öffnen', onclick: () => env.ctx.setParams({ view: 'week', d: wk }) }, String(D.isoWeek(wk))));
    for (let i = 0; i < 7; i++) {
      const iso = D.addDays(wk, i);
      row.append(monthCell(env, iso, iso.slice(0, 7) === first.slice(0, 7), today));
    }
    grid.append(row);
  }
  const note = state.monthNotes?.[first.slice(0, 7)];
  return h('div', note ? h('div.cal-monthnote', h('strong', '📝 Monatsnotiz: '), note) : null, grid);
}

function monthCell(env, iso, inMonth, today) {
  const { state, F, ph } = env;
  const s = E.staffingDay(state, iso, ph);
  const info = E.dayInfo(state, iso);
  const items = collect(state, iso, ph, F, env.p);
  const hol = items.filter((x) => x.kind === 'hol');
  const note = items.find((x) => x.kind === 'note');
  const markItems = items.filter((x) => x.kind === 'mark');
  const rest = items.filter((x) => !['hol', 'school', 'note', 'mark'].includes(x.kind));
  const cls = ['cal-day'];
  if (!inMonth) cls.push('is-out');
  if (iso === today) cls.push('is-today');
  if (D.weekday(iso) === 6) cls.push('is-sun');
  if (F.hol && info.holidays.some((x) => x.kind === 'gesetzlich')) cls.push('is-hol');
  else if (F.hol && info.holidays.length) cls.push('is-custom');
  if (F.school && info.school) cls.push('is-school');
  if (s.status === 'under') cls.push('is-under');
  const shown = rest.slice(0, MAX_ITEMS);
  const more = rest.length - shown.length;
  const { d } = D.ymd(iso);
  const label = `${D.fmt(iso, { long: true })}${hol.length ? ', ' + hol.map((x) => x.label).join(', ') : ''}${note ? ', Tagesinfo: ' + note.label : ''}${rest.length ? `, ${rest.length} Einträge` : ''}${markItems.length ? `, ${markItems.length} Markierungen` : ''}`;
  if (note) cls.push('has-note');
  return h('div.' + cls.join('.'), {
    role: 'gridcell', tabindex: '0', 'aria-label': label,
    onclick: () => openDay(env.ctx, iso),
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDay(env.ctx, iso); } },
  },
    h('div.cal-dhead',
      h('span.cal-dnum', d === 1 && !inMonth ? `${d}. ${D.MONTHS_SHORT[D.ymd(iso).m - 1]}` : String(d)),
      statusDot(s),
      hol.length ? h('span.cal-holname.' + (hol.some((x) => x.sub === 'gesetzlich') ? 'is-legal' : 'is-custom'), { title: hol.map((x) => x.label).join(', ') }, hol.map((x) => x.label).join(' · ')) : null,
      F.school && info.school && (iso === info.school.start || D.ymd(iso).d === 1 || D.weekday(iso) === 0)
        ? h('span.cal-schooltag', { title: info.school.name || 'Schulferien' }, 'Ferien') : null),
    note ? itemNode(env, note, iso) : null,
    F.shift ? shiftLine(env, iso, s) : null,
    markItems.length ? h('div.cal-marks', markItems.map((it) => itemNode(env, it, iso))) : null,
    h('div.cal-items', shown.map((it) => itemNode(env, it, iso))),
    more > 0 ? h('button.cal-more', { type: 'button', onclick: (e) => { e.stopPropagation(); openDay(env.ctx, iso); } }, `+${more} weitere`) : null);
}

// ---------- Woche ----------
function weekView(env) {
  const { ctx, state, d, F, ph, p } = env;
  const mo = D.mondayOf(d);
  const days = Array.from({ length: 7 }, (_, i) => D.addDays(mo, i));
  const today = D.today();
  const roleOrder = new Map(state.roles.map((r, i) => [r.id, i]));
  const grid = h('div.cal-week', { role: 'table', 'aria-label': titleFor('week', d) });

  // Kopf
  grid.append(h('div.cal-wlabel.cal-wcorner', ''));
  for (const iso of days) {
    const s = E.staffingDay(state, iso, ph);
    grid.append(h('button.cal-whead' + (iso === today ? '.is-today' : '') + (D.weekday(iso) === 6 ? '.is-sun' : ''), {
      type: 'button', title: 'Tagesdetails', onclick: () => openDay(ctx, iso),
    }, h('span.cal-wday', D.WEEKDAYS_SHORT[D.weekday(iso)]), h('span.cal-wdate', D.fmt(iso, { short: true })),
    ['under', 'relaxed', 'ok', 'over'].includes(s.status) ? statusBadge(s.status, s.status === 'under' ? 'zu wenig' : s.status === 'relaxed' ? 'Ferien' : s.status === 'ok' ? 'genau' : 'Puffer')
      : s.closed ? h('span.status-badge.status-closed', 'geschlossen') : null));
  }

  // Ganztägig
  grid.append(h('div.cal-wlabel', 'Ganztägig'));
  for (const iso of days) {
    const s = E.staffingDay(state, iso, ph);
    const presentIds = F.shift && !s.closed ? new Set([...s.present.vm, ...s.present.nm].map((x) => x.id)) : new Set();
    const items = collect(state, iso, ph, F, p).filter((x) => (x.kind !== 'event' || !x.time) && !(x.kind === 'mark' && presentIds.has(x.staff.id)));
    const note = items.find((x) => x.kind === 'note');
    const marks = items.filter((x) => x.kind === 'mark');
    const rest = items.filter((x) => x.kind !== 'note' && x.kind !== 'mark');
    grid.append(h('div.cal-wcell.cal-wallday' + (D.weekday(iso) === 6 ? '.is-sun' : ''),
      note ? itemNode(env, note, iso) : null,
      marks.length ? h('div.cal-marks', marks.map((it) => itemNode(env, it, iso))) : null,
      rest.map((it) => itemNode(env, it, iso))));
  }

  // Vormittag / Nachmittag
  for (const [half, lab] of [['vm', 'Vormittag'], ['nm', 'Nachmittag']]) {
    grid.append(h('div.cal-wlabel', lab));
    for (const iso of days) {
      const s = E.staffingDay(state, iso, ph);
      const cell = h('div.cal-wcell.cal-whalf' + (D.weekday(iso) === 6 ? '.is-sun' : ''));
      if (!F.shift) { grid.append(cell); continue; }
      const hs = halfStatus(s, half);
      if (s.closed) cell.append(h('span.muted', 'geschlossen'));
      else {
        const mT = s.metrics[half];
        const mA = s.metrics[half === 'vm' ? 'vApo' : 'nApo'];
        const mP = s.metrics[half === 'vm' ? 'vPta' : 'nPta'];
        if (mT.status !== 'none') {
          cell.classList.add('half-' + hs);
          cell.append(h('div.cal-halfhead',
            h('span.metric.status-' + hs, { title: `${lab}: Ist ${mT.ist} / Soll ${mT.soll} – ${E.STATUS_LABEL[hs]}` }, `${mT.ist}/${mT.soll}`),
            mA.status !== 'none' ? h('span.metric.status-' + mA.status, { title: 'Apotheker Ist/Soll' }, `Apo ${mA.ist}/${mA.soll}`) : null,
            mP.status !== 'none' ? h('span.metric.status-' + mP.status, { title: 'PTA/PKA Ist/Soll' }, `PTA ${mP.ist}/${mP.soll}`) : null));
        }
        const list = s.present[half].slice().sort((a, b) => (roleOrder.get(a.roleId) ?? 99) - (roleOrder.get(b.roleId) ?? 99));
        cell.append(h('div.cal-people', list.map((st) => {
          const role = E.getRole(state, st.roleId);
          const mk = F.mark ? E.markFor(state, st.id, iso) : null;
          return h('span.cal-person' + (p === st.id ? '.is-me' : ''), { title: `${st.name} – ${role?.name || ''}${mk ? ' · Markierung: ' + (mk.label || '') : ''}`, style: { borderLeftColor: role?.color || 'var(--border-strong)' } },
            mk ? markDot(mk, st.name) : null, shortName(st), h('small', role?.short || ''));
        })));
        if (!list.length && mT.status === 'none') cell.append(h('span.muted', '–'));
      }
      grid.append(cell);
    }
  }

  // Termine mit Uhrzeit
  grid.append(h('div.cal-wlabel', 'Termine'));
  for (const iso of days) {
    const items = collect(state, iso, ph, F, p).filter((x) => x.kind === 'event' && x.time);
    grid.append(h('div.cal-wcell.cal-wevents' + (D.weekday(iso) === 6 ? '.is-sun' : ''), {
      title: 'Klick auf eine freie Stelle: Termin anlegen',
      onclick: (e) => { if (e.target === e.currentTarget) openEventDialog(ctx, null, { date: iso }); },
    }, items.map((it) => itemNode(env, it, iso)),
    h('button.cal-add', { type: 'button', 'aria-label': 'Termin am ' + D.fmt(iso) + ' anlegen', onclick: () => openEventDialog(ctx, null, { date: iso }) }, '+')));
  }

  const roles = state.roles.filter((r) => state.staff.some((s) => s.roleId === r.id));
  return h('div',
    h('div.cal-week-wrap', grid),
    h('div.cal-rolelegend', h('strong', 'Rollen: '), roles.map((r) => h('span.cal-person', { style: { borderLeftColor: r.color } }, r.name))));
}

// ---------- Jahr ----------
function yearView(env) {
  const { ctx, state, d, ph, F } = env;
  const y = D.ymd(d).y;
  const today = D.today();
  const count = { under: 0, relaxed: 0, ok: 0, over: 0, closed: 0 };
  const wrap = h('div.cal-year');
  for (let m = 1; m <= 12; m++) {
    const first = D.makeISO(y, m, 1);
    const lead = D.weekday(first);
    const cells = [];
    let under = 0;
    for (let i = 0; i < lead; i++) cells.push(h('span.cal-ycell.is-empty'));
    for (const iso of D.monthDays(y, m - 1)) {
      const s = E.staffingDay(state, iso, ph);
      const info = E.dayInfo(state, iso);
      if (count[s.status] !== undefined) count[s.status]++;
      if (s.status === 'under') under++;
      const cls = ['cal-ycell', 'y-' + s.status];
      if (iso === today) cls.push('is-today');
      if (D.weekday(iso) === 6) cls.push('is-sun');
      if (info.holidays.some((x) => x.kind === 'gesetzlich')) cls.push('is-hol');
      else if (info.holidays.length) cls.push('is-custom');
      if (info.school) cls.push('is-school');
      if (info.duties.length) cls.push('is-duty');
      if (info.events.length || info.birthdays.length) cls.push('has-ev');
      const hasNote = F.note && !!info.note;
      if (hasNote) cls.push('has-note');
      const tip = [D.fmt(iso, { weekday: true }), E.STATUS_LABEL[s.status], hasNote ? '📝 ' + info.note : '', ...info.holidays.map((x) => x.name), info.school ? 'Ferien: ' + (info.school.name || '') : '',
        info.duties.length ? 'Notdienst' : '', ...info.birthdays.map((b) => '🎂 ' + b.name), ...info.events.map((e) => (e.time ? e.time + ' ' : '') + e.title)].filter(Boolean).join('\n');
      cells.push(h('button.' + cls.join('.'), { type: 'button', title: tip, 'aria-label': tip.replace(/\n/g, ', '),
        onclick: () => ctx.setParams({ view: 'month', d: iso }) }, String(D.ymd(iso).d), hasNote ? h('i.cal-ynote', { 'aria-hidden': 'true' }) : null));
    }
    wrap.append(h('section.cal-ymonth' + (today.slice(0, 7) === first.slice(0, 7) ? '.is-current' : ''),
      h('button.cal-ytitle', { type: 'button', onclick: () => ctx.setParams({ view: 'month', d: first }) },
        D.MONTHS[m - 1], under ? h('span.cal-yunder', { title: `${under} unterbesetzte Tage` }, `${under}× rot`) : null),
      h('div.cal-ygrid', D.WEEKDAYS_SHORT.map((w) => h('span.cal-ywd', w[0])), cells)));
  }
  return h('div',
    h('div.stats.cal-ystats',
      h('div.stat.stat-bad', h('div.stat-value', String(count.under)), h('div.stat-label', 'Tage unterbesetzt')),
      h('div.stat.stat-warn', h('div.stat-value', String(count.relaxed)), h('div.stat-label', 'unterbesetzt in Ferien (erlaubt)')),
      h('div.stat', h('div.stat-value.cal-yok', String(count.ok)), h('div.stat-label', 'genau besetzt (kein Puffer)')),
      h('div.stat.stat-good', h('div.stat-value', String(count.over)), h('div.stat-label', 'mit Puffer'))),
    wrap,
    h('div.cal-ylegend',
      h('span', h('i.cal-ycell.is-hol.y-none', '1'), ' gesetzlicher Feiertag'),
      h('span', h('i.cal-ycell.is-custom.y-none', '1'), ' Brauchtum'),
      h('span', h('i.cal-ycell.is-school.y-none', '1'), ' Schulferien'),
      h('span', h('i.cal-ycell.is-duty.y-none', '1'), ' Notdienst'),
      h('span', h('i.cal-ycell.has-ev.y-none', '1'), ' Termin/Geburtstag'),
      h('span', h('i.cal-ycell.y-none', '1', h('i.cal-ynote')), ' Tagesinfo')));
}

// ---------- Liste ----------
function agendaView(env) {
  const { ctx, state, d, F, ph, p } = env;
  const n = Math.min(400, Math.max(7, Number(ctx.params.n) || 42));
  const from = d, to = D.addDays(d, n - 1);
  const today = D.today();
  // Abwesenheiten als Zeiträume statt Tag für Tag
  const runsByStart = new Map();
  if (F.abs) {
    for (const st of E.staffList(state, { pharmacyId: ph })) {
      if (p && st.id !== p) continue;
      for (const r of absenceRuns(state, st, D.addDays(from, -90), to)) {
        if (r.end < from) continue;
        const key = r.start < from ? from : r.start;
        if (!runsByStart.has(key)) runsByStart.set(key, []);
        runsByStart.get(key).push(r);
      }
    }
  }
  const groups = [];
  for (const iso of D.range(from, to)) {
    const items = collect(state, iso, ph, { ...F, abs: false }, p).filter((x) => x.kind !== 'school' || x.school.start === iso || iso === from);
    const runs = runsByStart.get(iso) || [];
    if (!items.length && !runs.length) continue;
    const rows = [];
    for (const it of items) {
      if (it.kind === 'event') {
        const ev = it.ev;
        rows.push(h('button.cal-arow', { type: 'button', onclick: () => openEventDialog(ctx, ev, { date: iso }) },
          h('span.cal-atime', ev.time ? ev.time + (ev.endTime ? '–' + ev.endTime : '') : 'ganztägig'),
          h('i.cal-sw.sw-' + catOf(ev)),
          h('span.cal-atitle', isPrivateEv(ev) ? '🔒 ' : '', ev.title || '(ohne Titel)', ev.repeat && ev.repeat !== 'none' ? h('small', ' ↻ ' + REPEATS.find((r) => r.value === ev.repeat)?.label) : null),
          h('span.cal-asub', [CATEGORIES.find((c) => c.id === catOf(ev))?.label, E.getStaff(state, ev.staffId)?.name, ev.note].filter(Boolean).join(' · '))));
      } else if (it.kind === 'note') {
        rows.push(h('button.cal-arow.k-note', { type: 'button', title: 'Tagesinfo bearbeiten', onclick: (e) => editDayNote(ctx, iso, e.currentTarget) },
          h('span.cal-atime', 'Tagesinfo'), h('span.cal-aicon', '📝'), h('span.cal-atitle.cal-anote', it.label), h('span.cal-asub', 'Klick zum Bearbeiten')));
      } else if (it.kind === 'mark') {
        rows.push(h('div.cal-arow.k-mark', h('span.cal-atime', 'Markierung'), h('span.cal-aicon', markDot(it.mark, it.staff.name)),
          h('span.cal-atitle', it.staff.name), h('span.cal-asub', it.mark.label || '')));
      } else {
        const icon = { hol: it.sub === 'gesetzlich' ? '🎌' : '🎭', school: '🎒', duty: '🌙', bday: '🎂' }[it.kind] || '•';
        const sub = it.kind === 'hol' ? (it.sub === 'gesetzlich' ? 'gesetzlicher Feiertag' : 'Brauchtum') : it.kind === 'school' ? `Schulferien bis ${D.fmt(it.school.end || it.school.start)}`
          : it.kind === 'duty' ? it.detail : it.kind === 'bday' ? (it.b.wishes ? 'Wunsch: ' + it.b.wishes : it.b.note || '') : '';
        rows.push(h('div.cal-arow.k-' + it.kind, h('span.cal-atime', 'ganztägig'), h('span.cal-aicon', icon), h('span.cal-atitle', it.label), h('span.cal-asub', sub)));
      }
    }
    for (const r of runs) {
      rows.push(h('div.cal-arow.k-abs', h('span.cal-atime', r.start === r.end ? '1 Tag' : `${num(r.value)} Tage`),
        h('span.cal-chip.cal-abs', { style: codeStyle(r.def) }, r.def.id),
        h('span.cal-atitle', `${r.staff.name}: ${r.label}`),
        h('span.cal-asub', (r.start < from ? 'seit ' : '') + rangeText(r.start, r.end))));
    }
    const rel = iso === today ? 'heute' : iso === D.addDays(today, 1) ? 'morgen' : '';
    groups.push(h('section.cal-agroup' + (iso === today ? '.is-today' : ''),
      h('h3.cal-adate', h('button.cal-adate-btn', { type: 'button', onclick: () => openDay(ctx, iso) }, D.fmt(iso, { long: true })), rel ? h('span.pill', rel) : null),
      rows));
  }
  return h('div.cal-agenda',
    groups.length ? groups : h('div.empty-hint', h('p', `Keine Einträge zwischen ${D.fmt(from)} und ${D.fmt(to)}.`),
      h('button.btn.btn-primary', { onclick: () => openEventDialog(ctx, null, { date: from }) }, '+ Termin anlegen')),
    h('div.cal-amore', h('button.btn', { onclick: () => ctx.setParams({ n: String(n + 42) }) }, `Weitere 6 Wochen anzeigen (bis ${D.fmt(D.addDays(to, 42))})`)));
}

// ---------- Tagesdetail ----------
export function openDay(ctx, iso) {
  const state = ctx.state;
  const F = readFilters({});
  const items = collect(state, iso, ctx.pharmacyId, F, '');
  const info = E.dayInfo(state, iso);
  modal({
    title: D.fmt(iso, { long: true }),
    wide: true,
    body: (close) => {
      const later = (fn) => { close(); setTimeout(fn, 170); };
      const evs = items.filter((x) => x.kind === 'event');
      const absItems = items.filter((x) => x.kind === 'abs');
      const other = items.filter((x) => x.kind === 'duty' || x.kind === 'bday');
      const marks = marksOn(state, iso, ctx.pharmacyId);
      return h('div.cal-daymodal',
        h('div.cal-daymodal-left', dayDetails(state, iso, ctx.pharmacyId)),
        h('div.cal-daymodal-right',
          dayNoteSection(ctx, state, iso),
          marks.length ? [h('h3', 'Markierungen'), h('ul.cal-dlist.cal-dmarks', marks.map((x) => h('li', markDot(x.mark, x.staff.name), ' ', h('b', x.staff.name), ' – ', x.mark.label || 'Markierung')))] : null,
          h('h3', 'Termine'),
          evs.length ? h('ul.cal-dlist', evs.map((it) => h('li',
            h('button.cal-dl-btn', { type: 'button', onclick: () => later(() => openEventDialog(ctx, it.ev, { date: iso })) },
              h('i.cal-sw.sw-' + catOf(it.ev)), h('b', it.ev.time ? it.ev.time + (it.ev.endTime ? '–' + it.ev.endTime : '') + ' ' : ''),
              isPrivateEv(it.ev) ? '🔒 ' : '', it.label, it.ev.repeat && it.ev.repeat !== 'none' ? ' ↻' : '', h('span.muted', ' – bearbeiten'))))) : h('p.muted', 'Keine Termine.'),
          absItems.length ? [h('h3', 'Abwesend'), h('ul.cal-dlist', absItems.map((it) => h('li', h('span.cal-chip.cal-abs', { style: codeStyle(it.def) }, it.code), ' ', it.staff.name, ' – ', it.def?.label || '', it.request ? h('em.muted', ' (Anfrage)') : null)))] : null,
          other.length ? [h('h3', 'Außerdem'), h('ul.cal-dlist', other.map((it) => h('li', it.kind === 'duty' ? ['🌙 Notdienst: ', it.detail] : ['🎂 ', it.label, it.b.wishes ? h('span.muted', ' – Wunsch: ' + it.b.wishes) : null])))] : null,
          info.infos.length ? [h('h3', 'Hinweise'), h('ul.cal-dlist', info.infos.map((x) => h('li', 'ℹ️ ', x.text)))] : null,
          h('div.cal-dactions',
            h('button.btn.btn-primary', { onclick: () => later(() => openEventDialog(ctx, null, { date: iso })) }, '+ Termin hinzufügen'),
            h('button.btn', { onclick: () => later(() => openAbsenceDialog(ctx, { from: iso, to: iso })) }, '+ Abwesenheit eintragen'),
            h('button.btn.btn-ghost', { onclick: () => { close(); ctx.nav('planer', { m: iso.slice(0, 7) }); } }, 'Im Planer öffnen →'))));
    },
    actions: [{ label: 'Schließen', kind: 'ghost' }],
  });
}

/** Abschnitt „Tagesinfo“ im Tagesdetail: direkt bearbeiten */
function dayNoteSection(ctx, state, iso) {
  let saved = state.dayNotes?.[iso] || '';
  const ta = h('textarea.input.cal-notearea', { rows: 2, maxlength: String(NOTE_MAX), 'aria-label': 'Tagesinfo',
    placeholder: 'Kurze Info zu diesem Tag, z. B. „Inventur“ oder „Lieferung erst 14 Uhr“ …' }, saved);
  const saveBtn = h('button.btn.btn-small.btn-primary', { type: 'button' }, 'Speichern');
  const delBtn = h('button.btn.btn-small.btn-ghost', { type: 'button' }, 'Löschen');
  const sync = () => { saveBtn.disabled = ta.value.trim() === saved; delBtn.disabled = !saved && !ta.value; };
  ta.addEventListener('input', sync);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); saveBtn.click(); } });
  saveBtn.onclick = () => { saveDayNote(ctx.store, iso, ta.value); saved = ta.value.trim().slice(0, NOTE_MAX); ta.value = saved; sync(); };
  delBtn.onclick = () => { if (saved) saveDayNote(ctx.store, iso, ''); saved = ''; ta.value = ''; sync(); };
  sync();
  return h('div.cal-dnote', h('h3', '📝 Tagesinfo'), ta, h('div.cal-dnote-actions', saveBtn, delBtn, h('small.muted', 'für alle sichtbar · Strg+Enter speichert')));
}

// ---------- Termin-Dialog ----------
export function openEventDialog(ctx, ev = null, defaults = {}) {
  const state = ctx.store?.get?.() || ctx.state;
  const isNew = !ev;
  const e = ev ? { ...ev } : {
    date: defaults.date || D.today(), endDate: '', time: '', endTime: '', title: '', category: defaults.category || 'apotheke',
    repeat: 'none', repeatUntil: '', staffId: defaults.staffId || '', pharmacyId: '', note: '', private: false,
  };
  const people = E.staffList(state, { includeInactive: false });
  const pharmacies = state.pharmacies.filter((x) => x.active !== false);
  const repeatSel = select(REPEATS, e.repeat || 'none', { name: 'repeat' });
  const untilField = field('Wiederholen bis', input({ type: 'date', name: 'repeatUntil', value: e.repeatUntil || '' }), 'leer = ohne Ende');
  const catSel = select(CATEGORIES.map((c) => ({ value: c.id, label: c.label })), catOf(e), { name: 'category' });
  const catDot = h('i.cal-sw.cal-catdot.sw-' + catOf(e));
  catSel.addEventListener('change', () => { catDot.className = 'cal-sw cal-catdot sw-' + catSel.value; });
  const syncRepeat = () => untilField.classList.toggle('hidden', repeatSel.value === 'none');
  repeatSel.addEventListener('change', syncRepeat);
  syncRepeat();
  const priv = checkbox('Privat (wird mit 🔒 markiert)', !!e.private, { name: 'private' });
  const form = h('div.form-grid.cal-evform',
    h('div.cal-span', field('Titel', input({ name: 'title', value: e.title || '', placeholder: 'z. B. Steuerberater, Zahnarzt, Inventur', autofocus: true, maxlength: '120' }))),
    field('Datum', input({ type: 'date', name: 'date', value: e.date || '' })),
    field('bis Datum (mehrtägig)', input({ type: 'date', name: 'endDate', value: e.endDate || '' }), 'leer = eintägig'),
    field('Uhrzeit von', input({ type: 'time', name: 'time', value: e.time || '' }), 'leer = ganztägig'),
    field('Uhrzeit bis', input({ type: 'time', name: 'endTime', value: e.endTime || '' })),
    field(h('span', catDot, ' Kategorie'), catSel),
    field('Person', select([{ value: '', label: '– keine / ich –' }, ...people.map((s) => ({ value: s.id, label: s.name }))], e.staffId || '', { name: 'staffId' })),
    field('Wiederholung', repeatSel),
    untilField,
    pharmacies.length > 1 ? field('Apotheke', select([{ value: '', label: 'alle / egal' }, ...pharmacies.map((x) => ({ value: x.id, label: x.name }))], e.pharmacyId || '', { name: 'pharmacyId' })) : null,
    h('div.cal-span', field('Notiz', h('textarea.input', { name: 'note', rows: 3 }, e.note || ''))),
    h('div.cal-span', priv.el),
    !isNew && e.repeat && e.repeat !== 'none' ? h('p.cal-span.muted', '↻ Wiederkehrender Termin: Änderungen und Löschen gelten für alle Wiederholungen.') : null);

  const save = () => {
    const v = formValues(form);
    v.title = (v.title || '').trim();
    if (!v.title) { toast('Bitte einen Titel eingeben.', { type: 'error' }); form.querySelector('[name=title]').focus(); return false; }
    if (!v.date) { toast('Bitte ein Datum wählen.', { type: 'error' }); return false; }
    if (v.endDate && v.endDate < v.date) { toast('Das Bis-Datum liegt vor dem Startdatum.', { type: 'error' }); return false; }
    if (v.endDate === v.date) v.endDate = '';
    if (v.time && v.endTime && !v.endDate && v.endTime < v.time) { toast('Die Endzeit liegt vor der Startzeit.', { type: 'error' }); return false; }
    if (v.repeat === 'none') v.repeatUntil = '';
    if (v.repeatUntil && v.repeatUntil < v.date) { toast('„Wiederholen bis“ liegt vor dem Startdatum.', { type: 'error' }); return false; }
    const rec = { ...e, ...v, pharmacyId: v.pharmacyId || '' };
    ctx.store.update((dr) => {
      dr.events ||= [];
      if (isNew) dr.events.push({ ...rec, id: uid('ev') });
      else {
        const i = dr.events.findIndex((x) => x.id === e.id);
        if (i >= 0) dr.events[i] = rec; else dr.events.push(rec);
      }
    }, isNew ? `Termin „${v.title}“ angelegt` : `Termin „${v.title}“ geändert`);
    toast(isNew ? 'Termin gespeichert.' : 'Termin geändert.', { type: 'success' });
  };
  const actions = [];
  if (!isNew) actions.push({ label: 'Löschen', kind: 'danger', onClick: async () => {
    const ok = await confirmDialog(`Termin „${e.title}“${e.repeat && e.repeat !== 'none' ? ' mit allen Wiederholungen' : ''} wirklich löschen?`, { ok: 'Löschen', danger: true });
    if (!ok) return false;
    ctx.store.update((dr) => { dr.events = (dr.events || []).filter((x) => x.id !== e.id); }, `Termin „${e.title}“ gelöscht`);
    toast('Termin gelöscht.', { action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
  } });
  actions.push({ label: 'Abbrechen', kind: 'ghost' }, { label: 'Speichern', kind: 'primary', onClick: save });
  return modal({ title: isNew ? 'Neuer Termin' : 'Termin bearbeiten', body: form, actions });
}

// ---------- Abwesenheit eintragen ----------
export function openAbsenceDialog(ctx, defaults = {}) {
  const state = ctx.store?.get?.() || ctx.state;
  const people = E.staffList(state, { pharmacyId: ctx.pharmacyId });
  if (!people.length) { toast('Lege zuerst Mitarbeiter an.', { type: 'warn' }); return; }
  const codes = state.codes.filter((c) => c.absent || c.request);
  const from = defaults.from || D.today();
  const personSel = select(people.map((s) => ({ value: s.id, label: s.name })), defaults.staffId || people[0].id, { name: 'staffId' });
  const codeSel = select(codes.map((c) => ({ value: c.id, label: `${c.id} – ${c.label}` })), defaults.code || 'u', { name: 'code' });
  const codePreview = h('span.code-chip');
  const fromIn = input({ type: 'date', name: 'from', value: from });
  const toIn = input({ type: 'date', name: 'to', value: defaults.to || from });
  const skipSun = checkbox('Sonntage überspringen', true, { name: 'skipSun' });
  const skipHol = checkbox('Feiertage (geschlossen) überspringen', true, { name: 'skipHol' });
  const skipFree = checkbox('Nur Tage mit geplanter Schicht (laut Wochenplan)', true, { name: 'skipFree' });
  const overwrite = checkbox('Vorhandene Kürzel überschreiben', false, { name: 'overwrite' });
  const preview = h('div.cal-abspreview');

  const plan = () => {
    const v = formValues(form);
    const st = E.getStaff(state, v.staffId);
    const def = E.getCode(state, v.code);
    const res = { st, def, days: [], skipped: 0, kept: 0, v };
    if (!st || !def || !v.from) return res;
    const to = v.to && v.to >= v.from ? v.to : v.from;
    if (D.diffDays(v.from, to) > 370) return { ...res, tooLong: true };
    for (const iso of D.range(v.from, to)) {
      if (v.skipSun && D.weekday(iso) === 6) { res.skipped++; continue; }
      if (v.skipHol && E.isClosedHoliday(state, iso)) { res.skipped++; continue; }
      if (v.skipFree && !E.plannedCode(state, st, iso)) { res.skipped++; continue; }
      const ex = E.entryFor(state, st.id, iso);
      if (ex?.code && ex.code !== def.id && !v.overwrite) { res.kept++; continue; }
      res.days.push(iso);
    }
    return res;
  };
  const refresh = () => {
    const r = plan();
    const def = r.def;
    Object.assign(codePreview.style, codeStyle(def));
    codePreview.textContent = def?.id || '';
    preview.replaceChildren();
    if (r.tooLong) { preview.append(h('p.danger-text', 'Der Zeitraum ist zu lang (max. ein Jahr).')); return; }
    preview.append(h('p', h('strong', `${r.days.length} ${r.days.length === 1 ? 'Tag wird' : 'Tage werden'} eingetragen`),
      r.skipped ? ` · ${r.skipped} übersprungen` : '', r.kept ? ` · ${r.kept} mit anderem Kürzel bleiben unverändert` : ''));
    if (r.days.length && r.days.length <= 40) preview.append(h('p.muted.cal-absdays', r.days.map((x) => D.fmt(x, { short: true })).join(' ')));
    if (def?.vacation && r.st && r.days.length) {
      const y = D.ymd(r.days[0]).y;
      const acc = E.accounts(state, r.st, y);
      const already = r.days.filter((x) => x.startsWith(String(y)) && E.getCode(state, E.entryFor(state, r.st.id, x)?.code)?.vacation).length;
      const use = r.days.filter((x) => x.startsWith(String(y))).length * def.vacation - already * def.vacation;
      const after = def.request ? acc.vacRemainingIfApproved - use : acc.vacRemaining - use;
      preview.append(h('p' + (after < 0 ? '.danger-text' : ''), `Resturlaub ${y} danach${def.request ? ' (wenn genehmigt)' : ''}: ${num(after)} Tage`));
    }
    // Besetzung prüfen
    if (r.st && r.days.length && (def?.absent)) {
      const patched = { ...state, entries: { ...state.entries, [r.st.id]: { ...(state.entries[r.st.id] || {}) } } };
      for (const iso of r.days) patched.entries[r.st.id][iso] = { ...(patched.entries[r.st.id][iso] || {}), code: def.request ? 'u' : def.id };
      const bad = r.days.filter((iso) => E.staffingDay(patched, iso, ctx.pharmacyId).status === 'under' && E.staffingDay(state, iso, ctx.pharmacyId).status !== 'under');
      if (bad.length) preview.append(h('p.warn', `⚠ Dadurch unterbesetzt an: ${bad.slice(0, 10).map((x) => D.fmt(x, { weekday: true })).join(', ')}${bad.length > 10 ? ' …' : ''}`));
    }
  };
  const form = h('div.form-grid.cal-absform',
    field('Person', personSel),
    field(h('span', 'Kürzel ', codePreview), codeSel),
    field('von', fromIn),
    field('bis', toIn),
    h('div.cal-span.stack.cal-absopts', skipSun.el, skipHol.el, skipFree.el, overwrite.el),
    h('div.cal-span', preview));
  form.addEventListener('change', refresh);
  form.addEventListener('input', refresh);
  fromIn.addEventListener('change', () => { if (!toIn.value || toIn.value < fromIn.value) { toIn.value = fromIn.value; refresh(); } });
  refresh();

  return modal({
    title: 'Abwesenheit eintragen',
    body: form,
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Eintragen', kind: 'primary', onClick: () => {
        const r = plan();
        if (r.tooLong || !r.days.length) { toast('Keine Tage zum Eintragen – prüfe Zeitraum und Optionen.', { type: 'warn' }); return false; }
        ctx.store.update((dr) => {
          const ent = (dr.entries[r.st.id] ||= {});
          for (const iso of r.days) ent[iso] = { ...(ent[iso] || {}), code: r.def.id };
        }, `${r.def.label}: ${r.st.name} ${rangeText(r.days[0], r.days.at(-1))}`);
        toast(`${r.days.length} Tage „${r.def.label}“ für ${r.st.name} eingetragen.`, { type: 'success', action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
      } },
    ],
  });
}

// ---------- iCal-Export ----------
const ICS_TZ = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/Berlin',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE',
];
const icsEsc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (iso) => iso.replace(/-/g, '');
const icsDT = (iso, time) => `${icsDate(iso)}T${time.replace(':', '').padEnd(4, '0')}00`;
function icsFold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}
function addMinutes(iso, time, minutes) {
  const [hh, mm] = time.split(':').map(Number);
  const dt = D.parse(iso);
  dt.setHours(hh, mm + Math.round(minutes), 0, 0);
  const pad = (x) => String(x).padStart(2, '0');
  return { iso: D.iso(dt), time: `${pad(dt.getHours())}:${pad(dt.getMinutes())}` };
}

/** Baut eine .ics-Datei (RFC 5545) für ein Jahr */
export function buildIcs(state, year, opt = {}) {
  const o = { events: true, privateEvents: true, duties: true, holidays: true, birthdays: false, school: false, dayNotes: false, ...opt };
  const y0 = `${year}-01-01`, y1 = `${year}-12-31`;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Luisen-Apotheke//Chef-Kalender//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEsc('Chef-Kalender ' + year)}`, 'X-WR-TIMEZONE:Europe/Berlin', ...ICS_TZ];
  let n = 0;
  const vevent = (uidStr, summary, start, end, extra = []) => {
    n++;
    L.push('BEGIN:VEVENT', `UID:${uidStr}@chef-kalender`, `DTSTAMP:${stamp}`, start, end, `SUMMARY:${icsEsc(summary)}`, ...extra, 'END:VEVENT');
  };
  const allDay = (a, b) => [`DTSTART;VALUE=DATE:${icsDate(a)}`, `DTEND;VALUE=DATE:${icsDate(D.addDays(b || a, 1))}`];

  if (o.events) {
    for (const ev of state.events || []) {
      if (!ev.date) continue;
      if (!o.privateEvents && isPrivateEv(ev)) continue;
      const repeat = ev.repeat || 'none';
      const lastDay = repeat === 'none' ? (ev.endDate || ev.date) : (ev.repeatUntil || '9999-12-31');
      if (ev.date > y1 || lastDay < y0) continue;
      let start, end;
      if (ev.time) {
        start = `DTSTART;TZID=Europe/Berlin:${icsDT(ev.date, ev.time)}`;
        const endIso = ev.endDate || ev.date;
        const endT = ev.endTime || (ev.endDate ? ev.time : addMinutes(ev.date, ev.time, 60).time);
        const e2 = !ev.endTime && !ev.endDate ? addMinutes(ev.date, ev.time, 60) : { iso: endIso, time: endT };
        end = `DTEND;TZID=Europe/Berlin:${icsDT(e2.iso, e2.time)}`;
      } else [start, end] = allDay(ev.date, ev.endDate);
      const extra = [];
      const cat = CATEGORIES.find((c) => c.id === catOf(ev));
      if (cat) extra.push(`CATEGORIES:${icsEsc(cat.label)}`);
      const person = E.getStaff(state, ev.staffId);
      const desc = [ev.note, person ? 'Person: ' + person.name : ''].filter(Boolean).join('\n');
      if (desc) extra.push(`DESCRIPTION:${icsEsc(desc)}`);
      if (isPrivateEv(ev)) extra.push('CLASS:PRIVATE');
      if (repeat !== 'none') {
        const freq = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' }[repeat];
        if (freq) extra.push(`RRULE:FREQ=${freq}${ev.repeatUntil ? ';UNTIL=' + (ev.time ? icsDate(ev.repeatUntil) + 'T225959Z' : icsDate(ev.repeatUntil)) : ''}`);
      }
      vevent(ev.id || uid('ev'), ev.title || 'Termin', start, end, extra);
    }
  }
  if (o.duties) {
    for (const d of state.duties || []) {
      if (!d.date || d.date < y0 || d.date > y1) continue;
      const t = (state.settings.dutyTypes || []).find((x) => x.id === d.typeId);
      const times = [...String(t?.label || '').matchAll(/(\d{1,2})[:.](\d{2})/g)].map((x) => `${x[1].padStart(2, '0')}:${x[2]}`);
      const tm = times[0] ? [null, times[0].slice(0, 2), times[0].slice(3)] : null;
      const names = [['Apo', d.apoId], ['PTA', d.ptaId], ['Fahrer', d.driverId]].map(([k, id]) => { const s = E.getStaff(state, id); return s ? `${k}: ${s.name}` : ''; }).filter(Boolean);
      const ph = E.getPharmacy(state, d.pharmacyId);
      const summary = 'Notdienst' + (state.pharmacies.length > 1 && ph ? ' ' + (ph.short || ph.name) : '') + (names.length ? ' (' + names.map((x) => x.split(': ')[1]).join(', ') + ')' : '');
      let start, end;
      if (tm) {
        // Zeitfenster aus der Bezeichnung ("18:30–22:00"); nur Startzeit ("ab 18:30") → bis 8:30 Uhr am Folgetag
        const time = times[0];
        const endT = times[1] || '08:30';
        const e2 = { iso: endT <= time ? D.addDays(d.date, 1) : d.date, time: endT };
        start = `DTSTART;TZID=Europe/Berlin:${icsDT(d.date, time)}`;
        end = `DTEND;TZID=Europe/Berlin:${icsDT(e2.iso, e2.time)}`;
      } else [start, end] = allDay(d.date);
      vevent(d.id || 'nd-' + d.date, summary, start, end, [`DESCRIPTION:${icsEsc([t?.label, ...names, d.note].filter(Boolean).join('\n'))}`, 'CATEGORIES:Notdienst']);
    }
  }
  if (o.holidays) {
    for (const [iso, list] of E.specialDaysOfYear(state, year)) {
      for (const x of list) vevent(`hol-${x.id}-${iso}`, x.name + (x.kind === 'gesetzlich' ? '' : ' (Brauchtum)'), ...allDay(iso), ['TRANSP:TRANSPARENT', 'CATEGORIES:Feiertag']);
    }
  }
  if (o.birthdays) {
    for (const iso of D.yearDays(year)) {
      for (const b of E.dayInfo(state, iso).birthdays) {
        vevent(`bd-${b.staffId || b.id}-${iso}`, '🎂 ' + b.name + (b.age ? ` (${b.age})` : ''), ...allDay(iso), ['TRANSP:TRANSPARENT', 'CATEGORIES:Geburtstag', ...(b.wishes ? [`DESCRIPTION:${icsEsc('Wunsch: ' + b.wishes)}`] : [])]);
      }
    }
  }
  if (o.school) {
    for (const f of state.schoolHolidays || []) {
      if (!f.start || f.start > y1 || (f.end || f.start) < y0) continue;
      vevent(`sf-${f.id || f.start}`, 'Schulferien' + (f.name ? ': ' + f.name : ''), ...allDay(f.start, f.end || f.start), ['TRANSP:TRANSPARENT', 'CATEGORIES:Schulferien']);
    }
  }
  if (o.dayNotes) {
    for (const [iso, text] of Object.entries(state.dayNotes || {})) {
      if (!text || iso < y0 || iso > y1) continue;
      vevent(`tn-${iso}`, '📝 ' + String(text).split(/\r?\n/)[0], ...allDay(iso), ['TRANSP:TRANSPARENT', 'CATEGORIES:Tagesinfo', `DESCRIPTION:${icsEsc(text)}`]);
    }
  }
  L.push('END:VCALENDAR');
  return { text: L.map(icsFold).join('\r\n') + '\r\n', count: n };
}

export function openIcsDialog(ctx, year) {
  const state = ctx.state;
  const opts = [
    ['events', 'Termine', true], ['privateEvents', 'inklusive private Termine', true], ['duties', 'Notdienste', true],
    ['holidays', 'Feiertage & Brauchtumstage', true], ['birthdays', 'Geburtstage', false], ['school', 'Schulferien', false],
    ['dayNotes', 'Tagesinfos (als ganztägige Einträge)', false],
  ].map(([k, l, v]) => ({ k, ...checkbox(l, v, { name: k }) }));
  const years = [year - 1, year, year + 1];
  const body = h('div.stack',
    h('p', 'Erzeugt eine Kalenderdatei (.ics), die du in Outlook, im iPhone- oder Android-Kalender öffnen bzw. importieren kannst.'),
    field('Jahr', select(years, year, { name: 'year' })),
    h('div.stack.cal-icsopts', opts.map((o) => o.el)),
    h('p.muted', 'Tipp: Beim erneuten Import erkennt Outlook bereits übernommene Einträge an ihrer Kennung und aktualisiert sie.'));
  return modal({
    title: 'Als iCal (.ics) exportieren',
    body,
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Herunterladen', kind: 'primary', onClick: () => {
        const v = formValues(body);
        const y = Number(v.year) || year;
        const { text, count } = buildIcs(state, y, v);
        if (!count) { toast('Für diese Auswahl gibt es keine Einträge.', { type: 'warn' }); return false; }
        download(`chef-kalender-${y}.ics`, text, 'text/calendar;charset=utf-8');
        toast(`${count} Einträge exportiert.`, { type: 'success' });
      } },
    ],
  });
}
