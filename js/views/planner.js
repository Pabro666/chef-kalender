// Planer – Herzstück: Personen-Zeilen × Tage (Monat / Quartal / Jahr) mit Besetzungs-Ampel.
// Ersetzt das Excel-Hauptraster. Das Raster wird als HTML-Text gebaut (schnell, auch 15 × 366 Zellen)
// und über wenige delegierte Ereignis-Listener bedient (kein Listener pro Zelle).
// Routen-Parameter: m=YYYY-MM, mode=month|quarter|year, role=<Rolle>, all=1 (Ausgeschiedene), sv=abs (Ist/Soll),
// aus=<ausgeblendete Filter, kommagetrennt – gleiche IDs wie im Kalender>, p=<Person>
import { h, modal, toast, popover, closePopover, esc, num, field, select, checkbox, input } from '../ui/dom.js';
import { codePicker, dayDetails, codeChip, statusBadge, editDayNote, markColors } from '../ui/common.js';
import * as E from '../core/engine.js';
import * as D from '../core/dates.js';
import { METRICS } from '../core/model.js';

// ---------- UI-Gedächtnis (überlebt das Neu-Rendern, nicht das Neuladen) ----------
const mem = {
  view: { key: null, ym: null }, // zuletzt gezeigter Zeitraum (für Scroll-Wiederherstellung)
  scroll: {}, // key -> {l, t}
  q: '', // Namenssuche
  paintOn: false,
  paintCode: null, // null = nichts gewählt, '' = Radiergummi
  paintMark: null, // null = keine Markierung gewählt, 'm1'..'m6' = Markierung, '' = Markierung entfernen
  skip: true, // bei Abwesenheit freie Tage / So / Feiertage überspringen
  legend: false,
  focus: null, // {sid, iso} – Tastatur-Fokus
  refocus: false,
  typeBuf: '',
  typeTimer: null,
};
let cur = null; // aktueller Render-Kontext
let drag = null; // laufende Mausauswahl
let lastPointer = 'mouse';
let selCells = []; // markierte td-Elemente

const MODES = [['month', 'Monat'], ['quarter', 'Quartal'], ['year', 'Jahr']];
// Filter-/Legendenleiste wie im Kalender (gleiche IDs und Farbfelder .sw-*, damit Routen-Parameter `aus=` und
// Farbanpassungen in den Einstellungen überall gleich wirken). Ausblenden ändert nur die Anzeige, nie die Besetzung.
const FILTERS = [
  { id: 'abs', label: 'Abwesenheiten', sw: 'sw-abs', tip: 'Urlaub, Krank, Frei, Schule und Urlaubsanfragen in den Zellen' },
  { id: 'shift', label: 'Schichten', sw: 'sw-shift', tip: 'Geplante Arbeitszeiten (t, v, n …) in den Zellen' },
  { id: 'duty', label: 'Notdienste', sw: 'sw-duty', tip: 'Notdienst-Balken in den Zellen und Notdienste in der Zeile „Ereignisse“' },
  { id: 'hol', label: 'Feiertage', sw: 'sw-hol', tip: 'Feiertage und Brauchtumstage (Spaltenfarbe und Ereignisse)' },
  { id: 'school', label: 'Ferien', sw: 'sw-school', tip: 'Schulferien (Färbung der Kopfzeilen)' },
  { id: 'bday', label: 'Geburtstage', sw: 'sw-bday', tip: 'Geburtstage in der Zeile „Ereignisse“' },
  { id: 'evPriv', label: 'Termine privat', sw: 'sw-privat', tip: 'Private Termine in der Zeile „Ereignisse“' },
  { id: 'evApo', label: 'Termine Apotheke & Team', sw: 'sw-apotheke', tip: 'Termine der Apotheke und des Teams in der Zeile „Ereignisse“' },
  { id: 'note', label: 'Tagesinfos', sw: 'sw-note', tip: 'Zeile „Info“ mit den Tagesinfos' },
  { id: 'mark', label: 'Markierungen', sw: 'sw-mark', tip: 'Farbige Markierungen (Person + Tag)' },
];
function readFilters(params) {
  const off = new Set(String(params.aus || '').split(',').filter(Boolean));
  return Object.fromEntries(FILTERS.map((f) => [f.id, !off.has(f.id)]));
}
const ownerOf = (state) => state.staff.find((s) => s.isOwner) || null;
const isPrivateEv = (ev) => !!ev.private || ev.category === 'privat';
/** Abwesenheits-Kürzel (Urlaub, Krank, Frei, Schule, Anfrage …)? */
const isAbsCode = (def) => !!def && !!(def.absent || def.vacation || def.sick || def.request);

const STAFFING_ROWS = [
  ['vm', 'Vormittag'], ['nm', 'Nachmittag'], ['vPta', 'V-PTA'], ['nPta', 'N-PTA'], ['vApo', 'V-Apo'], ['nApo', 'N-Apo'],
];

// ---------- Zeitraum ----------
function resolve(ctx) {
  const p = ctx.params;
  const mode = MODES.some(([m]) => m === p.mode) ? p.mode : 'month';
  const t = D.today();
  let ym = /^\d{4}-\d{2}$/.test(p.m || '') ? p.m : null;
  if (!ym) ym = Number(t.slice(0, 4)) === ctx.year ? t.slice(0, 7) : `${ctx.year}-01`;
  if (Number(ym.slice(0, 4)) !== ctx.year) ym = `${ctx.year}-${ym.slice(5)}`; // Jahr in der Kopfzeile gewechselt
  const y = ctx.year;
  const m0 = Math.min(11, Math.max(0, Number(ym.slice(5)) - 1));
  let days;
  if (mode === 'month') days = D.monthDays(y, m0);
  else if (mode === 'quarter') {
    const q0 = Math.floor(m0 / 3) * 3;
    days = [...D.monthDays(y, q0), ...D.monthDays(y, q0 + 1), ...D.monthDays(y, q0 + 2)];
  } else days = D.yearDays(y);
  const title = mode === 'month' ? `${D.MONTHS[m0]} ${y}`
    : mode === 'quarter' ? `${Math.floor(m0 / 3) + 1}. Quartal ${y} (${D.MONTHS_SHORT[Math.floor(m0 / 3) * 3]}–${D.MONTHS_SHORT[Math.floor(m0 / 3) * 3 + 2]})`
      : `Jahr ${y}`;
  return { mode, ym: `${y}-${String(m0 + 1).padStart(2, '0')}`, y, m0, days, title, key: mode + '|' + (mode === 'year' ? y : mode === 'quarter' ? `${y}-Q${Math.floor(m0 / 3)}` : ym) };
}

function goMonth(ctx, R, delta) {
  const step = R.mode === 'year' ? 12 : R.mode === 'quarter' ? 3 : 1;
  const next = D.addMonths(R.ym + '-01', delta * step).slice(0, 7);
  setMonth(ctx, next);
}
function setMonth(ctx, ym) {
  const y = Number(ym.slice(0, 4));
  ctx.setParams({ m: ym });
  if (y !== ctx.year) ctx.setYear(y);
}

// ---------- Daten-Helfer ----------
function setEntry(draft, sid, iso, fn) {
  draft.entries ||= {};
  const map = (draft.entries[sid] ||= {});
  const e = { ...(map[iso] || {}) };
  fn(e);
  for (const k of ['code', 'note', 'pharmacyId', 'mark']) if (!e[k]) delete e[k];
  if (!Number(e.hours)) delete e.hours;
  if (Object.keys(e).length) map[iso] = e; else delete map[iso];
  if (!Object.keys(map).length) delete draft.entries[sid];
}

/** "+1,5" / "-2" / "1:30" / "−0,75 h" -> Zahl; '' -> 0; ungültig -> NaN */
export function parseHours(str) {
  const s = String(str ?? '').trim().replace(/[−–]/g, '-').replace(/\s+|h$|std\.?$/gi, '').replace(',', '.');
  if (!s) return 0;
  const m = s.match(/^([+-]?)(\d+):(\d{1,2})$/);
  let v;
  if (m) v = (Number(m[2]) + Number(m[3]) / 60) * (m[1] === '-' ? -1 : 1);
  else v = /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  if (!isFinite(v) || Math.abs(v) > 24) return NaN;
  return Math.round(v * 100) / 100;
}

function fmtHours(v) {
  const n = Number(v) || 0;
  return (n > 0 ? '+' : n < 0 ? '−' : '') + num(Math.abs(n), 2);
}

function shortName(st) { return st.short || st.name || '?'; }

function whoWhen(targets) {
  const names = [...new Set(targets.map((t) => t.st.name || t.st.short))];
  const who = names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
  const isos = targets.map((t) => t.iso).sort();
  const when = isos.length === 1 ? D.fmt(isos[0], { short: true }) : `${D.fmt(isos[0], { short: true })}–${D.fmt(isos.at(-1), { short: true })}`;
  return `${who}, ${when}`;
}

// ---------- Ansicht ----------
export default {
  id: 'planer',
  title: 'Planer',
  icon: '🗓️',
  render(root, ctx) {
    const t0 = performance.now();
    const state = ctx.state;
    const R = resolve(ctx);
    const pid = ctx.pharmacyId;
    const includeInactive = ctx.params.all === '1';
    const roleF = ctx.params.role || '';
    const showAbs = ctx.params.sv === 'abs';
    const F = readFilters(ctx.params);
    const pf = ctx.params.p || ''; // Personenfilter (Mitarbeiter-ID)
    const owner = ownerOf(state);
    const first = R.days[0], last = R.days.at(-1);

    // Personen im Zeitraum
    let list = E.staffList(state, { pharmacyId: pid, includeInactive, year: R.y })
      .filter((s) => includeInactive || ((!s.startDate || s.startDate <= last) && (!s.endDate || s.endDate >= first)));
    if (roleF) list = list.filter((s) => s.roleId === roleF);
    if (pf) list = list.filter((s) => s.id === pf);
    const groups = [];
    const roleIdx = new Map(state.roles.map((r, i) => [r.id, i]));
    for (const r of state.roles) {
      const members = list.filter((s) => s.roleId === r.id);
      if (members.length) groups.push({ role: r, members });
    }
    const orphans = list.filter((s) => !roleIdx.has(s.roleId));
    if (orphans.length) groups.push({ role: { id: '', name: 'Ohne Rolle', color: '' }, members: orphans });
    const rows = groups.flatMap((g) => g.members);

    // Tages-Infos
    const today = D.today();
    const wkStart = D.mondayOf(today), wkEnd = D.addDays(wkStart, 5); // Mo–Sa wie in der Excel
    const dutyByDay = new Map();
    if (F.duty) {
      for (const d of state.duties || []) {
        if (d.date < first || d.date > last) continue;
        if (pf && d.apoId !== pf && d.ptaId !== pf && d.driverId !== pf) continue;
        (dutyByDay.get(d.date) || dutyByDay.set(d.date, []).get(d.date)).push(d);
      }
    }
    // Termine unter Filter (privat / Apotheke & Team) und Personenfilter – wie im Kalender
    const evVisible = (ev) => {
      if (isPrivateEv(ev) ? !F.evPriv : !F.evApo) return false;
      if (pf) return ev.staffId ? ev.staffId === pf : (!!owner && owner.id === pf); // Termine ohne Person gehören dem Chef
      return true;
    };
    const meta = R.days.map((iso) => {
      const wd = D.weekday(iso);
      const info = E.dayInfo(state, iso);
      const legal = F.hol ? info.holidays.filter((x) => x.kind === 'gesetzlich') : [];
      const custom = F.hol ? info.holidays.filter((x) => x.kind !== 'gesetzlich') : [];
      const events = info.events.filter(evVisible);
      const birthdays = F.bday ? info.birthdays : [];
      const school = F.school ? info.school : null;
      const note = F.note ? info.note : '';
      const duties = dutyByDay.get(iso) || [];
      const dutyStaff = new Set(duties.flatMap((d) => [d.apoId, d.ptaId, d.driverId]).filter(Boolean));
      const sd = E.staffingDay(state, iso, pid);
      let cls = '';
      if (iso >= wkStart && iso <= wkEnd) cls += ' wk';
      if (iso === today) cls += ' td';
      if (custom.length) cls += ' cu';
      if (legal.length) cls += ' ho';
      if (wd === 6) cls += ' su';
      if (wd === 0) cls += ' mo';
      if (iso.endsWith('-01')) cls += ' m1';
      return { iso, wd, info, legal, custom, events, birthdays, school, note, duties, dutyStaff, sd, cls };
    });

    cur = { ctx, R, rows, meta, state, pid, root, F };

    // ---------- Seitenaufbau ----------
    const view = h('div.planner-view' + (mem.paintOn ? '.painting' : ''));
    view.append(
      buildPrintHead(ctx, R),
      buildToolbar(ctx, R, state, meta),
      buildFilterBar(ctx, state, F, pf, owner),
      buildPalette(state),
      buildLegend(state),
    );

    const wrap = h('div.pl-wrap', { tabindex: '0', 'aria-label': 'Planer-Raster. Pfeiltasten bewegen, Buchstaben setzen ein Kürzel, Entf löscht, Enter öffnet die Auswahl.' });
    if (!rows.length) {
      view.append(h('div.empty-hint', h('p', state.staff.length ? 'Keine Mitarbeiter passen zum Filter.' : 'Noch keine Mitarbeiter angelegt.'),
        h('button.btn.btn-primary', { onclick: () => ctx.nav('personal') }, 'Mitarbeiter verwalten')));
    }
    wrap.innerHTML = buildTable(state, R, rows, groups, meta, showAbs, F);
    view.append(wrap, buildBelow(ctx, R, state, F, evVisible, pf));
    root.append(view);
    cur.wrap = wrap;
    cur.trs = [...wrap.querySelectorAll('tr.srow')];

    // Suche anwenden, Fokus-Zelle markieren
    applySearch();
    markFocus();

    // Ereignisse (delegiert)
    wrap.addEventListener('pointerdown', onPointerDown);
    wrap.addEventListener('pointermove', onPointerMove);
    wrap.addEventListener('click', onClick);
    wrap.addEventListener('keydown', onGridKey);
    wrap.addEventListener('scroll', () => { mem.scroll[R.key] = { l: wrap.scrollLeft, t: wrap.scrollTop }; }, { passive: true });

    // Scrollposition: gleicher Zeitraum -> wiederherstellen, sonst zum Monat/heute springen
    if (mem.view.key === R.key && mem.view.ym === R.ym && mem.scroll[R.key]) {
      wrap.scrollLeft = mem.scroll[R.key].l;
      wrap.scrollTop = mem.scroll[R.key].t;
    } else if (R.mode !== 'month') {
      const target = R.days.includes(today) && today.slice(0, 7) === R.ym ? today : R.ym + '-01';
      scrollToDay(target, true);
    }
    mem.view = { key: R.key, ym: R.ym };
    if (mem.refocus) { mem.refocus = false; wrap.focus({ preventScroll: true }); }
    cur.renderMs = Math.round(performance.now() - t0);
    wrap.dataset.renderMs = cur.renderMs;
  },
};

// ---------- Tabelle (als HTML-Text) ----------
function buildTable(state, R, rows, groups, meta, showAbs, F) {
  const n = meta.length;
  const compact = R.mode !== 'month';
  const dayW = R.mode === 'year' ? 22 : R.mode === 'quarter' ? 26 : 0;
  const nameW = compact ? 150 : 180;
  const sumW = 36;
  const out = [];
  const minW = nameW + 3 * sumW + n * (dayW || 30);
  out.push(`<table class="pl-table pl-${R.mode}" style="${dayW ? `width:${minW}px` : `width:100%;min-width:${minW}px`}">`);
  out.push('<colgroup>', `<col style="width:${nameW}px">`);
  for (let i = 0; i < n; i++) out.push(dayW ? `<col style="width:${dayW}px">` : '<col>');
  out.push(`<col style="width:${sumW}px"><col style="width:${sumW}px"><col style="width:${sumW}px">`, '</colgroup>');

  // ----- Kopf -----
  out.push('<thead>');
  if (compact) {
    out.push('<tr class="r-mon"><th class="name corner"></th>');
    let i = 0;
    while (i < n) {
      const m = meta[i].iso.slice(0, 7);
      let j = i;
      while (j < n && meta[j].iso.slice(0, 7) === m) j++;
      out.push(`<th class="mon" colspan="${j - i}" data-ym="${m}" title="${D.MONTHS[Number(m.slice(5)) - 1]} öffnen">${D.MONTHS[Number(m.slice(5)) - 1]}</th>`);
      i = j;
    }
    out.push('<th class="sum" colspan="3"></th></tr>');
  }
  // Ampel
  out.push('<tr class="r-amp"><th class="name corner" title="Gesamtstatus der Besetzung je Tag">Ampel</th>');
  for (let i = 0; i < n; i++) {
    const m = meta[i];
    const st = m.sd.status;
    const risk = m.sd.riskIfApproved;
    out.push(`<td class="ah${m.cls}" data-i="${i}" title="${esc(D.fmt(m.iso, { weekday: true }) + ': ' + E.STATUS_LABEL[st] + (risk ? ' – ⚠ knapp, wenn offene Urlaubsanfragen genehmigt werden' : ''))}"><i class="amp amp-${st}${risk ? ' risk' : ''}"></i></td>`);
  }
  out.push('<td class="sum s1"></td><td class="sum s2"></td><td class="sum s3"></td></tr>');
  // Ereignisse
  out.push('<tr class="r-ev"><th class="name corner">Ereignisse</th>');
  for (let i = 0; i < n; i++) {
    const m = meta[i];
    const items = [];
    for (const x of m.legal) items.push(['ho', 'Feiertag: ' + x.name]);
    for (const x of m.custom) items.push(['cu', x.name]);
    for (const e of m.events) items.push(['ev', 'Termin: ' + (e.time ? e.time + ' ' : '') + e.title]);
    for (const b of m.birthdays) items.push(['bd', '🎂 ' + b.name + (b.age ? ` (${b.age})` : '')]);
    for (const d of m.duties) items.push(['du', 'Notdienst: ' + dutyNames(state, d)]);
    if (m.note) items.push(['dn', '📝 ' + m.note]);
    const max = compact ? 2 : 4;
    const dots = items.filter(([k]) => k !== 'dn');
    const marks = dots.slice(0, max).map(([k]) => `<i class="mk mk-${k}"></i>`).join('') + (dots.length > max ? `<i class="mk-more">+</i>` : '');
    const tip = items.length ? D.fmt(m.iso, { weekday: true }) + '\n' + items.map((x) => x[1]).join('\n') : '';
    out.push(`<td class="eh${m.cls}" data-i="${i}"${tip ? ` title="${esc(tip)}"` : ''}>${marks}</td>`);
  }
  out.push('<td class="sum s1"></td><td class="sum s2"></td><td class="sum s3"></td></tr>');
  // Tagesinfo (Zeile entfällt, wenn der Filter „Tagesinfos“ aus ist)
  if (F.note) {
    out.push('<tr class="r-dn"><th class="name corner" title="Tagesinfo: kurze Notiz zum Tag – Feld anklicken zum Schreiben">Info</th>');
    for (let i = 0; i < n; i++) {
      const m = meta[i];
      const note = m.note;
      const tip = note ? `📝 Tagesinfo · ${D.fmt(m.iso, { weekday: true })}\n${note}\n(Klicken zum Bearbeiten)` : `Tagesinfo für ${D.fmt(m.iso, { weekday: true })} schreiben (klicken)`;
      out.push(`<td class="nh${m.cls}${note ? ' hdn' : ''}" data-i="${i}" title="${esc(tip)}">${note ? (compact ? '<span class="dn dn-i">i</span>' : `<span class="dn">${esc(note)}</span>`) : ''}</td>`);
    }
    out.push('<td class="sum s1"></td><td class="sum s2"></td><td class="sum s3"></td></tr>');
  }
  // KW
  out.push('<tr class="r-kw"><th class="name corner">KW</th>');
  for (let i = 0; i < n; i++) {
    const m = meta[i];
    const show = m.wd === 0;
    out.push(`<td class="kh${m.cls}">${show ? `<span>${compact ? '' : 'KW '}${String(D.isoWeek(m.iso)).padStart(2, '0')}</span>` : ''}</td>`);
  }
  out.push('<td class="sum s1"></td><td class="sum s2"></td><td class="sum s3"></td></tr>');
  // Datum
  out.push('<tr class="r-date"><th class="name corner">Datum</th>');
  for (let i = 0; i < n; i++) {
    const m = meta[i];
    let cls = m.cls;
    const tip = [D.fmt(m.iso, { long: true })];
    if (m.school) { cls += ' sf'; tip.push('Schulferien: ' + (m.school.name || '')); }
    if (m.duties.length) { cls += ' nd'; for (const d of m.duties) tip.push('Notdienst: ' + dutyNames(state, d)); }
    if (m.note) tip.push('📝 ' + m.note);
    out.push(`<td class="dh${cls}" data-i="${i}" title="${esc(tip.join('\n'))}">${Number(m.iso.slice(8))}</td>`);
  }
  out.push('<td class="sum s1"></td><td class="sum s2"></td><td class="sum s3"></td></tr>');
  // Wochentag
  out.push('<tr class="r-wd"><th class="name corner">Tag</th>');
  for (let i = 0; i < n; i++) {
    const m = meta[i];
    out.push(`<td class="wh${m.cls}${m.school ? ' sf' : ''}">${D.WEEKDAYS_SHORT[m.wd]}</td>`);
  }
  const range = R.mode === 'month' ? 'im Monat' : R.mode === 'quarter' ? 'im Quartal' : 'im Jahr';
  out.push(`<th class="sum s1" title="Urlaubstage ${range}">U</th><th class="sum s2" title="Krankheitstage ${range}">K</th><th class="sum s3" title="Überstunden ${range} (Summe der ±Stunden)">Ü</th></tr>`);
  out.push('</thead>');

  // ----- Personen -----
  out.push('<tbody>');
  let si = 0;
  const first = R.days[0], lastD = R.days.at(-1);
  const markById = new Map(markColors(state).map((m) => [m.id, m]));
  for (const g of groups) {
    out.push(`<tr class="grp" data-role="${esc(g.role.id)}"><th class="name grp-name"${g.role.color ? ` style="--rc:${esc(g.role.color)}"` : ''}>${esc(g.role.name)} <small>${g.members.length}</small></th><td class="grp-fill" colspan="${n}"></td><td class="sum s1"></td><td class="sum s2"></td><td class="sum s3"></td></tr>`);
    for (const st of g.members) {
      const nm = st.name || '(ohne Name)';
      const ent = state.entries?.[st.id] || {};
      let sv = 0, sk = 0, so = 0;
      const sub = [st.short && st.short !== nm ? st.short : '', st.active === false ? 'ausgeschieden' : '', st.endDate && st.endDate >= first && st.endDate <= lastD ? 'bis ' + D.fmt(st.endDate, { short: true }) : '', st.startDate && st.startDate >= first && st.startDate <= lastD ? 'ab ' + D.fmt(st.startDate, { short: true }) : ''].filter(Boolean).join(' · ');
      out.push(`<tr class="srow" data-s="${si}" data-name="${esc((nm + ' ' + (st.short || '')).toLowerCase())}"><th class="name pn" title="${esc(nm + ' – Mitarbeiter-Daten öffnen')}">${st.color ? `<i class="pdot" style="background:${esc(st.color)}"></i>` : ''}<span class="pn-t">${esc(nm)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</th>`);
      for (let i = 0; i < n; i++) {
        const m = meta[i];
        const iso = m.iso;
        const ds = E.dayStatus(state, st, iso);
        const e = ent[iso];
        let cls = 'c' + m.cls;
        let style = '';
        let inner = '';
        const tip = [`${nm} · ${D.fmt(iso, { weekday: true })}`];
        const employed = E.isEmployed(st, iso);
        if (!employed) { cls += ' out'; tip.push('nicht beschäftigt'); }
        const def = ds.codeDef;
        const hideCode = !!ds.code && (isAbsCode(def) ? !F.abs : def?.work ? !F.shift : false);
        if (hideCode) {
          // Nur ausgeblendet (Filter) – Zelle neutral, Kürzel bleibt gespeichert und zählt weiter zur Besetzung
          cls += ' fh';
          tip.push((def?.label || 'Kürzel ' + ds.code) + ' (per Filter ausgeblendet)');
          if (def?.vacation && !def.request) sv += def.vacation;
          if (def?.sick) sk += def.sick;
        } else if (ds.code) {
          if (def) style = `background:${def.color};color:${def.text || '#000'}`;
          inner = `<span class="cd">${esc(ds.code)}</span>`;
          cls += ' has';
          tip.push((def?.label || 'Kürzel ' + ds.code) + (ds.planned ? ` (Plan: ${ds.planned})` : ''));
          if (def?.request) cls += ' rq';
          if (def?.vacation && !def.request) sv += def.vacation;
          if (def?.sick) sk += def.sick;
        } else if (ds.planned && F.shift) {
          inner = `<span class="pl">${esc(ds.planned)}</span>`;
          tip.push('Plan: ' + (E.getCode(state, ds.planned)?.label || ds.planned));
        }
        const hrs = Number(e?.hours) || 0;
        if (hrs) {
          so += hrs;
          inner += `<b class="hr ${hrs > 0 ? 'pos' : 'neg'}">${compact ? (hrs > 0 ? '+' : '−') : fmtHours(hrs)}</b>`;
          tip.push(`${fmtHours(hrs)} Std.`);
        }
        if (e?.note) { inner += '<i class="nt"></i>'; tip.push('Notiz: ' + e.note); }
        const mk = e?.mark && F.mark ? markById.get(e.mark) : null;
        if (mk) {
          cls += ' mkd';
          style += (style ? ';' : '') + `--mk:${esc(mk.color)}`;
          inner += '<i class="mkc"></i>';
          tip.push('🏷 Markierung: ' + (mk.label || mk.id));
        }
        if (e?.pharmacyId && cur.ctx.multiPharmacy) { const ph = E.getPharmacy(state, e.pharmacyId); if (ph) tip.push('Einsatz: ' + ph.name); }
        if (m.dutyStaff.has(st.id)) {
          cls += ' dt';
          tip.push('🌙 Notdienst');
          if (ds.codeDef?.absent && !ds.request) { cls += ' conf'; tip.push('⚠ Notdienst eingeteilt, aber abwesend!'); }
        }
        out.push(`<td class="${cls}"${style ? ` style="${style}"` : ''} title="${esc(tip.join('\n'))}">${inner}</td>`);
      }
      out.push(`<td class="sum s1${sv ? ' v' : ''}">${sv ? num(sv) : ''}</td><td class="sum s2${sk ? ' k' : ''}">${sk ? num(sk) : ''}</td><td class="sum s3${so > 0 ? ' pos' : so < 0 ? ' neg' : ''}">${so ? fmtHours(so) : ''}</td></tr>`);
      si++;
    }
  }
  out.push('</tbody>');

  // ----- Besetzung -----
  out.push('<tfoot>');
  out.push(`<tr class="grp bs-head"><th class="name grp-name">Besetzung <small>${showAbs ? 'Ist/Soll' : 'Ist − Soll'}</small></th><td class="grp-fill" colspan="${n}"></td><td class="sum s1"></td><td class="sum s2"></td><td class="sum s3"></td></tr>`);
  for (const [mid, label] of STAFFING_ROWS) {
    const def = METRICS.find((x) => x.id === mid);
    let under = 0;
    out.push(`<tr class="bs" data-m="${mid}"><th class="name bs-name" title="${esc(def?.label || label)}">${label}</th>`);
    for (let i = 0; i < n; i++) {
      const m = meta[i];
      const x = m.sd.metrics[mid];
      let txt = '';
      if (x && x.status !== 'none' && x.status !== 'closed') {
        txt = showAbs && !compact ? `${x.ist}/${x.soll}` : x.diff > 0 ? '+' + x.diff : x.diff < 0 ? '−' + Math.abs(x.diff) : '0';
        if (x.status === 'under') under++;
      }
      const tip = x && x.soll !== null && !m.sd.closed ? `${def?.label || label} · ${D.fmt(m.iso, { weekday: true })}\nIst ${x.ist} / Soll ${x.soll} → ${E.STATUS_LABEL[x.status]}` : `${D.fmt(m.iso, { weekday: true })}: ${E.STATUS_LABEL[x?.status || 'none']}`;
      out.push(`<td class="bc status-${x?.status || 'none'}${m.cls.includes(' td') ? ' td' : ''}${m.cls.includes(' mo') ? ' mo' : ''}" data-i="${i}" title="${esc(tip)}">${txt}</td>`);
    }
    out.push(`<td class="sum s1"></td><td class="sum s2"></td><td class="sum s3 bs-cnt" title="Tage unterbesetzt">${under ? '▲' + under : ''}</td></tr>`);
  }
  out.push('</tfoot></table>');
  return out.join('');
}

function dutyNames(state, d) {
  const t = (state.settings.dutyTypes || []).find((x) => x.id === d.typeId);
  const names = [d.apoId, d.ptaId, d.driverId].map((id) => id && E.getStaff(state, id)).filter(Boolean).map((s) => s.name || s.short);
  const ph = state.pharmacies.length > 1 ? E.getPharmacy(state, d.pharmacyId)?.short : '';
  return [names.join(', ') || 'noch niemand eingeteilt', t?.label, ph].filter(Boolean).join(' · ');
}

// ---------- Werkzeugleiste ----------
function buildPrintHead(ctx, R) {
  const ph = ctx.pharmacyId === 'all' ? ctx.state.pharmacies.filter((p) => p.active !== false).map((p) => p.name).join(' / ') : E.getPharmacy(ctx.state, ctx.pharmacyId)?.name;
  return h('div.print-only.pl-print-head', h('strong', 'Dienstplan ' + R.title), h('span', ph || ''), h('small', 'Stand: ' + D.fmt(D.today())));
}

function buildToolbar(ctx, R, state, meta) {
  const under = meta.filter((m) => m.sd.status === 'under');
  const risk = meta.filter((m) => m.sd.riskIfApproved && m.sd.status !== 'under');
  const monthSel = select(D.MONTHS.map((mn, i) => ({ value: `${R.y}-${String(i + 1).padStart(2, '0')}`, label: `${mn} ${R.y}` })), R.ym,
    { 'aria-label': 'Monat wählen', class: 'input-compact pl-month', onchange: (e) => { mem.view.ym = null; setMonth(ctx, e.target.value); } });
  const roleSel = select([{ value: '', label: 'Alle Rollen' }, ...state.roles.map((r) => ({ value: r.id, label: r.name }))], ctx.params.role || '',
    { 'aria-label': 'Nach Rolle filtern', class: 'input-compact', onchange: (e) => ctx.setParams({ role: e.target.value }) });
  const search = input({ type: 'search', class: 'input-compact pl-search', placeholder: 'Name suchen …', value: mem.q, 'aria-label': 'Name suchen', oninput: (e) => { mem.q = e.target.value; applySearch(); } });
  const inactive = checkbox('Ausgeschiedene zeigen', ctx.params.all === '1', { onchange: (e) => ctx.setParams({ all: e.target.checked ? '1' : '' }) });
  const skip = checkbox('Bei Urlaub/Krank freie Tage überspringen', mem.skip, { onchange: (e) => { mem.skip = e.target.checked; } });
  skip.el.classList.add('pl-skip');
  skip.el.title = 'Wenn du mehrere Tage markierst und z. B. „u“ wählst, bekommen nur Tage einen Eintrag, an denen die Person laut Wochenplan arbeitet (keine Sonntage, keine Feiertage).';
  const svSel = select([{ value: '', label: 'Besetzung: Differenz' }, { value: 'abs', label: 'Besetzung: Ist/Soll' }], ctx.params.sv || '',
    { 'aria-label': 'Anzeige der Besetzung', class: 'input-compact', onchange: (e) => ctx.setParams({ sv: e.target.value }) });

  const nav = h('div.pl-nav',
    h('button.icon-btn', { 'aria-label': 'Zurück', title: 'Zurück (←)', onclick: () => goMonth(ctx, R, -1) }, '‹'),
    monthSel,
    h('button.icon-btn', { 'aria-label': 'Weiter', title: 'Weiter (→)', onclick: () => goMonth(ctx, R, 1) }, '›'),
    h('button.btn.btn-small', { onclick: () => { mem.view.ym = null; mem.scroll[R.key] = null; setMonth(ctx, D.today().slice(0, 7)); }, title: 'Zum heutigen Monat' }, 'Heute'),
    h('div.btn-group', MODES.map(([m, label]) => h('button.btn.btn-small', { 'aria-pressed': String(R.mode === m), onclick: () => ctx.setParams({ mode: m === 'month' ? '' : m }) }, label))));

  const chips = h('div.pl-chips',
    under.length ? h('button.status-badge.status-under.pl-chip', { title: 'Zum ersten unterbesetzten Tag springen', onclick: () => jumpTo(under[0].iso) }, `${under.length} ${under.length === 1 ? 'Tag' : 'Tage'} unterbesetzt`)
      : h('span.status-badge.status-over', 'Keine Unterbesetzung'),
    risk.length ? h('button.status-badge.status-relaxed.pl-chip', { title: 'Wird knapp, wenn offene Urlaubsanfragen genehmigt werden – zum ersten Tag springen', onclick: () => jumpTo(risk[0].iso) }, `⚠ ${risk.length} knapp bei Genehmigung`) : null);

  const tools = h('div.pl-tools',
    h('button.btn.btn-small', { 'aria-pressed': String(mem.legend), onclick: (e) => { mem.legend = !mem.legend; e.currentTarget.setAttribute('aria-pressed', String(mem.legend)); cur.root.querySelector('.pl-legend')?.classList.toggle('hidden', !mem.legend); } }, 'Legende'),
    h('button.btn.btn-small.pl-paint-toggle', { 'aria-pressed': String(mem.paintOn), title: 'Malmodus: Kürzel wählen, dann Tage anklicken oder überstreichen', onclick: (e) => togglePaint(e.currentTarget) }, '🖌 Malmodus'),
    h('button.btn.btn-small', { title: 'Drucken (A4 quer)', onclick: () => window.print() }, '🖨 Drucken'));

  return h('div.pl-toolbar',
    h('div.pl-titlebar', h('h1', 'Planer'), h('span.pl-title', R.title), chips),
    h('div.pl-bar', nav, h('div.grow'), tools),
    h('div.pl-bar.pl-filters', roleSel, search, svSel, inactive.el, skip.el));
}

// Filter-/Legendenleiste (gleiche Optik wie im Kalender: Checkbox + Farbfeld + Text, rechts Personenfilter)
function buildFilterBar(ctx, state, F, p, owner) {
  const toggle = (id, on) => {
    const off = FILTERS.filter((f) => (f.id === id ? !on : !F[f.id])).map((f) => f.id);
    ctx.setParams({ aus: off.join(',') });
  };
  // Markierungen: Farbkreis aus den 6 Markierungsfarben der Einstellungen
  const mc = markColors(state).map((m) => m.color).filter(Boolean);
  const markSw = mc.length ? `background:conic-gradient(${mc.map((c, i) => `${c} ${(i * 100 / mc.length).toFixed(2)}% ${((i + 1) * 100 / mc.length).toFixed(2)}%`).join(',')})` : '';
  const people = E.staffList(state, { pharmacyId: ctx.pharmacyId, includeInactive: ctx.params.all === '1' });
  if (p && !people.some((s) => s.id === p)) { const extra = E.getStaff(state, p); if (extra) people.push(extra); }
  return h('div.cal-filters.pl-cf', { role: 'group', 'aria-label': 'Anzeige-Filter' },
    FILTERS.map((f) => h('label.check.cal-filter', { title: f.tip + (F[f.id] ? ' – ausblenden' : ' – einblenden') },
      h('input', { type: 'checkbox', checked: F[f.id], dataset: { f: f.id }, onchange: (e) => toggle(f.id, e.target.checked) }),
      h('i.cal-sw.' + f.sw, { 'aria-hidden': 'true', ...(f.id === 'mark' && markSw ? { style: markSw } : {}) }), h('span', f.label))),
    h('span.grow'),
    owner ? h('button.btn.btn-small.pl-mine' + (p === owner.id ? '.active' : ''), {
      'aria-pressed': String(p === owner.id), title: 'Nur deine eigene Zeile, deine Dienste und Termine zeigen',
      onclick: () => ctx.setParams({ p: p === owner.id ? '' : owner.id }),
    }, 'Nur meine') : null,
    select([{ value: '', label: 'Alle Personen' }, ...people.map((s) => ({ value: s.id, label: (s.name || s.short || '?') + (s.isOwner ? ' (ich)' : '') }))], p,
      { class: 'input-compact cal-personsel pl-personsel', 'aria-label': 'Person', onchange: (e) => ctx.setParams({ p: e.target.value }) }));
}

function buildPalette(state) {
  const pal = h('div.pl-palette' + (mem.paintOn ? '' : '.hidden'), { role: 'toolbar', 'aria-label': 'Malmodus – Kürzel wählen' },
    h('span.pl-pal-label', 'Malen mit:'),
    state.codes.map((c) => h('button.pl-pal-code', {
      type: 'button', title: c.label, dataset: { code: c.id }, 'aria-pressed': String(mem.paintCode === c.id),
      style: { background: c.color, color: c.text || '#000' },
      onclick: () => setPaintCode(c.id),
    }, h('b', c.id), h('span', c.label))),
    h('button.pl-pal-code.pl-eraser', { type: 'button', dataset: { code: '' }, 'aria-pressed': String(mem.paintCode === ''), title: 'Radiergummi: Kürzel löschen (Plan gilt wieder) – Markierungen bleiben', onclick: () => setPaintCode('') }, '⌫ Radiergummi'),
    h('span.pl-pal-sep'),
    h('span.pl-pal-label', 'Markieren:'),
    markColors(state).map((m, i) => h('button.pl-pal-mark', {
      type: 'button', title: `Markierung „${m.label || i + 1}“ malen (Umschalt+${i + 1})`, dataset: { mark: m.id }, 'aria-pressed': String(mem.paintMark === m.id),
      style: `--mk:${m.color}`, onclick: () => setPaintMark(m.id),
    }, h('i.mark-dot'), h('span', m.label || String(i + 1)))),
    h('button.pl-pal-mark.pl-mark-eraser', { type: 'button', dataset: { mark: '' }, 'aria-pressed': String(mem.paintMark === ''), title: 'Markierungen entfernen (Kürzel bleiben)', onclick: () => setPaintMark('') }, '✕ Markierung weg'),
    h('button.btn.btn-small.btn-ghost', { onclick: () => togglePaint(cur.root.querySelector('.pl-paint-toggle')) }, 'Malmodus beenden'));
  return pal;
}

function togglePaint(btn) {
  mem.paintOn = !mem.paintOn;
  if (!mem.paintOn) { mem.paintCode = null; mem.paintMark = null; }
  btn?.setAttribute('aria-pressed', String(mem.paintOn));
  cur.root.querySelector('.pl-palette')?.classList.toggle('hidden', !mem.paintOn);
  cur.root.querySelector('.planner-view')?.classList.toggle('painting', mem.paintOn);
  if (mem.paintOn && mem.paintCode === null && mem.paintMark === null) toast('Malmodus: Wähle oben ein Kürzel oder eine Markierung und streiche dann über die Tage.', { timeout: 3000 });
}
function setPaintCode(code) {
  mem.paintCode = code;
  mem.paintMark = null;
  syncPalette();
}
function setPaintMark(mark) {
  mem.paintMark = mark;
  mem.paintCode = null;
  syncPalette();
}
function syncPalette() {
  for (const b of cur.root.querySelectorAll('.pl-pal-code')) b.setAttribute('aria-pressed', String(b.dataset.code === mem.paintCode));
  for (const b of cur.root.querySelectorAll('.pl-pal-mark')) b.setAttribute('aria-pressed', String(b.dataset.mark === mem.paintMark));
}

function buildLegend(state) {
  const sw = (cls, label) => h('span.lg-item', h('i.lg-sw.' + cls.replace(/ /g, '.')), label);
  return h('div.pl-legend.card' + (mem.legend ? '' : '.hidden'),
    h('div.lg-block', h('h3', 'Kürzel'), h('div.lg-codes',
      state.codes.map((c) => h('span.lg-item', codeChip(state, c.id, { small: true }), c.label)),
      h('span.lg-item', h('span.code-chip.code-small.code-planned', 't'), 'gestrichelt = laut Wochenplan'))),
    h('div.lg-block', h('h3', 'Tage'), h('div.lg-codes',
      sw('lg-su', 'Sonntag'), sw('lg-ho', 'Feiertag'), sw('lg-cu', 'Brauchtum'), sw('lg-td', 'Heute'), sw('lg-wk', 'Aktuelle Woche'),
      sw('lg-sf', 'Schulferien'), sw('lg-nd', 'Notdienst'), sw('lg-out', 'nicht beschäftigt'), sw('lg-dn', 'Tagesinfo (Zeile „Info“)'))),
    h('div.lg-block', h('h3', 'Markierungen (Person + Tag)'), h('div.lg-codes',
      markColors(state).map((m, i) => h('span.lg-item', h('i.lg-sw.lg-mark', { style: `--mk:${m.color}` }), `${m.label || 'Markierung ' + (i + 1)}`, h('kbd.lg-kbd', '⇧' + (i + 1)))),
      h('span.lg-item', h('kbd.lg-kbd', '⇧0'), 'Markierung entfernen'))),
    h('div.lg-block', h('h3', 'Ereignisse'), h('div.lg-codes',
      sw('mk mk-ho', 'Feiertag'), sw('mk mk-cu', 'Brauchtum'), sw('mk mk-ev', 'Termin'), sw('mk mk-bd', 'Geburtstag'), sw('mk mk-du', 'Notdienst'))),
    h('div.lg-block', h('h3', 'Besetzung'), h('div.lg-codes',
      statusBadge('under', 'rot = zu wenig'), statusBadge('relaxed', 'orange = zu wenig, in Ferien erlaubt'),
      statusBadge('ok', 'gelb = genau besetzt (kein Puffer)'), statusBadge('over', 'grün = Puffer'), statusBadge('none', 'grau = kein Bedarf / geschlossen'),
      h('span.lg-item', h('i.amp.amp-ok.risk.lg-amp'), '⚠ knapp, wenn offene Anfragen genehmigt werden'))),
    h('div.lg-block', h('h3', 'In der Zelle'), h('div.lg-codes',
      h('span.lg-item', h('b.lg-hr.pos', '+1,5'), 'Überstunden'), h('span.lg-item', h('b.lg-hr.neg', '−2'), 'Minusstunden'),
      h('span.lg-item', h('i.lg-note'), 'Notiz (Maus darauf)'), h('span.lg-item', h('i.lg-sw.lg-dt'), 'hat Notdienst'))),
    h('div.lg-block', h('h3', 'Bedienung'), h('p.lg-help',
      'Klick auf ein Feld: Kürzel wählen. Maus gedrückt halten und ziehen: mehrere Tage/Personen auf einmal. ',
      'Tastatur: Pfeile bewegen, Buchstabe setzt Kürzel (u, k, uv …), Ziffer öffnet ± Stunden, Entf löscht das Kürzel, Enter öffnet die Auswahl. ',
      'Umschalt+1…6 setzt eine Markierung, Umschalt+0 entfernt sie. Bild ↑/↓ wechselt den Monat. ',
      'Zeile „Info“ oder Datum anklicken: Tagesinfo schreiben. Farben und Namen der Markierungen: Einstellungen.')));
}

// ---------- Unter dem Raster: Monatsnotiz + Ereignisse ----------
function buildBelow(ctx, R, state, F, evVisible, pf) {
  const key = R.ym;
  const ta = h('textarea.input.pl-note', {
    rows: 4, placeholder: 'Wichtige Informationen / Termine für diesen Monat (z. B. Inventur, Urlaubssperre, Besprechungen) …',
    'aria-label': 'Monatsnotiz',
    onchange: (e) => {
      const v = e.target.value;
      if ((state.monthNotes?.[key] || '') === v) return;
      ctx.store.update((d) => { d.monthNotes ||= {}; if (v.trim()) d.monthNotes[key] = v; else delete d.monthNotes[key]; }, `Monatsnotiz ${D.MONTHS[R.m0]} geändert`);
    },
  });
  ta.value = state.monthNotes?.[key] || '';
  const first = key + '-01';
  const n = D.daysInMonth(R.y, R.m0);
  // Monatsliste unter denselben Filtern wie das Raster
  const items = E.upcoming(state, first, n).filter((x) => (x.type === 'holiday' ? F.hol
    : x.type === 'birthday' ? F.bday
      : x.type === 'event' ? evVisible(x.item)
        : x.type === 'duty' ? F.duty && (!pf || [x.item.apoId, x.item.ptaId, x.item.driverId].includes(pf))
          : true));
  if (F.note) {
    for (const iso of D.range(first, D.addDays(first, n - 1))) {
      const note = state.dayNotes?.[iso];
      if (note) items.push({ iso, type: 'daynote', title: note });
    }
  }
  const dnFirst = (x) => (x.type === 'daynote' ? 0 : 1);
  items.sort((a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : dnFirst(a) - dnFirst(b)));
  const icon = { holiday: '🎉', birthday: '🎂', event: '📌', duty: '🌙', daynote: '📝' };
  return h('div.pl-below',
    h('div.card.pl-note-card', h('h3', `Monatsnotiz ${D.MONTHS[R.m0]} ${R.y}`), ta, h('small', 'Wird beim Verlassen des Feldes gespeichert und mitgedruckt.')),
    h('div.card.pl-month-list', h('h3', `Im ${D.MONTHS[R.m0]}`),
      items.length ? h('ul', items.map((x) => h('li.pl-ml-' + x.type, x.type === 'daynote' ? {
        tabindex: '0', role: 'button', title: 'Tagesinfo bearbeiten',
        onclick: (e) => editDayNote(state, ctx.store, x.iso, e.currentTarget),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); editDayNote(state, ctx.store, x.iso, e.currentTarget); } },
      } : {},
        h('span.pl-ml-date', D.fmt(x.iso, { short: true })), h('span', icon[x.type] || '•', ' ',
          x.type === 'duty' ? 'Notdienst: ' + dutyNames(state, x.item) : x.type === 'event' && x.item.time ? `${x.item.time} ${x.title}` : x.title))))
        : h('p.muted', 'Keine Feiertage, Termine, Geburtstage, Notdienste oder Tagesinfos.')));
}

// ---------- Suche / Fokus / Scroll ----------
function applySearch() {
  if (!cur?.wrap) return;
  const q = mem.q.trim().toLowerCase();
  for (const tr of cur.trs) tr.classList.toggle('hidden', !!q && !tr.dataset.name.includes(q));
  for (const g of cur.wrap.querySelectorAll('tbody tr.grp')) {
    let el = g.nextElementSibling, any = false;
    while (el && el.classList.contains('srow')) { if (!el.classList.contains('hidden')) any = true; el = el.nextElementSibling; }
    g.classList.toggle('hidden', !any);
  }
}

function dayIndex(iso) { return cur.meta.findIndex((m) => m.iso === iso); }

function scrollToDay(iso, leftAlign = false) {
  const i = dayIndex(iso);
  if (i < 0 || !cur.wrap) return;
  const cell = cur.wrap.querySelector('tr.r-date')?.cells[i + 1];
  if (!cell) return;
  const nameW = cur.wrap.querySelector('tr.r-date th')?.offsetWidth || 150;
  const x = cell.offsetLeft - nameW - (leftAlign ? 4 * cell.offsetWidth : (cur.wrap.clientWidth - nameW) / 2);
  cur.wrap.scrollLeft = Math.max(0, x);
}

function jumpTo(iso) {
  scrollToDay(iso);
  const i = dayIndex(iso);
  const cells = [cur.wrap.querySelector('tr.r-amp')?.cells[i + 1], cur.wrap.querySelector('tr.r-date')?.cells[i + 1]].filter(Boolean);
  for (const c of cells) { c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash'); }
  cur.wrap.scrollIntoView({ block: 'nearest' });
}

function cellPos(td) {
  if (!td || !cur?.wrap?.contains(td) || !td.classList.contains('c')) return null;
  const tr = td.parentElement;
  const s = Number(tr.dataset.s);
  const d = td.cellIndex - 1;
  if (!(s >= 0) || d < 0 || d >= cur.meta.length) return null;
  return { s, d };
}
function tdAt(p) { return cur.trs[p.s]?.cells[p.d + 1] || null; }
function posToCell(p) { return { st: cur.rows[p.s], iso: cur.meta[p.d].iso, td: tdAt(p) }; }

function markFocus() {
  cur.wrap.querySelector('td.kf')?.classList.remove('kf');
  const p = focusPos(false);
  if (p) tdAt(p)?.classList.add('kf');
}
function focusPos(fallback = true) {
  if (mem.focus) {
    const s = cur.rows.findIndex((r) => r.id === mem.focus.sid);
    const d = dayIndex(mem.focus.iso);
    if (s >= 0 && d >= 0) return { s, d };
  }
  if (!fallback || !cur.rows.length) return null;
  const t = dayIndex(D.today());
  return { s: 0, d: t >= 0 ? t : 0 };
}
function setFocus(p, scroll = false) {
  mem.focus = { sid: cur.rows[p.s].id, iso: cur.meta[p.d].iso };
  markFocus();
  if (scroll) {
    const td = tdAt(p);
    if (!td) return;
    // sichtbar halten trotz fester Kopfzeilen/erster Spalte
    const w = cur.wrap, nameW = w.querySelector('tr.r-date th')?.offsetWidth || 150;
    const sumW = 3 * 36, headH = w.querySelector('thead')?.offsetHeight || 0;
    if (td.offsetLeft - w.scrollLeft < nameW) w.scrollLeft = td.offsetLeft - nameW;
    else if (td.offsetLeft + td.offsetWidth - w.scrollLeft > w.clientWidth - sumW) w.scrollLeft = td.offsetLeft + td.offsetWidth - w.clientWidth + sumW;
    if (td.offsetTop - w.scrollTop < headH) w.scrollTop = td.offsetTop - headH;
    else if (td.offsetTop + td.offsetHeight - w.scrollTop > w.clientHeight) w.scrollTop = td.offsetTop + td.offsetHeight - w.clientHeight;
  }
}

// ---------- Auswahl ----------
function rectCells(a, b) {
  const out = [];
  const s0 = Math.min(a.s, b.s), s1 = Math.max(a.s, b.s), d0 = Math.min(a.d, b.d), d1 = Math.max(a.d, b.d);
  for (let s = s0; s <= s1; s++) {
    if (cur.trs[s]?.classList.contains('hidden')) continue;
    for (let d = d0; d <= d1; d++) out.push(posToCell({ s, d }));
  }
  return out;
}
function clearSel() { for (const td of selCells) td.classList.remove('sel'); selCells = []; }
function showSel(cells) {
  clearSel();
  for (const c of cells) if (c.td) { c.td.classList.add('sel'); selCells.push(c.td); }
}
function armSelClear() {
  const fn = (e) => {
    if (e.target.closest?.('.popover') || e.target.closest?.('.modal-backdrop')) return;
    document.removeEventListener('pointerdown', fn, true);
    clearSel();
  };
  setTimeout(() => document.addEventListener('pointerdown', fn, true), 0);
}

function onPointerDown(e) {
  lastPointer = e.pointerType || 'mouse';
  if (e.button !== 0) return;
  const p = cellPos(e.target.closest('td'));
  if (!p) return;
  if (lastPointer === 'touch' && !mem.paintOn) return; // Touch: Tippen = click, Wischen = scrollen
  e.preventDefault();
  closePopover();
  cur.wrap.focus({ preventScroll: true });
  drag = { a: p, b: p };
  setFocus(p);
  showSel(rectCells(p, p));
}
function onPointerMove(e) {
  if (!drag) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const p = cellPos(el?.closest?.('td'));
  // automatisch weiterscrollen am Rand
  const r = cur.wrap.getBoundingClientRect();
  if (e.clientX > r.right - 30) cur.wrap.scrollLeft += 18;
  else if (e.clientX < r.left + 180 && cur.wrap.scrollLeft > 0) cur.wrap.scrollLeft -= 18;
  if (!p || (p.s === drag.b.s && p.d === drag.b.d)) return;
  drag.b = p;
  showSel(rectCells(drag.a, drag.b));
}
function onPointerUp() {
  if (!drag || !cur) return;
  const d = drag;
  drag = null;
  const cells = rectCells(d.a, d.b);
  if (!cells.length) { clearSel(); return; }
  if (mem.paintOn) {
    if (mem.paintMark !== null) { applyMark(cells, mem.paintMark); return; }
    if (mem.paintCode === null) { clearSel(); toast('Bitte zuerst oben ein Kürzel, eine Markierung oder den Radiergummi wählen.', { type: 'warn' }); return; }
    applyCode(cells, mem.paintCode);
    return;
  }
  openPicker(cells, tdAt(d.b));
}

function onClick(e) {
  const t = e.target;
  // Name -> Mitarbeiter
  const pn = t.closest('th.pn');
  if (pn) { const st = cur.rows[Number(pn.parentElement.dataset.s)]; if (st) cur.ctx.nav('personal', { id: st.id }); return; }
  const mon = t.closest('th.mon');
  if (mon) { cur.ctx.setParams({ m: mon.dataset.ym, mode: '' }); return; }
  const dn = t.closest('td.nh');
  if (dn) { const i = Number(dn.dataset.i); if (cur.meta[i]) editDayNote(cur.state, cur.ctx.store, cur.meta[i].iso, dn); return; }
  const info = t.closest('td.ah, td.eh, td.dh, td.bc');
  if (info) { const i = Number(info.dataset.i); if (cur.meta[i]) dayPopover(info, cur.meta[i].iso); return; }
  // Touch: Tippen auf eine Zelle
  if (lastPointer === 'touch' && !mem.paintOn) {
    const p = cellPos(t.closest('td'));
    if (p) { setFocus(p); const c = posToCell(p); showSel([c]); openPicker([c], c.td); }
  }
}

function dayPopover(anchor, iso) {
  const { state } = cur;
  const info = E.dayInfo(state, iso);
  const extra = [];
  for (const d of info.duties) extra.push(h('p.pl-pop-duty', '🌙 Notdienst: ', dutyNames(state, d)));
  for (const b of info.birthdays) if (b.wishes) extra.push(h('p.muted', `🎁 ${b.name}: ${b.wishes}`));
  popover(anchor, h('div.pl-day-pop', dayDetails(state, iso, cur.pid, { onEditNote: () => editDayNote(state, cur.ctx.store, iso, anchor) }), extra));
}

// ---------- Picker / Bearbeiten ----------
function reposition(pop, anchor) {
  const r = anchor.getBoundingClientRect();
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  let left = r.left, top = r.bottom + 6;
  if (left + pw > innerWidth - 8) left = innerWidth - pw - 8;
  if (left < 8) left = 8;
  if (top + ph > innerHeight - 8) top = Math.max(8, r.top - ph - 6);
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
}

function openPicker(cells, anchor) {
  if (!anchor) return;
  const { state } = cur;
  const multi = cells.length > 1;
  const curEnt = !multi ? E.entryFor(state, cells[0].st.id, cells[0].iso) : null;
  const curCode = curEnt?.code || null;
  const curMark = multi ? (new Set(cells.map((c) => E.entryFor(state, c.st.id, c.iso)?.mark || '')).size === 1 ? E.entryFor(state, cells[0].st.id, cells[0].iso)?.mark || null : null) : curEnt?.mark || null;
  const pop = codePicker(anchor, state, (code, opt) => {
    if (opt?.hours) { openHours(cells); return; }
    if (opt && 'mark' in opt) { applyMark(cells, opt.mark); return; }
    applyCode(cells, code);
  }, { allowHours: true, current: curCode, allowMark: true, currentMark: curMark });
  let head;
  if (multi) {
    const persons = new Set(cells.map((c) => c.st.id)).size;
    const days = new Set(cells.map((c) => c.iso)).size;
    const cb = checkbox('Freie Tage, Sonn- & Feiertage überspringen (bei Urlaub, Krank …)', mem.skip, { onchange: (e) => { mem.skip = e.target.checked; const g = cur.root.querySelector('.pl-skip input'); if (g) g.checked = mem.skip; } });
    head = h('div.pl-pick-head', h('strong', `${cells.length} Felder markiert`), h('span.muted', ` · ${persons} ${persons === 1 ? 'Person' : 'Personen'}, ${days} ${days === 1 ? 'Tag' : 'Tage'}`), cb.el);
  } else {
    const c = cells[0];
    const ds = E.dayStatus(state, c.st, c.iso);
    head = h('div.pl-pick-head', h('strong', c.st.name || c.st.short), h('span.muted', ' · ' + D.fmt(c.iso, { weekday: true })),
      ds.planned ? h('span.muted', ` · Plan: ${ds.planned}`) : null,
      !E.isEmployed(c.st, c.iso) ? h('div.warn', 'An diesem Tag nicht beschäftigt.') : null);
  }
  pop.firstChild.prepend(head);
  reposition(pop, anchor);
  armSelClear();
}

function skipDay(c) {
  const { state } = cur;
  return D.weekday(c.iso) === 6 || E.isClosedHoliday(state, c.iso) || !E.plannedCode(state, c.st, c.iso);
}

function applyCode(cells, code) {
  const { state, ctx } = cur;
  const def = code ? E.getCode(state, code) : null;
  let targets = cells.filter((c) => E.isEmployed(c.st, c.iso));
  const notEmployed = cells.length - targets.length;
  let skipped = 0;
  if (cells.length > 1 && def?.absent && mem.skip) {
    const before = targets.length;
    targets = targets.filter((c) => !skipDay(c));
    skipped = before - targets.length;
  }
  // nichts zu tun? (gleiches Kürzel bzw. schon leer)
  targets = targets.filter((c) => (E.entryFor(state, c.st.id, c.iso)?.code || '') !== (code || ''));
  if (!targets.length) {
    clearSel();
    if (notEmployed && cells.length === 1) toast('Die Person ist an diesem Tag nicht beschäftigt (Eintritt/Austritt).', { type: 'warn' });
    else if (skipped || notEmployed) toast('Keine passenden Tage – alle markierten Tage sind frei, Sonn-/Feiertage oder außerhalb der Beschäftigung.', { type: 'warn' });
    return;
  }
  const label = code ? `${def?.label || code} eingetragen: ${whoWhen(targets)}` : `Eintrag gelöscht: ${whoWhen(targets)}`;
  mem.refocus = document.activeElement === cur.wrap || cur.wrap.contains(document.activeElement) || !!document.activeElement?.closest?.('.popover');
  ctx.store.update((draft) => {
    for (const t of targets) setEntry(draft, t.st.id, t.iso, (e) => { if (code) e.code = code; else delete e.code; });
  }, label);
  if (targets.length > 1 || skipped || notEmployed) {
    const extra = [skipped ? `${skipped} freie Tage übersprungen` : '', notEmployed ? `${notEmployed} außerhalb der Beschäftigung` : ''].filter(Boolean).join(', ');
    toast(`${targets.length} ${targets.length === 1 ? 'Tag' : 'Tage'} ${code ? 'eingetragen' : 'gelöscht'}${extra ? ' (' + extra + ')' : ''}.`, { type: 'success', action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
  }
}

/** Markierung (Person + Tag) setzen/entfernen – gilt für jede markierte Zelle, auch Sonn-/Feiertage. */
function applyMark(cells, markId) {
  const { state, ctx } = cur;
  const def = markId ? markColors(state).find((m) => m.id === markId) : null;
  if (markId && !def) return;
  const targets = cells.filter((c) => (E.entryFor(state, c.st.id, c.iso)?.mark || '') !== (markId || ''));
  if (!targets.length) {
    clearSel();
    if (!markId) toast('Hier ist keine Markierung gesetzt.', { timeout: 2000 });
    return;
  }
  const name = def ? `„${def.label || markId}“` : '';
  const label = markId ? `Markierung ${name}: ${whoWhen(targets)}` : `Markierung entfernt: ${whoWhen(targets)}`;
  mem.refocus = document.activeElement === cur.wrap || cur.wrap.contains(document.activeElement) || !!document.activeElement?.closest?.('.popover');
  ctx.store.update((draft) => {
    for (const t of targets) setEntry(draft, t.st.id, t.iso, (e) => { if (markId) e.mark = markId; else delete e.mark; });
  }, label);
  if (targets.length > 1) {
    toast(`${targets.length} Felder ${markId ? 'markiert (' + (def.label || markId) + ')' : 'entmarkiert'}.`, { type: 'success', action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
  }
}

function openHours(cells, initial = null) {
  const { state, ctx } = cur;
  const multi = cells.length > 1;
  const c0 = cells[0];
  const ent = multi ? null : E.entryFor(state, c0.st.id, c0.iso);
  const hoursIn = input({ name: 'hours', inputmode: 'decimal', autocomplete: 'off', placeholder: 'z. B. +1,5  oder  -2  oder  1:30' });
  hoursIn.value = initial !== null ? initial : ent?.hours ? fmtHours(ent.hours).replace('−', '-') : '';
  const noteIn = h('textarea.input', { name: 'note', rows: 3, placeholder: 'z. B. Inventur, Botendienst, früher gegangen …' });
  noteIn.value = ent?.note || '';
  const err = h('p.danger-text.hidden');
  let phSel = null;
  if (ctx.multiPharmacy) {
    phSel = select([{ value: '', label: 'Stamm-Apotheke (Standard)' }, ...state.pharmacies.filter((p) => p.active !== false).map((p) => ({ value: p.id, label: p.name }))], ent?.pharmacyId || '', { name: 'pharmacyId' });
  }
  const body = h('div.stack',
    multi ? h('p.muted', `Gilt für ${cells.length} markierte Felder (${whoWhen(cells)}). Leere Felder bleiben unverändert.`) : null,
    field('Überstunden (+) / Minusstunden (−)', hoursIn, 'Komma erlaubt. Die Schicht laut Plan bleibt bestehen – die Stunden werden nur dem Überstundenkonto gutgeschrieben bzw. abgezogen.'),
    field('Notiz', noteIn),
    phSel ? field('Einsatz in Apotheke', phSel, 'Für die Besetzung zählt die Person an diesem Tag in dieser Apotheke.') : null,
    err);
  const save = () => {
    const hv = parseHours(hoursIn.value);
    if (Number.isNaN(hv)) { err.textContent = 'Bitte eine Zahl wie +1,5 oder -2 (höchstens 24) eingeben.'; err.classList.remove('hidden'); hoursIn.focus(); return false; }
    const note = noteIn.value.trim();
    const ph = phSel ? phSel.value : undefined;
    const targets = cells.filter((c) => E.isEmployed(c.st, c.iso) || !multi);
    mem.refocus = true;
    ctx.store.update((draft) => {
      for (const t of targets) setEntry(draft, t.st.id, t.iso, (e) => {
        if (!multi || hoursIn.value.trim()) e.hours = hv || 0;
        if (!multi || note) e.note = note;
        if (ph !== undefined && (!multi || ph)) e.pharmacyId = ph;
      });
    }, `${hv ? fmtHours(hv) + ' Std.' : 'Notiz'}: ${whoWhen(targets)}`);
    return true;
  };
  const actions = [{ label: 'Abbrechen', kind: 'ghost' }];
  if (ent && (ent.hours || ent.note || ent.pharmacyId)) {
    actions.push({ label: 'Stunden & Notiz entfernen', kind: 'danger', onClick: () => {
      mem.refocus = true;
      ctx.store.update((draft) => setEntry(draft, c0.st.id, c0.iso, (e) => { delete e.hours; delete e.note; delete e.pharmacyId; }), `Stunden/Notiz entfernt: ${whoWhen(cells)}`);
    } });
  }
  actions.push({ label: 'Speichern', kind: 'primary', onClick: save });
  modal({ title: multi ? `± Stunden / Notiz – ${cells.length} Felder` : `± Stunden / Notiz – ${c0.st.name || c0.st.short}, ${D.fmt(c0.iso, { weekday: true })}`, body, actions })
    .then(() => clearSel());
  hoursIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (save() !== false) document.querySelector('.modal-backdrop:last-child .modal-actions .btn-ghost')?.click(); } });
  setTimeout(() => { hoursIn.focus(); const l = hoursIn.value.length; hoursIn.setSelectionRange?.(l, l); }, 60);
}

// ---------- Tastatur ----------
function onGridKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!cur.rows.length) return;
  if (document.querySelector('.popover')) { // offene Auswahl zuerst schließen
    closePopover();
    if (e.key === 'Escape') { e.stopPropagation(); clearSel(); return; }
  }
  let p = focusPos();
  const visible = (s) => !cur.trs[s]?.classList.contains('hidden');
  const moves = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0], Home: [0, -999], End: [0, 999] };
  if (moves[e.key]) {
    e.preventDefault(); e.stopPropagation();
    const [ds, dd] = moves[e.key];
    let s = p.s, d = Math.max(0, Math.min(cur.meta.length - 1, p.d + dd));
    if (ds) { let n = s + ds; while (n >= 0 && n < cur.rows.length && !visible(n)) n += ds; if (n >= 0 && n < cur.rows.length) s = n; }
    clearSel();
    setFocus({ s, d }, true);
    return;
  }
  if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); goMonth(cur.ctx, cur.R, e.key === 'PageUp' ? -1 : 1); return; }
  if (e.key === 'Escape') { clearSel(); return; }
  const cell = posToCell(p);
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'F2') { e.preventDefault(); setFocus(p); showSel([cell]); openPicker([cell], cell.td); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); applyCode([cell], ''); return; }
  if (e.shiftKey && /^(Digit|Numpad)[0-6]$/.test(e.code || '')) {
    e.preventDefault(); e.stopPropagation();
    const nr = Number(e.code.slice(-1));
    setFocus(p);
    applyMark([cell], nr ? (markColors(cur.state)[nr - 1]?.id || '') : '');
    return;
  }
  if (/^[0-9+]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); setFocus(p); openHours([cell], e.key === '+' ? '+' : e.key); return; }
  if (e.key.length === 1) {
    const ids = cur.state.codes.map((c) => c.id);
    const lower = (x) => x.toLowerCase();
    let buf = mem.typeBuf + lower(e.key);
    let matches = ids.filter((id) => lower(id).startsWith(buf));
    if (!matches.length) { buf = lower(e.key); matches = ids.filter((id) => lower(id).startsWith(buf)); }
    if (!matches.length) { mem.typeBuf = ''; return; } // nicht verbraucht -> App-Tastenkürzel
    e.preventDefault(); e.stopPropagation();
    clearTimeout(mem.typeTimer);
    const exact = ids.find((id) => lower(id) === buf);
    if (exact && matches.length === 1) { mem.typeBuf = ''; applyCode([cell], exact); return; }
    mem.typeBuf = buf;
    showSel([cell]);
    mem.typeTimer = setTimeout(() => { const b = mem.typeBuf; mem.typeBuf = ''; const ex = ids.find((id) => lower(id) === b); if (ex && cur) applyCode([posToCell(focusPos())], ex); else clearSel(); }, 650);
  }
}

// ---------- Dokument-weite Listener (einmalig) ----------
document.addEventListener('pointerup', onPointerUp);
document.addEventListener('pointercancel', () => { drag = null; clearSel(); });
document.addEventListener('keydown', (e) => {
  if (!cur || !cur.wrap || !document.body.contains(cur.wrap)) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
  if (document.querySelector('.modal-backdrop, .popover')) { if (e.key === 'Escape') clearSel(); return; }
  if (e.target === cur.wrap) return; // Raster bedient Pfeile selbst
  if (e.key === 'ArrowLeft') { e.preventDefault(); goMonth(cur.ctx, cur.R, -1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); goMonth(cur.ctx, cur.R, 1); }
});
