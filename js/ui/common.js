// Gemeinsame UI-Bausteine, die mehrere Ansichten nutzen.
import { h, popover, closePopover, num } from './dom.js';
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
export function dayDetails(state, iso, pharmacyId = 'all', { title = true } = {}) {
  const s = E.staffingDay(state, iso, pharmacyId);
  const info = E.dayInfo(state, iso);
  const rows = METRICS.map((m) => {
    const x = s.metrics[m.id];
    return h('tr', h('td', m.label), h('td.num', x.status === 'none' || x.status === 'closed' ? '–' : String(x.ist)), h('td.num', x.soll ?? '–'),
      h('td', x.status === 'none' || x.status === 'closed' ? '' : statusBadge(x.status, x.diff > 0 ? '+' + x.diff : String(x.diff))));
  });
  return h('div.day-details',
    title ? h('h3', D.fmt(iso, { long: true })) : null,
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

/** Code-Auswahl als Popover; ruft onPick(codeId|''|null) */
export function codePicker(anchor, state, onPick, { allowHours = true, current = null } = {}) {
  const groups = {};
  for (const c of state.codes) (groups[c.group || 'Sonstiges'] ||= []).push(c);
  const content = h('div.code-picker',
    Object.entries(groups).map(([g, list]) => h('div.code-group',
      h('div.code-group-title', g),
      h('div.code-group-items', list.map((c) => h('button.code-pick', {
        type: 'button', style: { background: c.color, color: c.text || '#000' }, title: c.label,
        onclick: () => { closePopover(); onPick(c.id); },
      }, h('b', c.id), h('span', c.label)))))),
    h('div.code-picker-foot',
      h('button.btn.btn-small.btn-ghost', { onclick: () => { closePopover(); onPick(''); } }, 'Eintrag löschen (Plan gilt)'),
      allowHours ? h('button.btn.btn-small', { onclick: () => { closePopover(); onPick(null, { hours: true }); } }, '± Stunden / Notiz …') : null));
  return popover(anchor, content);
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
