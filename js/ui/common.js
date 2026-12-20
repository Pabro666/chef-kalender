// Gemeinsame UI-Bausteine, die mehrere Ansichten nutzen.
import { h, popover, closePopover, num, modal } from './dom.js';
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
 * onPick(null, {hours:true})  – „± Stunden / Notiz …“ gewählt
 * onPick(null, {mark:'m3'})   – Markierung gesetzt (nur mit allowMark); {mark:''} = Markierung entfernen
 * Optionen: allowHours, current (aktuelles Kürzel), allowMark (Markierungszeile zeigen), currentMark ('m1'..'m6')
 */
export function codePicker(anchor, state, onPick, { allowHours = true, current = null, allowMark = false, currentMark = null } = {}) {
  const groups = {};
  for (const c of state.codes) (groups[c.group || 'Sonstiges'] ||= []).push(c);
  const marks = allowMark ? markColors(state) : [];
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
    h('div.code-picker-foot',
      h('button.btn.btn-small.btn-ghost', { type: 'button', title: 'Entfernt nur das Kürzel – Markierung, Stunden und Notiz bleiben erhalten.', onclick: () => { closePopover(); onPick(''); } }, 'Kürzel löschen (Plan gilt)'),
      allowHours ? h('button.btn.btn-small', { type: 'button', onclick: () => { closePopover(); onPick(null, { hours: true }); } }, '± Stunden / Notiz …') : null));
  return popover(anchor, content);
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
