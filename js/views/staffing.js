// Besetzung (#/besetzung): Jahres-Ampel (Vormittag/Nachmittag), Problemliste mit „Wer könnte einspringen?“,
// Soll-Besetzung + Tages-Ausnahmen + Regeln, Vergleich mehrerer Apotheken, „Was wäre wenn“-Vorschau für Urlaub.
import { h, clear, modal, toast, field, num, closePopover } from '../ui/dom.js';
import { dayDetails, codeChip, statNumber, emptyHint } from '../ui/common.js';
import * as E from '../core/engine.js';
import * as D from '../core/dates.js';
import { METRICS, DEFAULT_TARGETS } from '../core/model.js';

const TABS = [
  { id: 'uebersicht', label: '🚦 Übersicht' },
  { id: 'soll', label: '🎯 Soll-Besetzung & Regeln' },
  { id: 'wasw', label: '🔮 Was wäre wenn …' },
];
const HALF_LABEL = { vm: 'Vormittag', nm: 'Nachmittag' };
const STATUS_CLASS = { under: 'under', relaxed: 'relaxed', ok: 'ok', over: 'over', none: 'none', closed: 'closed' };
const METRIC = Object.fromEntries(METRICS.map((m) => [m.id, m]));

let lastRenderKey = '';
let targetDraft = null; // { pid, data, dirty, baseJSON }
let showAllProblems = false;
const analysisCache = new WeakMap();

// ---------------------------------------------------------------------------
// Berechnungen
// ---------------------------------------------------------------------------
/** Schlechtester Status der Kennzahlen eines Halbtags */
function halfStatus(day, half) {
  if (day.closed) return 'closed';
  let worst = 'none';
  for (const m of METRICS) {
    if (m.half !== half) continue;
    const s = day.metrics[m.id].status;
    if (E.STATUS_ORDER[s] > E.STATUS_ORDER[worst]) worst = s;
  }
  return worst;
}

function deficit(day) {
  let n = 0;
  for (const m of METRICS) { const x = day.metrics[m.id]; if (x.status === 'under') n += -x.diff; }
  return n;
}

function metricsWith(day, status) { return METRICS.filter((m) => day.metrics[m.id].status === status); }

/** Jahresauswertung (zwischengespeichert pro Zustandsobjekt) */
function analyse(state, year, pid) {
  let c = analysisCache.get(state);
  if (!c) { c = new Map(); analysisCache.set(state, c); }
  const key = year + '|' + pid;
  if (c.has(key)) return c.get(key);
  const res = analyseRange(state, `${year}-01-01`, `${year}-12-31`, pid);
  c.set(key, res);
  return res;
}

function analyseRange(state, from, to, pid) {
  const days = D.range(from, to).map((iso) => E.staffingDay(state, iso, pid));
  const res = { days, under: 0, relaxed: 0, ok: 0, over: 0, risk: 0, perMonth: Array(12).fill(0), problems: [] };
  for (const d of days) {
    const m = D.ymd(d.iso).m - 1;
    let dayUnder = false;
    for (const half of ['vm', 'nm']) {
      const s = halfStatus(d, half);
      if (s === 'under') { res.under++; res.perMonth[m]++; dayUnder = true; }
      else if (s === 'relaxed') res.relaxed++;
      else if (s === 'ok') res.ok++;
      else if (s === 'over') res.over++;
    }
    if (d.riskIfApproved) res.risk++;
    const hasRelaxed = metricsWith(d, 'relaxed').length > 0;
    if (dayUnder || d.riskIfApproved || hasRelaxed) res.problems.push({ day: d, under: dayUnder, relaxed: hasRelaxed, risk: d.riskIfApproved, deficit: deficit(d) });
  }
  return res;
}

/** Wer könnte einspringen? Personen passender Rolle, die im fehlenden Halbtag nicht da und nicht abwesend sind. */
function candidates(state, iso, pid, metricList) {
  const day = E.staffingDay(state, iso, pid);
  const needed = metricList.length ? metricList : metricsWith(day, 'under');
  if (!needed.length) return [];
  const out = [];
  for (const st of state.staff) {
    if (!E.isEmployed(st, iso)) continue;
    if (pid !== 'all' && !(st.pharmacyIds || []).includes(pid)) continue;
    const role = E.getRole(state, st.roleId);
    if (!role) continue;
    const ds = E.dayStatus(state, st, iso);
    if (ds.codeDef?.absent) continue; // Urlaub, krank, Anfrage, Schule …
    const halves = [];
    const metricsHelped = [];
    for (const m of needed) {
      const fits = m.group === 'apo' ? role.staffing === 'apo' : m.group === 'pta' ? role.staffing === 'pta' : !!role.inTotal;
      if (!fits) continue;
      const elsewhere = pid !== 'all' && ds.pharmacyId !== pid && ds[m.half];
      if (ds[m.half] && !elsewhere) continue;
      if (!halves.includes(m.half)) halves.push(m.half);
      metricsHelped.push(m.short);
    }
    if (!halves.length) continue;
    const planned = ds.display;
    let note = planned === 't' ? 'ganzer Tag geplant' : planned === 'v' ? 'nur vormittags geplant' : planned === 'n' ? 'nur nachmittags geplant' : 'hat frei';
    if (pid !== 'all' && ds.pharmacyId !== pid && (ds.vm || ds.nm)) note = 'arbeitet in ' + (E.getPharmacy(state, ds.pharmacyId)?.short || 'anderer Apotheke');
    out.push({ staff: st, role, halves, metrics: [...new Set(metricsHelped)], note, free: !ds.vm && !ds.nm });
  }
  out.sort((a, b) => (b.free - a.free) || b.metrics.length - a.metrics.length || a.staff.name.localeCompare(b.staff.name));
  return out;
}

function regularTarget(state, pid, metric, iso) {
  const t = state.targets?.[pid]?.[metric];
  const v = t ? t[D.weekday(iso)] : null;
  return v === undefined || v === null || v < 0 ? null : v;
}

function cellTitle(day) {
  const parts = [D.fmt(day.iso, { weekday: true })];
  if (day.closed) parts.push('Geschlossen' + (day.holidays[0] ? ' (' + day.holidays[0].name + ')' : ''));
  else {
    for (const half of ['vm', 'nm']) {
      const s = halfStatus(day, half);
      if (s === 'none') continue;
      const bad = METRICS.filter((m) => m.half === half && (day.metrics[m.id].status === 'under' || day.metrics[m.id].status === 'relaxed'))
        .map((m) => `${m.short} ${day.metrics[m.id].ist}/${day.metrics[m.id].soll}`);
      parts.push(`${HALF_LABEL[half]}: ${E.STATUS_LABEL[s]}${bad.length ? ' – ' + bad.join(', ') : ''}`);
    }
    if (day.school) parts.push('Schulferien');
  }
  if (day.absent.length) parts.push('Abwesend: ' + day.absent.map((a) => a.staff.short || a.staff.name).join(', '));
  return parts.join('\n');
}

function pharmacyLabel(ctx, pid = ctx.pharmacyId) {
  if (pid === 'all') return ctx.multiPharmacy ? 'Alle Apotheken (Gesamt)' : (ctx.state.pharmacies[0]?.name || '');
  return E.getPharmacy(ctx.state, pid)?.name || '';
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
  id: 'besetzung',
  title: 'Besetzung',
  icon: '🚦',
  render(root, ctx) {
    const tab = TABS.some((t) => t.id === ctx.params.tab) ? ctx.params.tab : 'uebersicht';
    rememberScroll(tab + '|' + ctx.year + '|' + ctx.pharmacyId);
    root.append(
      h('div.page-title',
        h('h1', 'Besetzung'),
        h('span.muted', `${pharmacyLabel(ctx)} · ${ctx.year}`)),
      h('div.tabs', { role: 'tablist' }, TABS.map((t) => h('button.tab' + (t.id === tab ? '.active' : ''), {
        type: 'button', role: 'tab', 'aria-selected': String(t.id === tab), onclick: () => ctx.setParams({ tab: t.id === 'uebersicht' ? '' : t.id }),
      }, t.label))));
    if (!ctx.state.staff.length) {
      root.append(emptyHint('Noch keine Mitarbeiter angelegt – ohne Personal gibt es keine Besetzung.', h('a.btn.btn-primary', { href: '#/personal' }, 'Mitarbeiter anlegen')));
      if (tab !== 'soll') return;
    }
    if (tab === 'soll') renderTargets(root, ctx);
    else if (tab === 'wasw') renderWhatIf(root, ctx);
    else renderOverview(root, ctx);
  },
};

// ---------------------------------------------------------------------------
// Übersicht
// ---------------------------------------------------------------------------
function renderOverview(root, ctx) {
  const { state, year } = ctx;
  const pid = ctx.pharmacyId;
  const a = analyse(state, year, pid);
  const today = D.today();
  const next = analyseRange(state, today, D.addDays(today, 27), pid);
  const worstMonth = a.perMonth.reduce((best, n, i) => (n > a.perMonth[best] ? i : best), 0);
  const worstDays = a.problems.filter((p) => p.under).sort((x, y) => y.deficit - x.deficit || x.day.iso.localeCompare(y.day.iso)).slice(0, 6);

  // --- Kacheln ---
  root.append(h('div.stats.sf-stats',
    statNumber(`Unterbesetzte Halbtage ${year}`, a.under, { tone: a.under ? 'bad' : 'good', hint: 'Vormittage + Nachmittage, an denen das Soll nicht erreicht ist' }),
    statNumber('… in den nächsten 4 Wochen', next.under, { tone: next.under ? 'bad' : 'good', hint: `${D.fmt(today)} bis ${D.fmt(D.addDays(today, 27))}` }),
    statNumber('Halbtage ohne Puffer (gelb)', a.ok, { tone: 'warn', hint: 'Genau so viele Leute wie nötig – fällt jemand aus, wird es eng' }),
    statNumber('Ferien-Unterschreitung (erlaubt)', a.relaxed, { hint: 'Vormittags in den Schulferien weniger als Soll – laut Regel erlaubt' }),
    statNumber('Knapp, wenn Anfragen genehmigt', a.risk, { tone: a.risk ? 'warn' : '', hint: 'Tage, die durch offene Urlaubsanfragen unterbesetzt würden' }),
    statNumber('Monat mit den meisten Problemen', a.perMonth[worstMonth] ? `${D.MONTHS[worstMonth]}` : '–', { hint: a.perMonth[worstMonth] ? `${a.perMonth[worstMonth]} unterbesetzte Halbtage` : 'Keine Probleme' })));

  if (worstDays.length) {
    root.append(h('div.sf-worst',
      h('strong', 'Schlimmste Tage: '),
      worstDays.map((p) => h('button.sf-worst-day', { type: 'button', onclick: () => dayModal(ctx, p.day.iso), title: cellTitle(p.day) },
        D.fmt(p.day.iso, { weekday: true }).replace(/\.\d{4}$/, '.'), h('span.sf-worst-n', `−${p.deficit}`)))));
  }

  // --- Vergleich mehrerer Apotheken ---
  if (ctx.multiPharmacy) root.append(compareCard(ctx));

  // --- Heatmap ---
  root.append(h('section.card.sf-heat-card',
    h('div.card-head',
      h('h2', `Jahresampel ${year}`),
      h('div.row',
        h('button.icon-btn', { type: 'button', 'aria-label': 'Vorheriges Jahr', onclick: () => ctx.setYear(year - 1) }, '‹'),
        h('strong', String(year)),
        h('button.icon-btn', { type: 'button', 'aria-label': 'Nächstes Jahr', onclick: () => ctx.setYear(year + 1) }, '›'))),
    legend(),
    heatmap(ctx, a)));

  // --- Problemliste ---
  root.append(problemCard(ctx, a));
}

function legend() {
  const item = (cls, label) => h('span.sf-legend-item', h('span.sf-swatch.sf-' + cls), label);
  return h('div.sf-legend',
    item('under', 'rot = unterbesetzt'),
    item('relaxed', 'orange = Ferien, erlaubt'),
    item('ok', 'gelb = genau besetzt (kein Puffer)'),
    item('over', 'grün = Puffer'),
    item('closed', 'grau = geschlossen / kein Bedarf'),
    h('span.sf-legend-item', h('span.sf-swatch-split', h('span', 'V'), h('span', 'N')), 'oben Vormittag, unten Nachmittag'));
}

function heatmap(ctx, a) {
  const { year } = ctx;
  const today = D.today();
  const byIso = new Map(a.days.map((d) => [d.iso, d]));
  const head = h('div.sf-heat-row.sf-heat-head', h('div.sf-heat-month', ''),
    Array.from({ length: 31 }, (_, i) => h('div.sf-heat-dnum', String(i + 1))),
    h('div.sf-heat-sum', { title: 'Unterbesetzte Halbtage im Monat' }, '⚠'));
  const rows = D.MONTHS.map((mName, m0) => {
    const n = D.daysInMonth(year, m0);
    const cells = [];
    for (let d = 1; d <= 31; d++) {
      if (d > n) { cells.push(h('div.sf-cell.sf-cell-void')); continue; }
      const iso = D.makeISO(year, m0 + 1, d);
      const day = byIso.get(iso);
      const vm = halfStatus(day, 'vm'), nm = halfStatus(day, 'nm');
      const wd = D.weekday(iso);
      cells.push(h('button.sf-cell' + (iso === today ? '.sf-today' : '') + (wd === 6 ? '.sf-sun' : '') + (wd === 0 ? '.sf-mon' : '') + (day.school ? '.sf-school' : ''), {
        type: 'button', title: cellTitle(day), 'aria-label': cellTitle(day).replace(/\n/g, '; '), dataset: { iso },
        onclick: () => dayModal(ctx, iso),
      },
      h('span.sf-half.sf-' + STATUS_CLASS[vm]),
      h('span.sf-half.sf-' + STATUS_CLASS[nm]),
      h('span.sf-wd', D.WEEKDAYS_SHORT[wd])));
    }
    const cnt = a.perMonth[m0];
    return h('div.sf-heat-row',
      h('button.sf-heat-month', { type: 'button', title: `${mName} im Planer öffnen`, onclick: () => ctx.nav('planer', { m: `${year}-${String(m0 + 1).padStart(2, '0')}` }) }, D.MONTHS_SHORT[m0]),
      cells,
      h('div.sf-heat-sum' + (cnt ? '.sf-heat-sum-bad' : ''), cnt ? String(cnt) : '✓'));
  });
  return h('div.sf-heat-scroll', h('div.sf-heat', head, rows));
}

function compareCard(ctx) {
  const { state, year } = ctx;
  const today = D.today();
  const list = state.pharmacies.filter((p) => p.active !== false);
  const rows = [...list.map((p) => ({ id: p.id, name: p.name, color: p.color })), { id: 'all', name: 'Gesamt (alle Apotheken)', color: '' }].map((p) => {
    const a = analyse(state, year, p.id);
    const nx = analyseRange(state, today, D.addDays(today, 27), p.id);
    const maxM = Math.max(1, ...a.perMonth);
    return h('tr' + (p.id === ctx.pharmacyId ? '.sf-cmp-active' : '') + (p.id === 'all' ? '.sf-cmp-total' : ''),
      h('th', { scope: 'row' }, h('span.person-label', p.color ? h('i.person-dot', { style: { background: p.color } }) : null, p.name)),
      h('td.num', h('strong' + (a.under ? '.danger-text' : ''), String(a.under))),
      h('td.num', String(nx.under)),
      h('td.num', String(a.ok)),
      h('td.num', String(a.relaxed)),
      h('td', h('div.sf-spark', { 'aria-label': 'Unterbesetzte Halbtage je Monat' }, a.perMonth.map((n, i) => h('span.sf-spark-bar', {
        title: `${D.MONTHS[i]}: ${n}`, style: { height: `${Math.max(2, (n / maxM) * 26)}px` }, class: n ? 'sf-spark-bad' : '',
      })))),
      h('td', p.id === ctx.pharmacyId ? h('span.muted', 'angezeigt') : h('button.btn.btn-small', { type: 'button', onclick: () => ctx.setPharmacy(p.id) }, 'Anzeigen')));
  });
  return h('section.card.sf-compare',
    h('h2', 'Apotheken im Vergleich'),
    h('div.table-wrap', h('table.table',
      h('thead', h('tr', h('th', 'Apotheke'), h('th.num', `Unterbesetzt ${year}`), h('th.num', 'Nächste 4 Wo.'), h('th.num', 'Ohne Puffer'), h('th.num', 'Ferien'), h('th', 'Jan … Dez'), h('th', ''))),
      h('tbody', rows))),
    h('p.muted.sf-small', 'Gesamt = Summe aller Apotheken (Ist und Soll addiert). Personen zählen in der Apotheke, in der sie an dem Tag eingesetzt sind.'));
}

function problemCard(ctx, a) {
  const { state, year } = ctx;
  const pid = ctx.pharmacyId;
  const today = D.today();
  const inYear = today >= `${year}-01-01` && today <= `${year}-12-31`;
  const scope = ctx.params.scope || (inYear ? 'rest' : 'jahr');
  const withRelaxed = ctx.params.rel === '1';
  let list = a.problems.filter((p) => p.under || p.risk || (withRelaxed && p.relaxed));
  if (scope === 'rest') list = list.filter((p) => p.day.iso >= today);
  const limit = showAllProblems ? list.length : 40;

  const tools = h('div.row',
    h('div.btn-group', { role: 'group', 'aria-label': 'Zeitraum' },
      h('button.btn.btn-small', { type: 'button', 'aria-pressed': String(scope === 'rest'), disabled: !inYear && year < D.ymd(today).y, onclick: () => ctx.setParams({ scope: 'rest' }) }, 'Ab heute'),
      h('button.btn.btn-small', { type: 'button', 'aria-pressed': String(scope === 'jahr'), onclick: () => ctx.setParams({ scope: 'jahr' }) }, 'Ganzes Jahr')),
    h('label.check', h('input', { type: 'checkbox', checked: withRelaxed, onchange: (e) => ctx.setParams({ rel: e.target.checked ? '1' : '' }) }), h('span', 'Ferien-Unterschreitungen zeigen')));

  const card = h('section.card.sf-problems',
    h('div.card-head', h('h2', `Problemliste (${list.length})`), tools));
  if (!list.length) {
    card.append(h('div.sf-allgood', '✅ Keine Unterbesetzung ' + (scope === 'rest' ? 'ab heute' : `in ${year}`) + ' – alles im grünen bzw. gelben Bereich.'));
    return card;
  }
  const rows = list.slice(0, limit).map((p) => problemRow(ctx, p, pid));
  card.append(h('div.table-wrap', h('table.table.sf-problem-table',
    h('thead', h('tr', h('th', 'Datum'), h('th', 'Was fehlt'), h('th', 'Abwesend'), h('th', 'Wer könnte einspringen?'), h('th', ''))),
    h('tbody', rows))));
  if (list.length > limit) card.append(h('div.sf-more', h('button.btn', { type: 'button', onclick: () => { showAllProblems = true; ctx.refresh(); } }, `Alle ${list.length} anzeigen`)));
  void state;
  return card;
}

function problemRow(ctx, p, pid) {
  const { state } = ctx;
  const d = p.day;
  const unders = metricsWith(d, 'under');
  const relaxed = metricsWith(d, 'relaxed');
  const cands = candidates(state, d.iso, pid, unders);
  const what = [];
  for (const m of unders) what.push(h('span.status-badge.status-under', { title: m.label }, `${m.short} ${d.metrics[m.id].ist}/${d.metrics[m.id].soll}`));
  for (const m of relaxed) what.push(h('span.status-badge.status-relaxed', { title: m.label + ' (Ferien – erlaubt)' }, `${m.short} ${d.metrics[m.id].ist}/${d.metrics[m.id].soll}`));
  if (p.risk && !unders.length) what.push(h('span.status-badge.status-ok', { title: 'Wird unterbesetzt, wenn offene Anfragen genehmigt werden' }, 'knapp bei Genehmigung'));
  return h('tr' + (p.under ? '.sf-row-under' : ''),
    h('td.nowrap', h('button.sf-link', { type: 'button', onclick: () => dayModal(ctx, d.iso) }, D.fmt(d.iso, { weekday: true })),
      d.school ? h('div', h('span.tag.tag-school', 'Ferien')) : null),
    h('td', h('div.sf-badges', what)),
    h('td', h('div.sf-people',
      d.absent.map((x) => h('span.sf-person', { title: `${x.staff.name}: ${x.status.codeDef?.label || x.status.code}` }, x.staff.short || x.staff.name, ' ', codeChip(state, x.status.code, { small: true }))),
      d.requests.map((x) => h('span.sf-person', { title: `${x.staff.name}: Urlaubsanfrage` }, x.staff.short || x.staff.name, ' ', codeChip(state, x.status.code, { small: true }))),
      !d.absent.length && !d.requests.length ? h('span.muted', '–') : null)),
    h('td', cands.length ? h('div.sf-people', cands.slice(0, 6).map((c) => h('span.sf-cand' + (c.free ? '.sf-cand-free' : ''), {
      title: `${c.staff.name} (${c.role.name}) – ${c.note}; könnte helfen bei ${c.metrics.join(', ')}`,
    }, c.staff.short || c.staff.name, h('small', ' ' + c.halves.map((x) => (x === 'vm' ? 'V' : 'N')).join('+')))), cands.length > 6 ? h('span.muted', `+${cands.length - 6}`) : null)
      : h('span.muted', unders.length ? 'niemand verfügbar' : '–')),
    h('td.nowrap', h('button.btn.btn-small', { type: 'button', title: 'Im Planer öffnen', onclick: () => ctx.nav('planer', { m: d.iso.slice(0, 7) }) }, 'Planer →')));
}

// ---------------------------------------------------------------------------
// Tagesdetail
// ---------------------------------------------------------------------------
function dayModal(ctx, iso) {
  const { state } = ctx;
  const pid = ctx.pharmacyId;
  const day = E.staffingDay(state, iso, pid);
  const unders = metricsWith(day, 'under');
  const cands = candidates(state, iso, pid, unders);
  const ov = pid !== 'all' ? state.targetOverrides?.[iso]?.[pid] : null;
  const body = h('div.sf-day',
    dayDetails(state, iso, pid),
    ov ? h('p.sf-ov-note', '🎯 Für diesen Tag gilt eine Ausnahme der Soll-Besetzung' + (ov.note ? `: ${ov.note}` : '.')) : null,
    unders.length ? h('div.sf-day-cands',
      h('h3', 'Wer könnte einspringen?'),
      cands.length ? h('ul.sf-cand-list', cands.map((c) => h('li',
        h('strong', c.staff.name), ` (${c.role.short || c.role.name}) – ${c.note}; hilft bei `, h('span.sf-cand-metrics', c.metrics.join(', ')),
        ' · ', c.halves.map((x) => HALF_LABEL[x]).join(' + '))))
        : h('p.muted', 'Niemand mit passender Rolle ist an diesem Tag frei. Prüfe, ob ein Urlaub verschoben werden kann.')) : null);
  modal({
    title: 'Besetzung ' + D.fmt(iso, { weekday: true }),
    body,
    actions: [
      pid !== 'all' || !ctx.multiPharmacy ? { label: '🎯 Ausnahme für diesen Tag …', kind: 'ghost', onClick: () => { setTimeout(() => overrideDialog(ctx, { iso, pid: pid === 'all' ? state.pharmacies[0].id : pid }), 180); } } : null,
      { label: 'Im Planer öffnen', kind: 'primary', onClick: () => { ctx.nav('planer', { m: iso.slice(0, 7) }); } },
      { label: 'Schließen', kind: 'ghost' },
    ].filter(Boolean),
  });
}

// ---------------------------------------------------------------------------
// Soll-Besetzung & Regeln
// ---------------------------------------------------------------------------
function renderTargets(root, ctx) {
  const { state } = ctx;
  const pharmacies = state.pharmacies;
  const tp = pharmacies.some((p) => p.id === ctx.params.tp) ? ctx.params.tp : (ctx.pharmacyId !== 'all' ? ctx.pharmacyId : pharmacies[0].id);
  const stored = state.targets?.[tp] || structuredClone(DEFAULT_TARGETS);
  const storedJSON = JSON.stringify(stored);
  if (!targetDraft || targetDraft.pid !== tp || (!targetDraft.dirty && targetDraft.baseJSON !== storedJSON)) {
    targetDraft = { pid: tp, data: structuredClone(stored), dirty: false, baseJSON: storedJSON };
  }
  for (const m of METRICS) if (!Array.isArray(targetDraft.data[m.id])) targetDraft.data[m.id] = Array(7).fill(null);
  const td = targetDraft;

  // Ø geplant der nächsten 8 Wochen (als Orientierung)
  const avg = {};
  const start = D.mondayOf(D.today());
  for (const m of METRICS) avg[m.id] = Array(7).fill(0);
  const counts = Array(7).fill(0);
  for (let i = 0; i < 56; i++) {
    const iso = D.addDays(start, i);
    const day = E.staffingDay(state, iso, tp);
    if (day.closed) continue;
    const wd = D.weekday(iso);
    counts[wd]++;
    for (const m of METRICS) avg[m.id][wd] += day.metrics[m.id].ist;
  }

  const saveBtn = h('button.btn.btn-primary', { type: 'button', disabled: !td.dirty, onclick: () => saveTargets(ctx) }, '💾 Soll-Besetzung speichern');
  const resetBtn = h('button.btn.btn-ghost', { type: 'button', disabled: !td.dirty, onclick: () => { targetDraft = null; ctx.refresh(); } }, 'Verwerfen');
  const warnBox = h('div.sf-target-warn');
  const markDirty = () => {
    td.dirty = JSON.stringify(td.data) !== td.baseJSON;
    saveBtn.disabled = !td.dirty; resetBtn.disabled = !td.dirty;
    updateWarn();
  };
  function updateWarn() {
    const w = [];
    for (let i = 0; i < 7; i++) {
      for (const [tot, a, b] of [['vm', 'vPta', 'vApo'], ['nm', 'nPta', 'nApo']]) {
        const T = td.data[tot][i], A = td.data[a][i] || 0, B = td.data[b][i] || 0;
        if (T !== null && T !== undefined && A + B > T) w.push(`${D.WEEKDAYS_LONG[i]}: ${METRIC[tot].label} (${T}) ist kleiner als PTA + Apotheker (${A + B}).`);
      }
    }
    clear(warnBox); if (w.length) warnBox.append(h('div.sf-warnlist', w.map((x) => h('div.warn', '⚠ ' + x))));
  }

  const table = h('table.table.sf-target-table',
    h('thead', h('tr', h('th', 'Kennzahl'), D.WEEKDAYS_SHORT.map((wd, i) => h('th.num' + (i === 6 ? '.sf-sun-col' : ''), wd)))),
    h('tbody', METRICS.map((m) => h('tr' + (m.group === 'total' ? '.sf-tr-total' : ''),
      h('th', { scope: 'row' }, h('span.sf-metric-short', m.short), ' ', h('span.muted.sf-small', m.label)),
      D.WEEKDAYS_SHORT.map((wd, i) => {
        const v = td.data[m.id][i];
        const a = counts[i] ? avg[m.id][i] / counts[i] : null;
        return h('td.num' + (i === 6 ? '.sf-sun-col' : ''),
          h('input.input.input-compact.sf-target-in', {
            type: 'number', min: 0, max: 50, step: 1, value: v === null || v === undefined || v < 0 ? '' : v, placeholder: '–',
            'aria-label': `${m.label} ${D.WEEKDAYS_LONG[i]}`,
            oninput: (e) => { td.data[m.id][i] = e.target.value === '' ? null : Math.max(0, Number(e.target.value)); markDirty(); },
          }),
          a !== null ? h('div.sf-avg', { title: 'Durchschnittlich geplant in den nächsten 8 Wochen (inkl. Urlaub/Krank)' }, 'Ø ' + num(a, 1)) : null);
      })))));
  updateWarn();

  root.append(h('section.card.sf-target-card',
    h('div.card-head',
      h('h2', 'Soll-Besetzung'),
      pharmacies.length > 1 ? h('label.row', h('span.field-label', 'Apotheke'), h('select.input.input-compact', {
        onchange: async (e) => {
          if (td.dirty && !(await confirmLeave())) { e.target.value = tp; return; }
          targetDraft = null; ctx.setParams({ tp: e.target.value });
        },
      }, pharmacies.map((p) => h('option', { value: p.id, selected: p.id === tp }, p.name)))) : null),
    h('p.muted.sf-small', 'Wie viele Personen mindestens da sein sollen (wie Excel B19:I25). Leer = kein Bedarf (z.B. Mittwochnachmittag geschlossen). „Ø“ zeigt, wie viele in den nächsten 8 Wochen im Schnitt eingeplant sind.'),
    h('div.table-wrap', table),
    warnBox,
    h('div.row.sf-target-actions',
      saveBtn, resetBtn, h('div.grow'),
      h('button.btn.btn-small', { type: 'button', onclick: () => { td.data = structuredClone(DEFAULT_TARGETS); markDirty(); ctx.refresh(); } }, 'Excel-Standard laden'),
      pharmacies.length > 1 ? h('button.btn.btn-small', { type: 'button', onclick: (e) => copyFromMenu(ctx, e.currentTarget, tp) }, 'Von anderer Apotheke übernehmen …') : null)));

  root.append(overridesCard(ctx, tp));
  root.append(rulesCard(ctx));
}

function confirmLeave() {
  return modal({
    title: 'Ungespeicherte Änderungen',
    body: h('p', 'Die Soll-Besetzung wurde geändert, aber noch nicht gespeichert. Änderungen verwerfen?'),
    actions: [{ label: 'Abbrechen', kind: 'ghost', value: false }, { label: 'Verwerfen', kind: 'danger', value: true }],
  }).then((v) => v === true);
}

function copyFromMenu(ctx, anchor, tp) {
  const others = ctx.state.pharmacies.filter((p) => p.id !== tp);
  modal({
    title: 'Soll-Besetzung übernehmen',
    body: (close) => h('div.stack', h('p', 'Von welcher Apotheke soll die Soll-Besetzung übernommen werden? (Danach noch speichern.)'),
      others.map((p) => h('button.btn', { type: 'button', onclick: () => {
        targetDraft.data = structuredClone(ctx.state.targets?.[p.id] || DEFAULT_TARGETS);
        targetDraft.dirty = true;
        close();
        ctx.refresh();
      } }, p.name))),
    actions: [{ label: 'Abbrechen', kind: 'ghost' }],
  });
  void anchor; closePopover();
}

function saveTargets(ctx) {
  const td = targetDraft;
  if (!td) return;
  const data = structuredClone(td.data);
  ctx.store.update((d) => { d.targets = d.targets || {}; d.targets[td.pid] = data; }, 'Soll-Besetzung geändert');
  targetDraft = { pid: td.pid, data: structuredClone(data), dirty: false, baseJSON: JSON.stringify(data) };
  toast('Soll-Besetzung gespeichert.', { type: 'success' });
}

function overridesCard(ctx, tp) {
  const { state } = ctx;
  const today = D.today();
  const showPast = ctx.params.past === '1';
  const items = [];
  for (const [iso, byPh] of Object.entries(state.targetOverrides || {})) {
    for (const [pid, ov] of Object.entries(byPh || {})) {
      if (state.pharmacies.length > 1 && pid !== tp) continue;
      if (!showPast && iso < today) continue;
      items.push({ iso, pid, ov });
    }
  }
  items.sort((a, b) => a.iso.localeCompare(b.iso));
  const nPast = Object.keys(state.targetOverrides || {}).filter((iso) => iso < today).length;
  return h('section.card.sf-ov-card',
    h('div.card-head',
      h('h2', 'Ausnahmen für einzelne Tage'),
      h('div.row',
        nPast ? h('label.check', h('input', { type: 'checkbox', checked: showPast, onchange: (e) => ctx.setParams({ past: e.target.checked ? '1' : '' }) }), h('span', `vergangene zeigen (${nPast})`)) : null,
        h('button.btn.btn-small.btn-primary', { type: 'button', onclick: () => overrideDialog(ctx, { pid: tp }) }, '＋ Ausnahme'))),
    h('p.muted.sf-small', 'Für besondere Tage, z.B. Inventur (mehr Personal), verkaufsoffener Sonntag, Brückentag oder Betriebsausflug (kein Bedarf).'),
    items.length ? h('div.table-wrap', h('table.table.sf-ov-table',
      h('thead', h('tr', h('th', 'Datum'), state.pharmacies.length > 1 ? h('th', 'Apotheke') : null, METRICS.map((m) => h('th.num', { title: m.label }, m.short)), h('th', 'Anlass'), h('th', ''))),
      h('tbody', items.map(({ iso, pid, ov }) => h('tr' + (iso < today ? '.muted' : ''),
        h('td.nowrap', D.fmt(iso, { weekday: true })),
        state.pharmacies.length > 1 ? h('td', E.getPharmacy(state, pid)?.short || pid) : null,
        METRICS.map((m) => {
          const has = m.id in ov;
          const v = has ? ov[m.id] : regularTarget(state, pid, m.id, iso);
          const reg = regularTarget(state, pid, m.id, iso);
          return h('td.num' + (has && v !== reg ? '.sf-ov-changed' : ''), { title: has ? `Normal: ${reg ?? '–'}` : 'wie normal' }, v === null || v === undefined ? '–' : String(v));
        }),
        h('td', ov.note || ''),
        h('td.nowrap',
          h('button.icon-btn', { type: 'button', title: 'Bearbeiten', 'aria-label': 'Ausnahme bearbeiten', onclick: () => overrideDialog(ctx, { iso, pid }) }, '✎'),
          h('button.icon-btn', { type: 'button', title: 'Löschen', 'aria-label': 'Ausnahme löschen', onclick: () => deleteOverride(ctx, iso, pid) }, '🗑')))))))
      : h('p.muted', 'Keine Ausnahmen eingetragen.'));
}

function deleteOverride(ctx, iso, pid) {
  ctx.store.update((d) => {
    if (d.targetOverrides?.[iso]) { delete d.targetOverrides[iso][pid]; if (!Object.keys(d.targetOverrides[iso]).length) delete d.targetOverrides[iso]; }
  }, 'Ausnahme gelöscht');
  toast('Ausnahme gelöscht.', { action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
}

function overrideDialog(ctx, { iso = '', pid }) {
  const { state } = ctx;
  const existing = iso ? state.targetOverrides?.[iso]?.[pid] : null;
  const fromIn = h('input.input', { type: 'date', value: iso || D.today() });
  const toIn = h('input.input', { type: 'date', value: '' });
  const phSel = h('select.input', {}, state.pharmacies.map((p) => h('option', { value: p.id, selected: p.id === pid }, p.name)));
  const noteIn = h('input.input', { value: existing?.note || '', placeholder: 'z.B. Inventur, verkaufsoffener Sonntag' });
  const inputs = {};
  let touched = false;
  const grid = h('div.sf-ov-grid');
  const fill = (mode) => {
    const day = fromIn.value || D.today();
    for (const m of METRICS) {
      let v;
      if (mode === 'existing' && existing && m.id in existing) v = existing[m.id];
      else if (mode === 'none') v = null;
      else v = regularTarget(state, phSel.value, m.id, day);
      inputs[m.id].value = v === null || v === undefined ? '' : v;
    }
    updateNormal();
  };
  const normals = {};
  function updateNormal() {
    const day = fromIn.value || D.today();
    for (const m of METRICS) { const r = regularTarget(state, phSel.value, m.id, day); normals[m.id].textContent = `normal: ${r ?? '–'}`; }
  }
  for (const m of METRICS) {
    inputs[m.id] = h('input.input.input-compact', { type: 'number', min: 0, max: 50, placeholder: '–', 'aria-label': m.label, oninput: () => { touched = true; } });
    normals[m.id] = h('small.muted');
    grid.append(h('label.field', h('span.field-label', `${m.short} – ${m.label}`), inputs[m.id], normals[m.id]));
  }
  fill(existing ? 'existing' : 'normal');
  const refresh = () => { if (touched) updateNormal(); else fill(existing && fromIn.value === iso && phSel.value === pid ? 'existing' : 'normal'); };
  fromIn.addEventListener('change', refresh);
  phSel.addEventListener('change', refresh);

  modal({
    title: existing ? 'Ausnahme bearbeiten' : 'Ausnahme für einzelne Tage',
    wide: true,
    body: h('div.stack',
      h('div.form-grid',
        field('Datum', fromIn),
        field('bis (optional)', toIn, 'Für mehrere Tage hintereinander'),
        state.pharmacies.length > 1 ? field('Apotheke', phSel) : null,
        field('Anlass', noteIn)),
      h('div.row',
        h('span.field-label', 'Schnell: '),
        h('button.btn.btn-small', { type: 'button', onclick: () => { touched = false; fill('normal'); } }, 'Wie normal'),
        h('button.btn.btn-small', { type: 'button', onclick: () => { touched = true; fill('none'); } }, 'Kein Bedarf (zu)'),
        h('button.btn.btn-small', { type: 'button', onclick: () => { touched = true; for (const m of METRICS) { const v = inputs[m.id].value; inputs[m.id].value = v === '' ? 1 : Number(v) + 1; } } }, '+1 überall')),
      grid,
      h('p.muted.sf-small', 'Leer = an diesem Tag kein Bedarf für diese Kennzahl. Bei einem Zeitraum gelten die Werte für jeden Tag.')),
    actions: [
      { label: 'Abbrechen', kind: 'ghost' },
      {
        label: 'Speichern', kind: 'primary',
        onClick: () => {
          const from = fromIn.value;
          const to = toIn.value && toIn.value > from ? toIn.value : from;
          if (!from) { toast('Bitte ein Datum wählen.', { type: 'error' }); return false; }
          const days = D.range(from, to);
          if (days.length > 366) { toast('Zeitraum ist zu lang (max. 1 Jahr).', { type: 'error' }); return false; }
          const p = phSel.value;
          const vals = Object.fromEntries(METRICS.map((m) => [m.id, inputs[m.id].value === '' ? null : Math.max(0, Number(inputs[m.id].value))]));
          const note = noteIn.value.trim();
          ctx.store.update((d) => {
            d.targetOverrides = d.targetOverrides || {};
            if (iso && existing && (iso !== from || p !== pid)) { delete d.targetOverrides[iso]?.[pid]; if (d.targetOverrides[iso] && !Object.keys(d.targetOverrides[iso]).length) delete d.targetOverrides[iso]; }
            for (const day of days) {
              const same = METRICS.every((m) => vals[m.id] === regularTarget(d, p, m.id, day));
              if (same && !note) { if (d.targetOverrides[day]) { delete d.targetOverrides[day][p]; if (!Object.keys(d.targetOverrides[day]).length) delete d.targetOverrides[day]; } continue; }
              (d.targetOverrides[day] ||= {})[p] = { ...vals, ...(note ? { note } : {}) };
            }
          }, days.length > 1 ? `Ausnahmen gespeichert (${days.length} Tage)` : 'Ausnahme gespeichert');
          toast('Ausnahme gespeichert.', { type: 'success' });
          return true;
        },
      },
    ],
  });
}

function rulesCard(ctx) {
  const s = ctx.state.settings;
  const sw = (key, label, hint) => h('label.sf-rule',
    h('input', { type: 'checkbox', checked: !!s[key], onchange: (e) => { const v = e.target.checked; ctx.store.update((d) => { d.settings[key] = v; }, 'Besetzungsregel geändert'); } }),
    h('span', h('strong', label), h('small.muted', hint)));
  return h('section.card.sf-rules',
    h('h2', 'Regeln für die Berechnung'),
    h('div.sf-rule-list',
      sw('holidaysClosed', 'An Feiertagen geschlossen', 'Gesetzliche Feiertage haben kein Soll – sie erscheinen grau.'),
      sw('schoolHolidayRelaxVm', 'In Schulferien Unterschreitung vormittags ok', 'Wie in der Excel (F18): fehlt vormittags in den Ferien jemand, wird das orange statt rot angezeigt.'),
      sw('partialAbsenceKeepsRest', 'Halbtags-Abwesenheit: Rest des Tages bleibt besetzt', 'Beispiel: „uv“ an einem ganzen Tag – nachmittags ist die Person trotzdem da.'),
      sw('requestCountsAsAbsent', 'Urlaubsanfragen schon als abwesend zählen', 'Vorsichtige Planung: Anfragen (?) verringern die Besetzung schon vor der Genehmigung.')));
}

// ---------------------------------------------------------------------------
// Was wäre wenn …
// ---------------------------------------------------------------------------
function applyAbsence(state, st, days, code) {
  const clone = structuredClone(state);
  const applied = [], skipped = [];
  for (const iso of days) {
    const planned = E.plannedCode(state, st, iso);
    const existing = E.entryFor(state, st.id, iso);
    const exDef = existing?.code ? E.getCode(state, existing.code) : null;
    if (!planned) { skipped.push({ iso, why: 'laut Plan frei' }); continue; }
    if (E.isClosedHoliday(state, iso)) { skipped.push({ iso, why: 'Feiertag' }); continue; }
    if (exDef?.absent && !exDef.request) { skipped.push({ iso, why: 'schon ' + exDef.label }); continue; }
    ((clone.entries[st.id] ||= {})[iso] = { ...(existing || {}), code });
    applied.push(iso);
  }
  return { clone, applied, skipped };
}

function compareDays(state, clone, days, pid) {
  let newUnder = 0, newNoBuffer = 0, newRelaxed = 0;
  const rows = days.map((iso) => {
    const b = E.staffingDay(state, iso, pid), a = E.staffingDay(clone, iso, pid);
    const halves = {};
    for (const half of ['vm', 'nm']) {
      const sb = halfStatus(b, half), sa = halfStatus(a, half);
      halves[half] = { before: sb, after: sa };
      if (sa === 'under' && sb !== 'under') newUnder++;
      if (sa === 'ok' && sb === 'over') newNoBuffer++;
      if (sa === 'relaxed' && sb !== 'relaxed' && sb !== 'under') newRelaxed++;
    }
    const changed = METRICS.filter((m) => a.metrics[m.id].ist !== b.metrics[m.id].ist);
    return { iso, before: b, after: a, halves, changed };
  });
  return { rows, newUnder, newNoBuffer, newRelaxed };
}

function renderWhatIf(root, ctx) {
  const { state } = ctx;
  const pid = ctx.pharmacyId;
  const today = D.today();
  const people = E.staffList(state, { pharmacyId: pid, includeInactive: false }).filter((s) => E.isEmployed(s, today) || (s.startDate && s.startDate > today));
  const p = ctx.params;
  const st = E.getStaff(state, p.wp) || null;
  const from = p.wf || D.addDays(D.mondayOf(today), 7);
  let to = p.wt || D.addDays(from, 4);
  if (to < from) to = from;
  const absenceCodes = state.codes.filter((c) => c.absent);
  const code = absenceCodes.some((c) => c.id === p.wc) ? p.wc : 'u';

  const form = h('section.card.sf-wi-form',
    h('h2', 'Was wäre wenn …?'),
    h('p.muted.sf-small', 'Probiere aus, wie sich ein Urlaub (oder eine andere Abwesenheit) auf die Besetzung auswirkt – nichts wird gespeichert, bis du auf „Eintragen“ klickst.'),
    h('div.form-grid',
      field('Person', h('select.input', { onchange: (e) => ctx.setParams({ wp: e.target.value }) },
        h('option', { value: '' }, '– bitte wählen –'),
        people.map((s) => h('option', { value: s.id, selected: s.id === st?.id }, `${s.name}${s.short ? ' (' + s.short + ')' : ''}`)))),
      field('Von', h('input.input', { type: 'date', value: from, onchange: (e) => { const v = e.target.value; if (v) ctx.setParams({ wf: v, wt: to < v ? v : to }); } })),
      field('Bis', h('input.input', { type: 'date', value: to, min: from, onchange: (e) => { if (e.target.value) ctx.setParams({ wt: e.target.value }); } })),
      field('Art', h('select.input', { onchange: (e) => ctx.setParams({ wc: e.target.value }) },
        absenceCodes.map((c) => h('option', { value: c.id, selected: c.id === code }, `${c.id} – ${c.label}`))))));
  root.append(form);

  if (!st) { root.append(emptyHint('Wähle oben eine Person und einen Zeitraum.')); return; }
  const days = D.range(from, to);
  if (days.length > 92) { root.append(h('div.error-box', 'Bitte höchstens 3 Monate auf einmal prüfen.')); return; }

  const { clone, applied, skipped } = applyAbsence(state, st, days, code);
  const cmp = compareDays(state, clone, days, pid);
  const def = E.getCode(state, code);
  const year = D.ymd(from).y;
  const accBefore = E.accounts(state, st, year);
  const accAfter = E.accounts(clone, E.getStaff(clone, st.id), year);
  const vacUsed = applied.length * (def?.vacation || 0);

  const verdict = !applied.length ? h('div.sf-verdict.sf-verdict-none', 'ℹ In diesem Zeitraum hätte ' + st.name + ' laut Wochenplan ohnehin keinen Arbeitstag (oder ist schon abwesend).')
    : cmp.newUnder ? h('div.sf-verdict.sf-verdict-bad', `⚠ Achtung: ${cmp.newUnder} Halbtag(e) würden unterbesetzt.`)
      : cmp.newNoBuffer || cmp.newRelaxed ? h('div.sf-verdict.sf-verdict-warn', '✓ Machbar – aber ' + [cmp.newNoBuffer ? `${cmp.newNoBuffer} Halbtag(e) ohne Puffer (gelb)` : '', cmp.newRelaxed ? `${cmp.newRelaxed} Halbtag(e) in den Schulferien unter Soll (laut Regel erlaubt, orange)` : ''].filter(Boolean).join(' und ') + '.')
        : h('div.sf-verdict.sf-verdict-good', '✅ Kein Problem – die Besetzung bleibt ausreichend.');

  const apply = (c) => {
    ctx.store.update((d) => {
      for (const iso of applied) { const prev = d.entries?.[st.id]?.[iso] || {}; ((d.entries[st.id] ||= {})[iso] = { ...prev, code: c }); }
    }, `${E.getCode(state, c)?.label || c} eingetragen: ${st.short || st.name} ${D.fmt(from, { short: true })}–${D.fmt(to, { short: true })}`);
    toast(`${applied.length} Tag(e) für ${st.name} eingetragen.`, { type: 'success', action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
  };

  const summary = h('section.card.sf-wi-result',
    h('div.card-head', h('h2', `${st.name}: ${def?.label || code} ${D.fmt(from)} – ${D.fmt(to)}`)),
    verdict,
    h('div.stats',
      statNumber('Betroffene Arbeitstage', applied.length),
      def?.vacation ? statNumber('Urlaubstage verbraucht', vacUsed) : null,
      def?.vacation ? statNumber(`Resturlaub ${year} danach`, accAfter.vacRemaining, { tone: accAfter.vacRemaining < 0 ? 'bad' : 'good', hint: `vorher ${num(accBefore.vacRemaining, 2)}` }) : null,
      statNumber('Neu unterbesetzte Halbtage', cmp.newUnder, { tone: cmp.newUnder ? 'bad' : 'good' })),
    skipped.length ? h('p.muted.sf-small', 'Nicht gezählt: ' + skipped.map((x) => `${D.fmt(x.iso, { short: true })} (${x.why})`).join(', ')) : null,
    applied.length ? h('div.row.sf-wi-actions',
      h('button.btn.btn-primary', { type: 'button', onclick: () => apply(code) }, `Als ${def?.label || code} eintragen`),
      code !== '?' && def?.vacation ? h('button.btn', { type: 'button', onclick: () => apply('?') }, 'Als Urlaubsanfrage (?) eintragen') : null,
      h('button.btn.btn-ghost', { type: 'button', onclick: () => ctx.nav('planer', { m: from.slice(0, 7) }) }, 'Im Planer ansehen')) : null);
  root.append(summary);

  // Tagesvergleich
  const halfCell = (x) => h('div.sf-wi-half',
    h('span.sf-wi-dot.sf-' + STATUS_CLASS[x.before], { title: 'vorher: ' + E.STATUS_LABEL[x.before] }),
    h('span.muted', '→'),
    h('span.sf-wi-dot.sf-' + STATUS_CLASS[x.after], { title: 'nachher: ' + E.STATUS_LABEL[x.after] }),
    h('span.sf-small' + (x.after === 'under' && x.before !== 'under' ? '.danger-text' : ''), E.STATUS_LABEL[x.after]));
  root.append(h('section.card',
    h('h3', 'Tag für Tag'),
    h('div.table-wrap', h('table.table.sf-wi-table',
      h('thead', h('tr', h('th', 'Tag'), h('th', 'Vormittag'), h('th', 'Nachmittag'), h('th', 'Veränderung'))),
      h('tbody', cmp.rows.map((r) => h('tr' + (r.halves.vm.after === 'under' && r.halves.vm.before !== 'under' || r.halves.nm.after === 'under' && r.halves.nm.before !== 'under' ? '.sf-row-under' : ''),
        h('td.nowrap', h('button.sf-link', { type: 'button', onclick: () => dayModal(ctx, r.iso) }, D.fmt(r.iso, { weekday: true }))),
        h('td', halfCell(r.halves.vm)),
        h('td', halfCell(r.halves.nm)),
        h('td', r.changed.length ? h('div.sf-badges', r.changed.map((m) => {
          const x = r.after.metrics[m.id];
          return h('span.status-badge.status-' + x.status, { title: m.label }, `${m.short} ${r.before.metrics[m.id].ist}→${x.ist}${x.soll !== null ? ' / ' + x.soll : ''}`);
        })) : h('span.muted', '–')))))))));

  // Alternativen: gleicher Zeitraum, um ganze Wochen verschoben
  if (applied.length && cmp.newUnder) {
    const alts = [];
    for (const shift of [-21, -14, -7, 7, 14, 21, 28]) {
      const f = D.addDays(from, shift), t = D.addDays(to, shift);
      if (t < today) continue;
      const dd = D.range(f, t);
      const r = applyAbsence(state, st, dd, code);
      if (!r.applied.length) continue;
      const c2 = compareDays(state, r.clone, dd, pid);
      alts.push({ f, t, newUnder: c2.newUnder, noBuf: c2.newNoBuffer, n: r.applied.length });
    }
    alts.sort((a, b) => a.newUnder - b.newUnder || a.noBuf - b.noBuf || Math.abs(D.diffDays(from, a.f)) - Math.abs(D.diffDays(from, b.f)));
    root.append(h('section.card.sf-wi-alts',
      h('h3', 'Bessere Zeiträume? (gleiche Länge, um ganze Wochen verschoben)'),
      alts.length ? h('div.sf-alt-list', alts.slice(0, 5).map((x) => h('button.sf-alt' + (x.newUnder ? '' : '.sf-alt-good'), {
        type: 'button', onclick: () => ctx.setParams({ wf: x.f, wt: x.t }),
      }, h('strong', `${D.fmt(x.f, { short: true })} – ${D.fmt(x.t)}`), h('span', x.newUnder ? `${x.newUnder} Halbtag(e) unterbesetzt` : (x.noBuf ? `ok, ${x.noBuf}× ohne Puffer` : 'ohne Probleme')))))
        : h('p.muted', 'Keine Alternativen gefunden.')));
  }
}
