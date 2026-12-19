// Einstellungen: Allgemein, Apotheken, Kürzel & Farben, Feiertage, Daten & Sicherung, Über.
import { h, modal, confirmDialog, toast, field, input, select, checkbox, download, pickFile, num } from '../ui/dom.js';
import { codeChip } from '../ui/common.js';
import * as D from '../core/dates.js';
import * as E from '../core/engine.js';
import { uid, DEFAULT_TARGETS, DEFAULT_CODES } from '../core/model.js';
import { STATES, LEGAL_HOLIDAYS, DEFAULT_CUSTOM_DAYS, ruleDate } from '../core/holidays.js';

const TABS = [
  { id: 'allgemein', label: '⚙️ Allgemein' },
  { id: 'apotheken', label: '🏥 Apotheken' },
  { id: 'kuerzel', label: '🎨 Kürzel & Farben' },
  { id: 'feiertage', label: '🎉 Feiertage' },
  { id: 'daten', label: '💾 Daten & Sicherung' },
  { id: 'ueber', label: 'ℹ️ Über' },
];

export const APP_VERSION = '1.0.0';

export default {
  id: 'einstellungen',
  title: 'Einstellungen',
  icon: '⚙️',
  render(root, ctx) {
    const tab = TABS.some((t) => t.id === ctx.params.tab) ? ctx.params.tab : 'allgemein';
    root.append(
      h('div.page-title', h('h1', 'Einstellungen')),
      h('div.tabs', { role: 'tablist' }, TABS.map((t) => h('button.tab' + (t.id === tab ? '.active' : ''), {
        type: 'button', role: 'tab', 'aria-selected': String(t.id === tab), onclick: () => ctx.setParams({ tab: t.id }),
      }, t.label))));
    const body = h('div.set-body');
    root.append(body);
    ({ allgemein: renderGeneral, apotheken: renderPharmacies, kuerzel: renderCodes, feiertage: renderHolidays, daten: renderData, ueber: renderAbout })[tab](body, ctx);
  },
};

// ---------- Hilfen ----------
function setSetting(ctx, key, value, label) {
  ctx.store.update((s) => { s.settings[key] = value; }, label || 'Einstellung geändert');
}

function card(title, ...children) {
  return h('section.card.set-card', title ? h('h2', title) : null, children);
}

function explain(text) { return h('p.set-explain', text); }

function switchRow(label, checked, onChange, help) {
  const cb = checkbox(label, checked, { onchange: (e) => onChange(e.target.checked) });
  return h('div.set-switch', cb.el, help ? h('p.set-explain', help) : null);
}

function fmtBytes(n) {
  if (n < 1024) return n + ' Byte';
  if (n < 1024 * 1024) return num(n / 1024, 1) + ' KB';
  return num(n / 1024 / 1024, 2) + ' MB';
}

function fmtDateTime(isoStr) {
  if (!isoStr) return '–';
  const d = new Date(isoStr);
  if (isNaN(d)) return isoStr;
  return d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// =====================================================================================
// ALLGEMEIN
// =====================================================================================
const ROUNDING = [
  { value: 'floor05', label: 'Auf halbe Tage abrunden (wie Excel)', help: '28,33 → 28 · 30,25 → 30 · 17,875 → 17,5' },
  { value: 'nearest05', label: 'Auf halbe Tage runden (kaufmännisch)', help: '28,33 → 28,5 · 17,875 → 18' },
  { value: 'up1', label: 'Immer auf ganze Tage aufrunden', help: '28,33 → 29 (großzügig)' },
  { value: 'law', label: 'Gesetzlich (BUrlG §5)', help: 'Ab einem halben Tag wird aufgerundet, darunter bleibt der Bruchteil stehen: 28,5 → 29 · 28,33 → 28,33' },
  { value: 'none', label: 'Nicht runden', help: 'Genauer Wert mit 2 Nachkommastellen' },
];

function renderGeneral(root, ctx) {
  const s = ctx.state.settings;
  const ownerName = input({ value: s.ownerName || '', placeholder: 'z.B. Chef', maxlength: 60 });
  ownerName.addEventListener('change', () => setSetting(ctx, 'ownerName', ownerName.value.trim(), 'Name geändert'));
  const year = input({ type: 'number', min: 2000, max: 2100, value: s.year || ctx.year, style: { width: '110px' } });
  year.addEventListener('change', () => {
    const y = Number(year.value);
    if (y >= 2000 && y <= 2100) setSetting(ctx, 'year', y, 'Standard-Jahr geändert');
  });
  const stateSel = select(Object.entries(STATES).map(([k, v]) => ({ value: k, label: v })), s.state || 'NW', {
    onchange: (e) => setSetting(ctx, 'state', e.target.value, 'Bundesland geändert'),
  });
  const theme = s.theme || 'auto';
  const themeBtns = h('div.btn-group', { role: 'group', 'aria-label': 'Design' },
    [['light', '☀️ Hell'], ['dark', '🌙 Dunkel'], ['auto', '🖥 Automatisch']].map(([v, l]) => h('button.btn' + (theme === v ? '.active' : ''), {
      type: 'button', 'aria-pressed': String(theme === v), onclick: () => setSetting(ctx, 'theme', v, 'Design geändert'),
    }, l)));

  const rounding = s.vacationRounding || 'floor05';
  const example = (34 * 5) / 6; // 28,33
  const rows = ROUNDING.map((r) => h('label.set-radio' + (r.value === rounding ? '.active' : ''),
    h('input', { type: 'radio', name: 'vacRound', value: r.value, checked: r.value === rounding, onchange: () => setSetting(ctx, 'vacationRounding', r.value, 'Urlaubs-Rundung geändert') }),
    h('span.set-radio-text', h('strong', r.label), h('small', r.help)),
    h('span.set-radio-ex', { title: 'Beispiel: 34 Tage × 5 Arbeitstage ÷ 6' }, num(E.roundVacation(example, r.value), 2))));

  root.append(
    h('div.grid-2',
      card('Grunddaten',
        h('div.form-grid',
          field('Name des Chefs / der Chefin', ownerName, 'Wird z.B. in der Übersicht zur Begrüßung verwendet.'),
          field('Bundesland (für Feiertage)', stateSel)),
        h('div.row.set-year',
          field('Standard-Jahr', year, 'Beim ersten Start angezeigtes Jahr.'),
          h('button.btn.btn-small', { type: 'button', onclick: () => ctx.setYear(Number(year.value)) }, 'Jetzt anzeigen'))),
      card('Design',
        explain('Wie soll der Chef-Kalender aussehen? „Automatisch“ folgt der Einstellung von Windows.'),
        themeBtns)),
    card('Urlaubsanspruch runden',
      explain('Der Anspruch wird aus Basis-Urlaub × Arbeitstage pro Woche ÷ 6 berechnet (wie in der Excel). Dabei entstehen oft krumme Werte – hier legst du fest, wie gerundet wird. Rechts siehst du das Ergebnis für 34 Tage bei 5-Tage-Woche (= 28,33).'),
      h('div.set-radios', { role: 'radiogroup', 'aria-label': 'Urlaubs-Rundung' }, rows)),
    card('Besetzungsregeln',
      explain('Diese Regeln steuern, wie die Ampel (rot/orange/grün/blau) im Planer und in der Besetzung rechnet.'),
      switchRow('An gesetzlichen Feiertagen ist die Apotheke geschlossen', s.holidaysClosed, (v) => setSetting(ctx, 'holidaysClosed', v, 'Regel Feiertage geändert'),
        'An Feiertagen gibt es dann keine Soll-Besetzung – es wird nichts rot. Notdienste plant man separat unter „Notdienste“.'),
      switchRow('In den Schulferien ist Unterbesetzung am Vormittag erlaubt', s.schoolHolidayRelaxVm, (v) => setSetting(ctx, 'schoolHolidayRelaxVm', v, 'Regel Schulferien geändert'),
        'Wie in der Excel-Notiz „in Ferienzeiten Unterschreitung vormittags ok“: statt Rot wird dann Orange angezeigt.'),
      switchRow('Bei halbem Urlaub/Krank bleibt die andere Tageshälfte bestehen', s.partialAbsenceKeepsRest, (v) => setSetting(ctx, 'partialAbsenceKeepsRest', v, 'Regel Teil-Abwesenheit geändert'),
        'Beispiel: Jemand hat laut Plan ganztags („t“) und nimmt vormittags Urlaub („uv“) – dann zählt die Person am Nachmittag trotzdem als anwesend.'),
      switchRow('Urlaubsanfragen („?“) zählen schon als abwesend', s.requestCountsAsAbsent, (v) => setSetting(ctx, 'requestCountsAsAbsent', v, 'Regel Urlaubsanfragen geändert'),
        'Aus: Anfragen werden nur als Warnung angezeigt („wird knapp, wenn genehmigt“). An: die Ampel rechnet so, als wäre die Anfrage schon genehmigt.'),
      switchRow('Notdienst-Stunden automatisch als Überstunden gutschreiben', s.dutyCreditsOvertime, (v) => setSetting(ctx, 'dutyCreditsOvertime', v, 'Regel Notdienst-Stunden geändert'),
        'Die Stunden je Notdienst-Art (z.B. „Mo–Fr ab 18:30“ = 9,5 h) werden dann bei den eingeteilten Personen unter „Urlaub & Konten“ addiert.')));
}

// =====================================================================================
// APOTHEKEN
// =====================================================================================
function pharmacyUsage(state, id) {
  const staff = state.staff.filter((s) => (s.pharmacyIds || []).includes(id) || s.homePharmacyId === id);
  const duties = (state.duties || []).filter((d) => d.pharmacyId === id);
  return { staff, duties };
}

function renderPharmacies(root, ctx) {
  const { state } = ctx;
  const activeCount = state.pharmacies.filter((p) => p.active !== false).length;
  const upd = (id, fn, label) => ctx.store.update((s) => { const p = s.pharmacies.find((x) => x.id === id); if (p) fn(p); }, label);

  const rows = state.pharmacies.map((p, idx) => {
    const use = pharmacyUsage(state, p.id);
    const name = input({ value: p.name || '', 'aria-label': 'Name der Apotheke', class: 'set-ph-name' });
    name.addEventListener('change', () => { const v = name.value.trim(); if (v) upd(p.id, (x) => { x.name = v; }, 'Apotheke umbenannt'); else name.value = p.name; });
    const short = input({ value: p.short || '', 'aria-label': 'Kürzel', maxlength: 6, style: { width: '80px' } });
    short.addEventListener('change', () => upd(p.id, (x) => { x.short = short.value.trim(); }, 'Kürzel der Apotheke geändert'));
    const color = h('input.input', { type: 'color', value: p.color || '#1b2a4a', 'aria-label': 'Farbe' });
    color.addEventListener('change', () => upd(p.id, (x) => { x.color = color.value; }, 'Farbe der Apotheke geändert'));
    const isActive = p.active !== false;
    const active = h('input', { type: 'checkbox', checked: isActive, 'aria-label': 'Aktiv', disabled: isActive && activeCount <= 1,
      title: isActive && activeCount <= 1 ? 'Mindestens eine Apotheke muss aktiv sein' : '',
      onchange: (e) => upd(p.id, (x) => { x.active = e.target.checked; }, e.target.checked ? 'Apotheke aktiviert' : 'Apotheke deaktiviert') });
    return h('tr',
      h('td', color),
      h('td', name, idx === 0 ? h('small.muted.set-main', 'Hauptapotheke') : null),
      h('td', short),
      h('td', h('label.check', active, h('span', isActive ? 'aktiv' : 'inaktiv'))),
      h('td.num', String(use.staff.length)),
      h('td.num', String(use.duties.length)),
      h('td', h('button.icon-btn', { type: 'button', title: 'Löschen', 'aria-label': 'Apotheke löschen: ' + p.name, onclick: () => deletePharmacy(ctx, p) }, '🗑')));
  });

  root.append(
    card('Deine Apotheken',
      explain('Du kannst mehrere Apotheken (z.B. Haupt- und Filialapotheke) im selben Chef-Kalender verwalten. Jede Apotheke hat eine eigene Soll-Besetzung und eigene Notdienste.'),
      h('div.table-wrap', h('table.table.set-ph-table',
        h('thead', h('tr', h('th', 'Farbe'), h('th', 'Name'), h('th', 'Kürzel'), h('th', 'Status'), h('th.num', 'Mitarbeiter'), h('th.num', 'Notdienste'), h('th', h('span.hidden', 'Aktion')))),
        h('tbody', rows))),
      h('div.row.set-actions', h('button.btn.btn-primary', { type: 'button', onclick: () => addPharmacy(ctx) }, state.pharmacies.length === 1 ? '＋ Zweite Apotheke anlegen' : '＋ Weitere Apotheke anlegen'))),
    card('So funktioniert es mit mehreren Apotheken',
      h('ul.set-list',
        h('li', 'Mitarbeiter können ', h('strong', 'mehreren Apotheken'), ' zugeordnet werden (Mitarbeiter → Person bearbeiten → Apotheken). Eine davon ist die Stamm-Apotheke.'),
        h('li', 'Oben in der Kopfzeile wechselst du zwischen den Apotheken und ', h('strong', '„Alle Apotheken“'), '. Planer, Besetzung und Notdienste zeigen dann nur die gewählte Apotheke.'),
        h('li', 'Eine neue Apotheke bekommt zunächst eine Kopie der Standard-Soll-Besetzung – anpassen kannst du sie unter „Besetzung“.'),
        h('li', 'Löschen geht nur, wenn keine Mitarbeiter und Notdienste mehr daran hängen. Alternativ kannst du eine Apotheke einfach auf „inaktiv“ setzen.'))));
}

function addPharmacy(ctx) {
  const err = h('p.danger-text.set-err', { role: 'alert' });
  const name = input({ placeholder: 'z.B. Filiale Burtscheid', autofocus: true, maxlength: 80 });
  const short = input({ placeholder: 'z.B. FB', maxlength: 6 });
  const palette = ['#0f766e', '#7c3aed', '#b45309', '#be123c', '#1d4ed8', '#4d7c0f'];
  const color = h('input.input', { type: 'color', value: palette[ctx.state.pharmacies.length % palette.length] });
  name.addEventListener('input', () => { if (!short.dataset.touched) short.value = name.value.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 3).toUpperCase(); });
  short.addEventListener('input', () => { short.dataset.touched = '1'; });
  modal({
    title: 'Apotheke anlegen',
    body: h('div.stack',
      h('div.form-grid', field('Name *', name), field('Kürzel', short), field('Farbe', color)),
      explain('Die neue Apotheke bekommt eine Kopie der Standard-Soll-Besetzung. Danach ordnest du unter „Mitarbeiter“ zu, wer dort arbeitet.'),
      err),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Anlegen', kind: 'primary', onClick: () => {
        const n = name.value.trim();
        if (!n) { err.textContent = 'Bitte einen Namen eingeben.'; name.focus(); return false; }
        if (ctx.state.pharmacies.some((p) => p.name.toLowerCase() === n.toLowerCase())) { err.textContent = 'Eine Apotheke mit diesem Namen gibt es schon.'; return false; }
        const id = uid('ph');
        ctx.store.update((s) => {
          s.pharmacies.push({ id, name: n, short: short.value.trim(), color: color.value, active: true });
          s.targets = s.targets || {};
          s.targets[id] = structuredClone(DEFAULT_TARGETS);
        }, `Apotheke „${n}“ angelegt`);
        toast(`„${n}“ angelegt. Oben in der Kopfzeile kannst du jetzt zwischen den Apotheken wechseln.`, { type: 'success', timeout: 5000 });
        return true;
      } },
    ],
  });
}

async function deletePharmacy(ctx, p) {
  const { state } = ctx;
  if (state.pharmacies.length <= 1) { toast('Die letzte Apotheke kann nicht gelöscht werden.', { type: 'warn' }); return; }
  const use = pharmacyUsage(state, p.id);
  if (use.staff.length || use.duties.length) {
    modal({
      title: 'Apotheke kann nicht gelöscht werden',
      body: h('div.stack',
        h('p', `An „${p.name}“ hängen noch:`),
        h('ul.set-list',
          use.staff.length ? h('li', `${use.staff.length} Mitarbeiter: ${use.staff.map((s) => s.name).slice(0, 8).join(', ')}${use.staff.length > 8 ? ' …' : ''}`) : null,
          use.duties.length ? h('li', `${use.duties.length} Notdienste`) : null),
        h('p', 'Ordne die Mitarbeiter zuerst einer anderen Apotheke zu und lösche bzw. verschiebe die Notdienste. Oder setze die Apotheke einfach auf „inaktiv“.')),
      actions: [{ label: 'Verstanden', kind: 'primary' }],
    });
    return;
  }
  if (!(await confirmDialog(`Apotheke „${p.name}“ mit ihrer Soll-Besetzung löschen?`, { title: 'Apotheke löschen', ok: 'Löschen', danger: true }))) return;
  ctx.store.update((s) => {
    s.pharmacies = s.pharmacies.filter((x) => x.id !== p.id);
    if (s.targets) delete s.targets[p.id];
    for (const iso of Object.keys(s.targetOverrides || {})) { delete s.targetOverrides[iso][p.id]; if (!Object.keys(s.targetOverrides[iso]).length) delete s.targetOverrides[iso]; }
    for (const ev of s.events || []) if (ev.pharmacyId === p.id) ev.pharmacyId = '';
  }, `Apotheke „${p.name}“ gelöscht`);
  if (ctx.pharmacyId === p.id) ctx.setPharmacy('all');
  toast('Apotheke gelöscht', { type: 'success', action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
}

// =====================================================================================
// KÜRZEL & FARBEN
// =====================================================================================
const EFFECTS = [
  { value: '', label: '– keine –' },
  { value: 'work:full', label: 'Arbeit ganzer Tag' },
  { value: 'work:vm', label: 'Arbeit vormittags' },
  { value: 'work:nm', label: 'Arbeit nachmittags' },
  { value: 'absent:full', label: 'Abwesend ganzer Tag' },
  { value: 'absent:vm', label: 'Abwesend vormittags' },
  { value: 'absent:nm', label: 'Abwesend nachmittags' },
];
const AMOUNTS = [{ value: '0', label: '0' }, { value: '0.5', label: '0,5' }, { value: '1', label: '1' }];
const effectOf = (c) => (c.work ? 'work:' + c.work : c.absent ? 'absent:' + c.absent : '');

export function codeUsage(state) {
  const counts = {};
  for (const days of Object.values(state.entries || {})) {
    for (const e of Object.values(days || {})) {
      if (!e || !e.code) continue;
      const k = String(e.code).toLowerCase();
      counts[k] = (counts[k] || 0) + 1;
    }
  }
  return counts;
}

function applyEffect(c, value) {
  delete c.work; delete c.absent;
  if (!value) return;
  const [k, v] = value.split(':');
  c[k] = v;
}

function renderCodes(root, ctx) {
  const { state } = ctx;
  const usage = codeUsage(state);
  const upd = (id, fn, label) => ctx.store.update((s) => { const c = s.codes.find((x) => x.id === id); if (c) fn(c); }, label);
  const groups = [...new Set(state.codes.map((c) => c.group || 'Sonstiges'))];

  const rows = state.codes.map((c) => {
    const sys = !!c.system;
    const dis = sys ? { disabled: true, title: 'System-Kürzel: Wirkung ist fest – nur Bezeichnung und Farbe änderbar' } : {};
    const label = input({ value: c.label || '', 'aria-label': 'Bezeichnung für ' + c.id, class: 'input-compact' });
    label.addEventListener('change', () => { const v = label.value.trim(); if (v) upd(c.id, (x) => { x.label = v; }, `Kürzel „${c.id}“ umbenannt`); else label.value = c.label; });
    const group = input({ value: c.group || '', 'aria-label': 'Gruppe', class: 'input-compact', list: 'set-code-groups', style: { width: '110px' }, ...dis });
    group.setAttribute('list', 'set-code-groups');
    group.addEventListener('change', () => upd(c.id, (x) => { x.group = group.value.trim() || 'Sonstiges'; }, 'Gruppe geändert'));
    const bg = h('input.input', { type: 'color', value: c.color || '#e5e7eb', 'aria-label': 'Hintergrundfarbe ' + c.id });
    const fg = h('input.input', { type: 'color', value: c.text || '#000000', 'aria-label': 'Schriftfarbe ' + c.id });
    const chip = codeChip(state, c.id);
    // Live-Vorschau beim Ziehen im Farbwähler, gespeichert wird beim Loslassen
    bg.addEventListener('input', () => { chip.style.background = bg.value; });
    fg.addEventListener('input', () => { chip.style.color = fg.value; });
    bg.addEventListener('change', () => upd(c.id, (x) => { x.color = bg.value; }, `Farbe von „${c.id}“ geändert`));
    fg.addEventListener('change', () => upd(c.id, (x) => { x.text = fg.value; }, `Schriftfarbe von „${c.id}“ geändert`));
    const eff = select(EFFECTS, effectOf(c), { 'aria-label': 'Wirkung', class: 'input-compact', ...dis, onchange: (e) => upd(c.id, (x) => applyEffect(x, e.target.value), `Wirkung von „${c.id}“ geändert`) });
    const vac = select(AMOUNTS, String(c.vacation || 0), { 'aria-label': 'Zählt als Urlaub', class: 'input-compact', ...dis, onchange: (e) => upd(c.id, (x) => { x.vacation = Number(e.target.value); }, 'Urlaubswert geändert') });
    const sick = select(AMOUNTS, String(c.sick || 0), { 'aria-label': 'Zählt als Krank', class: 'input-compact', ...dis, onchange: (e) => upd(c.id, (x) => { x.sick = Number(e.target.value); }, 'Krankwert geändert') });
    const req = h('input', { type: 'checkbox', checked: !!c.request, 'aria-label': 'Anfrage', ...dis, onchange: (e) => upd(c.id, (x) => { x.request = e.target.checked; }, 'Anfrage-Kennzeichen geändert') });
    const used = usage[c.id.toLowerCase()] || 0;
    const def = DEFAULT_CODES.find((d) => d.id === c.id);
    return h('tr' + (sys ? '.set-sys' : ''),
      h('td', chip),
      h('td', h('code.set-code-id', c.id), sys ? h('small.muted.set-sys-tag', { title: 'System-Kürzel' }, '🔒') : null),
      h('td', label),
      h('td', group),
      h('td.nowrap', bg, ' ', fg),
      h('td', eff),
      h('td', vac),
      h('td', sick),
      h('td', req),
      h('td.num', used ? String(used) : '–'),
      h('td.nowrap',
        def && (def.color !== c.color || def.text !== c.text || def.label !== c.label)
          ? h('button.icon-btn', { type: 'button', title: 'Standardfarbe und -bezeichnung wiederherstellen', 'aria-label': 'Standard wiederherstellen', onclick: () => upd(c.id, (x) => { x.color = def.color; x.text = def.text; x.label = def.label; }, `„${c.id}“ zurückgesetzt`) }, '↺')
          : null,
        sys ? null : h('button.icon-btn', { type: 'button', title: used ? `Wird ${used}× verwendet – kann nicht gelöscht werden` : 'Löschen', 'aria-label': 'Kürzel löschen: ' + c.id, onclick: () => deleteCode(ctx, c, used) }, '🗑')));
  });

  root.append(
    card('Kürzel für den Planer',
      explain('Diese Kürzel trägst du im Planer bei einer Person an einem Tag ein (wie die Legende in der Excel). Die Wirkung bestimmt, ob die Person für die Besetzung zählt und ob der Tag als Urlaub oder Krankheit gerechnet wird. System-Kürzel (🔒) sind fest – bei ihnen kannst du nur Bezeichnung und Farben ändern.'),
      h('datalist', { id: 'set-code-groups' }, groups.map((g) => h('option', { value: g }))),
      h('div.table-wrap.set-codes-wrap', h('table.table.set-codes',
        h('thead', h('tr', h('th', 'Vorschau'), h('th', 'Kürzel'), h('th', 'Bezeichnung'), h('th', 'Gruppe'), h('th', 'Farben'), h('th', 'Wirkung'),
          h('th', { title: 'Zählt als Urlaubstag' }, 'Urlaub'), h('th', { title: 'Zählt als Krankheitstag' }, 'Krank'), h('th', { title: 'Urlaubsanfrage (noch nicht genehmigt)' }, 'Anfrage'), h('th.num', 'benutzt'), h('th', h('span.hidden', 'Aktion')))),
        h('tbody', rows))),
      h('div.row.set-actions', h('button.btn.btn-primary', { type: 'button', onclick: () => addCode(ctx) }, '＋ Eigenes Kürzel anlegen'))),
    card('Tipps',
      h('ul.set-list',
        h('li', 'Farben: links die Hintergrund-, rechts die Schriftfarbe. Achte auf guten Kontrast – die Vorschau zeigt, wie es im Planer aussieht.'),
        h('li', 'Beispiele für eigene Kürzel: „bs“ Berufsschule, „fb“ Fortbildung, „ez“ Elternzeit, „mu“ Mutterschutz, „ho“ Homeoffice/Büro.'),
        h('li', 'Ein Kürzel, das schon im Planer verwendet wird, kann nicht gelöscht werden – die Spalte „benutzt“ zeigt, wie oft.'))));
}

function addCode(ctx) {
  const err = h('p.danger-text.set-err', { role: 'alert' });
  const id = input({ placeholder: 'z.B. bs', maxlength: 3, autofocus: true, style: { width: '90px' } });
  const label = input({ placeholder: 'z.B. Berufsschule', maxlength: 60 });
  const group = input({ value: 'Sonstiges', list: 'set-code-groups-new' });
  group.setAttribute('list', 'set-code-groups-new');
  const bg = h('input.input', { type: 'color', value: '#fde68a' });
  const fg = h('input.input', { type: 'color', value: '#1c2333' });
  const eff = select(EFFECTS, 'absent:full');
  const vac = select(AMOUNTS, '0');
  const sick = select(AMOUNTS, '0');
  const req = checkbox('Ist eine Anfrage (noch nicht genehmigt)', false);
  const prev = h('span.code-chip.set-prev', '?');
  const upd = () => { prev.textContent = id.value.trim().toLowerCase() || '?'; prev.style.background = bg.value; prev.style.color = fg.value; prev.title = label.value; };
  for (const el of [id, label, bg, fg]) el.addEventListener('input', upd);
  upd();
  const groups = [...new Set(ctx.state.codes.map((c) => c.group || 'Sonstiges'))];
  modal({
    title: 'Eigenes Kürzel anlegen',
    body: h('div.stack',
      h('datalist', { id: 'set-code-groups-new' }, groups.map((g) => h('option', { value: g }))),
      h('div.form-grid',
        field('Kürzel * (1–3 Zeichen)', id),
        field('Bezeichnung *', label),
        field('Gruppe', group)),
      h('div.form-grid',
        field('Hintergrund', bg),
        field('Schrift', fg),
        h('div.field', h('span.field-label', 'Vorschau'), h('div', prev))),
      h('div.form-grid',
        field('Wirkung', eff, 'Abwesend = zählt nicht zur Besetzung'),
        field('Zählt als Urlaub', vac),
        field('Zählt als Krank', sick)),
      req.el,
      err),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Anlegen', kind: 'primary', onClick: () => {
        const cid = id.value.trim().toLowerCase();
        if (!cid) { err.textContent = 'Bitte ein Kürzel eingeben.'; id.focus(); return false; }
        if (/\s/.test(cid)) { err.textContent = 'Das Kürzel darf keine Leerzeichen enthalten.'; return false; }
        if (ctx.state.codes.some((c) => c.id.toLowerCase() === cid)) { err.textContent = `Das Kürzel „${cid}“ gibt es schon.`; return false; }
        if (!label.value.trim()) { err.textContent = 'Bitte eine Bezeichnung eingeben.'; label.focus(); return false; }
        const c = { id: cid, label: label.value.trim(), group: group.value.trim() || 'Sonstiges', color: bg.value, text: fg.value, system: false };
        applyEffect(c, eff.value);
        if (Number(vac.value)) c.vacation = Number(vac.value);
        if (Number(sick.value)) c.sick = Number(sick.value);
        if (req.input.checked) c.request = true;
        ctx.store.update((s) => { s.codes.push(c); }, `Kürzel „${cid}“ angelegt`);
        return true;
      } },
    ],
  });
}

async function deleteCode(ctx, c, used) {
  if (used) {
    modal({ title: 'Kürzel wird noch verwendet', body: h('p', `„${c.id}“ (${c.label}) ist im Planer ${used}× eingetragen. Entferne zuerst diese Einträge – oder ändere einfach Bezeichnung/Farbe.`), actions: [{ label: 'Verstanden', kind: 'primary' }] });
    return;
  }
  if (!(await confirmDialog(`Kürzel „${c.id}“ (${c.label}) löschen?`, { title: 'Kürzel löschen', ok: 'Löschen', danger: true }))) return;
  ctx.store.update((s) => { s.codes = s.codes.filter((x) => x.id !== c.id); }, `Kürzel „${c.id}“ gelöscht`);
  toast('Kürzel gelöscht', { type: 'success', action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
}

// =====================================================================================
// FEIERTAGE
// =====================================================================================
const CUSTOM_PRESETS = [
  { name: 'Nelkensamstag', rule: { easter: -50 } },
  { name: 'Karnevalssonntag', rule: { easter: -49 } },
  { name: 'Veilchendienstag', rule: { easter: -47 } },
  { name: 'Aschermittwoch', rule: { easter: -46 } },
  { name: 'Gründonnerstag', rule: { easter: -3 } },
  { name: 'Ostersonntag', rule: { easter: 0 } },
  { name: 'Pfingstsonntag', rule: { easter: 49 } },
  { name: 'Allerseelen', rule: { fixed: '11-02' } },
  { name: 'Betriebsausflug', rule: { date: '' } },
];

function bussUndBettag(y) {
  let d = D.makeISO(y, 11, 22);
  while (D.weekday(d) !== 2) d = D.addDays(d, -1);
  return d;
}

function legalDate(hol, y) { return hol.bussUndBettag ? bussUndBettag(y) : ruleDate(hol, y); }

function ruleText(rule) {
  if (!rule) return '';
  if (rule.fixed) { const [m, d] = rule.fixed.split('-'); return `jedes Jahr am ${d}.${m}.`; }
  if (typeof rule.easter === 'number') {
    const n = rule.easter;
    return n === 0 ? 'Ostersonntag' : `${Math.abs(n)} Tage ${n < 0 ? 'vor' : 'nach'} Ostersonntag`;
  }
  if (rule.date !== undefined) return rule.date ? `einmalig am ${D.fmt(rule.date)}` : 'einmalig (Datum fehlt)';
  return '';
}

function customDays(state) {
  return structuredClone(state.settings.customDays || DEFAULT_CUSTOM_DAYS);
}

function renderHolidays(root, ctx) {
  const { state, params } = ctx;
  const year = Number(params.fyear) || ctx.year;
  const st = state.settings.state || 'NW';
  const disabled = new Set(state.settings.disabledHolidays || []);
  const legal = LEGAL_HOLIDAYS.filter((x) => x.states === 'ALL' || x.states.includes(st))
    .map((x) => ({ ...x, iso: legalDate(x, year) }))
    .sort((a, b) => a.iso.localeCompare(b.iso));

  const toggleLegal = (id, on) => ctx.store.update((s) => {
    const set = new Set(s.settings.disabledHolidays || []);
    if (on) set.delete(id); else set.add(id);
    s.settings.disabledHolidays = [...set];
  }, on ? 'Feiertag eingeschaltet' : 'Feiertag ausgeschaltet');

  const yearNav = h('div.row.set-yearnav',
    h('button.icon-btn', { type: 'button', 'aria-label': 'Vorheriges Jahr', onclick: () => ctx.setParams({ fyear: year - 1 }) }, '‹'),
    h('strong', String(year)),
    h('button.icon-btn', { type: 'button', 'aria-label': 'Nächstes Jahr', onclick: () => ctx.setParams({ fyear: year + 1 }) }, '›'),
    year !== ctx.year ? h('button.btn.btn-small.btn-ghost', { type: 'button', onclick: () => ctx.setParams({ fyear: '' }) }, 'zurück zu ' + ctx.year) : null);

  const legalCard = card(null,
    h('div.card-head', h('h2', `Gesetzliche Feiertage ${STATES[st]}`), yearNav),
    explain('Ausgeschaltete Feiertage gelten im ganzen Chef-Kalender als normaler Arbeitstag. Das Bundesland stellst du unter „Allgemein“ ein.'),
    h('div.table-wrap', h('table.table.set-hol',
      h('thead', h('tr', h('th', 'Aktiv'), h('th', 'Feiertag'), h('th', 'Datum ' + year), h('th', 'Wochentag'))),
      h('tbody', legal.map((x) => {
        const on = !disabled.has(x.id);
        return h('tr' + (on ? '' : '.set-off'),
          h('td', h('input', { type: 'checkbox', checked: on, 'aria-label': x.name + ' aktiv', onchange: (e) => toggleLegal(x.id, e.target.checked) })),
          h('td', h('span.tag.tag-gesetzlich', x.name)),
          h('td.nowrap', D.fmt(x.iso)),
          h('td', D.WEEKDAYS_LONG[D.weekday(x.iso)] + (D.weekday(x.iso) === 6 ? ' (fällt auf Sonntag)' : '')));
      })))));

  // Brauchtumstage
  const list = customDays(state);
  const save = (next, label) => ctx.store.update((s) => { s.settings.customDays = next; }, label);
  const customRows = list.map((c, i) => {
    const date = ruleDate(c.rule, year);
    const name = input({ value: c.name || '', 'aria-label': 'Name', class: 'input-compact' });
    name.addEventListener('change', () => { const v = name.value.trim(); if (!v) { name.value = c.name; return; } const n = customDays(ctx.store.get()); n[i].name = v; save(n, 'Brauchtumstag umbenannt'); });
    const mk = (prop, label) => h('input', { type: 'checkbox', checked: prop === 'active' ? c.active !== false : !!c[prop], 'aria-label': label,
      onchange: (e) => { const n = customDays(ctx.store.get()); n[i][prop] = e.target.checked; save(n, `${c.name}: ${label} geändert`); } });
    return h('tr' + (c.active === false ? '.set-off' : ''),
      h('td', mk('active', 'aktiv')),
      h('td', name),
      h('td', h('button.link-btn.set-rule', { type: 'button', title: 'Regel ändern', onclick: () => editCustomDay(ctx, i) }, ruleText(c.rule), ' ✎')),
      h('td.nowrap', date ? D.fmt(date, { weekday: true }) : h('span.muted', 'nicht in ' + year)),
      h('td', h('label.check', mk('closed', 'Apotheke geschlossen'), h('span', 'geschlossen'))),
      h('td', h('button.icon-btn', { type: 'button', title: 'Entfernen', 'aria-label': 'Entfernen: ' + c.name, onclick: async () => {
        if (!(await confirmDialog(`„${c.name}“ entfernen?`, { title: 'Brauchtumstag entfernen', ok: 'Entfernen', danger: true }))) return;
        const n = customDays(ctx.store.get()); n.splice(i, 1); save(n, `„${c.name}“ entfernt`);
      } }, '🗑')));
  });
  const customCard = card(null,
    h('div.card-head', h('h2', 'Brauchtums- und besondere Tage'), h('span.muted', 'Karneval, Heiligabend, Betriebsferien …')),
    explain('Diese Tage werden im Kalender rosa markiert. Mit „geschlossen“ gilt die Apotheke an dem Tag als zu (keine Soll-Besetzung) – sonst sind es nur Hinweise. Regeln: festes Datum (jedes Jahr), Tage relativ zu Ostern (für Karneval) oder ein einmaliges Datum.'),
    h('div.table-wrap', h('table.table.set-custom',
      h('thead', h('tr', h('th', 'Aktiv'), h('th', 'Name'), h('th', 'Regel'), h('th', 'Datum ' + year), h('th', 'Wirkung'), h('th', h('span.hidden', 'Aktion')))),
      h('tbody', customRows.length ? customRows : h('tr', h('td', { colspan: 6 }, h('span.muted', 'Keine Brauchtumstage.')))))),
    h('div.row.set-actions',
      h('button.btn.btn-primary', { type: 'button', onclick: () => editCustomDay(ctx, -1) }, '＋ Tag hinzufügen'),
      h('span.muted', 'Schnell:'),
      CUSTOM_PRESETS.filter((p) => p.rule.date === undefined && !list.some((c) => c.name === p.name)).slice(0, 5).map((p) => h('button.btn.btn-small', {
        type: 'button', title: ruleText(p.rule), onclick: () => { const n = customDays(ctx.store.get()); n.push({ id: uid('cd'), name: p.name, rule: p.rule, kind: 'brauchtum', closed: false }); save(n, `${p.name} hinzugefügt`); },
      }, '＋ ' + p.name)),
      h('span.grow'),
      state.settings.customDays ? h('button.btn.btn-small.btn-ghost', { type: 'button', onclick: async () => {
        if (await confirmDialog('Brauchtumstage auf den Standard zurücksetzen (Fettdonnerstag, Rosenmontag, Heiligabend, Silvester)?', { title: 'Zurücksetzen', ok: 'Zurücksetzen' })) setSetting(ctx, 'customDays', null, 'Brauchtumstage zurückgesetzt');
      } }, '↺ Standard') : null));

  // Jahresüberblick (aus dem Rechenkern – genau das, was der Kalender verwendet)
  const all = [...E.specialDaysOfYear(state, year).entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const overview = card(`Alle besonderen Tage ${year} im Überblick`,
    all.length ? h('ul.set-overview', all.map(([iso, items]) => h('li',
      h('span.set-ov-date', D.fmt(iso, { weekday: true })),
      items.map((x) => h('span.tag.tag-' + (x.kind === 'gesetzlich' ? 'gesetzlich' : 'brauchtum'), x.name + (x.closed && x.kind !== 'gesetzlich' ? ' (geschlossen)' : '')))))) : h('p.muted', 'Keine.'));

  root.append(h('div.set-hol-grid', legalCard, overview), customCard);
}

function editCustomDay(ctx, index) {
  const list = customDays(ctx.state);
  const c = index >= 0 ? list[index] : { id: uid('cd'), name: '', rule: { fixed: '12-24' }, kind: 'brauchtum', closed: false };
  const err = h('p.danger-text.set-err', { role: 'alert' });
  const type0 = c.rule.fixed ? 'fixed' : typeof c.rule.easter === 'number' ? 'easter' : 'date';
  const name = input({ value: c.name, placeholder: 'z.B. Veilchendienstag', autofocus: true, maxlength: 60 });
  const type = select([{ value: 'fixed', label: 'Festes Datum (jedes Jahr)' }, { value: 'easter', label: 'Relativ zu Ostern (Karneval usw.)' }, { value: 'date', label: 'Einmaliges Datum' }], type0);
  const fixed = input({ value: c.rule.fixed ? c.rule.fixed.split('-').reverse().join('.') + '.' : '', placeholder: 'TT.MM.', style: { width: '110px' } });
  const easter = input({ type: 'number', value: typeof c.rule.easter === 'number' ? c.rule.easter : -47, min: -100, max: 100, style: { width: '110px' } });
  const once = input({ type: 'date', value: c.rule.date || '' });
  const closed = checkbox('Apotheke an diesem Tag geschlossen', c.closed);
  const preview = h('p.set-preview');
  const fF = field('Datum (TT.MM.)', fixed), fE = field('Tage relativ zu Ostersonntag', easter, 'negativ = davor, z.B. Rosenmontag −48, Veilchendienstag −47, Aschermittwoch −46'), fO = field('Datum', once);
  const readRule = () => {
    if (type.value === 'fixed') {
      const m = fixed.value.trim().match(/^(\d{1,2})\.(\d{1,2})\.?$/);
      if (!m || +m[2] < 1 || +m[2] > 12 || +m[1] < 1 || +m[1] > 31) return null;
      return { fixed: `${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}` };
    }
    if (type.value === 'easter') { const n = Number(easter.value); return Number.isFinite(n) && easter.value !== '' ? { easter: Math.round(n) } : null; }
    return once.value ? { date: once.value } : null;
  };
  const upd = () => {
    fF.classList.toggle('hidden', type.value !== 'fixed');
    fE.classList.toggle('hidden', type.value !== 'easter');
    fO.classList.toggle('hidden', type.value !== 'date');
    const r = readRule();
    if (!r) { preview.textContent = 'Bitte Regel vervollständigen.'; return; }
    const y = ctx.year;
    const dates = [y, y + 1, y + 2].map((yy) => ruleDate(r, yy)).filter(Boolean);
    preview.textContent = dates.length ? 'Fällt auf: ' + dates.map((d) => D.fmt(d, { weekday: true })).join(' · ') : 'Liegt nicht in den Jahren ' + y + '–' + (y + 2) + '.';
  };
  for (const el of [type, fixed, easter, once]) { el.addEventListener('input', upd); el.addEventListener('change', upd); }
  upd();
  modal({
    title: index >= 0 ? 'Besonderen Tag bearbeiten' : 'Besonderen Tag hinzufügen',
    body: h('div.stack',
      index < 0 ? h('div.row.set-presets', h('span.muted', 'Vorlage:'), CUSTOM_PRESETS.map((p) => h('button.btn.btn-small', {
        type: 'button', onclick: () => {
          name.value = p.name;
          if (p.rule.fixed) { type.value = 'fixed'; fixed.value = p.rule.fixed.split('-').reverse().join('.') + '.'; }
          else if (typeof p.rule.easter === 'number') { type.value = 'easter'; easter.value = p.rule.easter; }
          else type.value = 'date';
          upd();
        },
      }, p.name))) : null,
      field('Name *', name),
      field('Regel', type),
      h('div.row', fF, fE, fO),
      preview,
      closed.el,
      err),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Speichern', kind: 'primary', onClick: () => {
        const n = name.value.trim();
        const r = readRule();
        if (!n) { err.textContent = 'Bitte einen Namen eingeben.'; name.focus(); return false; }
        if (!r) { err.textContent = 'Bitte die Regel vollständig ausfüllen.'; return false; }
        const next = customDays(ctx.store.get());
        const item = { ...c, name: n, rule: r, closed: closed.input.checked };
        if (index >= 0) next[index] = item; else next.push(item);
        ctx.store.update((s) => { s.settings.customDays = next; }, index >= 0 ? `„${n}“ geändert` : `„${n}“ hinzugefügt`);
        return true;
      } },
    ],
  });
}

// =====================================================================================
// DATEN & SICHERUNG
// =====================================================================================
export function storageUsage(prefix) {
  let total = 0;
  const keys = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const size = (k.length + (localStorage.getItem(k) || '').length) * 2; // UTF-16
      total += size;
      keys.push({ key: k, size });
    }
  } catch {}
  return { total, keys };
}

function exportNow(ctx) {
  download(`chef-kalender-${D.today()}.json`, ctx.store.exportJSON());
  ctx.store.markBackupDone();
  toast('Sicherung heruntergeladen. Bewahre die Datei gut auf (z.B. im OneDrive-Ordner oder auf einem USB-Stick).', { type: 'success', timeout: 5000 });
  ctx.refresh();
}

function summarize(state) {
  const entries = Object.values(state.entries || {}).reduce((n, d) => n + Object.keys(d || {}).length, 0);
  return `${state.staff.length} Mitarbeiter, ${entries} Planer-Einträge, ${(state.events || []).length} Termine, ${(state.duties || []).length} Notdienste`;
}

async function importJSON(ctx) {
  const f = await pickFile('.json,application/json', 'text');
  if (!f) return;
  let next;
  try { next = ctx.store.parseImport(f.data); } catch (e) {
    modal({ title: 'Import nicht möglich', body: h('p', String(e.message || e)), actions: [{ label: 'OK', kind: 'primary' }] });
    return;
  }
  const ok = await confirmDialog(`„${f.file.name}“ enthält: ${summarize(next)}. Deine aktuellen Daten (${summarize(ctx.state)}) werden dadurch ersetzt. Rückgängig ist möglich. Fortfahren?`, { title: 'Sicherung einspielen', ok: 'Daten ersetzen', danger: true });
  if (!ok) return;
  ctx.store.replace(next, 'Sicherung eingespielt');
  toast('Sicherung eingespielt.', { type: 'success', action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
}

async function importExcel(ctx) {
  const f = await pickFile('.xlsx,.xlsm', 'buffer');
  if (!f) return;
  const t = toast('Excel-Datei wird gelesen …', { timeout: 60000 });
  let res;
  try {
    const m = await import('../core/xlsx-import.js');
    res = await m.importExcel(f.data, ctx.store.get());
  } catch (e) {
    t.remove();
    console.error(e);
    modal({ title: 'Excel-Import fehlgeschlagen', body: h('div.stack', h('p', 'Die Datei konnte nicht gelesen werden:'), h('pre.set-pre', String(e?.message || e)), h('p.muted', 'Tipp: Nimm die Original-Datei „Chef_Kalender.xlsx“ (nicht als .xls oder .csv gespeichert).')), actions: [{ label: 'OK', kind: 'primary' }] });
    return;
  }
  t.remove();
  if (!res || !res.state) { toast('Der Import hat keine Daten geliefert.', { type: 'error' }); return; }
  const report = res.report || [];
  const warnings = res.warnings || [];
  modal({
    title: 'Excel-Import – Vorschau',
    wide: true,
    body: h('div.stack',
      h('p', h('strong', f.file.name), ' – gefunden: ', summarize(res.state), '.'),
      report.length ? h('div', h('h3', 'Übernommen'), h('ul.set-report', report.map((r) => h('li', r)))) : null,
      warnings.length ? h('div.set-warnbox', h('h3', `⚠ Hinweise (${warnings.length})`), h('ul.set-report', warnings.map((r) => h('li', r)))) : null,
      h('p.warn', 'Beim Übernehmen werden deine aktuellen Daten ersetzt. Du kannst es danach mit „Rückgängig“ (↶) zurücknehmen.')),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Vorher sichern', onClick: () => { exportNow(ctx); return false; } },
      { label: 'Übernehmen', kind: 'primary', onClick: () => {
        ctx.store.replace(res.state, 'Excel-Import');
        toast('Excel-Daten übernommen. Bitte prüfe Mitarbeiter, Wochenpläne und Urlaub.', { type: 'success', timeout: 6000, action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
        return true;
      } },
    ],
  });
}

async function loadDemo(ctx) {
  const ok = await confirmDialog('Demo-Daten mit erfundenen Namen laden? Deine aktuellen Daten werden ersetzt (Rückgängig ist möglich). Sichere vorher, wenn du echte Daten eingegeben hast!', { title: 'Demo-Daten laden', ok: 'Demo laden', danger: true });
  if (!ok) return;
  const m = await import('../core/demo.js');
  ctx.store.replace(m.demoState(ctx.year), 'Demo-Daten geladen');
  toast('Demo-Daten geladen.', { type: 'success', action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
}

function wipeAll(ctx) {
  const word = input({ placeholder: 'LÖSCHEN', autocomplete: 'off', 'aria-label': 'Bestätigungswort' });
  const err = h('p.danger-text.set-err', { role: 'alert' });
  modal({
    title: 'Alle Daten löschen',
    body: h('div.stack',
      h('p', h('strong', 'Achtung: '), 'Damit werden alle Daten des Chef-Kalenders auf diesem Gerät gelöscht – Mitarbeiter, Planer, Urlaub, Termine, Einstellungen und die automatischen Sicherungen. Andere Apps (Kalender, QM) sind davon nicht betroffen.'),
      h('p', 'Hast du eine Sicherung heruntergeladen?'),
      h('button.btn', { type: 'button', onclick: () => exportNow(ctx) }, '💾 Jetzt noch schnell sichern'),
      field('Zum Bestätigen tippe das Wort LÖSCHEN ein', word),
      err),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      { label: 'Endgültig löschen', kind: 'danger', onClick: async () => {
        if (word.value.trim().toUpperCase() !== 'LÖSCHEN') { err.textContent = 'Bitte genau „LÖSCHEN“ eintippen.'; word.focus(); return false; }
        const sure = await confirmDialog('Wirklich alles löschen? Das kann nicht rückgängig gemacht werden.', { title: 'Letzte Rückfrage', ok: 'Ja, alles löschen', danger: true });
        if (!sure) return false;
        ctx.store.wipe();
        location.reload();
        return true;
      } },
    ],
  });
}

function renderData(root, ctx) {
  const { state, store } = ctx;
  const usage = storageUsage(store.STORAGE_PREFIX);
  const info = store.saveInfo();
  const backups = store.listBackups();
  const last = state.settings.lastBackupAt;
  const lastDays = last ? D.diffDays(last.slice(0, 10), D.today()) : null;
  const QUOTA = 5 * 1024 * 1024;
  const pct = Math.min(100, Math.round((usage.total / QUOTA) * 100));

  const statusCard = card('Speicherstatus',
    h('div.stats',
      h('div.stat', h('div.stat-value', fmtBytes(usage.total)), h('div.stat-label', 'belegt im Browser')),
      h('div.stat' + (lastDays === null || lastDays > 14 ? '.stat-warn' : '.stat-good'), h('div.stat-value', lastDays === null ? 'nie' : lastDays === 0 ? 'heute' : `vor ${lastDays} T.`), h('div.stat-label', 'letzte Sicherungsdatei')),
      h('div.stat', h('div.stat-value', String(backups.length)), h('div.stat-label', 'automatische Tagessicherungen'))),
    h('div.set-meter', { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-label': 'Speicher belegt' }, h('span', { style: { width: Math.max(1, pct) + '%' } })),
    h('p.set-explain', `${pct} % von ca. 5 MB Browser-Speicher. Zuletzt gespeichert: ${fmtDateTime(info.at)}${info.ok ? '' : ' – ⚠ FEHLER: ' + info.error}. Inhalt: ${summarize(state)}.`),
    h('details.set-details', h('summary', 'Gespeicherte Bereiche'), h('ul.set-list', usage.keys.map((k) => h('li', h('code', k.key), ' – ', fmtBytes(k.size))))));

  const exportCard = card('Sicherung',
    explain('Lade regelmäßig eine Sicherungsdatei herunter (z.B. einmal pro Woche) und lege sie in deinen OneDrive-Ordner oder auf einen USB-Stick. Damit kannst du die Daten auch auf einen anderen Computer übertragen.'),
    h('div.row.set-actions',
      h('button.btn.btn-primary', { type: 'button', onclick: () => exportNow(ctx) }, '💾 Sicherung herunterladen'),
      h('button.btn', { type: 'button', onclick: () => importJSON(ctx) }, '📂 Sicherung einspielen …')));

  const excelCard = card('Aus der alten Excel übernehmen',
    explain('Liest die Excel-Datei „Chef_Kalender.xlsx“ ein: Mitarbeiter, Wochenpläne, Soll-Besetzung, Urlaub, Krankheit, Überstunden, Notdienste, Termine, Geburtstage und Schulferien. Du siehst vorher eine Vorschau mit allen Hinweisen.'),
    h('div.row.set-actions', h('button.btn.btn-gold', { type: 'button', onclick: () => importExcel(ctx) }, '📊 Excel-Datei auswählen …')));

  let fileCard;
  if (store.fileSyncSupported()) {
    fileCard = card('Automatische Sicherungsdatei auf der Festplatte',
      explain('Edge speichert jede Änderung automatisch zusätzlich in diese Datei, z.B. im OneDrive-Ordner. So hast du immer eine aktuelle Kopie außerhalb des Browsers – auch wenn der Browser-Speicher einmal gelöscht wird.'),
      info.file
        ? h('div.stack',
          h('p', '✅ Verbunden mit ', h('strong', info.fileName || 'Datei'), info.fileAt ? ` – zuletzt geschrieben ${fmtDateTime(info.fileAt)}` : ''),
          info.fileNeedsPermission ? h('p.warn', '⚠ Edge braucht deine Erlaubnis, um in die Datei zu schreiben.', ' ', h('button.btn.btn-small', { type: 'button', onclick: async () => { await store.grantFilePermission(); ctx.refresh(); } }, 'Erlauben')) : null,
          info.fileError ? h('p.danger-text', 'Fehler beim Schreiben: ' + info.fileError) : null,
          h('div.row.set-actions',
            h('button.btn', { type: 'button', onclick: async () => { try { await store.chooseFile(); toast('Neue Sicherungsdatei verbunden.', { type: 'success' }); } catch (e) { if (e?.name !== 'AbortError') toast(String(e.message || e), { type: 'error' }); } ctx.refresh(); } }, 'Andere Datei wählen …'),
            h('button.btn.btn-ghost', { type: 'button', onclick: async () => { await store.disconnectFile(); toast('Sicherungsdatei getrennt.'); ctx.refresh(); } }, 'Trennen')))
        : h('div.row.set-actions',
          h('button.btn.btn-primary', { type: 'button', onclick: async () => { try { await store.chooseFile(); toast('Sicherungsdatei angelegt – ab jetzt wird jede Änderung dort mitgespeichert.', { type: 'success', timeout: 5000 }); } catch (e) { if (e?.name !== 'AbortError') toast(String(e.message || e), { type: 'error' }); } ctx.refresh(); } }, '📁 Neue Sicherungsdatei anlegen …'),
          h('button.btn', { type: 'button', onclick: async () => {
            if (!(await confirmDialog('Vorhandene Sicherungsdatei öffnen? Deren Inhalt ersetzt die aktuellen Daten (Rückgängig ist möglich) und ab dann wird in diese Datei gespeichert.', { title: 'Sicherungsdatei öffnen', ok: 'Datei öffnen' }))) return;
            try { await store.openFile(); toast('Daten aus der Datei geladen.', { type: 'success' }); } catch (e) { if (e?.name !== 'AbortError') toast(String(e.message || e), { type: 'error' }); }
            ctx.refresh();
          } }, '📂 Vorhandene Datei öffnen …')));
  } else {
    fileCard = card('Automatische Sicherungsdatei', explain('Dieser Browser unterstützt das automatische Mitspeichern in eine Datei nicht. In Microsoft Edge oder Google Chrome auf dem Computer geht es. Nutze hier bitte „Sicherung herunterladen“.'));
  }

  const backupCard = card('Automatische Tagessicherungen',
    explain('Der Chef-Kalender legt im Browser jeden Tag automatisch eine Sicherung an (die letzten 14 Tage). Damit kannst du zu einem früheren Stand zurückkehren.'),
    backups.length ? h('div.table-wrap', h('table.table.set-backups',
      h('thead', h('tr', h('th', 'Tag'), h('th', 'Uhrzeit'), h('th.num', 'Größe'), h('th', h('span.hidden', 'Aktion')))),
      h('tbody', backups.map((b) => h('tr',
        h('td', D.fmt(b.day, { weekday: true }) + (b.day === D.today() ? ' (heute)' : '')),
        h('td', b.at ? new Date(b.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '–'),
        h('td.num', fmtBytes(b.size * 2)),
        h('td', h('button.btn.btn-small', { type: 'button', onclick: async () => {
          if (!(await confirmDialog(`Stand vom ${D.fmt(b.day)} wiederherstellen? Die aktuellen Daten werden ersetzt (Rückgängig ist möglich).`, { title: 'Sicherung wiederherstellen', ok: 'Wiederherstellen' }))) return;
          try { store.restoreBackup(b.day); toast('Stand wiederhergestellt.', { type: 'success', action: { label: 'Rückgängig', run: () => store.undo() } }); } catch (e) { toast(String(e.message || e), { type: 'error' }); }
        } }, 'Wiederherstellen'))))))) : h('p.muted', 'Noch keine automatischen Sicherungen.'));

  const dangerCard = card('Demo & Zurücksetzen',
    explain('Demo-Daten (mit erfundenen Namen) eignen sich zum Ausprobieren. „Alle Daten löschen“ entfernt nur die Daten des Chef-Kalenders – Kalender und QM bleiben unberührt.'),
    h('div.row.set-actions',
      h('button.btn', { type: 'button', onclick: () => loadDemo(ctx) }, '🧪 Demo-Daten laden'),
      h('button.btn.btn-danger', { type: 'button', onclick: () => wipeAll(ctx) }, '🗑 Alle Daten löschen …')));
  dangerCard.classList.add('set-danger');

  root.append(statusCard, h('div.grid-2', exportCard, excelCard), fileCard, backupCard, dangerCard);
}

// =====================================================================================
// ÜBER
// =====================================================================================
function renderAbout(root, ctx) {
  const ver = h('strong', APP_VERSION);
  const cacheVer = h('code', '…');
  fetch('sw.js', { cache: 'no-store' }).then((r) => r.text()).then((t) => { const m = t.match(/VERSION\s*=\s*'([^']+)'/); cacheVer.textContent = m ? m[1] : 'unbekannt'; }).catch(() => { cacheVer.textContent = 'offline'; });
  const installed = matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches;
  root.append(
    h('div.grid-2',
      card('Chef-Kalender',
        h('p', 'Personal-, Urlaubs- und Notdienstplanung für die Apotheke – Nachfolger der Excel-Tabelle „Chef_Kalender.xlsx“.'),
        h('table.mini-table.set-about', h('tbody',
          h('tr', h('td', 'Version'), h('td', ver)),
          h('tr', h('td', 'Programmstand (Cache)'), h('td', cacheVer)),
          h('tr', h('td', 'Datenformat'), h('td', 'Version ' + (ctx.state.schemaVersion || 1))),
          h('tr', h('td', 'Angelegt am'), h('td', fmtDateTime(ctx.state.createdAt))),
          h('tr', h('td', 'Als App installiert'), h('td', installed ? 'ja' : 'nein (läuft im Browser-Tab)')),
          h('tr', h('td', 'Adresse'), h('td', h('code', location.origin + location.pathname)))))),
      card('🔐 Datenschutz',
        h('ul.set-list',
          h('li', h('strong', 'Alle Daten bleiben auf diesem Computer'), ' – im Speicher des Browsers (und, wenn du willst, in deiner Sicherungsdatei).'),
          h('li', 'Nichts wird ins Internet geschickt. Es gibt keinen Server, kein Konto, keine Werbung, keine Statistik.'),
          h('li', 'Das Programm selbst wird einmalig von GitHub geladen und funktioniert danach auch offline.'),
          h('li', 'Gesundheitsdaten (Krankheitstage) sind besonders schützenswert: sperre deinen Computer, wenn du weggehst, und gib Sicherungsdateien nicht weiter.')))),
    card('🧱 Getrennt von deinen anderen Apps (Kalender, QM)',
      h('p', 'Der Chef-Kalender ist vollständig von deinen anderen Programmen unter pabro666.github.io getrennt. Edge kann ihn beim Installieren als App nicht mit „Kalender“ oder „QM“ verwechseln:'),
      h('table.mini-table.set-about', h('tbody',
        h('tr', h('td', 'Eigene App-Kennung'), h('td', h('code', 'chef-kalender-luisen-apotheke'))),
        h('tr', h('td', 'Eigener Bereich'), h('td', h('code', '/chef-kalender/'), ' – nur Seiten in diesem Ordner gehören zur App')),
        h('tr', h('td', 'Eigener Speicher'), h('td', 'alle gespeicherten Daten beginnen mit ', h('code', 'chefkalender_'))),
        h('tr', h('td', 'Eigener Offline-Speicher'), h('td', 'nur Einträge, die mit ', h('code', 'chefkalender-'), ' beginnen')))),
      h('p.set-explain', '„Alle Daten löschen“ und Updates betreffen deshalb nur den Chef-Kalender – niemals Kalender oder QM.')),
    card('⌨️ Tastenkürzel',
      h('p', 'Drücke ', h('kbd', '?'), ' für die Hilfe. ', h('kbd', 'Strg'), '+', h('kbd', 'Z'), ' macht die letzte Änderung rückgängig, ', h('kbd', 'g'), ' dann ', h('kbd', 'e'), ' öffnet die Einstellungen, ', h('kbd', 'g'), ' dann ', h('kbd', 'w'), ' die Werkzeuge.')));
}
