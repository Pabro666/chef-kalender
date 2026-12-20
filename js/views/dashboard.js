// Übersicht (Startseite): Besetzung heute/morgen, Warnungen, offene Urlaubsanfragen, nächste 14 Tage,
// Jahresstatistik, angeheftete Infos und Monatsnotiz.
import { h, toast, confirmDialog, num, signed } from '../ui/dom.js';
import { statusBadge } from '../ui/common.js';
import * as E from '../core/engine.js';
import * as D from '../core/dates.js';
import { absenceRuns, openEventDialog, openAbsenceDialog, openDay, editDayNote, marksOn, markDot } from './calendar.js';

const HORIZON_DAYS = 56; // Warnungen: nächste 8 Wochen
const UPCOMING_DAYS = 14;
const shortName = (st) => st?.short || st?.name || '?';
const STATUS_SHORT = { under: 'zu wenig', relaxed: 'zu wenig (Ferien, erlaubt)', ok: 'genau besetzt', over: 'Puffer', none: 'kein Bedarf', closed: 'geschlossen' };

let showAllWarnings = false;

export default {
  id: 'uebersicht',
  title: 'Übersicht',
  icon: '🏠',
  render(root, ctx) {
    const state = ctx.state;
    const today = D.today();
    root.classList.add('dash-root');
    root.append(header(ctx, today));

    if (!state.staff.length) {
      root.append(emptyState(ctx));
      return;
    }

    root.append(
      h('div.dash-grid-today', dayCard(ctx, today, 'Heute'), dayCard(ctx, nextNeedDay(ctx, D.addDays(today, 1)), 'Morgen')),
      weekStrip(ctx, today),
      h('div.grid-2.dash-row', warningsCard(ctx, today), requestsCard(ctx, today)),
      h('div.grid-2.dash-row', upcomingCard(ctx, today), infosCard(ctx, today)),
      statsCard(ctx, today));
  },
};

// ---------- Kopf ----------
function header(ctx, today) {
  const hr = new Date().getHours();
  const greet = hr < 11 ? 'Guten Morgen' : hr < 18 ? 'Guten Tag' : 'Guten Abend';
  const name = ctx.state.settings.ownerName && ctx.state.settings.ownerName !== 'Chef' ? ctx.state.settings.ownerName : '';
  return h('div.dash-head',
    h('div',
      h('h1', greet + (name ? ', ' + name : '') + '!'),
      h('p.muted.dash-date', D.fmt(today, { long: true }), ' · KW ', String(D.isoWeek(today)))),
    ctx.state.staff.length ? h('div.dash-quick',
      h('button.btn.btn-primary', { onclick: () => openEventDialog(ctx, null, { date: today, category: 'privat' }) }, '+ Termin'),
      h('button.btn', { onclick: () => openAbsenceDialog(ctx, { from: today, staffId: '' }) }, '+ Abwesenheit'),
      h('button.btn', { title: 'Kurze Info zum heutigen Tag (für alle sichtbar)', onclick: (e) => editDayNote(ctx, today, e.currentTarget) },
        ctx.state.dayNotes?.[today] ? '📝 Tagesinfo heute' : '+ Tagesinfo heute'),
      h('a.btn', { href: '#/planer?m=' + today.slice(0, 7) }, '📅 Planer'),
      h('a.btn', { href: '#/kalender?view=week&d=' + today }, '📆 Diese Woche')) : null);
}

function emptyState(ctx) {
  return h('div.card.dash-empty',
    h('div.dash-empty-icon', '👋'),
    h('h2', 'Willkommen im Chef-Kalender!'),
    h('p', 'Hier siehst du später auf einen Blick, wer heute da ist, wo es knapp wird und welche Urlaubsanfragen offen sind.'),
    h('p', 'Es sind noch keine Mitarbeiter angelegt. Du kannst sie von Hand eintragen oder deine bisherige Excel-Tabelle übernehmen.'),
    h('div.row.dash-empty-actions',
      h('button.btn.btn-primary', { onclick: () => ctx.nav('personal') }, '👥 Mitarbeiter anlegen'),
      h('button.btn', { onclick: () => ctx.nav('einstellungen', { tab: 'daten' }) }, '📥 Excel-Tabelle importieren')));
}

// ---------- Heute / Morgen ----------
/** Nächster Tag mit Soll-Besetzung (höchstens 7 Tage weiter), sonst der Tag selbst */
function nextNeedDay(ctx, iso) {
  let x = iso;
  for (let i = 0; i < 7; i++) {
    const s = E.staffingDay(ctx.state, x, ctx.pharmacyId);
    if (!s.closed && s.status !== 'none') return x;
    x = D.addDays(x, 1);
  }
  return iso;
}

function halfBlock(s, half) {
  const lab = half === 'vm' ? 'Vormittag' : 'Nachmittag';
  const m = s.metrics[half];
  const apo = s.metrics[half === 'vm' ? 'vApo' : 'nApo'];
  const pta = s.metrics[half === 'vm' ? 'vPta' : 'nPta'];
  if (m.status === 'none' && apo.status === 'none' && pta.status === 'none') {
    return h('div.dash-half.status-none', h('div.dash-half-label', lab), h('div.dash-half-big', '–'), h('div.dash-half-sub', 'kein Bedarf'));
  }
  let worst = 'none';
  for (const x of [m, apo, pta]) if ((E.STATUS_ORDER[x.status] ?? 0) > (E.STATUS_ORDER[worst] ?? 0)) worst = x.status;
  const sub = (x, l) => x.status === 'none' ? null : h('span.dash-mini.status-' + x.status, { title: `${l}: Ist ${x.ist} / Soll ${x.soll}` }, `${l} ${x.ist}/${x.soll}`);
  return h('div.dash-half.dash-half-' + worst,
    h('div.dash-half-label', lab),
    h('div.dash-half-big', { title: `Ist ${m.ist} / Soll ${m.soll ?? '–'}` }, h('span', String(m.ist)), h('small', ' / ' + (m.soll ?? '–'))),
    h('div.dash-half-sub', statusBadge(worst, STATUS_SHORT[worst])),
    h('div.dash-half-mini', sub(apo, 'Apo'), sub(pta, 'PTA/PKA')));
}

function dayCard(ctx, iso, label) {
  const state = ctx.state;
  const s = E.staffingDay(state, iso, ctx.pharmacyId);
  const info = E.dayInfo(state, iso);
  const today = D.today();
  const realLabel = label === 'Morgen' && iso !== D.addDays(today, 1) ? `${D.WEEKDAYS_LONG[D.weekday(iso)]} (nächster Öffnungstag)` : label;
  const marks = marksOn(state, iso, ctx.pharmacyId);
  const markOf = new Map(marks.map((x) => [x.staff.id, x.mark]));
  const names = (list) => list.length ? list.map((st) => {
    const mk = markOf.get(st.id);
    return h('span.dash-name', { title: st.name + (mk ? ' · Markierung: ' + (mk.label || '') : '') }, mk ? markDot(mk, st.name) : null, shortName(st));
  }) : h('span.muted', 'niemand');
  const headStatus = s.closed ? h('span.status-badge.status-closed', 'geschlossen') : statusBadge(s.status, STATUS_SHORT[s.status]);
  let body;
  if (s.closed) {
    body = h('div.dash-closed', '🎌 ', info.holidays.map((x) => x.name).join(', ') || 'Feiertag', ' – die Apotheke ist geschlossen.');
  } else if (s.status === 'none') {
    body = h('div.dash-closed', D.weekday(iso) === 6 ? 'Sonntag – kein Bedarf.' : 'An diesem Tag ist keine Besetzung geplant.');
  } else {
    body = h('div',
      h('div.dash-halves', halfBlock(s, 'vm'), halfBlock(s, 'nm')),
      h('div.dash-who',
        h('div', h('strong', 'Da vormittags: '), names(s.present.vm)),
        h('div', h('strong', 'Da nachmittags: '), names(s.present.nm)),
        s.absent.length ? h('div', h('strong', 'Fehlt: '), s.absent.map((a) => h('span.dash-absent', { style: { background: a.status.codeDef?.color, color: a.status.codeDef?.text || '#000' }, title: a.status.codeDef?.label },
          markOf.get(a.staff.id) ? markDot(markOf.get(a.staff.id), a.staff.name) : null, shortName(a.staff), ' · ', a.status.codeDef?.label || a.status.code))) : h('div.muted', 'Niemand fehlt.'),
        s.requests.length ? h('div', h('strong', 'Offene Anfragen: '), s.requests.map((a) => shortName(a.staff)).join(', ')) : null),
      s.riskIfApproved ? h('p.warn', '⚠ Knapp, wenn die offenen Urlaubsanfragen genehmigt werden.') : null);
  }
  const extras = [
    ...info.holidays.filter((x) => !x.closed).map((x) => h('span.tag.tag-' + x.kind, x.name)),
    info.school ? h('span.tag.tag-school', 'Ferien: ' + (info.school.name || '')) : null,
    ...info.duties.map((d) => { const a = E.getStaff(state, d.apoId); return h('span.tag.tag-duty', '🌙 Notdienst' + (a ? ' ' + shortName(a) : '')); }),
    ...info.birthdays.map((b) => h('span.tag.tag-birthday', '🎂 ' + b.name + (b.age ? ` (${b.age})` : ''))),
    ...info.events.map((e) => h('span.tag.tag-event', (e.time ? e.time + ' ' : '') + e.title)),
  ].filter(Boolean);
  const noteBox = info.note ? h('button.dash-daynote', { type: 'button', title: 'Tagesinfo bearbeiten', onclick: (e) => editDayNote(ctx, iso, e.currentTarget) },
    h('span.dash-daynote-ic', { 'aria-hidden': 'true' }, '📝'), h('span.dash-daynote-tx', info.note), h('span.dash-daynote-edit', { 'aria-hidden': 'true' }, '✎')) : null;
  const markLine = marks.length ? h('div.dash-marks', h('strong', 'Markiert: '),
    marks.map((x) => h('span.dash-markpill', { title: `${x.staff.name}: ${x.mark.label || 'Markierung'}` }, markDot(x.mark, x.staff.name), shortName(x.staff), h('small', x.mark.label || '')))) : null;
  return h('section.card.dash-day.dash-day-' + (s.closed ? 'closed' : s.status),
    h('div.card-head',
      h('div', h('h2', realLabel), h('div.muted.dash-sub', D.fmt(iso, { long: true }))),
      headStatus),
    noteBox,
    body,
    markLine,
    extras.length ? h('div.dash-extras', extras) : null,
    h('div.dash-day-foot', h('button.btn.btn-small.btn-ghost', { onclick: () => openDay(ctx, iso) }, 'Details …'),
      info.note ? null : h('button.btn.btn-small.btn-ghost', { title: 'Kurze Info zu diesem Tag', onclick: (e) => editDayNote(ctx, iso, e.currentTarget) }, '+ Tagesinfo'),
      h('a.btn.btn-small.btn-ghost', { href: '#/planer?m=' + iso.slice(0, 7) }, 'Im Planer →')));
}

// ---------- Wochenleiste ----------
function weekStrip(ctx, today) {
  const mo = D.mondayOf(today);
  const cells = [];
  for (let i = 0; i < 6; i++) {
    const iso = D.addDays(mo, i);
    const s = E.staffingDay(ctx.state, iso, ctx.pharmacyId);
    const st = s.closed ? 'closed' : s.status;
    const m = (id) => s.metrics[id].status === 'none' || s.closed ? '–' : `${s.metrics[id].ist}/${s.metrics[id].soll}`;
    const hol = s.holidays.map((x) => x.name).join(', ');
    cells.push(h('a.dash-wcell.status-' + st + (iso === today ? '.is-today' : '') + (iso < today ? '.is-past' : ''), {
      href: '#/kalender?view=week&d=' + iso,
      title: `${D.fmt(iso, { long: true })}: ${E.STATUS_LABEL[st] || ''}${hol ? ' – ' + hol : ''}${s.riskIfApproved ? ' – knapp, wenn Anfragen genehmigt werden' : ''}`,
    }, h('span.dash-wday', D.WEEKDAYS_SHORT[i] + ' ' + D.fmt(iso, { short: true })),
    h('span.dash-wmetrics', s.closed ? (hol || 'geschlossen') : `VM ${m('vm')} · NM ${m('nm')}`),
    s.riskIfApproved ? h('span.dash-wrisk', '⚠') : null));
  }
  return h('section.card.dash-week',
    h('div.card-head', h('h2', `Diese Woche · KW ${D.isoWeek(today)}`), h('a.btn.btn-small.btn-ghost', { href: '#/kalender?view=week&d=' + today }, 'Wochenansicht →')),
    h('div.dash-wstrip', cells),
    h('div.dash-legend', h('span', h('i.dash-ldot.status-under'), 'zu wenig'), h('span', h('i.dash-ldot.status-relaxed'), 'Ferien (erlaubt)'),
      h('span', h('i.dash-ldot.status-ok'), 'gelb = genau besetzt'), h('span', h('i.dash-ldot.status-over'), 'grün = Puffer')));
}

// ---------- Warnungen ----------
const METRIC_SHORT = { vm: 'VM gesamt', nm: 'NM gesamt', vPta: 'VM PTA/PKA', nPta: 'NM PTA/PKA', vApo: 'VM Apotheker', nApo: 'NM Apotheker' };

function warningsCard(ctx, today) {
  const state = ctx.state;
  const to = D.addDays(today, HORIZON_DAYS - 1);
  const r = E.staffingRange(state, today, to, ctx.pharmacyId);
  const under = r.problems.filter((d) => d.status === 'under');
  const risky = r.problems.filter((d) => d.status !== 'under' && d.riskIfApproved);
  const head = h('div.card-head', h('h2', '⚠ Besetzung – nächste 8 Wochen'),
    h('span.muted.dash-sub', `bis ${D.fmt(to)}`));
  if (!under.length && !risky.length) {
    return h('section.card.dash-warn', head, h('div.dash-allgood', h('span.dash-allgood-icon', '✓'),
      h('div', h('strong', 'Alles gut besetzt.'), h('div.muted', `In den nächsten 8 Wochen ist kein Tag unterbesetzt${r.count.relaxed ? ` (${r.count.relaxed} Ferientage mit erlaubter Unterschreitung vormittags)` : ''}.`))));
  }
  const row = (d, risk) => {
    const lacks = Object.entries(d.metrics).filter(([, m]) => m.status === 'under').map(([id, m]) => h('span.dash-lack', { title: `Ist ${m.ist} / Soll ${m.soll}` }, `${METRIC_SHORT[id]} ${m.ist}/${m.soll} (${m.diff})`));
    const cause = d.absent.length ? 'Fehlt: ' + d.absent.map((a) => `${shortName(a.staff)} (${a.status.codeDef?.label || a.status.code})`).join(', ') : 'Niemand abwesend – Wochenplan reicht nicht';
    return h('li', h('a.dash-wrow' + (risk ? '.is-risk' : ''), { href: '#/planer?m=' + d.iso.slice(0, 7), title: 'Im Planer öffnen' },
      h('span.dash-wdate', D.fmt(d.iso, { weekday: true })),
      risk ? h('span.status-badge.status-relaxed', 'knapp') : statusBadge('under', 'zu wenig'),
      h('span.dash-wbody',
        risk ? h('span', 'Knapp, wenn Anfragen genehmigt werden: ', d.requests.map((a) => shortName(a.staff)).join(', ')) : h('span.dash-lacks', lacks),
        h('small.muted', risk ? '' : cause))));
  };
  const LIMIT = 8;
  const list = [...under.map((d) => [d, false]), ...risky.map((d) => [d, true])].sort((a, b) => a[0].iso.localeCompare(b[0].iso));
  const shown = showAllWarnings ? list : list.slice(0, LIMIT);
  return h('section.card.dash-warn', head,
    h('div.stats.dash-warn-stats',
      h('div.stat' + (under.length ? '.stat-bad' : '.stat-good'), h('div.stat-value', String(under.length)), h('div.stat-label', 'Tage unterbesetzt')),
      h('div.stat' + (risky.length ? '.stat-warn' : ''), h('div.stat-value', String(risky.length)), h('div.stat-label', 'knapp bei Genehmigung'))),
    h('ul.dash-wlist', shown.map(([d, risk]) => row(d, risk))),
    list.length > LIMIT ? h('button.btn.btn-small.btn-ghost', { onclick: () => { showAllWarnings = !showAllWarnings; ctx.refresh(); } },
      showAllWarnings ? 'Weniger anzeigen' : `Alle ${list.length} anzeigen`) : null);
}

// ---------- Urlaubsanfragen ----------
function requestsCard(ctx, today) {
  const state = ctx.state;
  const people = E.staffList(state, { pharmacyId: ctx.pharmacyId, includeInactive: false });
  const runs = [];
  for (const st of people) runs.push(...absenceRuns(state, st, today, D.addDays(today, 800), (def) => !!def?.request));
  runs.sort((a, b) => a.start.localeCompare(b.start));
  const head = h('div.card-head', h('h2', '✉ Offene Urlaubsanfragen'), runs.length ? h('span.pill', String(runs.length)) : null);
  if (!runs.length) {
    return h('section.card.dash-req', head, h('p.muted', 'Keine offenen Anfragen. Anfragen trägst du im Planer mit dem Kürzel „?“ ein.'));
  }
  return h('section.card.dash-req', head, h('ul.dash-rlist', runs.map((r) => requestRow(ctx, r))));
}

function requestRow(ctx, r) {
  const state = ctx.state;
  const st = r.staff;
  const y = D.ymd(r.start).y;
  const acc = E.accounts(state, st, y);
  // Was passiert bei Genehmigung? Zustand mit 'u' statt '?' durchrechnen.
  const patched = { ...state, entries: { ...state.entries, [st.id]: { ...(state.entries[st.id] || {}) } } };
  for (const iso of r.days) patched.entries[st.id][iso] = { ...patched.entries[st.id][iso], code: 'u' };
  const bad = r.days.filter((iso) => E.staffingDay(patched, iso, ctx.pharmacyId).status === 'under');
  const approve = () => {
    ctx.store.update((dr) => {
      for (const iso of r.days) { const e = dr.entries[st.id]?.[iso]; if (e && E.getCode(state, e.code)?.request) e.code = 'u'; }
    }, `Urlaub genehmigt: ${st.name} ${D.fmt(r.start, { short: true })}–${D.fmt(r.end, { short: true })}`);
    toast(`Urlaub für ${st.name} genehmigt.`, { type: 'success', action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
  };
  const reject = async () => {
    const ok = await confirmDialog(`Urlaubsanfrage von ${st.name} (${D.fmt(r.start)}–${D.fmt(r.end)}) ablehnen? Die Einträge werden gelöscht.`, { title: 'Anfrage ablehnen', ok: 'Ablehnen', danger: true });
    if (!ok) return;
    ctx.store.update((dr) => {
      const ent = dr.entries[st.id] || {};
      for (const iso of r.days) {
        const e = ent[iso];
        if (!e || !E.getCode(state, e.code)?.request) continue;
        if (e.hours || e.note) delete e.code; else delete ent[iso];
      }
    }, `Urlaubsanfrage abgelehnt: ${st.name}`);
    toast(`Anfrage von ${st.name} abgelehnt.`, { action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
  };
  const remaining = acc.vacRemaining - r.value;
  return h('li.dash-rrow' + (bad.length ? '.is-bad' : ''),
    h('div.dash-rmain',
      h('div', h('strong', st.name), ' · ', r.start === r.end ? D.fmt(r.start, { weekday: true }) : `${D.fmt(r.start, { weekday: true })} – ${D.fmt(r.end, { weekday: true })}`),
      h('div.muted.dash-sub', `${num(r.value)} Urlaubstag${r.value === 1 ? '' : 'e'} · Resturlaub ${y} danach: `, h('span' + (remaining < 0 ? '.danger-text' : ''), num(remaining))),
      bad.length ? h('div.warn', `⚠ Genehmigung führt zu Unterbesetzung am ${bad.slice(0, 4).map((x) => D.fmt(x, { short: true })).join(', ')}${bad.length > 4 ? ' …' : ''}`)
        : h('div.dash-rok', '✓ Besetzung bleibt ausreichend')),
    h('div.dash-ractions',
      h('button.btn.btn-small' + (bad.length ? '' : '.btn-primary'), { onclick: approve, title: 'Als Urlaub (u) eintragen' }, '✓ Genehmigen'),
      h('button.btn.btn-small.btn-ghost', { onclick: reject, title: 'Einträge löschen' }, '✕ Ablehnen')));
}

// ---------- Nächste 14 Tage ----------
function upcomingCard(ctx, today) {
  const state = ctx.state;
  const to = D.addDays(today, UPCOMING_DAYS - 1);
  const seenMulti = new Set();
  const items = E.upcoming(state, today, UPCOMING_DAYS)
    .filter((x) => !(x.type === 'event' && ctx.pharmacyId !== 'all' && x.item.pharmacyId && x.item.pharmacyId !== ctx.pharmacyId))
    .filter((x) => {
      // mehrtägige (nicht wiederkehrende) Termine nur einmal zeigen
      if (x.type !== 'event' || !x.item.endDate || (x.item.repeat && x.item.repeat !== 'none')) return true;
      if (seenMulti.has(x.item.id)) return false;
      seenMulti.add(x.item.id);
      x.title += ` (bis ${D.fmt(x.item.endDate, { short: true })})`;
      return true;
    });
  for (const f of state.schoolHolidays || []) {
    if (f.start && f.start >= today && f.start <= to) items.push({ iso: f.start, type: 'school', title: 'Ferienbeginn: ' + (f.name || 'Schulferien'), item: f });
    if (f.end && f.end >= today && f.end <= to) items.push({ iso: f.end, type: 'schoolEnd', title: 'Letzter Ferientag: ' + (f.name || 'Schulferien'), item: f });
  }
  for (const iso of D.range(today, to)) {
    const t = state.dayNotes?.[iso];
    if (t) items.push({ iso, type: 'note', title: t, item: null });
  }
  const order = { note: -1, holiday: 0, school: 1, schoolEnd: 1, duty: 2, birthday: 3, event: 4 };
  items.sort((a, b) => a.iso.localeCompare(b.iso) || order[a.type] - order[b.type] || String(a.item?.time || '').localeCompare(String(b.item?.time || '')));
  const icon = { holiday: '🎌', school: '🎒', schoolEnd: '🎒', duty: '🌙', birthday: '🎂', event: '📌', note: '📝' };
  const rows = items.map((x) => {
    let sub = '';
    if (x.type === 'birthday') sub = x.item.wishes ? '💐 Wunsch: ' + x.item.wishes : (x.item.kind === 'personal' ? 'Mitarbeiter' : x.item.note || '');
    if (x.type === 'duty') {
      const t = (state.settings.dutyTypes || []).find((d) => d.id === x.item.typeId);
      sub = [t?.label, E.getStaff(state, x.item.apoId)?.name, E.getStaff(state, x.item.ptaId)?.name].filter(Boolean).join(' · ');
    }
    if (x.type === 'event') sub = [x.item.time ? x.item.time + (x.item.endTime ? '–' + x.item.endTime : '') + ' Uhr' : '', x.item.note].filter(Boolean).join(' · ');
    if (x.type === 'holiday') sub = x.item.kind === 'gesetzlich' ? 'gesetzlicher Feiertag' : 'Brauchtum';
    if (x.type === 'note') sub = 'Tagesinfo';
    const rel = x.iso === today ? 'heute' : x.iso === D.addDays(today, 1) ? 'morgen' : `in ${D.diffDays(today, x.iso)} Tagen`;
    const content = [h('span.dash-uicon', icon[x.type]),
      h('span.dash-udate', D.WEEKDAYS_SHORT[D.weekday(x.iso)] + ' ' + D.fmt(x.iso, { short: true }), h('small', rel)),
      h('span.dash-ubody', h('strong', (x.item?.private ? '🔒 ' : '') + x.title), sub ? h('small', sub) : null)];
    return h('li.dash-u-' + x.type + (x.type === 'birthday' && x.item.wishes ? '.has-wish' : ''),
      x.type === 'event' ? h('button.dash-urow', { type: 'button', onclick: () => openEventDialog(ctx, x.item, { date: x.iso }) }, content)
        : x.type === 'note' ? h('button.dash-urow', { type: 'button', title: 'Tagesinfo bearbeiten', onclick: (e) => editDayNote(ctx, x.iso, e.currentTarget) }, content)
        : h('a.dash-urow', { href: '#/kalender?view=month&d=' + x.iso }, content));
  });
  return h('section.card.dash-upcoming',
    h('div.card-head', h('h2', '📅 Nächste 14 Tage'), h('a.btn.btn-small.btn-ghost', { href: '#/kalender?view=agenda&d=' + today }, 'Alle Termine →')),
    rows.length ? h('ul.dash-ulist', rows) : h('p.muted', 'In den nächsten 14 Tagen steht nichts Besonderes an.'));
}

// ---------- Infos & Monatsnotiz ----------
function infosCard(ctx, today) {
  const state = ctx.state;
  const ym = today.slice(0, 7);
  const list = (state.infos || []).filter((i) => (i.pinned && (!i.to || i.to >= today)) || ((i.from || i.to) && D.within(today, i.from, i.to)));
  const seen = new Set();
  const infos = list.filter((i) => !seen.has(i.id) && seen.add(i.id));
  const note = h('textarea.input.dash-note', {
    'aria-label': 'Monatsnotiz', placeholder: 'Notizen für ' + D.MONTHS[D.ymd(today).m - 1] + ' …', rows: 4,
    onchange: (e) => {
      const v = e.target.value;
      if ((state.monthNotes?.[ym] || '') === v) return;
      ctx.store.update((dr) => { dr.monthNotes ||= {}; if (v.trim()) dr.monthNotes[ym] = v; else delete dr.monthNotes[ym]; }, 'Monatsnotiz geändert');
      toast('Monatsnotiz gespeichert.', { type: 'success', timeout: 1500 });
    },
  }, state.monthNotes?.[ym] || '');
  return h('section.card.dash-infos',
    h('div.card-head', h('h2', '📌 Infos & Notizen')),
    infos.length ? h('ul.dash-ilist', infos.map((i) => h('li' + (i.pinned ? '.is-pinned' : ''),
      h('span.dash-iicon', i.confidential ? '🔒' : i.pinned ? '📌' : 'ℹ️'),
      h('span', i.text, (i.from || i.to) ? h('small.muted', ` (${i.from ? 'ab ' + D.fmt(i.from) : ''}${i.from && i.to ? ' ' : ''}${i.to ? 'bis ' + D.fmt(i.to) : ''})`) : null,
        i.staffId && E.getStaff(state, i.staffId) ? h('small.muted', ' · ' + E.getStaff(state, i.staffId).name) : null))))
      : h('p.muted', 'Keine angehefteten Infos.'),
    h('label.field.dash-notefield', h('span.field-label', `Monatsnotiz ${D.MONTHS[D.ymd(today).m - 1]} ${D.ymd(today).y}`), note,
      h('small.field-hint', 'Wird automatisch gespeichert, sobald du das Feld verlässt.')));
}

// ---------- Jahresstatistik ----------
function statsCard(ctx, today) {
  const state = ctx.state;
  const year = ctx.year;
  const people = E.staffList(state, { pharmacyId: ctx.pharmacyId, year });
  const rows = people.map((st) => ({ st, a: E.accounts(state, st, year) }));
  const sum = (k) => rows.reduce((s, r) => s + (Number(r.a[k]) || 0), 0);
  const tot = { taken: sum('vacTaken'), planned: sum('vacPlanned'), rem: sum('vacRemaining'), req: sum('vacRequested'), sick: sum('sick'), ot: sum('overtime'), avail: sum('vacAvailable') };
  const asOfNote = D.ymd(today).y === year ? `Stand heute (${D.fmt(today)})` : D.ymd(today).y > year ? 'abgeschlossenes Jahr' : 'Planung (Jahr liegt in der Zukunft)';
  return h('section.card.dash-stats',
    h('div.card-head', h('div', h('h2', `📊 Jahresstatistik ${year}`), h('div.muted.dash-sub', asOfNote)), h('a.btn.btn-small.btn-ghost', { href: '#/konten' }, 'Urlaub & Konten →')),
    h('div.stats',
      h('div.stat', h('div.stat-value', num(tot.taken)), h('div.stat-label', 'Urlaubstage genommen')),
      h('div.stat', h('div.stat-value', num(tot.planned)), h('div.stat-label', 'Urlaubstage geplant')),
      h('div.stat' + (tot.rem < 0 ? '.stat-bad' : '.stat-good'), h('div.stat-value', num(tot.rem)), h('div.stat-label', `Resturlaub (von ${num(tot.avail)})`)),
      tot.req ? h('div.stat.stat-warn', h('div.stat-value', num(tot.req)), h('div.stat-label', 'Tage angefragt')) : null,
      h('div.stat' + (tot.sick ? '.stat-warn' : ''), h('div.stat-value', num(tot.sick)), h('div.stat-label', 'Krankheitstage')),
      h('div.stat' + (tot.ot < 0 ? '.stat-bad' : ''), h('div.stat-value', signed(tot.ot)), h('div.stat-label', 'Überstunden-Saldo (Std.)'))),
    h('div.table-wrap.dash-table', h('table.table',
      h('thead', h('tr', h('th', 'Mitarbeiter'), h('th.num', 'Anspruch'), h('th.num', 'genommen'), h('th.num', 'geplant'), h('th.num', 'übrig'), h('th.num', 'Anfragen'), h('th.num', 'krank'), h('th.num', 'Überstunden'))),
      h('tbody', rows.map(({ st, a }) => h('tr',
        h('td', h('a.dash-plink', { href: '#/konten?staff=' + st.id }, st.color ? h('i.person-dot', { style: { background: st.color } }) : null, ' ', st.name), h('small.muted', ' ' + (E.getRole(state, st.roleId)?.short || ''))),
        h('td.num', num(a.vacAvailable), a.carryOver ? h('small.muted', { title: 'davon Resturlaub Vorjahr' }, ` (+${num(a.carryOver)})`) : null),
        h('td.num', num(a.vacTaken)),
        h('td.num', num(a.vacPlanned)),
        h('td.num' + (a.vacRemaining < 0 ? '.danger-text' : ''), h('strong', num(a.vacRemaining))),
        h('td.num', a.vacRequested ? h('span.warn', num(a.vacRequested)) : '–'),
        h('td.num', a.sick ? num(a.sick) : '–'),
        h('td.num' + (a.overtime < 0 ? '.danger-text' : ''), a.overtime ? signed(a.overtime) : '–')))),
      h('tfoot', h('tr', h('th', 'Summe'), h('th.num', num(tot.avail)), h('th.num', num(tot.taken)), h('th.num', num(tot.planned)), h('th.num', num(tot.rem)), h('th.num', num(tot.req)), h('th.num', num(tot.sick)), h('th.num', signed(tot.ot)))))));
}
