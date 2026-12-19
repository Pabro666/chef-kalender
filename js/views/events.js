// Termine & Geburtstage: Termine (mit Wiederholung), Geburtstage/Jahrestage, Infos & Notizen, Schulferien.
// Ersetzt die Excel-Bereiche „Wichtige Termine“ (B26:E…), Geburtstage, „Wichtige Informationen“ und Schulferien (B114:D127).
import { h, modal, confirmDialog, toast, field, input, select, checkbox } from '../ui/dom.js';
import { emptyHint } from '../ui/common.js';
import * as D from '../core/dates.js';
import { uid } from '../core/model.js';

const TABS = [
  { id: 'termine', label: '📌 Termine' },
  { id: 'geburtstage', label: '🎂 Geburtstage & Jahrestage' },
  { id: 'infos', label: '📝 Infos & Notizen' },
  { id: 'ferien', label: '🏖️ Schulferien' },
];

export const CATEGORIES = [
  { id: 'apotheke', label: 'Apotheke', icon: '🏥' },
  { id: 'personal', label: 'Personal', icon: '👥' },
  { id: 'extern', label: 'Extern', icon: '🤝' },
  { id: 'privat', label: 'Privat', icon: '🏠' },
];
const REPEATS = [
  { value: 'none', label: 'Keine Wiederholung' },
  { value: 'daily', label: 'Täglich' },
  { value: 'weekly', label: 'Wöchentlich' },
  { value: 'monthly', label: 'Monatlich' },
  { value: 'yearly', label: 'Jährlich' },
];
const REPEAT_SHORT = { daily: 'täglich', weekly: 'wöchentlich', monthly: 'monatlich', yearly: 'jährlich' };
const BIRTHDAY_KINDS = [
  { value: 'privat', label: 'Privat (Familie, Freunde)' },
  { value: 'jubilaeum', label: 'Jubiläum / Jahrestag' },
  { value: 'extern', label: 'Extern (Kunden, Partner, Ärzte)' },
];
const KIND_LABEL = { personal: 'Personal', privat: 'Privat', jubilaeum: 'Jubiläum', extern: 'Extern', kunde: 'Extern' };

/**
 * Eingebaute NRW-Schulferien (Ferienordnung NRW bis 2029/30, Schulministerium NRW).
 * Bitte vor Übernahme mit schulministerium.nrw prüfen. Bewegliche Ferientage legt jede Schule selbst fest.
 */
export const NRW_SCHOOL_HOLIDAYS = [
  { name: 'Weihnachtsferien', start: '2024-12-23', end: '2025-01-06' },
  { name: 'Osterferien', start: '2025-04-14', end: '2025-04-26' },
  { name: 'Pfingstferien', start: '2025-06-10', end: '2025-06-10' },
  { name: 'Sommerferien', start: '2025-07-14', end: '2025-08-26' },
  { name: 'Herbstferien', start: '2025-10-13', end: '2025-10-25' },
  { name: 'Weihnachtsferien', start: '2025-12-22', end: '2026-01-06' },
  { name: 'Osterferien', start: '2026-03-30', end: '2026-04-11' },
  { name: 'Pfingstferien', start: '2026-05-26', end: '2026-05-26' },
  { name: 'Sommerferien', start: '2026-07-20', end: '2026-09-01' },
  { name: 'Herbstferien', start: '2026-10-17', end: '2026-10-31' },
  { name: 'Weihnachtsferien', start: '2026-12-23', end: '2027-01-06' },
  { name: 'Osterferien', start: '2027-03-22', end: '2027-04-03' },
  { name: 'Pfingstferien', start: '2027-05-18', end: '2027-05-18' },
  { name: 'Sommerferien', start: '2027-07-19', end: '2027-08-31' },
  { name: 'Herbstferien', start: '2027-10-23', end: '2027-11-06' },
  { name: 'Weihnachtsferien', start: '2027-12-24', end: '2028-01-08' },
  { name: 'Osterferien', start: '2028-04-10', end: '2028-04-22' },
  { name: 'Sommerferien', start: '2028-07-10', end: '2028-08-22' },
  { name: 'Herbstferien', start: '2028-10-23', end: '2028-11-04' },
  { name: 'Weihnachtsferien', start: '2028-12-21', end: '2029-01-05' },
  { name: 'Osterferien', start: '2029-03-26', end: '2029-04-07' },
  { name: 'Pfingstferien', start: '2029-05-22', end: '2029-05-22' },
  { name: 'Sommerferien', start: '2029-07-02', end: '2029-08-14' },
  { name: 'Herbstferien', start: '2029-10-15', end: '2029-10-27' },
  { name: 'Weihnachtsferien', start: '2029-12-20', end: '2030-01-04' },
  { name: 'Osterferien', start: '2030-04-15', end: '2030-04-27' },
  { name: 'Sommerferien', start: '2030-06-24', end: '2030-08-06' },
];

// Aufgedeckte vertrauliche Notizen (nur bis zum Neuladen der Seite)
const revealed = new Set();

export default {
  id: 'termine',
  title: 'Termine & Geburtstage',
  icon: '🎂',
  render(root, ctx) {
    const tab = TABS.some((t) => t.id === ctx.params.tab) ? ctx.params.tab : 'termine';
    root.append(
      h('div.page-title', h('h1', 'Termine & Geburtstage'), h('span.muted', 'Alles, was im Kalender als Termin, Geburtstag, Info oder Ferien erscheint')),
      h('div.tabs', { role: 'tablist' }, TABS.map((t) => h('button.tab' + (t.id === tab ? '.active' : ''), {
        type: 'button', role: 'tab', 'aria-selected': String(t.id === tab), onclick: () => ctx.setParams({ tab: t.id, q: '', cat: '', kind: '' }),
      }, t.label))));
    const body = h('div.ev-body');
    root.append(body);
    if (tab === 'termine') renderEvents(body, ctx);
    else if (tab === 'geburtstage') renderBirthdays(body, ctx);
    else if (tab === 'infos') renderInfos(body, ctx);
    else renderSchool(body, ctx);
  },
};

// =====================================================================================
// Hilfen
// =====================================================================================
const today = () => D.today();
const staffName = (state, id) => state.staff.find((s) => s.id === id)?.name || '';
const pharmacyName = (state, id) => state.pharmacies.find((p) => p.id === id)?.name || '';
const lower = (s) => String(s || '').toLocaleLowerCase('de-DE');

function searchBox(ctx, placeholder) {
  let t;
  const i = input({ type: 'search', placeholder, value: ctx.params.q || '', 'aria-label': placeholder, class: 'ev-search' });
  i.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const pos = i.selectionStart;
      ctx.setParams({ q: i.value });
      const again = document.querySelector('.ev-search');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch {} }
    }, 250);
  });
  return i;
}

function undoToast(msg, ctx) {
  toast(msg, { type: 'success', action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
}

function relDays(n) {
  if (n === 0) return 'heute';
  if (n === 1) return 'morgen';
  if (n === -1) return 'gestern';
  if (n > 0) return `in ${n} Tagen`;
  return `vor ${-n} Tagen`;
}

function dateBlock(iso, { muted = false } = {}) {
  const { d, m } = D.ymd(iso);
  return h('div.ev-date' + (muted ? '.ev-date-muted' : '') + (iso === today() ? '.ev-date-today' : ''), { 'aria-hidden': 'true' },
    h('span.ev-date-wd', D.WEEKDAYS_SHORT[D.weekday(iso)]),
    h('span.ev-date-d', String(d)),
    h('span.ev-date-m', D.MONTHS_SHORT[m - 1]));
}

function staffOptions(state, emptyLabel = '– niemand –') {
  return [{ value: '', label: emptyLabel }, ...state.staff.filter((s) => s.active !== false).map((s) => ({ value: s.id, label: s.name || s.short }))];
}

// =====================================================================================
// TERMINE
// =====================================================================================

/** Nächstes Vorkommen (Startdatum) eines Termins, das am oder nach `from` noch läuft; null wenn keins mehr. */
export function nextOccurrence(ev, from) {
  if (!ev.date) return null;
  const len = Math.max(0, ev.endDate && ev.endDate > ev.date ? D.diffDays(ev.date, ev.endDate) : 0);
  const repeat = ev.repeat || 'none';
  const ok = (start) => (!ev.repeatUntil || start <= ev.repeatUntil) ? start : null;
  const probe = D.addDays(from, -len); // Vorkommen, das bis `from` noch läuft, zählt mit
  if (repeat === 'none') return D.addDays(ev.date, len) >= from ? ev.date : null;
  if (probe <= ev.date) return ok(ev.date);
  if (repeat === 'daily') return ok(probe);
  if (repeat === 'weekly') {
    const k = Math.ceil(D.diffDays(ev.date, probe) / 7);
    return ok(D.addDays(ev.date, k * 7));
  }
  if (repeat === 'monthly') {
    const s = D.ymd(ev.date), p = D.ymd(probe);
    for (let i = 0; i < 40; i++) {
      const y = p.y + Math.floor((p.m - 1 + i) / 12), m = ((p.m - 1 + i) % 12) + 1;
      if (s.d > D.daysInMonth(y, m - 1)) continue; // 31. gibt es nicht in jedem Monat
      const c = D.makeISO(y, m, s.d);
      if (c >= probe) return ok(c);
    }
    return null;
  }
  if (repeat === 'yearly') {
    const md = ev.date.slice(5);
    const y = D.ymd(probe).y;
    for (let yy = y; yy <= y + 8; yy++) {
      const c = `${yy}-${md}`;
      if (md === '02-29' && !(yy % 4 === 0 && (yy % 100 !== 0 || yy % 400 === 0))) continue;
      if (c >= probe) return ok(c);
    }
  }
  return null;
}

function lastOccurrence(ev) {
  if ((ev.repeat || 'none') === 'none') return ev.date;
  return ev.repeatUntil || ev.date;
}

function categoryOf(id) { return CATEGORIES.find((c) => c.id === id) || CATEGORIES[0]; }

function renderEvents(root, ctx) {
  const { state, params } = ctx;
  const t = today();
  const q = lower(params.q);
  const cat = params.cat || '';
  const showPast = params.past === '1';
  const hidePrivate = params.hidePrivate === '1';

  const match = (ev) => (!cat || (ev.category || 'apotheke') === cat)
    && (!hidePrivate || (!ev.private && ev.category !== 'privat'))
    && (!q || lower([ev.title, ev.note, staffName(state, ev.staffId), pharmacyName(state, ev.pharmacyId)].join(' ')).includes(q));

  const all = (state.events || []).filter(match);
  const upcoming = [];
  const past = [];
  for (const ev of all) {
    const next = nextOccurrence(ev, t);
    if (next) upcoming.push({ ev, at: next });
    else past.push({ ev, at: lastOccurrence(ev) });
  }
  upcoming.sort((a, b) => a.at.localeCompare(b.at) || (a.ev.time || '').localeCompare(b.ev.time || ''));
  past.sort((a, b) => b.at.localeCompare(a.at));

  const total = (state.events || []).length;
  root.append(
    h('div.ev-toolbar',
      searchBox(ctx, 'Termine durchsuchen …'),
      select([{ value: '', label: 'Alle Kategorien' }, ...CATEGORIES.map((c) => ({ value: c.id, label: c.icon + ' ' + c.label }))], cat,
        { 'aria-label': 'Kategorie', onchange: (e) => ctx.setParams({ cat: e.target.value }) }),
      checkbox('Private ausblenden', hidePrivate, { onchange: (e) => ctx.setParams({ hidePrivate: e.target.checked ? '1' : '' }) }).el,
      h('span.grow'),
      h('button.btn.btn-primary', { type: 'button', onclick: () => editEvent(ctx, null) }, '＋ Neuer Termin')));

  if (!total) {
    root.append(emptyHint('Noch keine Termine eingetragen. Termine erscheinen automatisch im Kalender und in der Übersicht.',
      h('button.btn.btn-primary', { onclick: () => editEvent(ctx, null) }, '＋ Ersten Termin anlegen')));
    return;
  }

  const list = h('div.ev-list');
  if (!upcoming.length) list.append(h('p.muted', q || cat ? 'Keine kommenden Termine für diese Auswahl.' : 'Keine kommenden Termine.'));
  let curMonth = '';
  for (const it of upcoming) {
    const mk = it.at.slice(0, 7);
    if (mk !== curMonth) {
      curMonth = mk;
      const { y, m } = D.ymd(it.at);
      list.append(h('h3.ev-month', `${D.MONTHS[m - 1]} ${y}`));
    }
    list.append(eventRow(ctx, it.ev, it.at, t));
  }
  root.append(h('section.card.ev-card', h('div.card-head', h('h2', 'Kommende Termine'), h('span.pill', String(upcoming.length))), list));

  const pastBox = h('section.card.ev-card');
  pastBox.append(h('div.card-head', h('h2', 'Vergangene Termine'),
    h('button.btn.btn-small', { type: 'button', 'aria-expanded': String(showPast), onclick: () => ctx.setParams({ past: showPast ? '' : '1' }) },
      showPast ? 'Ausblenden' : `Anzeigen (${past.length})`)));
  if (showPast) {
    const pl = h('div.ev-list');
    if (!past.length) pl.append(h('p.muted', 'Keine vergangenen Termine.'));
    for (const it of past) pl.append(eventRow(ctx, it.ev, it.at, t, true));
    pastBox.append(pl);
  }
  root.append(pastBox);
}

function eventRow(ctx, ev, at, t, isPast = false) {
  const { state } = ctx;
  const c = categoryOf(ev.category);
  const len = ev.endDate && ev.endDate > ev.date ? D.diffDays(ev.date, ev.endDate) : 0;
  const endAt = len ? D.addDays(at, len) : null;
  const running = at <= t && (endAt || at) >= t;
  const time = ev.time ? (ev.endTime ? `${ev.time}–${ev.endTime} Uhr` : `${ev.time} Uhr`) : 'ganztägig';
  const isPrivate = ev.private || ev.category === 'privat';
  return h('article.ev-row.ev-cat-' + c.id + (isPast ? '.ev-row-past' : ''),
    dateBlock(at, { muted: isPast }),
    h('div.ev-main',
      h('div.ev-title-line',
        h('strong.ev-title', ev.title || '(ohne Titel)'),
        isPrivate ? h('span.ev-flag', { title: 'Privat' }, '🔒') : null,
        ev.repeat && ev.repeat !== 'none' ? h('span.ev-flag', { title: 'Wiederholt sich ' + REPEAT_SHORT[ev.repeat] + (ev.repeatUntil ? ' bis ' + D.fmt(ev.repeatUntil) : '') }, '🔁') : null),
      h('div.ev-meta',
        h('span.ev-cat-tag', c.icon + ' ' + c.label),
        h('span', time),
        endAt ? h('span', 'bis ' + D.fmt(endAt, { weekday: true })) : null,
        ev.repeat && ev.repeat !== 'none' ? h('span', REPEAT_SHORT[ev.repeat] + (ev.repeatUntil ? ' bis ' + D.fmt(ev.repeatUntil) : '')) : null,
        ev.staffId ? h('span', '👤 ' + staffName(state, ev.staffId)) : null,
        ev.pharmacyId && ctx.multiPharmacy ? h('span', '🏥 ' + pharmacyName(state, ev.pharmacyId)) : null,
        !isPast ? h('span.ev-rel' + (running ? '.ev-rel-now' : ''), running && len ? 'läuft gerade' : relDays(D.diffDays(t, at))) : null),
      ev.note ? h('div.ev-note', ev.note) : null),
    h('div.ev-actions',
      h('button.icon-btn', { type: 'button', title: 'Bearbeiten', 'aria-label': 'Termin bearbeiten: ' + (ev.title || ''), onclick: () => editEvent(ctx, ev) }, '✎'),
      h('button.icon-btn', { type: 'button', title: 'Löschen', 'aria-label': 'Termin löschen: ' + (ev.title || ''), onclick: () => deleteEvent(ctx, ev) }, '🗑')));
}

function editEvent(ctx, ev) {
  const { state } = ctx;
  const isNew = !ev;
  const v = ev ? { ...ev } : { title: '', date: D.today() >= `${ctx.year}-01-01` && D.today() <= `${ctx.year}-12-31` ? D.today() : `${ctx.year}-01-01`, endDate: '', time: '', endTime: '', category: 'apotheke', repeat: 'none', repeatUntil: '', staffId: '', pharmacyId: '', note: '', private: false };
  const err = h('p.danger-text.ev-err', { role: 'alert' });
  const f = {
    title: input({ value: v.title || '', placeholder: 'z.B. Steuerberater, Teambesprechung …', maxlength: 120, autofocus: true }),
    date: input({ type: 'date', value: v.date || '' }),
    endDate: input({ type: 'date', value: v.endDate || '' }),
    time: input({ type: 'time', value: v.time || '' }),
    endTime: input({ type: 'time', value: v.endTime || '' }),
    category: select(CATEGORIES.map((c) => ({ value: c.id, label: c.icon + ' ' + c.label })), v.category || 'apotheke'),
    repeat: select(REPEATS, v.repeat || 'none'),
    repeatUntil: input({ type: 'date', value: v.repeatUntil || '' }),
    staffId: select(staffOptions(state), v.staffId || ''),
    pharmacyId: select([{ value: '', label: 'Alle / egal' }, ...state.pharmacies.map((p) => ({ value: p.id, label: p.name }))], v.pharmacyId || ''),
    note: h('textarea.input', { rows: 3, placeholder: 'Notiz (optional)' }, v.note || ''),
    private: checkbox('Privat (nur für mich – lässt sich in Listen ausblenden)', v.private),
  };
  const untilField = field('Wiederholen bis (optional)', f.repeatUntil, 'Leer = ohne Ende');
  const syncRepeat = () => untilField.classList.toggle('hidden', f.repeat.value === 'none');
  f.repeat.addEventListener('change', syncRepeat);
  syncRepeat();

  const body = h('div.stack',
    field('Titel *', f.title),
    h('div.form-grid',
      field('Datum *', f.date),
      field('bis (bei mehrtägigen Terminen)', f.endDate),
      field('Uhrzeit von', f.time, 'Leer = ganztägig'),
      field('Uhrzeit bis', f.endTime)),
    h('div.form-grid',
      field('Kategorie', f.category),
      field('Wiederholung', f.repeat),
      untilField),
    h('div.form-grid',
      field('Person (optional)', f.staffId),
      state.pharmacies.length > 1 ? field('Apotheke', f.pharmacyId) : null),
    field('Notiz', f.note),
    f.private.el,
    err);

  modal({
    title: isNew ? 'Neuer Termin' : 'Termin bearbeiten',
    body,
    actions: [
      !isNew ? { label: 'Löschen', kind: 'danger', onClick: () => { deleteEvent(ctx, ev); } } : null,
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Speichern', kind: 'primary', onClick: () => {
        const out = {
          title: f.title.value.trim(), date: f.date.value, endDate: f.endDate.value, time: f.time.value, endTime: f.endTime.value,
          category: f.category.value, repeat: f.repeat.value, repeatUntil: f.repeat.value === 'none' ? '' : f.repeatUntil.value,
          staffId: f.staffId.value, pharmacyId: f.pharmacyId.value, note: f.note.value.trim(), private: f.private.input.checked,
        };
        if (!out.title) { err.textContent = 'Bitte einen Titel eingeben.'; f.title.focus(); return false; }
        if (!out.date) { err.textContent = 'Bitte ein Datum wählen.'; f.date.focus(); return false; }
        if (out.endDate && out.endDate < out.date) { err.textContent = '„bis“ liegt vor dem Datum.'; f.endDate.focus(); return false; }
        if (out.endDate === out.date) out.endDate = '';
        if (out.time && out.endTime && !out.endDate && out.endTime < out.time) { err.textContent = 'Die Endzeit liegt vor der Anfangszeit.'; f.endTime.focus(); return false; }
        if (out.repeatUntil && out.repeatUntil < out.date) { err.textContent = '„Wiederholen bis“ liegt vor dem Datum.'; return false; }
        ctx.store.update((s) => {
          if (isNew) s.events.push({ id: uid('ev'), ...out });
          else { const i = s.events.findIndex((x) => x.id === ev.id); if (i >= 0) s.events[i] = { ...s.events[i], ...out }; }
        }, isNew ? `Termin „${out.title}“ angelegt` : `Termin „${out.title}“ geändert`);
        toast(isNew ? 'Termin angelegt' : 'Termin gespeichert', { type: 'success', timeout: 1800 });
        return true;
      } },
    ].filter(Boolean),
  });
}

async function deleteEvent(ctx, ev) {
  const series = ev.repeat && ev.repeat !== 'none';
  const ok = await confirmDialog(`Termin „${ev.title || ''}“${series ? ' (alle Wiederholungen)' : ''} wirklich löschen?`, { title: 'Termin löschen', ok: 'Löschen', danger: true });
  if (!ok) return;
  ctx.store.update((s) => { s.events = s.events.filter((x) => x.id !== ev.id); }, `Termin „${ev.title}“ gelöscht`);
  undoToast('Termin gelöscht', ctx);
}

// =====================================================================================
// GEBURTSTAGE & JAHRESTAGE
// =====================================================================================
function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }

/** Nächster Jahrestag (ab from) für 'YYYY-MM-DD' oder '--MM-DD' */
export function nextAnniversary(date, from) {
  if (!date) return null;
  const md = date.startsWith('--') ? date.slice(2) : date.slice(5);
  if (!/^\d{2}-\d{2}$/.test(md)) return null;
  let y = D.ymd(from).y;
  for (let i = 0; i < 3; i++, y++) {
    let c = `${y}-${md}`;
    if (md === '02-29' && !isLeap(y)) c = `${y}-02-28`;
    if (c >= from) return c;
  }
  return null;
}

function birthYear(date) { return date && !date.startsWith('--') ? Number(date.slice(0, 4)) : null; }

function anniversaryText(kind, years) {
  if (years === null || years === undefined || years < 0) return '';
  if (kind === 'jubilaeum') return years === 0 ? 'Gründungstag' : `${years} ${years === 1 ? 'Jahr' : 'Jahre'}`;
  return years === 0 ? 'Geburt' : `wird ${years}`;
}

function collectBirthdays(state, from) {
  const out = [];
  for (const st of state.staff) {
    if (!st.birthday || st.active === false) continue;
    const next = nextAnniversary(st.birthday, from);
    if (!next) continue;
    const by = birthYear(st.birthday);
    out.push({ source: 'staff', id: st.id, name: st.name || st.short, date: st.birthday, kind: 'personal', next, years: by ? D.ymd(next).y - by : null, wishes: st.wishes || '', note: '', color: st.color });
  }
  for (const b of state.birthdays || []) {
    const next = nextAnniversary(b.date, from);
    if (!next) continue;
    const by = birthYear(b.date);
    out.push({ source: 'list', id: b.id, name: b.name, date: b.date, kind: b.kind === 'kunde' ? 'extern' : (b.kind || 'privat'), next, years: by ? D.ymd(next).y - by : null, note: b.note || '', item: b });
  }
  out.sort((a, b) => a.next.localeCompare(b.next) || a.name.localeCompare(b.name, 'de'));
  return out;
}

function fmtBirthDate(date) {
  if (!date) return '';
  if (date.startsWith('--')) { const [m, d] = date.slice(2).split('-'); return `${d}.${m}.`; }
  return D.fmt(date);
}

function renderBirthdays(root, ctx) {
  const { state, params } = ctx;
  const t = today();
  const q = lower(params.q);
  const kind = params.kind || '';
  const view = params.bview === 'month' ? 'month' : 'next';
  const items = collectBirthdays(state, t).filter((b) => (!kind || b.kind === kind) && (!q || lower(b.name + ' ' + b.note + ' ' + (b.wishes || '')).includes(q)));

  root.append(h('div.ev-toolbar',
    searchBox(ctx, 'Namen suchen …'),
    select([{ value: '', label: 'Alle Arten' }, { value: 'personal', label: 'Personal' }, ...BIRTHDAY_KINDS.map((k) => ({ value: k.value, label: KIND_LABEL[k.value] }))], kind,
      { 'aria-label': 'Art', onchange: (e) => ctx.setParams({ kind: e.target.value }) }),
    h('div.btn-group', { role: 'group', 'aria-label': 'Ansicht' },
      h('button.btn' + (view === 'next' ? '.active' : ''), { type: 'button', 'aria-pressed': String(view === 'next'), onclick: () => ctx.setParams({ bview: '' }) }, 'Nächste zuerst'),
      h('button.btn' + (view === 'month' ? '.active' : ''), { type: 'button', 'aria-pressed': String(view === 'month'), onclick: () => ctx.setParams({ bview: 'month' }) }, 'Nach Monaten')),
    h('span.grow'),
    h('button.btn.btn-primary', { type: 'button', onclick: () => editBirthday(ctx, null) }, '＋ Geburtstag / Jahrestag')));

  const staffNoBirthday = state.staff.filter((s) => s.active !== false && !s.birthday).length;
  if (!items.length) {
    root.append(emptyHint(q || kind ? 'Keine Einträge für diese Auswahl.' : 'Noch keine Geburtstage. Geburtstage des Personals trägst du beim Mitarbeiter ein, alle anderen hier.',
      h('button.btn.btn-primary', { onclick: () => editBirthday(ctx, null) }, '＋ Geburtstag anlegen')));
  } else if (view === 'next') {
    const soon = items.filter((b) => D.diffDays(t, b.next) <= 30);
    const later = items.filter((b) => D.diffDays(t, b.next) > 30);
    if (soon.length) root.append(h('section.card.ev-card', h('div.card-head', h('h2', 'In den nächsten 30 Tagen'), h('span.pill', String(soon.length))), groupByDay(ctx, soon, t)));
    if (later.length) root.append(h('section.card.ev-card', h('div.card-head', h('h2', 'Später'), h('span.pill', String(later.length))), groupByDay(ctx, later, t)));
  } else {
    const byMonth = Array.from({ length: 12 }, () => []);
    for (const b of items) byMonth[D.ymd(b.next).m - 1].push(b);
    for (const arr of byMonth) arr.sort((a, b) => a.next.slice(5).localeCompare(b.next.slice(5)));
    root.append(h('div.bd-months', byMonth.map((arr, m) => h('section.card.bd-month',
      h('h3', D.MONTHS[m], arr.length ? h('span.pill', String(arr.length)) : null),
      arr.length ? h('ul.bd-month-list', arr.map((b) => h('li',
        h('span.bd-day', b.next.slice(8) + '.'),
        h('span.bd-kind-dot.bd-kind-' + b.kind, { title: KIND_LABEL[b.kind] }),
        h('button.link-btn', { type: 'button', onclick: () => openBirthday(ctx, b) }, b.name),
        b.years !== null ? h('small', ' ' + anniversaryText(b.kind === 'jubilaeum' ? 'jubilaeum' : 'x', b.years)) : null))) : h('p.muted.bd-none', '–')))));
  }
  if (staffNoBirthday) root.append(h('p.muted.ev-foot', `ℹ️ Bei ${staffNoBirthday} aktiven Mitarbeiter${staffNoBirthday === 1 ? '' : 'n'} ist noch kein Geburtstag eingetragen (Mitarbeiter → Person bearbeiten).`));
  root.append(h('p.muted.ev-foot', 'Mehrere Geburtstage am selben Tag werden alle angezeigt. Geburtstage mit Jahr wiederholen sich jedes Jahr und zeigen das Alter an.'));
}

function openBirthday(ctx, b) {
  if (b.source === 'staff') ctx.nav('personal', { id: b.id });
  else editBirthday(ctx, b.item);
}

function groupByDay(ctx, items, t) {
  const wrap = h('div.ev-list');
  let i = 0;
  while (i < items.length) {
    const day = items[i].next;
    const same = [];
    while (i < items.length && items[i].next === day) same.push(items[i++]);
    const dd = D.diffDays(t, day);
    wrap.append(h('div.bd-day-group' + (dd === 0 ? '.bd-today' : ''),
      dateBlock(day),
      h('div.bd-entries',
        same.length > 1 ? h('div.bd-multi', `${same.length} Ereignisse an diesem Tag`) : null,
        same.map((b) => birthdayEntry(ctx, b))),
      h('span.ev-rel' + (dd === 0 ? '.ev-rel-now' : ''), dd === 0 ? '🎉 heute' : relDays(dd))));
  }
  return wrap;
}

function birthdayEntry(ctx, b) {
  const text = anniversaryText(b.kind === 'jubilaeum' ? 'jubilaeum' : 'x', b.years);
  const icon = b.kind === 'jubilaeum' ? '🏅' : b.kind === 'personal' ? '🎂' : b.kind === 'extern' ? '🤝' : '🎁';
  const round = b.years && b.years > 0 && (b.years % 10 === 0 || (b.kind === 'jubilaeum' && b.years % 5 === 0) || b.years === 18);
  return h('div.bd-entry', h('div.bd-content',
    h('div.bd-line',
      h('span.bd-icon', { 'aria-hidden': 'true' }, icon),
      h('strong', b.name),
      text ? h('span.bd-age' + (round ? '.bd-round' : ''), text + (round ? ' ★' : '')) : null,
      h('span.bd-kind.bd-kind-' + b.kind, KIND_LABEL[b.kind] || b.kind),
      h('small.muted', fmtBirthDate(b.date))),
    b.wishes ? h('div.bd-wishes', '💐 Blumenwunsch: ', b.wishes) : null,
    b.note ? h('div.ev-note', b.note) : null),
    h('div.bd-actions',
      b.source === 'staff'
        ? h('button.btn.btn-small.btn-ghost', { type: 'button', title: 'Geburtstag und Blumenwunsch beim Mitarbeiter ändern', onclick: () => ctx.nav('personal', { id: b.id }) }, '👤 Zum Mitarbeiter')
        : [
          h('button.icon-btn', { type: 'button', title: 'Bearbeiten', 'aria-label': 'Bearbeiten: ' + b.name, onclick: () => editBirthday(ctx, b.item) }, '✎'),
          h('button.icon-btn', { type: 'button', title: 'Löschen', 'aria-label': 'Löschen: ' + b.name, onclick: () => deleteBirthday(ctx, b.item) }, '🗑'),
        ]));
}

/** "24.12.1980", "24.12.", "1980-12-24" → 'YYYY-MM-DD' bzw. '--MM-DD'; null wenn ungültig */
export function parseBirthInput(str) {
  const s = String(str || '').trim();
  let y = null, m, d;
  let mm = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (mm) { y = +mm[1]; m = +mm[2]; d = +mm[3]; }
  else if ((mm = s.match(/^--(\d{2})-(\d{2})$/))) { m = +mm[1]; d = +mm[2]; }
  else if ((mm = s.match(/^(\d{1,2})\.(\d{1,2})\.?(\d{2}|\d{4})?$/))) {
    d = +mm[1]; m = +mm[2];
    if (mm[3]) { y = +mm[3]; if (y < 100) y += y > (new Date().getFullYear() % 100) ? 1900 : 2000; }
  } else return null;
  if (m < 1 || m > 12 || d < 1) return null;
  const maxD = y ? D.daysInMonth(y, m - 1) : [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  if (d > maxD) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return y ? `${y}-${pad(m)}-${pad(d)}` : `--${pad(m)}-${pad(d)}`;
}

function editBirthday(ctx, b) {
  const isNew = !b;
  const err = h('p.danger-text.ev-err', { role: 'alert' });
  const f = {
    name: input({ value: b?.name || '', placeholder: 'z.B. Mama, Dr. Müller, Apotheken-Jubiläum', autofocus: true, maxlength: 100 }),
    date: input({ value: b ? fmtBirthDate(b.date) : '', placeholder: 'TT.MM.JJJJ oder TT.MM.', inputmode: 'numeric' }),
    kind: select(BIRTHDAY_KINDS, b?.kind === 'kunde' ? 'extern' : (b?.kind || 'privat')),
    note: h('textarea.input', { rows: 2, placeholder: 'z.B. Geschenkidee, Blumen, Anruf' }, b?.note || ''),
  };
  const preview = h('small.field-hint');
  const upd = () => {
    const p = parseBirthInput(f.date.value);
    if (!f.date.value.trim()) { preview.textContent = 'Mit Jahr wird das Alter bzw. die Jubiläumszahl angezeigt.'; return; }
    if (!p) { preview.textContent = '⚠ Datum nicht erkannt'; return; }
    const next = nextAnniversary(p, today());
    const by = birthYear(p);
    preview.textContent = `Nächstes Mal: ${D.fmt(next, { weekday: true })}` + (by ? ` – ${anniversaryText(f.kind.value === 'jubilaeum' ? 'jubilaeum' : 'x', D.ymd(next).y - by)}` : ' (ohne Jahr)');
  };
  f.date.addEventListener('input', upd);
  f.kind.addEventListener('change', upd);
  upd();
  modal({
    title: isNew ? 'Geburtstag / Jahrestag anlegen' : 'Geburtstag / Jahrestag bearbeiten',
    body: h('div.stack',
      field('Name *', f.name),
      h('div.form-grid', h('label.field', h('span.field-label', 'Datum *'), f.date, preview), field('Art', f.kind)),
      field('Notiz', f.note),
      h('p.muted.small-note', 'Geburtstage von Mitarbeitern trägst du beim Mitarbeiter ein (inkl. Blumenwunsch) – sie erscheinen dann automatisch hier.'),
      err),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Speichern', kind: 'primary', onClick: () => {
        const name = f.name.value.trim();
        const date = parseBirthInput(f.date.value);
        if (!name) { err.textContent = 'Bitte einen Namen eingeben.'; f.name.focus(); return false; }
        if (!date) { err.textContent = 'Bitte ein gültiges Datum eingeben, z.B. 24.12.1980 oder 24.12.'; f.date.focus(); return false; }
        const out = { name, date, kind: f.kind.value, note: f.note.value.trim() };
        ctx.store.update((s) => {
          if (isNew) s.birthdays.push({ id: uid('bd'), ...out });
          else { const i = s.birthdays.findIndex((x) => x.id === b.id); if (i >= 0) s.birthdays[i] = { ...s.birthdays[i], ...out }; }
        }, isNew ? `„${name}“ angelegt` : `„${name}“ geändert`);
        return true;
      } },
    ],
  });
}

async function deleteBirthday(ctx, b) {
  if (!(await confirmDialog(`„${b.name}“ wirklich löschen?`, { title: 'Eintrag löschen', ok: 'Löschen', danger: true }))) return;
  ctx.store.update((s) => { s.birthdays = s.birthdays.filter((x) => x.id !== b.id); }, `„${b.name}“ gelöscht`);
  undoToast('Eintrag gelöscht', ctx);
}

// =====================================================================================
// INFOS & NOTIZEN
// =====================================================================================
function infoStatus(info, t) {
  if (info.to && info.to < t) return 'expired';
  if (info.from && info.from > t) return 'future';
  return 'active';
}

function renderInfos(root, ctx) {
  const { state, params } = ctx;
  const t = today();
  const q = lower(params.q);
  const showExpired = params.expired === '1';
  const list = (state.infos || []).filter((i) => !q || lower(i.text + ' ' + staffName(state, i.staffId)).includes(q));
  const sortKey = (i) => (i.pinned ? '0' : '1') + (i.from || '0000');
  const active = list.filter((i) => infoStatus(i, t) === 'active').sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const future = list.filter((i) => infoStatus(i, t) === 'future').sort((a, b) => (a.from || '').localeCompare(b.from || ''));
  const expired = list.filter((i) => infoStatus(i, t) === 'expired').sort((a, b) => (b.to || '').localeCompare(a.to || ''));

  root.append(h('div.ev-toolbar',
    searchBox(ctx, 'Notizen durchsuchen …'),
    h('span.grow'),
    h('button.btn.btn-primary', { type: 'button', onclick: () => editInfo(ctx, null) }, '＋ Neue Info')));
  root.append(h('p.muted.ev-intro', 'Wichtige Informationen mit Gültigkeitszeitraum – z.B. „Frau X ab Mai freitags erst ab 13:30“. Infos mit Zeitraum erscheinen im Kalender an den betreffenden Tagen; angeheftete stehen immer oben.'));

  if (!(state.infos || []).length) {
    root.append(emptyHint('Noch keine Infos oder Notizen.', h('button.btn.btn-primary', { onclick: () => editInfo(ctx, null) }, '＋ Erste Info anlegen')));
    return;
  }
  const section = (title, arr, extra) => h('section.card.ev-card', h('div.card-head', h('h2', title), h('span.pill', String(arr.length)), extra || null),
    arr.length ? h('div.info-grid', arr.map((i) => infoCard(ctx, i, t))) : h('p.muted', 'Keine.'));
  root.append(section('Aktuell gültig', active));
  if (future.length) root.append(section('Kommt noch', future));
  const exp = h('section.card.ev-card', h('div.card-head', h('h2', 'Abgelaufen'), h('span.pill', String(expired.length)),
    h('button.btn.btn-small', { type: 'button', onclick: () => ctx.setParams({ expired: showExpired ? '' : '1' }) }, showExpired ? 'Ausblenden' : 'Anzeigen')));
  if (showExpired) exp.append(expired.length ? h('div.info-grid', expired.map((i) => infoCard(ctx, i, t))) : h('p.muted', 'Keine.'));
  root.append(exp);
}

function infoCard(ctx, info, t) {
  const st = infoStatus(info, t);
  const hidden = info.confidential && !revealed.has(info.id);
  const validity = info.from && info.to ? `${D.fmt(info.from)} – ${D.fmt(info.to)}` : info.from ? `ab ${D.fmt(info.from)}` : info.to ? `bis ${D.fmt(info.to)}` : 'ohne Zeitraum';
  const textBox = hidden
    ? h('button.info-hidden', { type: 'button', title: 'Vertrauliche Notiz anzeigen', onclick: () => { revealed.add(info.id); ctx.refresh(); } },
      h('span.info-blur', { 'aria-hidden': 'true' }, 'Vertraulicher Inhalt verdeckt'), h('span.info-reveal', '👁 Klicken zum Anzeigen'))
    : h('div.info-text', info.text);
  return h('article.info-card' + (info.pinned ? '.info-pinned' : '') + (st === 'expired' ? '.info-expired' : ''),
    h('div.info-head',
      info.pinned ? h('span', { title: 'Angeheftet' }, '📌') : null,
      info.confidential ? h('span.info-conf', { title: 'Vertraulich' }, '🔒 vertraulich') : null,
      h('span.info-valid', '🗓 ' + validity),
      st === 'future' ? h('span.pill', 'ab ' + D.fmt(info.from, { short: true })) : st === 'expired' ? h('span.pill', 'abgelaufen') : null,
      h('span.grow'),
      info.confidential && !hidden ? h('button.icon-btn', { type: 'button', title: 'Wieder verdecken', 'aria-label': 'Wieder verdecken', onclick: () => { revealed.delete(info.id); ctx.refresh(); } }, '🙈') : null,
      h('button.icon-btn', { type: 'button', title: info.pinned ? 'Lösen' : 'Anheften', 'aria-label': info.pinned ? 'Lösen' : 'Anheften', onclick: () => ctx.store.update((s) => { const x = s.infos.find((y) => y.id === info.id); if (x) x.pinned = !x.pinned; }, info.pinned ? 'Info gelöst' : 'Info angeheftet') }, info.pinned ? '📍' : '📌'),
      h('button.icon-btn', { type: 'button', title: 'Bearbeiten', 'aria-label': 'Info bearbeiten', onclick: () => editInfo(ctx, info) }, '✎'),
      h('button.icon-btn', { type: 'button', title: 'Löschen', 'aria-label': 'Info löschen', onclick: () => deleteInfo(ctx, info) }, '🗑')),
    textBox,
    info.staffId ? h('div.info-person', '👤 ' + staffName(ctx.state, info.staffId)) : null);
}

function editInfo(ctx, info) {
  const isNew = !info;
  const err = h('p.danger-text.ev-err', { role: 'alert' });
  const f = {
    text: h('textarea.input', { rows: 4, placeholder: 'z.B. Frau Muster ab Mai freitags erst ab 13:30', autofocus: true }, info?.text || ''),
    from: input({ type: 'date', value: info?.from || '' }),
    to: input({ type: 'date', value: info?.to || '' }),
    staffId: select(staffOptions(ctx.state, '– keine bestimmte Person –'), info?.staffId || ''),
    pinned: checkbox('📌 Anheften (steht immer oben)', info?.pinned),
    confidential: checkbox('🔒 Vertraulich (Text wird verdeckt, bis du draufklickst)', info?.confidential),
  };
  modal({
    title: isNew ? 'Neue Info / Notiz' : 'Info bearbeiten',
    body: h('div.stack',
      field('Text *', f.text),
      h('div.form-grid', field('Gültig ab', f.from, 'Leer = sofort'), field('Gültig bis', f.to, 'Leer = unbegrenzt'), field('Betrifft', f.staffId)),
      f.pinned.el, f.confidential.el, err),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Speichern', kind: 'primary', onClick: () => {
        const out = { text: f.text.value.trim(), from: f.from.value, to: f.to.value, staffId: f.staffId.value, pinned: f.pinned.input.checked, confidential: f.confidential.input.checked };
        if (!out.text) { err.textContent = 'Bitte einen Text eingeben.'; f.text.focus(); return false; }
        if (out.from && out.to && out.to < out.from) { err.textContent = '„Gültig bis“ liegt vor „Gültig ab“.'; return false; }
        ctx.store.update((s) => {
          if (isNew) s.infos.push({ id: uid('in'), ...out });
          else { const i = s.infos.findIndex((x) => x.id === info.id); if (i >= 0) s.infos[i] = { ...s.infos[i], ...out }; }
        }, isNew ? 'Info angelegt' : 'Info geändert');
        return true;
      } },
    ],
  });
}

async function deleteInfo(ctx, info) {
  if (!(await confirmDialog('Diese Info wirklich löschen?', { title: 'Info löschen', ok: 'Löschen', danger: true }))) return;
  ctx.store.update((s) => { s.infos = s.infos.filter((x) => x.id !== info.id); }, 'Info gelöscht');
  undoToast('Info gelöscht', ctx);
}

// =====================================================================================
// SCHULFERIEN
// =====================================================================================
const SCHOOL_NAMES = ['Osterferien', 'Pfingstferien', 'Sommerferien', 'Herbstferien', 'Weihnachtsferien', 'Beweglicher Ferientag'];

function renderSchool(root, ctx) {
  const { state } = ctx;
  const t = today();
  const list = [...(state.schoolHolidays || [])].sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  root.append(h('div.ev-toolbar',
    h('button.btn.btn-gold', { type: 'button', onclick: () => importNRW(ctx) }, '📥 NRW-Ferien eintragen …'),
    h('span.grow'),
    h('button.btn.btn-primary', { type: 'button', onclick: () => editSchool(ctx, null) }, '＋ Ferien eintragen')));
  root.append(h('p.muted.ev-intro', 'Schulferien werden im Kalender hellgrün markiert. ',
    state.settings.schoolHolidayRelaxVm ? 'In den Ferien gilt eine Unterbesetzung am Vormittag als erlaubt (orange statt rot) – einstellbar unter Einstellungen → Allgemein.' : ''));

  if (!list.length) {
    root.append(emptyHint('Noch keine Schulferien eingetragen.', h('button.btn.btn-gold', { onclick: () => importNRW(ctx) }, '📥 NRW-Ferien 2025–2030 eintragen')));
    return;
  }
  const byYear = new Map();
  for (const f of list) {
    const y = (f.start || '').slice(0, 4) || '–';
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(f);
  }
  for (const [y, arr] of byYear) {
    const isSel = String(ctx.year) === y;
    const days = arr.reduce((n, f) => n + (f.start ? D.diffDays(f.start, f.end || f.start) + 1 : 0), 0);
    root.append(h('section.card.ev-card' + (isSel ? '.sf-current' : ''),
      h('div.card-head', h('h2', `Ferienbeginn ${y}`), h('span.muted', `${arr.length} Einträge · ${days} Tage`), isSel ? h('span.pill', 'gewähltes Jahr') : null),
      h('div.table-wrap', h('table.table.sf-table',
        h('thead', h('tr', h('th', 'Ferien'), h('th', 'Von'), h('th', 'Bis'), h('th.num', 'Tage'), h('th', 'Status'), h('th', h('span.hidden', 'Aktionen')))),
        h('tbody', arr.map((f) => {
          const end = f.end || f.start;
          const status = end < t ? 'vorbei' : f.start > t ? relDays(D.diffDays(t, f.start)) : 'läuft gerade';
          return h('tr' + (end < t ? '.sf-past' : ''),
            h('td', h('span.tag.tag-school', f.name || 'Ferien')),
            h('td.nowrap', D.fmt(f.start, { weekday: true })),
            h('td.nowrap', D.fmt(end, { weekday: true })),
            h('td.num', String(D.diffDays(f.start, end) + 1)),
            h('td', h('span' + (status === 'läuft gerade' ? '.ev-rel.ev-rel-now' : '.muted'), status)),
            h('td.nowrap.sf-actions',
              h('button.icon-btn', { type: 'button', title: 'Bearbeiten', 'aria-label': 'Bearbeiten: ' + (f.name || ''), onclick: () => editSchool(ctx, f) }, '✎'),
              h('button.icon-btn', { type: 'button', title: 'Löschen', 'aria-label': 'Löschen: ' + (f.name || ''), onclick: () => deleteSchool(ctx, f) }, '🗑')));
        }))))));
  }
}

function editSchool(ctx, f) {
  const isNew = !f;
  const err = h('p.danger-text.ev-err', { role: 'alert' });
  const listId = 'sf-names';
  const name = input({ value: f?.name || '', placeholder: 'z.B. Sommerferien', list: listId, autofocus: true });
  name.setAttribute('list', listId);
  const start = input({ type: 'date', value: f?.start || '' });
  const end = input({ type: 'date', value: f?.end || '' });
  start.addEventListener('change', () => { if (!end.value || end.value < start.value) end.value = start.value; });
  modal({
    title: isNew ? 'Schulferien eintragen' : 'Schulferien bearbeiten',
    body: h('div.stack',
      h('datalist', { id: listId }, SCHOOL_NAMES.map((n) => h('option', { value: n }))),
      field('Bezeichnung', name),
      h('div.form-grid', field('Erster Ferientag *', start), field('Letzter Ferientag *', end, 'Bei einem einzelnen Tag gleiches Datum')),
      err),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Speichern', kind: 'primary', onClick: () => {
        const out = { name: name.value.trim() || 'Ferien', start: start.value, end: end.value || start.value };
        if (!out.start) { err.textContent = 'Bitte den ersten Ferientag wählen.'; return false; }
        if (out.end < out.start) { err.textContent = 'Der letzte Ferientag liegt vor dem ersten.'; return false; }
        ctx.store.update((s) => {
          if (isNew) s.schoolHolidays.push({ id: uid('sf'), ...out });
          else { const i = s.schoolHolidays.findIndex((x) => x.id === f.id); if (i >= 0) s.schoolHolidays[i] = { ...s.schoolHolidays[i], ...out }; }
        }, isNew ? `${out.name} eingetragen` : `${out.name} geändert`);
        return true;
      } },
    ],
  });
}

async function deleteSchool(ctx, f) {
  if (!(await confirmDialog(`„${f.name}“ (${D.fmt(f.start)} – ${D.fmt(f.end || f.start)}) löschen?`, { title: 'Ferien löschen', ok: 'Löschen', danger: true }))) return;
  ctx.store.update((s) => { s.schoolHolidays = s.schoolHolidays.filter((x) => x.id !== f.id); }, `${f.name} gelöscht`);
  undoToast('Ferien gelöscht', ctx);
}

/** Welche eingebauten NRW-Ferien fehlen noch? Überschneidungen mit vorhandenen Einträgen werden übersprungen. */
export function planNRWImport(existing, years) {
  const add = [], skip = [];
  for (const f of NRW_SCHOOL_HOLIDAYS) {
    if (!years.includes(Number(f.start.slice(0, 4))) && !years.includes(Number(f.end.slice(0, 4)))) continue;
    const clash = existing.find((x) => x.start && x.start <= f.end && (x.end || x.start) >= f.start);
    if (clash) skip.push({ ...f, clash }); else add.push(f);
  }
  return { add, skip };
}

function importNRW(ctx) {
  const years = [...new Set(NRW_SCHOOL_HOLIDAYS.map((f) => Number(f.start.slice(0, 4))))].filter((y) => y >= 2025);
  const checks = years.map((y) => checkbox(String(y), y >= ctx.year - 1 && y <= ctx.year + 1 || y === D.ymd(today()).y));
  const preview = h('div.sf-preview');
  const chosen = () => years.filter((_, i) => checks[i].input.checked);
  const upd = () => {
    const { add, skip } = planNRWImport(ctx.store.get().schoolHolidays || [], chosen());
    preview.replaceChildren(
      h('p', h('strong', `${add.length} neue Einträge`), skip.length ? ` · ${skip.length} schon vorhanden/überschneidend (werden übersprungen)` : ''),
      add.length ? h('ul.sf-preview-list', add.map((f) => h('li', `${f.name}: ${D.fmt(f.start)} – ${D.fmt(f.end)}`))) : null,
      skip.length ? h('details', h('summary', 'Übersprungen'), h('ul.sf-preview-list.muted', skip.map((f) => h('li', `${f.name} ${D.fmt(f.start)} – ${D.fmt(f.end)} (überschneidet „${f.clash.name}“ ${D.fmt(f.clash.start)}–${D.fmt(f.clash.end || f.clash.start)})`)))) : null);
  };
  for (const c of checks) c.input.addEventListener('change', upd);
  upd();
  modal({
    title: 'NRW-Schulferien eintragen',
    wide: true,
    body: h('div.stack',
      ctx.state.settings.state !== 'NW' ? h('p.warn', '⚠ Dein Bundesland ist nicht NRW – diese Daten gelten nur für Nordrhein-Westfalen.') : null,
      h('div.sf-warn', '⚠ Eingebaute Daten nach der Ferienordnung NRW (bis Schuljahr 2029/30). Bitte mit ', h('strong', 'schulministerium.nrw.de'), ' prüfen. Bewegliche Ferientage legt jede Schule selbst fest – die trägst du bei Bedarf einzeln ein. In NRW gibt es keine Winterferien; Pfingstferien sind meist nur der Dienstag nach Pfingsten.'),
      h('div', h('span.field-label', 'Für welche Jahre?'), h('div.row.sf-years', checks.map((c) => c.el))),
      preview),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Eintragen', kind: 'primary', onClick: () => {
        const { add } = planNRWImport(ctx.store.get().schoolHolidays || [], chosen());
        if (!add.length) { toast('Nichts einzutragen – alles schon vorhanden.', { type: 'warn' }); return true; }
        ctx.store.update((s) => { for (const f of add) s.schoolHolidays.push({ id: uid('sf'), ...f }); }, `${add.length} NRW-Ferien eingetragen`);
        toast(`${add.length} Ferien eingetragen – bitte mit schulministerium.nrw.de prüfen.`, { type: 'success', timeout: 5000 });
        return true;
      } },
    ],
  });
}
