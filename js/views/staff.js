// Mitarbeiter (#/personal): Personalliste + Detail-Formular (Stammdaten, Wochenplan, Urlaub, Apotheken) + Rollen.
import { h, clear, modal, confirmDialog, toast, field, num, popover, closePopover } from '../ui/dom.js';
import { codeChip, emptyHint } from '../ui/common.js';
import * as E from '../core/engine.js';
import * as D from '../core/dates.js';
import { newStaff, emptyWeek, uid } from '../core/model.js';

// ---------------------------------------------------------------------------
// Modulzustand (überlebt Neu-Rendern): Entwurf des gerade bearbeiteten Mitarbeiters
// ---------------------------------------------------------------------------
let draft = null; // { data, isNew, origJSON, dirty, selSc }
let listQuery = '';
let lastRenderKey = '';
let detailUI = null; // Referenzen auf Elemente der aktuellen Detailseite

const SHIFTS = [
  { code: '', label: 'frei', title: 'Frei' },
  { code: 'v', label: 'V', title: 'Vormittag' },
  { code: 'n', label: 'N', title: 'Nachmittag' },
  { code: 't', label: 'T', title: 'Ganzer Tag' },
];
const RHYTHMS = [
  { value: 1, label: 'jede Woche' },
  { value: 2, label: 'jede 2. Woche' },
  { value: 3, label: 'jede 3. Woche' },
  { value: 4, label: 'jede 4. Woche' },
];
const STAFFING_GROUPS = [
  { value: 'apo', label: 'Apotheker' },
  { value: 'pta', label: 'PTA/PKA' },
  { value: '', label: 'keine' },
];
const ROUNDING_LABEL = {
  floor05: 'auf halbe Tage abgerundet',
  nearest05: 'auf halbe Tage gerundet',
  up1: 'auf ganze Tage aufgerundet',
  law: 'nach Bundesurlaubsgesetz gerundet',
  none: 'nicht gerundet',
};

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (draft?.dirty && location.hash.startsWith('#/personal')) { e.preventDefault(); e.returnValue = ''; }
  });
}

// ---------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------
function staffStatus(st, today = D.today()) {
  if (st.endDate && st.endDate < today) return { key: 'gone', label: 'Ausgeschieden seit ' + D.fmt(st.endDate), cls: 'status-closed' };
  if (st.active === false && !st.endDate) return { key: 'gone', label: 'Inaktiv', cls: 'status-closed' };
  if (st.startDate && st.startDate > today) return { key: 'future', label: 'Beginnt am ' + D.fmt(st.startDate), cls: 'status-over' };
  if (st.endDate) return { key: 'leaving', label: 'Scheidet aus am ' + D.fmt(st.endDate), cls: 'status-relaxed' };
  return { key: 'active', label: 'Aktiv', cls: 'status-over' };
}
const isCurrent = (st) => staffStatus(st).key !== 'gone';

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  if (parts.length === 1) return parts[0].slice(0, 3);
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function suggestShort(state, name, selfId) {
  const base = initials(name) || 'MA';
  const taken = new Set(state.staff.filter((s) => s.id !== selfId).map((s) => String(s.short || '').toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; i < 99; i++) if (!taken.has((base + i).toLowerCase())) return base + i;
  return base + '_' + Math.random().toString(36).slice(2, 4);
}

function sortedVersions(st) {
  return (st.schedules || []).slice().sort((a, b) => (a.validFrom || '').localeCompare(b.validFrom || ''));
}

function weekDays(week) {
  let n = 0;
  for (const r of week || []) if (r && r.code) n += 1 / Math.max(1, Number(r.every) || 1);
  return Math.round(n * 100) / 100;
}

function birthdayText(b) {
  if (!b) return '';
  if (b.startsWith('--')) { const [m, d] = b.slice(2).split('-'); return `${d}.${m}.`; }
  return D.fmt(b);
}

function pharmacyNames(state, st) {
  return (st.pharmacyIds || []).map((id) => E.getPharmacy(state, id)).filter(Boolean).map((p) => p.short || p.name);
}

function roleOf(state, st) { return E.getRole(state, st.roleId); }

/** Baut einen Container neu auf und stellt den Fokus (über data-fk) wieder her */
function rebuild(container, build) {
  const fk = document.activeElement?.dataset?.fk;
  clear(container);
  container.append(build());
  if (fk) container.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus();
}

function rememberScroll(key) {
  const same = key === lastRenderKey;
  const y = window.scrollY;
  lastRenderKey = key;
  if (same && y) requestAnimationFrame(() => window.scrollTo(0, y));
}

// ---------------------------------------------------------------------------
// Ansicht
// ---------------------------------------------------------------------------
export default {
  id: 'personal',
  title: 'Mitarbeiter',
  icon: '👥',
  render(root, ctx) {
    if (ctx.params.id) {
      rememberScroll('detail|' + ctx.params.id + '|' + (ctx.params.tab || ''));
      renderDetail(root, ctx);
    } else {
      detailUI = null;
      rememberScroll('list|' + (ctx.params.f || ''));
      renderList(root, ctx);
    }
  },
};

// ---------------------------------------------------------------------------
// Liste
// ---------------------------------------------------------------------------
function renderList(root, ctx) {
  const { state } = ctx;
  const filter = ctx.params.f || 'aktiv';
  const all = E.staffList(state, { includeInactive: true });
  const shown = all.filter((s) => (filter === 'alle' ? true : filter === 'ehemalig' ? !isCurrent(s) : isCurrent(s)));
  const nCurrent = all.filter(isCurrent).length;
  const multi = state.pharmacies.length > 1;

  const search = h('input.input.staff-search', {
    type: 'search', placeholder: 'Suchen (Name, Kürzel, Notiz) …', value: listQuery, 'aria-label': 'Mitarbeiter suchen',
    oninput: (e) => { listQuery = e.target.value; applySearch(); },
  });

  root.append(h('div.page-title.staff-head',
    h('h1', 'Mitarbeiter'),
    h('span.muted', `${nCurrent} aktiv · ${all.length - nCurrent} ehemalig`),
    h('div.grow'),
    h('div.section-tools',
      search,
      h('div.btn-group', { role: 'group', 'aria-label': 'Filter' },
        [['aktiv', 'Aktive'], ['alle', 'Alle'], ['ehemalig', 'Ehemalige']].map(([k, l]) =>
          h('button.btn.btn-small', { type: 'button', 'aria-pressed': String(filter === k), onclick: () => ctx.setParams({ f: k === 'aktiv' ? '' : k }) }, l))),
      h('button.btn', { type: 'button', onclick: () => rolesDialog(ctx) }, '🏷️ Rollen verwalten'),
      h('button.btn.btn-primary', { type: 'button', onclick: () => openNew(ctx) }, '＋ Neuer Mitarbeiter'))));

  if (draft?.dirty) {
    root.append(h('div.staff-draft-banner',
      h('span', `✎ Ungespeicherte Änderungen bei „${draft.data.name || 'Neuer Mitarbeiter'}“.`),
      h('button.btn.btn-small', { type: 'button', onclick: () => ctx.setParams({ id: draft.isNew ? 'neu' : draft.data.id }, false) }, 'Weiter bearbeiten'),
      h('button.btn.btn-small.btn-ghost', { type: 'button', onclick: () => { draft = null; ctx.refresh(); } }, 'Verwerfen')));
  }

  if (!all.length) {
    root.append(emptyHint('Noch keine Mitarbeiter angelegt. Lege jetzt die erste Person an – Name, Rolle und Wochenplan genügen.',
      h('button.btn.btn-primary', { type: 'button', onclick: () => openNew(ctx) }, '＋ Ersten Mitarbeiter anlegen')));
    return;
  }

  const groups = state.roles.map((r) => ({ role: r, list: shown.filter((s) => s.roleId === r.id) }));
  const roleIds = new Set(state.roles.map((r) => r.id));
  const orphans = shown.filter((s) => !roleIds.has(s.roleId));
  if (orphans.length) groups.push({ role: { id: '_none', name: 'Ohne Rolle', color: '' }, list: orphans });

  const wrap = h('div.staff-groups');
  for (const g of groups) {
    if (!g.list.length) continue;
    wrap.append(h('section.staff-group', { dataset: { role: g.role.id } },
      h('h2.staff-group-title', g.role.color ? h('i.person-dot', { style: { background: g.role.color } }) : null, g.role.name,
        h('span.pill', String(g.list.length))),
      h('div.staff-cards', g.list.map((st, i) => staffCard(ctx, st, g.list, i, multi)))));
  }
  root.append(wrap);
  const noHit = h('p.empty-hint.hidden.staff-nohit', 'Keine Treffer für deine Suche.');
  root.append(noHit);
  if (!shown.length) root.append(emptyHint(filter === 'ehemalig' ? 'Keine ehemaligen Mitarbeiter.' : 'Keine Mitarbeiter in dieser Auswahl.'));

  function applySearch() {
    const q = listQuery.trim().toLowerCase();
    let hits = 0;
    for (const card of wrap.querySelectorAll('.staff-card')) {
      const ok = !q || card.dataset.search.includes(q);
      card.classList.toggle('hidden', !ok);
      if (ok) hits++;
    }
    for (const sec of wrap.querySelectorAll('.staff-group')) sec.classList.toggle('hidden', !sec.querySelector('.staff-card:not(.hidden)'));
    noHit.classList.toggle('hidden', hits > 0 || !shown.length);
  }
  applySearch();
}

function staffCard(ctx, st, groupList, idx, multi) {
  const { state } = ctx;
  const role = roleOf(state, st);
  const status = staffStatus(st);
  const sc = E.scheduleFor(st, D.today());
  const dpw = E.workDaysPerWeek(st);
  const nVersions = (st.schedules || []).length;
  const future = sortedVersions(st).find((v) => v.validFrom && v.validFrom > D.today());
  const color = st.color || role?.color || 'var(--border-strong)';
  const open = () => ctx.setParams({ id: st.id, tab: '' }, false);

  const week = h('div.staff-week', { 'aria-label': 'Wochenplan' }, D.WEEKDAYS_SHORT.map((wd, i) => {
    const r = sc?.week?.[i];
    const every = Math.max(1, Number(r?.every) || 1);
    return h('div.staff-week-day', { title: `${D.WEEKDAYS_LONG[i]}: ${r?.code ? SHIFTS.find((s) => s.code === r.code)?.title : 'frei'}${every > 1 && r?.code ? ` (jede ${every}. Woche)` : ''}` },
      h('span.staff-week-wd', wd),
      r?.code ? codeChip(state, r.code, { small: true }) : h('span.code-chip.code-small.code-empty', '·'),
      every > 1 && r?.code ? h('span.staff-week-every', '/' + every) : null);
  }));

  const menuBtn = h('button.icon-btn', { type: 'button', 'aria-label': 'Weitere Aktionen für ' + st.name, title: 'Weitere Aktionen', onclick: (e) => { e.stopPropagation(); cardMenu(ctx, st, menuBtn); } }, '⋯');

  return h('article.staff-card' + (status.key === 'gone' ? '.staff-card-gone' : ''), {
    style: { '--staff-color': color },
    dataset: { search: [st.name, st.short, st.notes, st.wishes, role?.name].join(' ').toLowerCase(), id: st.id },
  },
  h('div.staff-card-top',
    h('button.staff-card-main', { type: 'button', onclick: open, title: 'Bearbeiten' },
      h('span.staff-avatar', { style: { background: color } }, st.short || initials(st.name) || '?'),
      h('span.staff-card-names',
        h('strong.staff-card-name', st.name || '(ohne Name)', st.isOwner ? h('span.staff-owner', { title: 'Das bin ich' }, ' ★') : null),
        h('span.muted', [role?.name || 'ohne Rolle', st.weeklyHours ? `${num(st.weeklyHours)} Std./Woche` : null].filter(Boolean).join(' · ')))),
    h('div.staff-card-tools',
      h('button.icon-btn', { type: 'button', 'aria-label': 'Nach oben', title: 'Nach oben', disabled: idx === 0, onclick: () => move(ctx, st, groupList, -1) }, '↑'),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Nach unten', title: 'Nach unten', disabled: idx === groupList.length - 1, onclick: () => move(ctx, st, groupList, 1) }, '↓'),
      menuBtn)),
  week,
  h('div.staff-card-meta',
    h('span.status-badge.' + status.cls, status.label),
    h('span.pill', { title: 'Arbeitstage pro Woche laut aktuellem Wochenplan' }, `${num(dpw, 2)} Tage/Woche`),
    st.canDoDuty ? h('span.tag.tag-duty', { title: 'Notdienstfähig' }, '🌙 Notdienst') : null,
    st.birthday ? h('span.pill', { title: 'Geburtstag' }, '🎂 ' + birthdayText(st.birthday)) : null,
    multi ? h('span.pill', { title: 'Apotheke(n)' }, '🏥 ' + pharmacyNames(state, st).join(', ')) : null,
    nVersions > 1 ? h('span.pill', { title: 'Mehrere Wochenplan-Versionen' }, `${nVersions} Pläne`) : null,
    future ? h('span.pill.staff-pill-future', { title: 'Neuer Wochenplan geplant' }, 'neuer Plan ab ' + D.fmt(future.validFrom)) : null),
  st.wishes ? h('div.staff-card-wishes', { title: 'Wünsche' }, '💐 ' + st.wishes) : null);
}

function cardMenu(ctx, st, anchor) {
  const item = (label, fn, cls = '') => h('button.btn.btn-ghost.btn-small.staff-menu-item' + cls, { type: 'button', onclick: () => { closePopover(); fn(); } }, label);
  popover(anchor, h('div.staff-menu',
    item('✎ Bearbeiten', () => ctx.setParams({ id: st.id, tab: '' }, false)),
    item('📅 Wochenplan', () => ctx.setParams({ id: st.id, tab: 'plan' }, false)),
    item('⧉ Duplizieren', () => duplicate(ctx, st)),
    item('🚪 Austritt eintragen', () => exitDialog(ctx, st)),
    item('🗑 Löschen …', () => deleteDialog(ctx, st), '.danger-text')), { align: 'end' });
}

/** Reihenfolge innerhalb der Rollengruppe tauschen; sortOrder danach für alle neu durchnummerieren */
function move(ctx, st, groupList, dir) {
  const i = groupList.findIndex((x) => x.id === st.id);
  const other = groupList[i + dir];
  if (!other) return;
  ctx.store.update((d) => {
    const ordered = E.staffList(ctx.state, { includeInactive: true }).map((s) => s.id);
    const a = ordered.indexOf(st.id), b = ordered.indexOf(other.id);
    [ordered[a], ordered[b]] = [ordered[b], ordered[a]];
    const pos = new Map(ordered.map((id, k) => [id, k]));
    for (const s of d.staff) s.sortOrder = pos.get(s.id) ?? 999;
  }, 'Reihenfolge geändert');
}

// ---------------------------------------------------------------------------
// Entwurf
// ---------------------------------------------------------------------------
function makeDraft(data, isNew) {
  const d = { data: structuredClone(data), isNew, dirty: isNew, selSc: null };
  d.origJSON = isNew ? '' : JSON.stringify(d.data);
  return d;
}

function defaultPharmacy(ctx) {
  const s = ctx.state;
  return ctx.pharmacyId !== 'all' ? ctx.pharmacyId : (s.pharmacies.find((p) => p.active !== false) || s.pharmacies[0])?.id;
}

function freshStaff(ctx) {
  const ph = defaultPharmacy(ctx);
  const roleId = ctx.state.roles.find((r) => r.id === 'pta')?.id || ctx.state.roles[0]?.id || '';
  return newStaff({ pharmacyIds: ph ? [ph] : [], homePharmacyId: ph || '', roleId });
}

function openNew(ctx) {
  draft = makeDraft(freshStaff(ctx), true);
  ctx.setParams({ id: 'neu', tab: '' }, false);
}

function duplicate(ctx, st) {
  const copy = structuredClone(st);
  copy.id = uid('st');
  copy.name = (st.name || '') + ' (Kopie)';
  copy.short = '';
  copy.isOwner = false;
  copy.endDate = '';
  copy.active = true;
  copy.schedules = (copy.schedules || []).map((s) => ({ ...s, id: uid('sc') }));
  copy.vacation = { ...copy.vacation, override: {}, carryOver: {}, selfDeclared: {} };
  draft = makeDraft(copy, true);
  ctx.setParams({ id: 'neu', tab: '' }, false);
  toast('Kopie erstellt – bitte Namen und Kürzel anpassen und speichern.', { timeout: 4000 });
}

function getDraft(ctx) {
  const id = ctx.params.id;
  if (id === 'neu') {
    if (!draft?.isNew) draft = makeDraft(freshStaff(ctx), true);
    return draft;
  }
  const saved = E.getStaff(ctx.state, id);
  if (!saved) return null;
  if (draft && !draft.isNew && draft.data.id === id) {
    if (!draft.dirty) { const sel = draft.selSc; draft = makeDraft(saved, false); draft.selSc = sel; }
    return draft;
  }
  if (draft?.dirty) toast(`Ungespeicherte Änderungen bei „${draft.data.name || 'Neuer Mitarbeiter'}“ wurden verworfen.`, { type: 'warn' });
  draft = makeDraft(saved, false);
  return draft;
}

function markDirty() {
  if (!draft) return;
  draft.dirty = draft.isNew || JSON.stringify(draft.data) !== draft.origJSON;
  if (detailUI) {
    for (const b of detailUI.saveBtns) b.disabled = !draft.dirty;
    detailUI.dirtyBadge.classList.toggle('hidden', !draft.dirty);
    detailUI.title.textContent = draft.data.name || (draft.isNew ? 'Neuer Mitarbeiter' : '(ohne Name)');
  }
}

// ---------------------------------------------------------------------------
// Detailseite
// ---------------------------------------------------------------------------
const TABS = [
  { id: 'stamm', label: '👤 Stammdaten' },
  { id: 'plan', label: '📅 Wochenplan' },
  { id: 'urlaub', label: '🌴 Urlaub' },
  { id: 'apotheken', label: '🏥 Apotheken' },
];

function renderDetail(root, ctx) {
  const d = getDraft(ctx);
  if (!d) {
    root.append(h('div.page-title', h('h1', 'Mitarbeiter nicht gefunden')),
      emptyHint('Diese Person gibt es nicht (mehr). Vielleicht wurde sie gelöscht.', h('button.btn', { type: 'button', onclick: () => ctx.nav('personal') }, '← Zur Liste')));
    return;
  }
  const tab = TABS.some((t) => t.id === ctx.params.tab) ? ctx.params.tab : 'stamm';
  const st = d.data;
  const saved = d.isNew ? null : E.getStaff(ctx.state, st.id);

  const mkSave = () => h('button.btn.btn-primary', { type: 'button', disabled: !d.dirty, onclick: () => save(ctx) }, '💾 Speichern');
  const saveBtn = mkSave(), saveBtn2 = mkSave();
  const dirtyBadge = h('span.staff-dirty' + (d.dirty ? '' : '.hidden'), d.isNew ? 'Neu – noch nicht gespeichert' : '● Ungespeicherte Änderungen');
  const title = h('h1', st.name || (d.isNew ? 'Neuer Mitarbeiter' : '(ohne Name)'));
  const errors = h('div.staff-errors.hidden', { role: 'alert' });
  detailUI = { saveBtns: [saveBtn, saveBtn2], dirtyBadge, title, errors };

  const back = async () => {
    if (d.dirty) {
      const r = await modal({
        title: 'Ungespeicherte Änderungen',
        body: h('p', 'Du hast Änderungen, die noch nicht gespeichert sind.'),
        actions: [
          { label: 'Abbrechen', kind: 'ghost', value: 'cancel' },
          { label: 'Verwerfen', kind: 'danger', value: 'discard' },
          { label: 'Speichern', kind: 'primary', value: 'save' },
        ],
      });
      if (r === 'save') { if (!save(ctx)) return; }
      else if (r !== 'discard') return;
      draft = null;
    }
    ctx.nav('personal');
  };

  const status = saved ? staffStatus(saved) : null;
  root.append(
    h('div.staff-detail-head',
      h('button.btn.btn-ghost', { type: 'button', onclick: back }, '← Alle Mitarbeiter'),
      h('div.staff-detail-title',
        h('span.staff-avatar.staff-avatar-l', { style: { background: st.color || roleOf(ctx.state, st)?.color || 'var(--border-strong)' } }, st.short || initials(st.name) || '?'),
        title,
        status ? h('span.status-badge.' + status.cls, status.label) : null,
        dirtyBadge),
      h('div.section-tools',
        d.dirty && !d.isNew ? h('button.btn.btn-ghost', { type: 'button', onclick: () => { draft = null; ctx.refresh(); toast('Änderungen verworfen.'); } }, 'Verwerfen') : null,
        saved ? h('button.btn', { type: 'button', onclick: () => duplicate(ctx, saved), title: 'Als Vorlage für eine neue Person verwenden' }, '⧉ Duplizieren') : null,
        saved && !saved.endDate ? h('button.btn', { type: 'button', onclick: () => exitDialog(ctx, saved) }, '🚪 Austritt') : null,
        saved ? h('button.btn.btn-ghost.danger-text', { type: 'button', onclick: () => deleteDialog(ctx, saved) }, '🗑 Löschen') : null,
        saveBtn)),
    errors,
    h('div.tabs', { role: 'tablist' }, TABS.map((t) => h('button.tab' + (t.id === tab ? '.active' : ''), {
      type: 'button', role: 'tab', 'aria-selected': String(t.id === tab), onclick: () => ctx.setParams({ tab: t.id === 'stamm' ? '' : t.id }),
    }, t.label))));

  const body = h('div.staff-tab-body');
  root.append(body);
  const build = () => {
    if (tab === 'plan') return planTab(ctx, d, renderBody);
    if (tab === 'urlaub') return vacationTab(ctx, d, renderBody);
    if (tab === 'apotheken') return pharmacyTab(ctx, d, renderBody);
    return masterTab(ctx, d, renderBody);
  };
  function renderBody() { rebuild(body, build); }
  renderBody();

  root.append(h('div.staff-detail-foot', h('span.muted', 'Tipp: Strg + Enter speichert.'), h('div.grow'), saveBtn2));

  root.onkeydown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && ctx.params.id && !document.querySelector('.modal-backdrop')) { e.preventDefault(); save(ctx); }
  };
}

// ---------- Tab 1: Stammdaten ----------
function masterTab(ctx, d, rerender) {
  const { state } = ctx;
  const st = d.data;
  const on = (key, conv = (v) => v) => (e) => { st[key] = conv(e.target.type === 'checkbox' ? e.target.checked : e.target.value); markDirty(); };

  const noYear = st.birthday?.startsWith('--');
  const bdValue = st.birthday ? (noYear ? '2000-' + st.birthday.slice(2) : st.birthday) : '';
  const bdInput = h('input.input', { type: 'date', value: bdValue, 'data-fk': 'bd', onchange: () => updBirthday() });
  const bdNoYear = h('input', { type: 'checkbox', checked: !!noYear, onchange: () => updBirthday() });
  function updBirthday() {
    const v = bdInput.value;
    st.birthday = !v ? '' : bdNoYear.checked ? '--' + v.slice(5) : v;
    markDirty();
  }

  const shortInput = h('input.input', {
    value: st.short || '', maxlength: 6, placeholder: suggestShort(state, st.name, st.id), 'data-fk': 'short', 'aria-required': 'true',
    oninput: (e) => { st.short = e.target.value.trim(); markDirty(); checkShort(); },
  });
  const shortHint = h('small.field-hint');
  function checkShort() {
    const s = (st.short || '').toLowerCase();
    const clash = s && state.staff.find((x) => x.id !== st.id && String(x.short || '').toLowerCase() === s);
    shortHint.textContent = clash ? `⚠ Kürzel „${st.short}“ hat schon ${clash.name}.` : 'Erscheint im Planer und in der Besetzung. Muss eindeutig sein. Leer = Vorschlag wird übernommen.';
    shortHint.classList.toggle('danger-text', !!clash);
    shortInput.classList.toggle('staff-invalid', !!clash);
  }
  checkShort();

  const nameInput = h('input.input', {
    value: st.name || '', 'data-fk': 'name', autofocus: d.isNew, placeholder: 'z.B. Anna Beispiel', 'aria-required': 'true',
    oninput: (e) => { st.name = e.target.value; shortInput.placeholder = suggestShort(state, st.name, st.id); markDirty(); },
  });
  if (d.isNew) setTimeout(() => { if (!document.querySelector('.modal-backdrop') && document.activeElement?.tagName !== 'INPUT') nameInput.focus(); }, 30);

  const roleSel = h('select.input', { 'data-fk': 'role', onchange: (e) => { st.roleId = e.target.value; markDirty(); rerender(); } },
    state.roles.map((r) => h('option', { value: r.id, selected: r.id === st.roleId }, r.name)),
    !state.roles.some((r) => r.id === st.roleId) ? h('option', { value: st.roleId || '', selected: true }, '(keine Rolle)') : null);
  const role = roleOf(state, st);
  const roleInfo = role ? (role.staffing === 'apo' ? 'Zählt zur Apotheker-Besetzung' : role.staffing === 'pta' ? 'Zählt zur PTA/PKA-Besetzung' : 'Zählt zu keiner Besetzungsgruppe') + (role.inTotal ? ' und zur Gesamtbesetzung.' : ', nicht zur Gesamtbesetzung.') : '';

  const colorInput = h('input.input', { type: 'color', value: st.color || role?.color || '#64748b', 'data-fk': 'color', 'aria-label': 'Farbe', oninput: (e) => { st.color = e.target.value; markDirty(); } });
  const otherOwner = state.staff.find((x) => x.isOwner && x.id !== st.id);

  return h('div.staff-form.stack',
    h('section.card',
      h('h3', 'Person'),
      h('div.form-grid',
        field('Name *', nameInput),
        h('label.field', h('span.field-label', 'Kürzel *'), shortInput, shortHint),
        h('div.field', h('span.field-label', 'Rolle'),
          h('div.row.staff-nowrap', roleSel, h('button.btn.btn-small', { type: 'button', onclick: () => rolesDialog(ctx) }, 'Rollen …')),
          h('small.field-hint', roleInfo)),
        h('div.field', h('span.field-label', 'Farbe'),
          h('div.row', colorInput,
            h('button.btn.btn-small.btn-ghost', { type: 'button', onclick: () => { st.color = ''; markDirty(); rerender(); }, title: 'Farbe der Rolle verwenden' }, 'wie Rolle')),
          h('small.field-hint', st.color ? 'Eigene Farbe' : 'Aktuell: Farbe der Rolle')),
        h('div.field', h('span.field-label', 'Geburtstag'), bdInput,
          h('label.check', bdNoYear, h('span', 'Jahr unbekannt / Alter nicht anzeigen'))),
        field('Wochenstunden', h('input.input', { type: 'number', min: 0, max: 60, step: 0.5, value: st.weeklyHours ?? '', 'data-fk': 'hours', oninput: on('weeklyHours', (v) => (v === '' ? null : Number(v))) }), 'Laut Arbeitsvertrag (optional)'))),
    h('section.card',
      h('h3', 'Beschäftigung'),
      h('div.form-grid',
        field('Eintritt', h('input.input', { type: 'date', value: st.startDate || '', 'data-fk': 'start', onchange: on('startDate') }), 'Leer = schon immer da'),
        field('Austritt', h('input.input', { type: 'date', value: st.endDate || '', 'data-fk': 'end', onchange: on('endDate') }), 'Letzter Arbeitstag. Daten bleiben für Statistik und Konten erhalten.'),
        h('div.field', h('span.field-label', 'Merkmale'),
          h('label.check', h('input', { type: 'checkbox', checked: !!st.canDoDuty, onchange: on('canDoDuty') }), h('span', '🌙 Notdienstfähig')),
          h('label.check', h('input', { type: 'checkbox', checked: !!st.isOwner, onchange: on('isOwner') }), h('span', '★ Das bin ich (Chef)')),
          otherOwner ? h('small.field-hint', `Bisher ist „${otherOwner.name}“ als Chef markiert – beim Speichern wird das übertragen.`) : null,
          h('label.check', { title: 'Inaktive Personen ohne Austrittsdatum erscheinen nirgends mehr' },
            h('input', { type: 'checkbox', checked: st.active !== false, onchange: on('active') }), h('span', 'Aktiv'))))),
    h('section.card',
      h('h3', 'Notizen & Wünsche'),
      h('div.form-grid.staff-notes-grid',
        field('Wünsche (z.B. Blumen, Geschenke)', h('textarea.input', { rows: 3, 'data-fk': 'wishes', placeholder: 'z.B. keine Rosen, gerne bunt', oninput: on('wishes') }, st.wishes || ''),
          'Wird beim Geburtstag angezeigt (wie die Excel-Liste „Blumen für Personal“).'),
        field('Notizen', h('textarea.input', { rows: 3, 'data-fk': 'notes', placeholder: 'Interne Notizen', oninput: on('notes') }, st.notes || '')))));
}

// ---------- Tab 2: Wochenplan ----------
function planTab(ctx, d, rerender) {
  const { state } = ctx;
  const st = d.data;
  if (!st.schedules?.length) st.schedules = [{ id: uid('sc'), validFrom: '', week: emptyWeek(), note: '' }];
  const versions = sortedVersions(st);
  const today = D.today();
  const currentId = E.scheduleFor(st, today)?.id;
  const sel = st.schedules.find((s) => s.id === d.selSc) || st.schedules.find((s) => s.id === currentId) || versions[0];
  d.selSc = sel.id;
  const selIdx = versions.findIndex((v) => v.id === sel.id);
  const next = versions[selIdx + 1];
  const isFirst = selIdx === 0;
  const refDate = sel.validFrom && sel.validFrom > today ? sel.validFrom : today;

  // --- Versionen ---
  const versionList = h('div.staff-versions', versions.map((v, i) => {
    const nx = versions[i + 1];
    const range = (v.validFrom ? 'ab ' + D.fmt(v.validFrom) : 'von Anfang an') + (nx?.validFrom ? ' bis ' + D.fmt(D.addDays(nx.validFrom, -1)) : '');
    return h('button.staff-version' + (v.id === sel.id ? '.active' : ''), {
      type: 'button', 'data-fk': 'ver-' + v.id, 'aria-pressed': String(v.id === sel.id),
      onclick: () => { d.selSc = v.id; rerender(); },
    },
    h('span.staff-version-range', range),
    h('span.staff-version-meta', `${num(weekDays(v.week), 2)} Tage/Woche `,
      v.id === currentId ? h('span.status-badge.status-over', 'gilt heute') : (v.validFrom > today ? h('span.status-badge.status-relaxed', 'geplant') : h('span.status-badge.status-closed', 'früher'))),
    v.note ? h('span.staff-version-note', v.note) : null,
    h('span.staff-version-codes', v.week.map((r, k) => h('span', { title: D.WEEKDAYS_LONG[k] }, D.WEEKDAYS_SHORT[k] + ' ' + (r.code ? r.code + (Number(r.every) > 1 ? '/' + r.every : '') : '–')))));
  }));

  const addVersion = async () => {
    const { y, m } = D.ymd(today);
    const dateIn = h('input.input', { type: 'date', value: D.addMonths(D.makeISO(y, m, 1), 1) });
    const noteIn = h('input.input', { placeholder: 'z.B. freitags nur nachmittags' });
    const ok = await modal({
      title: 'Neue Wochenplan-Version',
      body: h('div.stack',
        h('p', 'Die neue Version übernimmt zunächst den ausgewählten Plan. Du änderst danach nur, was ab dem Datum anders ist (z.B. „ab Mai freitags nur nachmittags“). Frühere Wochen bleiben unverändert.'),
        field('Gültig ab', dateIn), field('Notiz (optional)', noteIn)),
      actions: [{ label: 'Abbrechen', kind: 'ghost', value: false }, { label: 'Anlegen', kind: 'primary', value: true }],
    });
    if (!ok) return;
    if (!dateIn.value) { toast('Bitte ein Datum angeben.', { type: 'error' }); return; }
    if (st.schedules.some((s) => (s.validFrom || '') === dateIn.value)) { toast('Ab diesem Datum gibt es schon eine Version.', { type: 'error' }); return; }
    const nv = { id: uid('sc'), validFrom: dateIn.value, week: structuredClone(sel.week), note: noteIn.value.trim() };
    st.schedules.push(nv);
    d.selSc = nv.id;
    markDirty();
    rerender();
  };
  const delVersion = async () => {
    if (st.schedules.length < 2) return;
    if (!(await confirmDialog(`Version „${sel.validFrom ? 'ab ' + D.fmt(sel.validFrom) : 'von Anfang an'}“ löschen? Für diesen Zeitraum gilt dann die vorherige (bzw. die nächste) Version.`, { ok: 'Löschen', danger: true }))) return;
    st.schedules = st.schedules.filter((s) => s.id !== sel.id);
    d.selSc = null;
    markDirty();
    rerender();
  };

  // --- Editor ---
  const rows = D.WEEKDAYS_SHORT.map((wd, i) => {
    const rule = sel.week[i] || (sel.week[i] = { code: '', every: 1, anchor: null });
    const every = Math.max(1, Number(rule.every) || 1);
    const shiftGroup = h('div.btn-group.staff-shift', { role: 'group', 'aria-label': `Schicht ${D.WEEKDAYS_LONG[i]}` },
      SHIFTS.map((s) => h('button.btn.btn-small', {
        type: 'button', 'aria-pressed': String((rule.code || '') === s.code),
        title: s.title, 'data-fk': `sh-${i}-${s.code || 'x'}`, dataset: { code: s.code || 'frei' },
        onclick: () => { rule.code = s.code; markDirty(); rerender(); },
      }, s.label)));
    const rhythm = h('select.input.input-compact', {
      'aria-label': `Rhythmus ${D.WEEKDAYS_LONG[i]}`, disabled: !rule.code, 'data-fk': `rh-${i}`,
      onchange: (e) => {
        rule.every = Number(e.target.value);
        if (rule.every > 1 && !rule.anchor) rule.anchor = D.mondayOf(refDate);
        if (rule.every === 1) rule.anchor = null;
        markDirty(); rerender();
      },
    }, RHYTHMS.map((r) => h('option', { value: r.value, selected: r.value === every }, r.label)));
    let anchorCell = h('span.muted', '–');
    let previewCell = h('span.muted', rule.code ? 'jede Woche' : '');
    if (rule.code && every > 1) {
      const anchorIn = h('input.input.input-compact', {
        type: 'date', value: rule.anchor ? D.addDays(D.mondayOf(rule.anchor), i) : '', 'data-fk': `an-${i}`, 'aria-label': `Erste Woche ab (${D.WEEKDAYS_LONG[i]})`,
        onchange: (e) => { if (!e.target.value) return; rule.anchor = D.mondayOf(e.target.value); markDirty(); rerender(); },
      });
      anchorCell = h('div.staff-anchor', anchorIn,
        rule.anchor ? h('small.muted', `Woche ab Mo ${D.fmt(D.mondayOf(rule.anchor), { short: true })} (KW ${D.isoWeek(rule.anchor)})`) : h('small.warn', 'Bitte Startwoche wählen'));
      const dates = nextOccurrences(rule, i, refDate, 8);
      previewCell = h('div.staff-occ', dates.map((x) => h('span.staff-occ-date', { title: D.fmt(x, { long: true }) }, D.fmt(x, { short: true }))));
    }
    return h('tr' + (i === 6 ? '.staff-sunday' : ''),
      h('th', { scope: 'row' }, D.WEEKDAYS_LONG[i]),
      h('td', shiftGroup),
      h('td', rhythm),
      h('td', anchorCell),
      h('td.staff-occ-cell', previewCell));
  });

  const versionFields = h('div.form-grid.staff-version-fields',
    field('Gültig ab', h('input.input', {
      type: 'date', value: sel.validFrom || '', 'data-fk': 'vfrom',
      onchange: (e) => {
        const v = e.target.value;
        if (st.schedules.some((s) => s.id !== sel.id && (s.validFrom || '') === v)) { toast('Ab diesem Datum gibt es schon eine Version.', { type: 'error' }); e.target.value = sel.validFrom || ''; return; }
        sel.validFrom = v; markDirty(); rerender();
      },
    }), isFirst ? 'Leer = gilt von Anfang an' : (next?.validFrom ? `Gilt bis ${D.fmt(D.addDays(next.validFrom, -1))}` : 'Gilt bis auf Weiteres')),
    field('Notiz zu dieser Version', h('input.input', { value: sel.note || '', 'data-fk': 'vnote', placeholder: 'z.B. Elternzeit, Stundenreduzierung', oninput: (e) => { sel.note = e.target.value; markDirty(); } })));

  // --- Vorschau ---
  const startPrev = D.mondayOf(refDate);
  const weeks = [0, 1, 2, 3].map((w) => D.addDays(startPrev, w * 7));
  const preview = h('table.staff-preview', { 'aria-label': 'Vorschau der nächsten 4 Wochen' },
    h('thead', h('tr', h('th', 'KW'), D.WEEKDAYS_SHORT.map((wd) => h('th', wd)), h('th.num', 'Tage'))),
    h('tbody', weeks.map((mon) => {
      let n = 0;
      const cells = D.WEEKDAYS_SHORT.map((_, k) => {
        const iso = D.addDays(mon, k);
        const code = E.plannedCode(state, st, iso);
        if (code) n++;
        const hol = E.isClosedHoliday(state, iso);
        return h('td' + (iso === today ? '.staff-prev-today' : '') + (hol ? '.staff-prev-hol' : '') + (k === 6 ? '.staff-prev-sun' : ''), { title: D.fmt(iso, { long: true }) + (hol ? ' – Feiertag' : '') },
          h('span.staff-prev-date', D.fmt(iso, { short: true })),
          code ? codeChip(state, code, { small: true }) : h('span.code-chip.code-small.code-empty', '·'));
      });
      return h('tr', h('th', String(D.isoWeek(mon))), cells, h('td.num', String(n)));
    })));

  return h('div.staff-plan',
    h('section.card.staff-plan-versions',
      h('div.card-head', h('h3', 'Plan-Versionen'), h('button.btn.btn-small', { type: 'button', onclick: addVersion, 'data-fk': 'addver' }, '＋ Neue Version')),
      h('p.muted.staff-small', 'Ändert sich der Plan ab einem Datum (z.B. „ab Mai 2026 freitags nur nachmittags“), lege eine neue Version an. Vergangene Wochen bleiben dann richtig.'),
      versionList),
    h('section.card.staff-plan-editor',
      h('div.card-head',
        h('h3', 'Wochenplan ', h('span.muted', sel.validFrom ? 'ab ' + D.fmt(sel.validFrom) : 'von Anfang an')),
        h('div.row',
          h('span.pill', { title: 'Jede n-te Woche zählt als 1/n Tag (wie in der Excel)' }, `${num(weekDays(sel.week), 2)} Arbeitstage/Woche`),
          st.schedules.length > 1 ? h('button.btn.btn-small.btn-ghost.danger-text', { type: 'button', onclick: delVersion }, 'Version löschen') : null)),
      versionFields,
      h('div.table-wrap.staff-week-table-wrap',
        h('table.table.staff-week-table',
          h('thead', h('tr', h('th', 'Tag'), h('th', 'Schicht'), h('th', 'Rhythmus'), h('th', 'Erste Woche ab'), h('th', 'Nächste Termine'))),
          h('tbody', rows))),
      h('p.muted.staff-small', 'V = Vormittag, N = Nachmittag, T = ganzer Tag. Abweichungen an einzelnen Tagen (Urlaub, Tausch …) trägst du im Planer ein – der Wochenplan bleibt dabei unverändert.')),
    h('section.card.staff-plan-preview',
      h('h3', 'Vorschau: nächste 4 Wochen'),
      h('p.muted.staff-small', 'So erscheint die Person im Planer (ohne Urlaub/Krank). Berücksichtigt Eintritt, Austritt und alle Versionen – auch ungespeicherte Änderungen.'),
      h('div.staff-preview-wrap', preview)));
}

function nextOccurrences(rule, wd, fromIso, count) {
  const out = [];
  let mon = D.mondayOf(fromIso);
  for (let w = 0; w < 60 && out.length < count; w++) {
    const iso = D.addDays(mon, wd);
    if (iso >= fromIso && E.ruleActive(rule, iso)) out.push(iso);
    mon = D.addDays(mon, 7);
  }
  return out;
}

// ---------- Tab 3: Urlaub ----------
function employedMonths(st, year) {
  const y0 = `${year}-01-01`, y1 = `${year}-12-31`;
  const s = st.startDate && st.startDate > y0 ? st.startDate : y0;
  const e = st.endDate && st.endDate < y1 ? st.endDate : y1;
  if (s > y1 || e < y0) return 0;
  if (s === y0 && e === y1) return 12;
  let months = 0;
  for (let m = 1; m <= 12; m++) {
    const first = D.makeISO(year, m, 1), last = D.makeISO(year, m, D.daysInMonth(year, m - 1));
    if (s <= first && e >= last) months++;
  }
  return months;
}

function vacationTab(ctx, d) {
  const { state } = ctx;
  const st = d.data;
  st.vacation = st.vacation || { base: 34, daysPerWeek: null, override: {}, carryOver: {}, selfDeclared: {} };
  const v = st.vacation;
  for (const k of ['override', 'carryOver', 'selfDeclared']) v[k] = v[k] || {};
  const y = ctx.year;
  const mode = state.settings.vacationRounding || 'floor05';
  const saved = d.isNew ? null : E.getStaff(state, st.id);
  const hasManualDpw = () => v.daysPerWeek !== null && v.daysPerWeek !== undefined && v.daysPerWeek !== '';
  const autoDpw = E.workDaysPerWeek(st, `${y}-07-01`);
  const isSet = (o, k) => o[k] !== undefined && o[k] !== null && o[k] !== '';

  const explain = (year) => {
    const dpw = hasManualDpw() ? Number(v.daysPerWeek) : E.workDaysPerWeek(st, `${year}-07-01`);
    const base = Number(v.base) || 0;
    const raw = (base * dpw) / 6;
    const months = employedMonths(st, year);
    const calc = E.vacationEntitlement({ ...st, vacation: { ...v, override: {} }, __rounding: mode }, year);
    let text = `${num(base)} × ${num(dpw, 2)} ÷ 6 = ${num(raw, 2)}`;
    if (months < 12) text += ` × ${months}/12 = ${num((raw * months) / 12, 2)}`;
    text += ` → ${num(calc, 2)}`;
    return { calc, text, months };
  };

  const summary = h('div.staff-vac-summary');
  const calcCells = {};
  function updateSummary() {
    const e2 = explain(y);
    const ov = isSet(v.override, y);
    const eff = ov ? Number(v.override[y]) : e2.calc;
    const co = Number(v.carryOver[y]) || 0;
    clear(summary);
    summary.append(...[
      h('div.stats',
        h('div.stat', h('div.stat-value', num(eff, 2)), h('div.stat-label', `Anspruch ${y}` + (ov ? ' (manuell)' : ''))),
        h('div.stat', h('div.stat-value', num(co, 2)), h('div.stat-label', 'Resturlaub Vorjahr')),
        h('div.stat.stat-good', h('div.stat-value', num(eff + co, 2)), h('div.stat-label', 'Verfügbar gesamt'))),
      h('p.staff-vac-formula', h('strong', 'Berechnung: '), h('span.staff-mono', e2.text),
        h('span.muted', ` (Basis für 6-Tage-Woche × Arbeitstage/Woche ÷ 6, ${ROUNDING_LABEL[mode] || mode}${e2.months < 12 ? '; anteilig nach vollen Beschäftigungsmonaten' : ''})`)),
      ov ? h('p.warn', `Für ${y} ist ein manueller Anspruch eingetragen – die Berechnung wird dann nicht verwendet.`) : null].filter(Boolean));
    for (const [yr, cell] of Object.entries(calcCells)) { const e = explain(Number(yr)); cell.textContent = num(e.calc, 2); cell.title = e.text; }
  }

  const numIn = (obj, key, attrs = {}) => h('input.input.input-compact.staff-num', {
    type: 'number', step: 0.5, value: obj[key] ?? '', ...attrs,
    oninput: (e) => {
      if (e.target.value === '') delete obj[key]; else obj[key] = Number(e.target.value);
      markDirty(); updateSummary();
    },
  });

  const years = [y - 1, y, y + 1, y + 2];
  const yearRows = years.map((yr) => {
    const e = explain(yr);
    const acc = saved ? E.accounts(state, saved, yr) : null;
    calcCells[yr] = h('td.num', { title: e.text }, num(e.calc, 2));
    return h('tr' + (yr === y ? '.staff-vac-cur' : ''),
      h('th', { scope: 'row' }, String(yr)),
      calcCells[yr],
      h('td', numIn(v.override, yr, { placeholder: 'automatisch', 'aria-label': `Manueller Anspruch ${yr}`, 'data-fk': 'ov' + yr })),
      h('td', numIn(v.carryOver, yr, { placeholder: '0', 'aria-label': `Resturlaub Vorjahr ${yr}`, 'data-fk': 'co' + yr })),
      h('td', numIn(v.selfDeclared, yr, { placeholder: '–', 'aria-label': `Urlaub selbsternannt ${yr}`, 'data-fk': 'sd' + yr })),
      h('td.num', acc ? num(acc.vacTotal, 2) : '–'),
      h('td.num', acc ? h('strong' + (acc.vacRemaining < 0 ? '.danger-text' : ''), num(acc.vacRemaining, 2)) : '–'));
  });
  updateSummary();

  const dpwHint = h('small.field-hint');
  const setDpwHint = () => { dpwHint.textContent = hasManualDpw() ? `Fest eingetragen. Laut Wochenplan wären es ${num(autoDpw, 2)}.` : `Leer lassen = automatisch aus dem Wochenplan (${num(autoDpw, 2)}; jede 2. Woche zählt ½).`; };
  setDpwHint();

  return h('div.staff-vac.stack',
    h('section.card',
      h('h3', 'Grundlage'),
      h('div.form-grid',
        field('Basis-Urlaubstage (6-Tage-Woche)', h('input.input', {
          type: 'number', min: 0, max: 60, step: 0.5, value: v.base ?? 34, 'data-fk': 'base',
          oninput: (e) => { v.base = e.target.value === '' ? 0 : Number(e.target.value); markDirty(); updateSummary(); },
        }), 'Standard 34 (in der Excel auch 33 bzw. 24).'),
        h('label.field', h('span.field-label', 'Arbeitstage pro Woche'), h('input.input', {
          type: 'number', min: 0, max: 6, step: 0.25, value: hasManualDpw() ? v.daysPerWeek : '', placeholder: `automatisch: ${num(autoDpw, 2)}`, 'data-fk': 'dpw',
          oninput: (e) => { v.daysPerWeek = e.target.value === '' ? null : Number(e.target.value); markDirty(); updateSummary(); setDpwHint(); },
        }), dpwHint)),
      summary),
    h('section.card',
      h('h3', 'Je Jahr'),
      h('p.muted.staff-small', 'Manueller Anspruch überschreibt die Berechnung (z.B. Sonderregelung, Elternzeit). „Resturlaub Vorjahr“ wird zum Anspruch addiert. „Urlaub selbsternannt“ ist ein freies Feld wie in der Excel.'),
      h('div.table-wrap',
        h('table.table.staff-vac-table',
          h('thead', h('tr', h('th', 'Jahr'), h('th.num', 'Berechnet'), h('th', 'Anspruch manuell'), h('th', 'Rest Vorjahr'), h('th', 'Selbsternannt'), h('th.num', 'Genommen + geplant'), h('th.num', 'Rest'))),
          h('tbody', yearRows))),
      saved ? h('p.muted.staff-small', 'Genommen/Rest beziehen sich auf den gespeicherten Stand. ', h('a', { href: '#/konten' }, 'Zu Urlaub & Konten →')) : null));
}

// ---------- Tab 4: Apotheken ----------
function pharmacyTab(ctx, d, rerender) {
  const { state } = ctx;
  const st = d.data;
  st.pharmacyIds = st.pharmacyIds || [];
  const list = state.pharmacies;
  return h('div.stack',
    h('section.card',
      h('h3', 'Apotheken'),
      h('p.muted.staff-small', 'Eine Person kann für mehrere Apotheken eingeplant werden. In der Besetzung zählt sie standardmäßig zu ihrer Stamm-Apotheke; im Planer kannst du pro Tag eine andere Einsatz-Apotheke wählen.'),
      h('div.table-wrap',
        h('table.table.staff-ph-table',
          h('thead', h('tr', h('th', 'Apotheke'), h('th', 'Mitglied'), h('th', 'Stamm-Apotheke'))),
          h('tbody', list.map((p) => {
            const member = st.pharmacyIds.includes(p.id);
            return h('tr' + (p.active === false ? '.muted' : ''),
              h('td', h('span.person-label', h('i.person-dot', { style: { background: p.color || 'var(--navy)' } }), p.name, p.active === false ? ' (inaktiv)' : '')),
              h('td', h('label.check', h('input', {
                type: 'checkbox', checked: member, 'data-fk': 'm-' + p.id, 'aria-label': 'Mitglied in ' + p.name,
                onchange: (e) => {
                  if (e.target.checked) { if (!st.pharmacyIds.includes(p.id)) st.pharmacyIds.push(p.id); if (!st.homePharmacyId || !st.pharmacyIds.includes(st.homePharmacyId)) st.homePharmacyId = p.id; }
                  else { st.pharmacyIds = st.pharmacyIds.filter((x) => x !== p.id); if (st.homePharmacyId === p.id) st.homePharmacyId = st.pharmacyIds[0] || ''; }
                  markDirty(); rerender();
                },
              }), h('span', member ? 'ja' : 'nein'))),
              h('td', h('label.check', h('input', {
                type: 'radio', name: 'homePh', checked: st.homePharmacyId === p.id, disabled: !member, 'data-fk': 'h-' + p.id, 'aria-label': 'Stamm-Apotheke ' + p.name,
                onchange: () => { st.homePharmacyId = p.id; markDirty(); rerender(); },
              }), h('span', st.homePharmacyId === p.id ? 'Stamm' : ''))));
          })))),
      !st.pharmacyIds.length ? h('p.danger-text', '⚠ Bitte mindestens eine Apotheke wählen – sonst zählt die Person nirgends zur Besetzung.') : null,
      list.length < 2 ? h('p.muted.staff-small', 'Weitere Apotheken (Filialen) legst du unter ', h('a', { href: '#/einstellungen' }, 'Einstellungen'), ' an.') : null));
}

// ---------------------------------------------------------------------------
// Speichern / Validierung
// ---------------------------------------------------------------------------
function validate(state, st) {
  const errs = [];
  if (!String(st.name || '').trim()) errs.push({ tab: 'stamm', msg: 'Bitte einen Namen eingeben.' });
  const s = String(st.short || '').trim().toLowerCase();
  const clash = s && state.staff.find((x) => x.id !== st.id && String(x.short || '').toLowerCase() === s);
  if (clash) errs.push({ tab: 'stamm', msg: `Das Kürzel „${st.short}“ hat schon ${clash.name}. Kürzel müssen eindeutig sein.` });
  if (st.startDate && st.endDate && st.endDate < st.startDate) errs.push({ tab: 'stamm', msg: 'Der Austritt liegt vor dem Eintritt.' });
  if (!(st.pharmacyIds || []).length) errs.push({ tab: 'apotheken', msg: 'Bitte mindestens eine Apotheke wählen.' });
  const froms = (st.schedules || []).map((x) => x.validFrom || '');
  if (new Set(froms).size !== froms.length) errs.push({ tab: 'plan', msg: 'Zwei Wochenplan-Versionen haben dasselbe „Gültig ab“-Datum.' });
  for (const sc of st.schedules || []) {
    sc.week.forEach((r, i) => { if (r.code && Number(r.every) > 1 && !r.anchor) errs.push({ tab: 'plan', msg: `${D.WEEKDAYS_LONG[i]}: Bitte die erste Woche für den Rhythmus angeben.` }); });
  }
  return errs;
}

function save(ctx) {
  if (!draft) return false;
  const state = ctx.state;
  const st = draft.data;
  st.name = String(st.name || '').trim();
  if (st.name && !String(st.short || '').trim()) st.short = suggestShort(state, st.name, st.id);
  if (st.homePharmacyId && !(st.pharmacyIds || []).includes(st.homePharmacyId)) st.homePharmacyId = st.pharmacyIds?.[0] || '';
  if (!st.homePharmacyId && st.pharmacyIds?.length) st.homePharmacyId = st.pharmacyIds[0];
  const errs = validate(state, st);
  const box = detailUI?.errors;
  if (errs.length) {
    if (box) { clear(box).append(h('strong', 'Bitte prüfen:'), h('ul', errs.map((e) => h('li', e.msg)))); box.classList.remove('hidden'); }
    toast(errs[0].msg, { type: 'error' });
    const cur = ctx.params.tab || 'stamm';
    if (!errs.some((e) => e.tab === cur)) ctx.setParams({ tab: errs[0].tab === 'stamm' ? '' : errs[0].tab });
    return false;
  }
  box?.classList.add('hidden');
  const isNew = draft.isNew;
  const data = structuredClone(st);
  const ownerMoved = data.isOwner && state.staff.some((x) => x.isOwner && x.id !== data.id);
  draft = makeDraft(data, false);
  ctx.store.update((dr) => {
    if (data.isOwner) for (const x of dr.staff) if (x.id !== data.id) x.isOwner = false;
    const i = dr.staff.findIndex((x) => x.id === data.id);
    if (i >= 0) dr.staff[i] = structuredClone(data);
    else {
      data.sortOrder = Math.max(-1, ...dr.staff.map((x) => Number(x.sortOrder) || 0)) + 1;
      dr.staff.push(structuredClone(data));
    }
  }, isNew ? 'Mitarbeiter angelegt' : 'Mitarbeiter gespeichert');
  toast(isNew ? `${data.name} wurde angelegt.` : 'Mitarbeiter gespeichert.', { type: 'success' });
  if (ownerMoved) toast('„Das bin ich“ wurde auf diese Person übertragen.', { timeout: 4000 });
  if (isNew && ctx.params.id === 'neu') ctx.setParams({ id: data.id });
  return true;
}

// ---------------------------------------------------------------------------
// Austritt / Löschen
// ---------------------------------------------------------------------------
async function exitDialog(ctx, st) {
  const dateIn = h('input.input', { type: 'date', value: st.endDate || D.today() });
  const ok = await modal({
    title: `Austritt: ${st.name}`,
    body: h('div.stack',
      h('p', 'Nach dem letzten Arbeitstag wird die Person nicht mehr eingeplant. Alle bisherigen Einträge, Urlaubs- und Überstundenkonten bleiben erhalten (wichtig für Statistik und Nachweise).'),
      field('Letzter Arbeitstag', dateIn)),
    actions: [{ label: 'Abbrechen', kind: 'ghost', value: false }, { label: 'Austritt eintragen', kind: 'primary', value: true }],
  });
  if (!ok || !dateIn.value) return;
  const end = dateIn.value;
  ctx.store.update((d) => { const x = d.staff.find((s) => s.id === st.id); if (x) x.endDate = end; }, 'Austritt eingetragen');
  if (draft && !draft.isNew && draft.data.id === st.id) {
    const orig = JSON.parse(draft.origJSON || '{}');
    orig.endDate = end;
    draft.origJSON = JSON.stringify(orig);
    draft.data.endDate = end;
    markDirty();
  }
  toast(`Austritt am ${D.fmt(end)} eingetragen.`, { type: 'success' });
}

async function deleteDialog(ctx, st) {
  const state = ctx.state;
  const nEntries = Object.keys(state.entries?.[st.id] || {}).length;
  const nDuties = (state.duties || []).filter((d) => d.apoId === st.id || d.ptaId === st.id || d.driverId === st.id).length;
  const nExtra = (state.overtimeExtra || []).filter((x) => x.staffId === st.id).length;
  const r = await modal({
    title: `${st.name} endgültig löschen?`,
    body: h('div.stack',
      h('p', h('strong', 'Achtung: '), `Dabei werden auch alle Einträge dieser Person gelöscht (${nEntries} Kalendereinträge, ${nExtra} Überstunden-Sondereinträge; aus ${nDuties} Notdiensten wird sie ausgetragen).`),
      h('p.staff-recommend', '💡 Empfehlung: Trage stattdessen einen ', h('strong', 'Austritt'), ' ein. Dann taucht die Person nicht mehr im Plan auf, aber Urlaub, Krankheitstage und Überstunden bleiben für die Statistik erhalten.')),
    actions: [
      { label: 'Abbrechen', kind: 'ghost', value: 'cancel' },
      { label: 'Austritt eintragen', kind: 'primary', value: 'exit' },
      { label: 'Endgültig löschen', kind: 'danger', value: 'delete' },
    ],
  });
  if (r === 'exit') return exitDialog(ctx, st);
  if (r !== 'delete') return;
  if (draft?.data.id === st.id) draft = null;
  ctx.store.update((d) => {
    d.staff = d.staff.filter((x) => x.id !== st.id);
    delete d.entries[st.id];
    d.overtimeExtra = (d.overtimeExtra || []).filter((x) => x.staffId !== st.id);
    for (const du of d.duties || []) for (const k of ['apoId', 'ptaId', 'driverId']) if (du[k] === st.id) du[k] = '';
    for (const ev of d.events || []) if (ev.staffId === st.id) ev.staffId = '';
    for (const inf of d.infos || []) if (inf.staffId === st.id) inf.staffId = '';
  }, `Mitarbeiter gelöscht: ${st.name}`);
  toast(`${st.name} wurde gelöscht.`, { type: 'success', timeout: 6000, action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
  if (ctx.params.id) ctx.nav('personal');
}

// ---------------------------------------------------------------------------
// Rollen verwalten
// ---------------------------------------------------------------------------
function rolesDialog(ctx) {
  const state = ctx.state;
  let roles = structuredClone(state.roles);
  const usage = (id) => state.staff.filter((s) => s.roleId === id).length;
  const tbody = h('tbody');
  const renderRows = () => {
    clear(tbody).append(...roles.map((r, i) => h('tr',
      h('td', h('input.input.input-compact', { value: r.name, 'aria-label': 'Name der Rolle', oninput: (e) => { r.name = e.target.value; } })),
      h('td', h('input.input.input-compact.staff-role-short', { value: r.short || '', maxlength: 8, 'aria-label': 'Kurzname', oninput: (e) => { r.short = e.target.value; } })),
      h('td', h('select.input.input-compact', { 'aria-label': 'Besetzungsgruppe', onchange: (e) => { r.staffing = e.target.value || null; } },
        STAFFING_GROUPS.map((g) => h('option', { value: g.value, selected: (r.staffing || '') === g.value }, g.label)))),
      h('td', h('label.check', h('input', { type: 'checkbox', checked: !!r.inTotal, onchange: (e) => { r.inTotal = e.target.checked; } }), h('span', 'ja'))),
      h('td', h('input.input', { type: 'color', value: r.color || '#64748b', 'aria-label': 'Farbe', oninput: (e) => { r.color = e.target.value; } })),
      h('td.num', String(usage(r.id))),
      h('td.nowrap',
        h('button.icon-btn', { type: 'button', title: 'Nach oben', 'aria-label': 'Nach oben', disabled: i === 0, onclick: () => { [roles[i - 1], roles[i]] = [roles[i], roles[i - 1]]; renderRows(); } }, '↑'),
        h('button.icon-btn', { type: 'button', title: 'Nach unten', 'aria-label': 'Nach unten', disabled: i === roles.length - 1, onclick: () => { [roles[i + 1], roles[i]] = [roles[i], roles[i + 1]]; renderRows(); } }, '↓'),
        h('button.icon-btn', {
          type: 'button', title: usage(r.id) ? 'Wird noch verwendet – erst Mitarbeiter umstellen' : 'Rolle löschen', 'aria-label': 'Rolle löschen', disabled: usage(r.id) > 0,
          onclick: () => { roles = roles.filter((x) => x !== r); renderRows(); },
        }, '🗑')))));
  };
  renderRows();
  modal({
    title: 'Rollen verwalten',
    wide: true,
    body: h('div.stack',
      h('p.muted', 'Die Besetzungsgruppe bestimmt, in welcher Zeile der Besetzung jemand zählt (V-Apo/N-Apo oder V-PTA/N-PTA). „Gesamt“ = zählt zur Gesamtbesetzung Vormittag/Nachmittag. Beispiel: Reinigung zählt nirgends, Azubis nicht zur Gesamtbesetzung.'),
      h('div.table-wrap', h('table.table.staff-roles-table',
        h('thead', h('tr', h('th', 'Rolle'), h('th', 'Kurz'), h('th', 'Besetzungsgruppe'), h('th', 'Gesamt'), h('th', 'Farbe'), h('th.num', 'Personen'), h('th', ''))),
        tbody)),
      h('div', h('button.btn.btn-small', {
        type: 'button',
        onclick: () => { roles.push({ id: uid('role'), name: 'Neue Rolle', short: '', staffing: null, inTotal: true, color: '#64748b' }); renderRows(); tbody.querySelector('tr:last-child input')?.select(); },
      }, '＋ Rolle hinzufügen'))),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      {
        label: 'Übernehmen', kind: 'primary',
        onClick: () => {
          if (roles.some((r) => !String(r.name || '').trim())) { toast('Jede Rolle braucht einen Namen.', { type: 'error' }); return false; }
          const clean = roles.map((r) => ({ ...r, name: r.name.trim(), short: (r.short || '').trim() || r.name.trim().slice(0, 5) }));
          ctx.store.update((d) => { d.roles = clean; }, 'Rollen geändert');
          toast('Rollen gespeichert.', { type: 'success' });
          return true;
        },
      },
    ],
  });
}
