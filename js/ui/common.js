// Gemeinsame UI-Bausteine, die mehrere Ansichten nutzen.
import { h, popover, closePopover, onPopoverClose, num, modal } from './dom.js';
import { parseDuration, formatDuration } from '../core/duration.js';
import * as E from '../core/engine.js';
import * as D from '../core/dates.js';
import { METRICS } from '../core/model.js';

/** Farbiges Kürzel-Chip für einen Code */
export function codeChip(state, codeId, { small = false, planned = false } = {}) {
  const def = E.getCode(state, codeId);
  if (!codeId) return h('span.code-chip.code-empty', '');
  const style = def ? { background: def.color, color: def.text || '#000' } : {};
  return h('span.code-chip' + (small ? '.code-small' : '') + (planned ? '.code-planned' : ''), { style, title: def?.label || codeId }, codeId);
}

/** Ampel-Punkt/Badge für einen Besetzungsstatus */
export function statusBadge(status, text) {
  return h('span.status-badge.status-' + status, { title: E.STATUS_LABEL[status] || '' }, text ?? E.STATUS_LABEL[status] ?? status);
}

/** Kompakte Besetzungs-Anzeige "Ist/Soll" mit Farbe */
export function metricCell(m) {
  if (!m || m.status === 'none' || m.status === 'closed') return h('span.metric.metric-none', '–');
  return h('span.metric.status-' + m.status, { title: `Ist ${m.ist} / Soll ${m.soll}` }, `${m.ist}/${m.soll}`);
}

/** Tooltip-/Detailinhalt für einen Tag (Besetzung + Infos) */
export function dayDetails(state, iso, pharmacyId = 'all', { title = true, onEditNote = null } = {}) {
  const s = E.staffingDay(state, iso, pharmacyId);
  const info = E.dayInfo(state, iso);
  const noteBox = info.note || onEditNote ? h('div.day-note-box' + (info.note ? '' : '.day-note-empty'),
    h('div.day-note-head', h('strong', '📝 Tagesinfo'),
      onEditNote ? h('button.btn.btn-small.btn-ghost.day-note-edit', { type: 'button', onclick: (e) => { e.stopPropagation(); onEditNote(e.currentTarget); } }, info.note ? 'Bearbeiten' : '+ Hinzufügen') : null),
    info.note ? h('p.day-note-text', info.note) : h('p.muted.day-note-text', 'Keine Tagesinfo.')) : null;
  const rows = METRICS.map((m) => {
    const x = s.metrics[m.id];
    return h('tr', h('td', m.label), h('td.num', x.status === 'none' || x.status === 'closed' ? '–' : String(x.ist)), h('td.num', x.soll ?? '–'),
      h('td', x.status === 'none' || x.status === 'closed' ? '' : statusBadge(x.status, x.diff > 0 ? '+' + x.diff : String(x.diff))));
  });
  return h('div.day-details',
    title ? h('h3', D.fmt(iso, { long: true })) : null,
    noteBox,
    info.holidays.length ? h('p.tag-line', info.holidays.map((x) => h('span.tag.tag-' + x.kind, x.name))) : null,
    info.school ? h('p.tag-line', h('span.tag.tag-school', 'Schulferien: ' + (info.school.name || ''))) : null,
    s.closed ? h('p.muted', 'Geschlossen (Feiertag) – keine Soll-Besetzung.') : h('table.mini-table', h('thead', h('tr', h('th', ''), h('th', 'Ist'), h('th', 'Soll'), h('th', ''))), h('tbody', rows)),
    s.riskIfApproved ? h('p.warn', '⚠ Wenn offene Urlaubsanfragen genehmigt werden, wird es knapp.') : null,
    h('div.present-lists',
      h('div', h('strong', 'Vormittag: '), s.present.vm.map((x) => x.short || x.name).join(', ') || '–'),
      h('div', h('strong', 'Nachmittag: '), s.present.nm.map((x) => x.short || x.name).join(', ') || '–'),
      s.absent.length ? h('div', h('strong', 'Abwesend: '), s.absent.map((a) => `${a.staff.short || a.staff.name} (${a.status.code})`).join(', ')) : null,
      s.requests.length ? h('div', h('strong', 'Anfragen: '), s.requests.map((a) => a.staff.short || a.staff.name).join(', ')) : null),
    info.birthdays.length ? h('p', '🎂 ', info.birthdays.map((b) => b.name + (b.age ? ` (${b.age})` : '')).join(', ')) : null,
    info.duties.length ? info.duties.map((d) => {
      const t = (state.settings.dutyTypes || []).find((x) => x.id === d.typeId);
      const names = [d.apoId, d.ptaId, d.driverId].map((id) => E.getStaff(state, id)).filter(Boolean).map((x) => x.short || x.name);
      return h('p', '🌙 Notdienst' + (t ? ' ' + t.label : '') + (names.length ? ': ' + names.join(', ') : ''));
    }) : null,
    info.events.length ? h('ul.event-list', info.events.map((e) => h('li', (e.time ? e.time + ' ' : '') + e.title))) : null);
}

/** Die 6 Markierungsfarben (Person + Tag) aus den Einstellungen */
export function markColors(state) {
  return state.settings?.markColors || [];
}

/**
 * Code-Auswahl als Popover.
 * onPick(codeId)              – Kürzel gewählt
 * onPick('')                  – Kürzel löschen (Markierung, Stunden, Notiz bleiben)
 * onPick(null, {hours:true})  – „± Stunden / Notiz …“ gewählt (nur ohne `entry`, alter Dialog)
 * onPick(null, {mark:'m3'})   – Markierung gesetzt (nur mit allowMark); {mark:''} = Markierung entfernen
 * Optionen: allowHours, current (aktuelles Kürzel), allowMark (Markierungszeile zeigen), currentMark ('m1'..'m6'),
 *   entry – Stunden & Notiz direkt im Fenster bearbeiten (siehe entryEditor), ersetzt den Knopf „± Stunden / Notiz …“
 */
export function codePicker(anchor, state, onPick, { allowHours = true, current = null, allowMark = false, currentMark = null, entry = null } = {}) {
  const groups = {};
  for (const c of state.codes) (groups[c.group || 'Sonstiges'] ||= []).push(c);
  const marks = allowMark ? markColors(state) : [];
  const ed = entry ? entryEditor(entry) : null;
  const content = h('div.code-picker',
    Object.entries(groups).map(([g, list]) => h('div.code-group',
      h('div.code-group-title', g),
      h('div.code-group-items', list.map((c) => h('button.code-pick' + (current && c.id === current ? '.current' : ''), {
        type: 'button', style: { background: c.color, color: c.text || '#000' }, title: c.label,
        onclick: () => { closePopover(); onPick(c.id); },
      }, h('b', c.id), h('span', c.label)))))),
    marks.length ? h('div.code-group.mark-group',
      h('div.code-group-title', 'Markieren'),
      h('div.mark-pick-row',
        marks.map((m, i) => h('button.mark-pick' + (m.id === currentMark ? '.current' : ''), {
          type: 'button', title: `${m.label || 'Markierung ' + (i + 1)} (Umschalt+${i + 1})`, 'aria-label': 'Markieren: ' + (m.label || 'Markierung ' + (i + 1)),
          'aria-pressed': String(m.id === currentMark), dataset: { mark: m.id }, style: `--mk:${m.color}`,
          onclick: () => { closePopover(); onPick(null, { mark: m.id }); },
        }, h('i.mark-dot'), h('span', m.label || String(i + 1)))),
        h('button.btn.btn-small.btn-ghost.mark-clear', { type: 'button', title: 'Markierung entfernen (Umschalt+0)', onclick: () => { closePopover(); onPick(null, { mark: '' }); } }, '✕ Markierung entfernen'))) : null,
    ed ? ed.el : null,
    h('div.code-picker-foot',
      h('button.btn.btn-small.btn-ghost', { type: 'button', title: 'Entfernt nur das Kürzel – Markierung, Stunden und Notiz bleiben erhalten.', onclick: () => { closePopover(); onPick(''); } }, 'Kürzel löschen (Plan gilt)'),
      allowHours && !entry ? h('button.btn.btn-small', { type: 'button', onclick: () => { closePopover(); onPick(null, { hours: true }); } }, '± Stunden / Notiz …') : null));
  const pop = popover(anchor, content);
  if (ed) {
    onPopoverClose(pop, ed.onClose);
    ed.start();
  }
  return pop;
}

const SIGN_RE = /^\s*(minus\b|-|−|–|plus\b|\+)/i;
const NEG_RE = /^\s*(minus\b|-|−|–)/i;
const QUICK = [[0.25, '+15 min'], [0.5, '+30 min'], [1, '+1 h'], [-0.5, '−30 min'], [-1, '−1 h']];
const MAX_H = 24;

/**
 * Überstunden/Minusstunden + Notiz für Person & Tag (bzw. mehrere markierte Felder) – Baustein für codePicker.
 * cfg: {
 *   hours: Zahl (0 = keine) oder null (bei Mehrfachauswahl uneinheitlich),
 *   note: Text ('' = keine) oder null (uneinheitlich),
 *   multi: Anzahl Felder (>1 = Mehrfachauswahl),
 *   onHours(v) – speichern (0 = entfernen), onNote(text) – speichern ('' = löschen),
 *   pharmacy?: {options:[{value,label}], value, onChange(v)},
 *   focus?: 'hours'|'note', initial?: Text für das Stundenfeld (z. B. getippte Ziffer), onDone?() – nach Enter (Fenster zu)
 * }
 * Eingaben werden bei Enter, beim Verlassen des Feldes und beim Schließen des Fensters gespeichert; Esc verwirft.
 */
export function entryEditor(cfg) {
  let saved = cfg.hours; // gespeicherter Wert (Stunden) oder null = uneinheitlich
  let savedNote = cfg.note;
  let neg = (saved || 0) < 0;
  let escaped = false;
  const multi = (cfg.multi || 1) > 1;

  const inp = h('input.input.pe-hours', { type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'z. B. 30 min · 1h · 0,5h · 1:15', 'aria-label': 'Stunden (frei eingeben)' });
  const plusB = h('button.pe-sign.pe-plus', { type: 'button', title: 'Überstunden (Plus)', onclick: () => setSign(false, true) }, '+ Über');
  const minusB = h('button.pe-sign.pe-minus', { type: 'button', title: 'Minusstunden', onclick: () => setSign(true, true) }, '− Minus');
  const curEl = h('span.pe-cur');
  const msg = h('div.pe-msg', { 'aria-live': 'polite' });
  const delB = h('button.btn.btn-small.btn-ghost.pe-del', { type: 'button', title: multi ? 'Stunden bei allen markierten Feldern entfernen' : 'Stunden entfernen', 'aria-label': 'Stunden entfernen', onclick: () => { inp.value = ''; commitHours(); } }, '🗑');
  const quick = QUICK.map(([d, label]) => h('button.pe-quick' + (d < 0 ? '.neg' : '.pos'), { type: 'button', title: `${label} (zum Wert im Feld ${d < 0 ? 'abziehen' : 'addieren'})`, onclick: () => bump(d) }, label));

  const noteIn = h('textarea.input.pe-note', { rows: 2, maxlength: 300, placeholder: multi ? 'Notiz für alle markierten Felder …' : 'Kurze Notiz zu Person & Tag …', 'aria-label': 'Notiz' });
  const noteDel = h('button.btn.btn-small.btn-ghost.pe-del', { type: 'button', title: 'Notiz löschen', 'aria-label': 'Notiz löschen', onclick: () => { noteIn.value = ''; commitNote(); } }, '🗑');
  const noteMsg = h('div.pe-msg.pe-note-msg');

  let phSel = null;
  if (cfg.pharmacy) {
    phSel = h('select.input.input-compact.pe-ph', { 'aria-label': 'Einsatz in Apotheke', onchange: () => cfg.pharmacy.onChange(phSel.value) },
      cfg.pharmacy.options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(cfg.pharmacy.value || '') }, o.label)));
  }

  const el = h('div.code-group.pe-group',
    h('div.pe-head', h('div.code-group-title', 'Über-/Minusstunden'), curEl),
    h('div.pe-row',
      h('div.pe-signs', { role: 'group', 'aria-label': 'Art' }, plusB, minusB),
      inp, delB),
    h('div.pe-quickrow', quick),
    msg,
    h('div.code-group-title.pe-note-title', multi ? `Notiz (${cfg.multi} Felder)` : 'Notiz'),
    h('div.pe-row', noteIn, noteDel),
    noteMsg,
    phSel ? h('label.pe-row.pe-ph-row', h('span.code-group-title', 'Einsatz in'), phSel) : null);

  function read() {
    const t = inp.value.trim();
    if (!t) return { empty: true, v: 0 };
    let v = parseDuration(t);
    if (v === null) return { err: 'Nicht lesbar. Beispiele: 30 min · 1h · 0,5h · 15 min · 1:30 · -45 min' };
    if (!SIGN_RE.test(t) && neg) v = -Math.abs(v);
    if (Math.abs(v) > MAX_H) return { err: `Höchstens ${MAX_H} Stunden pro Tag.` };
    return { v: Math.round(v * 10000) / 10000 };
  }
  function setSign(n, save) {
    neg = n;
    plusB.setAttribute('aria-pressed', String(!neg));
    minusB.setAttribute('aria-pressed', String(neg));
    el.classList.toggle('is-neg', neg);
    const t = inp.value.trim();
    if (SIGN_RE.test(t)) inp.value = t.replace(SIGN_RE, '').trim(); // Vorzeichen-Knopf gewinnt
    preview();
    if (save && inp.value.trim()) commitHours();
  }
  function showCur() {
    curEl.className = 'pe-cur' + (saved > 0 ? ' pos' : saved < 0 ? ' neg' : '');
    curEl.textContent = saved === null ? 'unterschiedlich' : saved ? formatDuration(saved, { signed: true }) : 'keine';
    curEl.title = saved ? (saved > 0 ? 'Überstunden: ' : 'Minusstunden: ') + formatDuration(saved, { signed: true }) + ' (' + num(saved, 2) + ' h)' : '';
    delB.hidden = !saved && saved !== null;
    noteDel.hidden = !savedNote && savedNote !== null;
  }
  function preview() {
    const r = read();
    msg.classList.toggle('err', !!r.err);
    if (r.err) msg.textContent = r.err;
    else if (r.empty) msg.textContent = saved ? 'Leer lassen + Enter entfernt die Stunden.' : 'Frei eingeben: 30 min, 1h, 0,5h, 1:15, -45 min … · Enter speichert';
    else msg.textContent = `= ${formatDuration(r.v, { signed: true })} ${r.v < 0 ? 'Minusstunden' : 'Überstunden'}${r.v === saved ? ' (gespeichert)' : ' · Enter speichert'}`;
  }
  function commitHours() {
    if (escaped) return true; // Esc gedrückt → nichts mehr speichern
    const r = read();
    if (r.err) { preview(); return false; }
    if (r.empty && saved === null) return true; // uneinheitlich und nichts eingegeben → unverändert
    if (r.v === saved) { preview(); return true; }
    cfg.onHours(r.v);
    saved = r.v;
    if (r.v) { neg = r.v < 0; setSign(neg, false); inp.value = formatDuration(Math.abs(r.v)); }
    showCur(); preview();
    return true;
  }
  function bump(d) {
    const r = read();
    const base = r.err ? (saved || 0) : r.v;
    let nv = Math.round((base + d) * 10000) / 10000;
    nv = Math.max(-MAX_H, Math.min(MAX_H, nv));
    setSign(nv < 0, false);
    inp.value = nv ? formatDuration(Math.abs(nv)) : '';
    commitHours();
  }
  function commitNote() {
    if (escaped) return;
    const t = noteIn.value.trim();
    if (savedNote === null && !t) return;
    if (t === (savedNote || '')) return;
    cfg.onNote(t);
    savedNote = t;
    noteMsg.textContent = t ? 'Notiz gespeichert.' : 'Notiz gelöscht.';
    showCur();
  }

  inp.addEventListener('input', () => { const t = inp.value; if (SIGN_RE.test(t)) { neg = NEG_RE.test(t); plusB.setAttribute('aria-pressed', String(!neg)); minusB.setAttribute('aria-pressed', String(neg)); el.classList.toggle('is-neg', neg); } preview(); });
  inp.addEventListener('change', () => commitHours());
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); if (commitHours()) { commitNote(); done(); } }
    else if (e.key === 'Escape') escaped = true;
  });
  noteIn.addEventListener('input', () => { noteMsg.textContent = noteIn.value.trim() !== (savedNote || '') ? 'Enter speichert · Umschalt+Enter = neue Zeile' : ''; });
  noteIn.addEventListener('change', () => commitNote());
  noteIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitNote(); if (commitHours()) done(); }
    else if (e.key === 'Escape') escaped = true;
  });

  function done() { escaped = true; closePopover(); cfg.onDone?.(); } // vorher gespeichert; danach nichts mehr

  // Startwerte
  inp.value = cfg.initial != null ? String(cfg.initial) : saved ? formatDuration(Math.abs(saved)) : '';
  if (cfg.initial != null && SIGN_RE.test(cfg.initial)) {
    neg = NEG_RE.test(cfg.initial);
    if (/^\s*[-−–+]\s*$/.test(cfg.initial)) inp.value = ''; // nur Vorzeichen getippt → Umschalter statt Text
  }
  noteIn.value = savedNote || '';
  setSign(neg, false);
  showCur();
  preview();

  return {
    el,
    // Fenster geht zu (Klick daneben, ✕, Kürzel gewählt …) → offene Eingaben speichern; Esc verwirft
    onClose: () => { if (escaped) return; const r = read(); if (!r.err) commitHours(); commitNote(); },
    start: () => {
      const f = cfg.focus === 'note' ? noteIn : cfg.focus === 'hours' ? inp : null;
      if (!f) return;
      setTimeout(() => { f.scrollIntoView({ block: 'nearest' }); f.focus(); const l = f.value.length; f.setSelectionRange?.(l, l); }, 20);
    },
  };
}

/**
 * Tagesinfo (state.dayNotes[iso]) bearbeiten.
 * Mit anchor (Element): kleines Popover am Element, sonst ein Dialog.
 * Strg+Enter speichert, Esc bricht ab. Leerer Text löscht die Tagesinfo.
 * Rückgabe: Promise → neuer Text ('' = gelöscht) oder undefined (abgebrochen/unverändert).
 */
export function editDayNote(state, store, iso, anchor = null) {
  const curText = () => ((store.get?.() || state).dayNotes?.[iso] || '');
  const old = curText();
  const ta = h('textarea.input.day-note-input', { rows: 3, maxlength: 300, placeholder: 'z. B. Inventur, Chef im Urlaub, Lieferung kommt später …', 'aria-label': 'Tagesinfo' });
  ta.value = old;
  const count = h('small.muted.day-note-count');
  const upd = () => { count.textContent = `${ta.value.length}/300 · Strg+Enter speichert`; };
  ta.addEventListener('input', upd); upd();
  const commit = (text) => {
    const v = String(text ?? '').trim();
    if (v === curText()) return undefined;
    store.update((d) => { d.dayNotes ||= {}; if (v) d.dayNotes[iso] = v; else delete d.dayNotes[iso]; }, v ? `Tagesinfo gespeichert (${D.fmt(iso, { short: true })})` : `Tagesinfo gelöscht (${D.fmt(iso, { short: true })})`);
    return v;
  };
  const title = '📝 Tagesinfo – ' + D.fmt(iso, { weekday: true });

  if (!anchor) {
    const actions = [];
    if (old) actions.push({ label: 'Löschen', kind: 'danger', onClick: () => commit('') });
    actions.push({ label: 'Abbrechen', kind: 'ghost' }, { label: 'Speichern', kind: 'primary', onClick: () => commit(ta.value) });
    return modal({ title, body: h('div.stack', h('p.muted', 'Kurze Information zu diesem Tag – für alle sichtbar (Planer, Kalender, Übersicht, Druck).'), ta, count), actions })
      .then((v) => (typeof v === 'string' ? v : undefined));
  }

  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; obs.disconnect(); resolve(v); };
    const save = (text) => { closePopover(); finish(commit(text)); };
    const box = h('div.day-note-editor', { role: 'dialog', 'aria-label': title },
      h('div.day-note-title', title),
      ta, count,
      h('div.day-note-actions',
        old ? h('button.btn.btn-small.btn-danger', { type: 'button', onclick: () => save('') }, 'Löschen') : null,
        h('span.grow'),
        h('button.btn.btn-small.btn-ghost', { type: 'button', onclick: () => { closePopover(); finish(undefined); } }, 'Abbrechen'),
        h('button.btn.btn-small.btn-primary', { type: 'button', onclick: () => save(ta.value) }, 'Speichern')));
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); save(ta.value); }
      else if (e.key === 'Escape') { e.stopPropagation(); closePopover(); finish(undefined); }
    });
    const pop = popover(anchor, box);
    pop.setAttribute('role', 'dialog');
    // Popover von außen geschlossen (Klick daneben/Esc) → abgebrochen
    const obs = new MutationObserver(() => { if (!document.body.contains(pop)) finish(undefined); });
    obs.observe(document.body, { childList: true });
    setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 20);
  });
}

export function personLabel(st) {
  return h('span.person-label', st.color ? h('i.person-dot', { style: { background: st.color } }) : null, st.name || '(ohne Name)');
}

export function emptyHint(text, action) {
  return h('div.empty-hint', h('p', text), action || null);
}

export function sectionHead(title, ...right) {
  return h('div.section-head', h('h2', title), h('div.section-tools', right));
}

export function statNumber(label, value, { tone = '', hint = '' } = {}) {
  return h('div.stat' + (tone ? '.stat-' + tone : ''), { title: hint }, h('div.stat-value', typeof value === 'number' ? num(value) : value), h('div.stat-label', label));
}
