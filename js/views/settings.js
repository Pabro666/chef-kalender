// Einstellungen: Startseite mit Kachel-Menü + Suche, danach die Bereiche
// Legende (alle Zeichen & Farben), Allgemein, Darstellung & Programmfarben, Kalenderfarben, Kürzel & Farben, Markierungsfarben,
// Passwort & Sicherheit, Apotheken, Feiertage & Brauchtum, Daten & Sicherung, Über.
import { h, modal, confirmDialog, toast, field, input, select, checkbox, download, pickFile, num } from '../ui/dom.js';
import { codeChip } from '../ui/common.js';
import { chooseDataFolder } from './folder.js';
import * as D from '../core/dates.js';
import * as E from '../core/engine.js';
import { uid, DEFAULT_TARGETS, DEFAULT_CODES, DEFAULT_MARK_COLORS, THEME_PRESETS, CALENDAR_COLOR_VARS, STATUS_COLOR_VARS } from '../core/model.js';
import { STATES, LEGAL_HOLIDAYS, DEFAULT_CUSTOM_DAYS, ruleDate } from '../core/holidays.js';

export const APP_VERSION = '1.0.0';

/**
 * Bereiche der Einstellungen. keywords: Suchbegriffe für das Suchfeld der Startseite.
 * status(ctx): kurzer aktueller Stand für die Kachel (String oder Node).
 */
const SECTIONS = [
  { id: 'legende', icon: '📖', title: 'Legende – alle Zeichen & Farben', featured: true,
    desc: 'Was bedeutet welche Farbe, welches Kürzel, welches Symbol? Alles auf einen Blick – Farben und Bezeichnungen direkt anpassen, Legende drucken.',
    keywords: 'legende zeichen symbol symbole farbe farben kürzel bedeutung erklärung ampel markierung kalender feiertag drucken übersicht icon emoji',
    status: (c) => { const n = legendCustomCount(c.state); return `${c.state.codes.length} Kürzel · ${n ? `${n} ${n === 1 ? 'Farbe' : 'Farben'} angepasst` : 'alles Standard'}`; } },
  { id: 'allgemein', icon: '⚙️', title: 'Allgemein', desc: 'Name, Bundesland, Standard-Jahr, Urlaubs-Rundung und Besetzungsregeln.',
    keywords: 'name chef bundesland jahr rundung urlaub anspruch besetzung regeln ampel feiertag geschlossen schulferien anfrage notdienst überstunden halb',
    status: (c) => `${STATES[c.state.settings.state] || c.state.settings.state || '–'} · Jahr ${c.state.settings.year || c.year}` },
  { id: 'darstellung', icon: '🖌️', title: 'Darstellung & Programmfarben', desc: 'Hell oder dunkel, Farbvorlagen, Haupt- und Akzentfarbe, Schriftgröße, Dichte.',
    keywords: 'design farbe farben programm hell dunkel dark modus automatisch vorlage theme hauptfarbe akzent gold navy schrift schriftgröße größe zoom dichte kompakt aussehen',
    status: (c) => { const a = appearance(c.state); const p = THEME_PRESETS[a.preset] || THEME_PRESETS.navy; return `${(a.primary || a.accent) ? 'Eigene Farben' : p.label} · ${THEME_LABEL[c.state.settings.theme || 'auto']} · ${Math.round((Number(a.fontScale) || 1) * 100)}\u00a0%`; } },
  { id: 'kalenderfarben', icon: '🗓️', title: 'Kalenderfarben', desc: 'Farben für Feiertage, Termine, Geburtstage, Ferien, Notdienst, heute … und die Ampel.',
    keywords: 'farbe farben kalender feiertag brauchtum termin geburtstag schulferien ferien notdienst sonntag heute woche überstunden minusstunden tagesinfo ampel rot gelb grün orange besetzung',
    status: (c) => { const n = customColorCount(c.state); return n ? `${n} ${n === 1 ? 'Farbe' : 'Farben'} angepasst` : 'Standardfarben (wie Excel)'; } },
  { id: 'kuerzel', icon: '🎨', title: 'Kürzel & Farben', desc: 'Kürzel für den Planer (u, k, uv …): Bezeichnung, Farben, Wirkung, eigene Kürzel.',
    keywords: 'kürzel code codes legende urlaub krank schule fortbildung frei farbe farben planer eigene wirkung',
    status: (c) => { const own = c.state.codes.filter((x) => !x.system).length; return `${c.state.codes.length} Kürzel · ${own} eigene`; } },
  { id: 'markierungen', icon: '🖍️', title: 'Markierungsfarben', desc: 'Die 6 Farben, mit denen du Person + Tag im Planer hervorhebst – mit eigenen Bezeichnungen.',
    keywords: 'markierung markieren markierungen farbe farben hervorheben besonders wichtig achtung hinweis erledigt info planer person tag sechs 6',
    status: (c) => h('span.set-tile-swatches', markColors(c.state).map((m) => h('i', { style: { background: m.color }, title: m.label }))) },
  { id: 'sicherheit', icon: '🔐', title: 'Passwort & Sicherheit', desc: 'Passwortschutz mit Verschlüsselung, Nur-Lesen-Zugang, automatische Sperre.',
    keywords: 'passwort kennwort sicherheit schutz sperre sperren verschlüsselung verschlüsseln aes wiederherstellung code lesen nur-lesen mitarbeiter zugang automatisch datenschutz',
    status: (c) => { const sec = c.store.security; if (!secAvailable(sec)) return 'Wird geladen …'; return safe(() => sec.isEnabled()) ? '🔒 Passwortschutz an' : '⚠ Passwortschutz aus'; },
    tone: (c) => { const sec = c.store.security; return secAvailable(sec) && !safe(() => sec.isEnabled()) ? 'warn' : ''; } },
  { id: 'apotheken', icon: '🏥', title: 'Apotheken', desc: 'Haupt- und Filialapotheken, Kürzel und Farben.',
    keywords: 'apotheke apotheken filiale haupt name kürzel farbe mehrere standort',
    status: (c) => { const n = c.state.pharmacies.length; return `${n} ${n === 1 ? 'Apotheke' : 'Apotheken'}`; } },
  { id: 'feiertage', icon: '🎉', title: 'Feiertage & Brauchtum', desc: 'Gesetzliche Feiertage ein/aus, Karneval, Heiligabend, Betriebsferien …',
    keywords: 'feiertag feiertage brauchtum karneval rosenmontag heiligabend silvester ostern betriebsausflug geschlossen bundesland besondere tage',
    status: (c) => { const off = (c.state.settings.disabledHolidays || []).length; const cd = (c.state.settings.customDays || DEFAULT_CUSTOM_DAYS).filter((x) => x.active !== false).length; return `${cd} Brauchtumstage${off ? ` · ${off} Feiertag${off === 1 ? '' : 'e'} aus` : ''}`; } },
  { id: 'daten', icon: '💾', title: 'Daten & Sicherung', desc: 'Sicherung herunterladen und einspielen, Excel-Import, Sicherungsdatei, Tagessicherungen.',
    keywords: 'daten sicherung backup export import excel datei speicher onedrive usb wiederherstellen demo löschen zurücksetzen',
    status: (c) => { const last = c.state.settings.lastBackupAt; if (!last) return '⚠ Noch keine Sicherung'; const d = D.diffDays(last.slice(0, 10), D.today()); return d === 0 ? 'Letzte Sicherung heute' : `Letzte Sicherung vor ${d} ${d === 1 ? 'Tag' : 'Tagen'}`; },
    tone: (c) => { const last = c.state.settings.lastBackupAt; return !last || D.diffDays(last.slice(0, 10), D.today()) > 14 ? 'warn' : ''; } },
  { id: 'ueber', icon: 'ℹ️', title: 'Über', desc: 'Version, Datenschutz, Trennung von deinen anderen Apps, Tastenkürzel.',
    keywords: 'über version info datenschutz app installieren edge kalender qm getrennt tastenkürzel hilfe',
    status: () => `Version ${APP_VERSION}` },
];

const RENDERERS = {
  legende: (r, c) => renderLegend(r, c),
  allgemein: (r, c) => renderGeneral(r, c),
  darstellung: (r, c) => renderAppearance(r, c),
  kalenderfarben: (r, c) => renderCalendarColors(r, c),
  kuerzel: (r, c) => renderCodes(r, c),
  markierungen: (r, c) => renderMarkColors(r, c),
  sicherheit: (r, c) => renderSecurity(r, c),
  apotheken: (r, c) => renderPharmacies(r, c),
  feiertage: (r, c) => renderHolidays(r, c),
  daten: (r, c) => renderData(r, c),
  ueber: (r, c) => renderAbout(r, c),
};

const THEME_LABEL = { light: 'Hell', dark: 'Dunkel', auto: 'Automatisch' };

let searchText = ''; // bleibt erhalten, solange die Seite offen ist

export default {
  id: 'einstellungen',
  title: 'Einstellungen',
  icon: '⚙️',
  render(root, ctx) {
    liveClear(); // evtl. übrig gebliebene Live-Vorschau-Farben entfernen
    const sec = SECTIONS.find((s) => s.id === ctx.params.tab);
    if (!sec) { renderHome(root, ctx); return; }
    renderSection(root, ctx, sec);
  },
};

// ---------- Startseite: Kachel-Menü + Suche ----------
function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss'); }

function sectionMatches(sec, q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = norm(`${sec.title} ${sec.desc} ${sec.keywords}`);
  return words.every((w) => hay.includes(w));
}

function renderHome(root, ctx) {
  const readOnly = isReadOnly(ctx);
  const tiles = SECTIONS.map((sec) => {
    let status = '';
    try { status = sec.status(ctx); } catch { status = ''; }
    const tone = sec.tone ? safe(() => sec.tone(ctx)) : '';
    return h('a.set-tile' + (sec.featured ? '.set-tile-featured' : '') + (tone ? '.set-tile-' + tone : ''), { href: '#/einstellungen?tab=' + sec.id, dataset: { id: sec.id } },
      h('span.set-tile-icon', { 'aria-hidden': 'true' }, sec.icon),
      h('span.set-tile-text',
        h('strong.set-tile-title', sec.title),
        h('span.set-tile-desc', sec.desc),
        h('span.set-tile-status', status)),
      h('span.set-tile-arrow', { 'aria-hidden': 'true' }, '›'));
  });
  const grid = h('div.set-tiles', tiles);
  const empty = h('div.empty-hint.set-noresult.hidden', h('p', 'Keine passende Einstellung gefunden.'), h('p.muted', 'Versuch es z.B. mit „Passwort“, „Farbe“, „Urlaub“, „Feiertag“ oder „Sicherung“.'));
  const count = h('span.set-search-count', { 'aria-live': 'polite' });
  const search = h('input.input.set-search', { type: 'search', placeholder: 'Einstellung suchen …  (z.B. Passwort, Farbe, Urlaub)', 'aria-label': 'Einstellung suchen', value: searchText, autocomplete: 'off' });
  const apply = () => {
    searchText = search.value;
    let n = 0;
    tiles.forEach((t, i) => { const ok = sectionMatches(SECTIONS[i], search.value); t.classList.toggle('hidden', !ok); if (ok) n++; });
    empty.classList.toggle('hidden', n > 0);
    count.textContent = search.value.trim() ? `${n} ${n === 1 ? 'Bereich' : 'Bereiche'}` : '';
  };
  search.addEventListener('input', apply);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const first = tiles.find((t) => !t.classList.contains('hidden')); if (first) { e.preventDefault(); location.hash = first.getAttribute('href'); } }
    if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = ''; apply(); }
  });
  apply();
  root.append(
    h('div.set-home',
      h('div.page-title.set-home-title', h('h1', 'Einstellungen'), h('span.muted', 'Hier passt du den Chef-Kalender an dich an.')),
      readOnly ? readOnlyBanner() : null,
      h('div.set-search-wrap', h('span.set-search-icon', { 'aria-hidden': 'true' }, '🔍'), search, count),
      grid,
      empty));
  if (searchText) setTimeout(() => search.focus(), 0);
}

// ---------- Bereichsseite mit Unternavigation ----------
function renderSection(root, ctx, sec) {
  const readOnly = isReadOnly(ctx);
  const subnav = h('nav.set-subnav', { 'aria-label': 'Bereiche der Einstellungen' },
    h('a.set-subnav-home', { href: '#/einstellungen' }, '← Alle Einstellungen'),
    h('ul', SECTIONS.map((s) => h('li', h('a' + (s.id === sec.id ? '.active' : ''), { href: '#/einstellungen?tab=' + s.id, 'aria-current': s.id === sec.id ? 'page' : null },
      h('span.set-subnav-icon', { 'aria-hidden': 'true' }, s.icon), h('span', s.title))))));
  const content = h('div.set-body');
  const head = h('div.set-section-head',
    h('a.set-back', { href: '#/einstellungen' }, '← Alle Einstellungen'),
    h('div.page-title', h('h1', h('span.set-h1-icon', { 'aria-hidden': 'true' }, sec.icon), ' ', sec.title)),
    h('p.set-explain.set-section-desc', sec.desc));
  // Auf dem Handy: Bereichswahl als Auswahlliste
  const mobileSel = select(SECTIONS.map((s) => ({ value: s.id, label: `${s.icon} ${s.title}` })), sec.id, {
    class: 'set-mobile-nav', 'aria-label': 'Bereich wählen', onchange: (e) => { location.hash = '#/einstellungen?tab=' + e.target.value; },
  });
  const main = h('div.set-main', head, mobileSel, content);
  root.append(h('div.set-layout', subnav, main));
  if (readOnly && sec.id !== 'sicherheit' && sec.id !== 'ueber' && sec.id !== 'legende') { // Legende: Suche/Drucken bleiben bedienbar, Editoren sperrt sie selbst
    content.append(readOnlyBanner());
    const fs = h('fieldset.set-fieldset', { disabled: true });
    content.append(fs);
    RENDERERS[sec.id](fs, ctx);
  } else {
    RENDERERS[sec.id](content, ctx);
  }
}

function readOnlyBanner() {
  return h('div.set-readonly', { role: 'note' }, h('strong', '👁 Nur-Lesen-Modus'), ' – du bist mit dem Nur-Lesen-Passwort angemeldet. Einstellungen können nur mit dem Haupt-Passwort geändert werden.');
}

function safe(fn, fallback = null) { try { return fn(); } catch { return fallback; } }
function secAvailable(sec) { return !!(sec && typeof sec.isEnabled === 'function'); }
function isReadOnly(ctx) { const sec = ctx.store.security; return !!(secAvailable(sec) && typeof sec.isReadOnly === 'function' && safe(() => sec.isReadOnly())); }

function appearance(state) { return { preset: 'navy', primary: '', accent: '', fontScale: 1, density: 'normal', calendarColors: {}, statusColors: {}, ...(state.settings.appearance || {}) }; }
function markColors(state) { const m = state.settings.markColors; return Array.isArray(m) && m.length === 6 ? m : DEFAULT_MARK_COLORS; }
function customColorCount(state) { const a = appearance(state); return Object.keys(a.calendarColors || {}).length + Object.keys(a.statusColors || {}).length; }

// ---------- Live-Vorschau (CSS-Variablen direkt am <html>, bis gespeichert wird) ----------
const liveProps = new Set();
function liveSet(prop, value) { document.documentElement.style.setProperty(prop, value); liveProps.add(prop); }
function liveClear() { for (const p of liveProps) document.documentElement.style.removeProperty(p); liveProps.clear(); }

/** Speichert eine Darstellungs-Änderung und entfernt danach die Live-Vorschau (applyTheme übernimmt). */
function saveAppearance(ctx, fn, label) {
  try { ctx.store.update((s) => { s.settings.appearance = { ...appearance(s), ...(s.settings.appearance || {}) }; fn(s.settings.appearance, s); }, label); } finally { liveClear(); }
}

function hexToRgb(x) { const f = x.replace('#', ''); const g = f.length === 3 ? f.split('').map((c) => c + c).join('') : f.slice(0, 6); return [0, 2, 4].map((i) => parseInt(g.slice(i, i + 2), 16)); }
function rgbToHex(r) { return '#' + r.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join(''); }
function mixHex(a, b, t) { const x = hexToRgb(a), y = hexToRgb(b); return rgbToHex(x.map((v, i) => v + (y[i] - v) * t)); }
/** Beliebige CSS-Farbangabe (#abc, #aabbcc, rgb(…)) → #rrggbb oder null */
function toHex(v) {
  const s = String(v || '').trim();
  if (/^#[0-9a-f]{3}$/i.test(s)) return '#' + s.slice(1).split('').map((c) => c + c).join('').toLowerCase();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) return s.slice(0, 7).toLowerCase();
  const m = s.match(/^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
  return m ? rgbToHex([+m[1], +m[2], +m[3]]) : null;
}
/** Programmfarben so ableiten wie app.js applyTheme() */
function livePrimary(c) { liveSet('--navy', c); liveSet('--navy-2', mixHex(c, '#ffffff', 0.12)); liveSet('--navy-3', mixHex(c, '#ffffff', 0.25)); document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c); }
function liveAccent(c) { liveSet('--gold', c); liveSet('--gold-soft', mixHex(c, '#ffffff', 0.72)); }

/** Standardwert einer CSS-Variable (ohne Anpassungen aus den Einstellungen, passend zu hell/dunkel) */
function defaultVar(prop) {
  const tag = document.getElementById('theme-vars');
  const inline = document.documentElement.style.getPropertyValue(prop);
  if (inline) document.documentElement.style.removeProperty(prop);
  if (tag) tag.disabled = true;
  const v = getComputedStyle(document.documentElement).getPropertyValue(prop);
  if (tag) tag.disabled = false;
  if (inline) document.documentElement.style.setProperty(prop, inline);
  return toHex(v) || '#cccccc';
}
function currentVar(prop) { return toHex(getComputedStyle(document.documentElement).getPropertyValue(prop)) || defaultVar(prop); }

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
        themeBtns,
        h('p.set-explain.set-more', 'Farbvorlagen, eigene Programmfarben, Schriftgröße: ', h('a', { href: '#/einstellungen?tab=darstellung' }, 'Darstellung & Programmfarben →'), ' · ', h('a', { href: '#/einstellungen?tab=kalenderfarben' }, 'Kalenderfarben →')))),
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

async function exportNow(ctx) {
  const sec = ctx.store.security;
  let encrypted = false;
  if (secAvailable(sec) && safe(() => sec.isEnabled())) {
    // Bei aktivem Passwortschutz: verschlüsselt (empfohlen) oder unverschlüsselt?
    const choice = await modal({
      title: 'Sicherung herunterladen',
      body: h('div.stack',
        h('p', 'Dein Chef-Kalender ist mit einem Passwort geschützt. Wie soll die Sicherungsdatei gespeichert werden?'),
        h('ul.set-list',
          h('li', h('strong', 'Verschlüsselt (empfohlen): '), 'Die Datei ist ohne dein Passwort (oder den Wiederherstellungscode) nicht lesbar – ideal für OneDrive oder einen USB-Stick.'),
          h('li', h('strong', 'Unverschlüsselt: '), 'Jeder, der die Datei bekommt, kann alles lesen – auch Krankheitstage. Nur verwenden, wenn es wirklich nötig ist.'))),
      actions: [
        { label: 'Abbrechen', kind: 'ghost', value: null },
        { label: '⚠ Unverschlüsselt', value: 'plain' },
        { label: '🔒 Verschlüsselt (empfohlen)', kind: 'primary', value: 'enc' },
      ],
    });
    if (!choice) return;
    encrypted = choice === 'enc';
  }
  let text;
  try {
    // Neue Signatur: exportJSON({encrypted}) – evtl. asynchron. Alte Signatur ignoriert das Argument.
    const fn = typeof ctx.store.exportJSONAsync === 'function' ? ctx.store.exportJSONAsync : ctx.store.exportJSON;
    text = await fn({ encrypted });
  } catch (e) {
    console.error(e);
    toast('Sicherung fehlgeschlagen: ' + (e?.message || e), { type: 'error', timeout: 6000 });
    return;
  }
  const isEnc = encrypted && (typeof ctx.store.isEncryptedBackup === 'function' ? !!safe(() => ctx.store.isEncryptedBackup(text)) : !/"state"\s*:/.test(String(text).slice(0, 400)));
  download(`chef-kalender-${D.today()}${isEnc ? '-verschluesselt' : ''}.json`, text);
  ctx.store.markBackupDone();
  toast(isEnc ? 'Verschlüsselte Sicherung heruntergeladen. Zum Einspielen brauchst du dein Passwort oder den Wiederherstellungscode.' : 'Sicherung heruntergeladen. Bewahre die Datei gut auf (z.B. im OneDrive-Ordner oder auf einem USB-Stick).', { type: 'success', timeout: 6000 });
  ctx.refresh();
}

/** Fragt nach dem Passwort für eine verschlüsselte Sicherungsdatei */
function askFilePassword(fileName, errorText) {
  const pw = h('input.input', { type: 'password', autocomplete: 'off', 'aria-label': 'Passwort der Sicherung', autofocus: true });
  return modal({
    title: 'Verschlüsselte Sicherung',
    body: h('div.stack',
      h('p', `„${fileName}“ ist verschlüsselt. Gib das Passwort ein, mit dem sie erstellt wurde – oder den Wiederherstellungscode.`),
      field('Passwort oder Wiederherstellungscode', pw),
      errorText ? h('p.danger-text', { role: 'alert' }, errorText) : null),
    actions: [
      { label: 'Abbrechen', kind: 'ghost', value: null },
      { label: 'Entschlüsseln', kind: 'primary', onClick: () => pw.value || false },
    ],
  });
}

function summarize(state) {
  const entries = Object.values(state.entries || {}).reduce((n, d) => n + Object.keys(d || {}).length, 0);
  return `${state.staff.length} Mitarbeiter, ${entries} Planer-Einträge, ${(state.events || []).length} Termine, ${(state.duties || []).length} Notdienste`;
}

async function importJSON(ctx) {
  const f = await pickFile('.json,application/json', 'text');
  if (!f) return;
  let next;
  let password = null;
  let lastErr = '';
  if (typeof ctx.store.parseImportAsync === 'function') {
    // Neuer Speicher: kann verschlüsselte Sicherungen selbst öffnen – Passwort fragen wir hier ab
    try {
      next = await ctx.store.parseImportAsync(f.data, (attempt, wrong) => askFilePassword(f.file.name, wrong ? 'Das Passwort ist falsch. Bitte noch einmal versuchen.' : ''));
    } catch (e) {
      if (e?.name === 'AbortError') return;
      modal({ title: 'Import nicht möglich', body: h('p', String(e?.message || e)), actions: [{ label: 'OK', kind: 'primary' }] });
      return;
    }
  }
  for (let attempt = 0; attempt < 4 && !next; attempt++) {
    try {
      next = await (password ? ctx.store.parseImport(f.data, { password }) : ctx.store.parseImport(f.data));
      break;
    } catch (e) {
      // Verschlüsselte Datei → Passwort abfragen (falls der Speicher das unterstützt)
      const msg = String(e?.message || e);
      const needsPw = e?.needsPassword || e?.code === 'NEEDS_PASSWORD' || e?.code === 'WRONG_PASSWORD' || /passwort|verschl/i.test(msg);
      if (!needsPw) { modal({ title: 'Import nicht möglich', body: h('p', msg), actions: [{ label: 'OK', kind: 'primary' }] }); return; }
      password = await askFilePassword(f.file.name, attempt ? (msg || 'Das Passwort ist falsch.') : lastErr);
      if (!password) return;
      lastErr = msg;
    }
  }
  if (!next) { toast('Die Sicherung konnte nicht entschlüsselt werden.', { type: 'error' }); return; }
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
    secAvailable(store.security) && safe(() => store.security.isEnabled()) ? h('p.set-explain', '🔒 Der Passwortschutz ist an: beim Herunterladen wählst du, ob die Datei verschlüsselt (empfohlen) oder unverschlüsselt gespeichert wird.') : null,
    h('div.row.set-actions',
      h('button.btn.btn-primary', { type: 'button', onclick: () => exportNow(ctx) }, '💾 Sicherung herunterladen'),
      h('button.btn', { type: 'button', onclick: () => importJSON(ctx) }, '📂 Sicherung einspielen …')));

  const excelCard = card('Aus der alten Excel übernehmen',
    explain('Liest die Excel-Datei „Chef_Kalender.xlsx“ ein: Mitarbeiter, Wochenpläne, Soll-Besetzung, Urlaub, Krankheit, Überstunden, Notdienste, Termine, Geburtstage und Schulferien. Du siehst vorher eine Vorschau mit allen Hinweisen.'),
    h('div.row.set-actions', h('button.btn.btn-gold', { type: 'button', onclick: () => importExcel(ctx) }, '📊 Excel-Datei auswählen …')));

  let fileCard;
  if (store.fileSyncSupported()) {
    const loc = store.dataLocation?.();
    const pickFolder = async () => {
      try { const r = await chooseDataFolder(store); if (r) toast(r === 'load' ? 'Daten aus dem Ordner geladen.' : 'Ordner verbunden – jede Änderung wird dort gespeichert.', { type: 'success', timeout: 5000 }); }
      catch (e) { toast(String(e.message || e), { type: 'error' }); }
      ctx.refresh();
    };
    fileCard = card('Datenordner auf deinem Laufwerk',
      explain('Der Chef-Kalender speichert jede Änderung automatisch in die Datei „chef-kalender-daten.json“ in deinem Ordner (z. B. D:, Netzlaufwerk oder OneDrive). Beim Öffnen fragt er, falls noch kein Ordner gewählt ist. Mit Passwortschutz ist die Datei verschlüsselt.'),
      store.folderPickerSupported?.() ? h('div.row.set-actions', h('button.btn.btn-gold', { type: 'button', onclick: pickFolder }, info.file ? '📁 Anderen Datenordner wählen …' : '📁 Datenordner wählen …')) : null,
      info.file
        ? h('div.stack',
          h('p', '✅ Verbunden mit ', loc?.folderName ? h('span', 'Ordner ', h('strong', loc.folderName), ' → ') : null, h('strong', info.fileName || 'Datei'), info.fileAt ? ` – zuletzt geschrieben ${fmtDateTime(info.fileAt)}` : ''),
          info.fileConflict ? h('p.warn', '⚠ Die Datei wurde woanders geändert. ', h('button.btn.btn-small', { type: 'button', onclick: async () => { await store.resolveFileConflict('load'); ctx.refresh(); } }, 'Datei laden'), ' ', h('button.btn.btn-small', { type: 'button', onclick: async () => { await store.resolveFileConflict('overwrite'); ctx.refresh(); } }, 'Meine Version speichern')) : null,
          info.fileNeedsPermission ? h('p.warn', '⚠ Edge braucht deine Erlaubnis, um in die Datei zu schreiben.', ' ', h('button.btn.btn-small', { type: 'button', onclick: async () => { await store.grantFilePermission(); ctx.refresh(); } }, 'Erlauben')) : null,
          info.fileError ? h('p.danger-text', 'Fehler beim Schreiben: ' + info.fileError) : null,
          h('div.row.set-actions',
            h('button.btn', { type: 'button', onclick: async () => { try { await store.chooseFile(); toast('Neue Sicherungsdatei verbunden.', { type: 'success' }); } catch (e) { if (e?.name !== 'AbortError') toast(String(e.message || e), { type: 'error' }); } ctx.refresh(); } }, 'Einzelne Datei wählen …'),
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
        h('td', D.fmt(b.day, { weekday: true }) + (b.day === D.today() ? ' (heute)' : ''), b.encrypted ? h('span.set-enc-tag', { title: 'Verschlüsselt gespeichert' }, ' 🔒') : null),
        h('td', b.at ? new Date(b.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '–'),
        h('td.num', fmtBytes(b.size * 2)),
        h('td', h('button.btn.btn-small', { type: 'button', onclick: async () => {
          if (!(await confirmDialog(`Stand vom ${D.fmt(b.day)} wiederherstellen? Die aktuellen Daten werden ersetzt (Rückgängig ist möglich).`, { title: 'Sicherung wiederherstellen', ok: 'Wiederherstellen' }))) return;
          try { await store.restoreBackup(b.day); toast('Stand wiederhergestellt.', { type: 'success', action: { label: 'Rückgängig', run: () => store.undo() } }); } catch (e) { toast(String(e.message || e), { type: 'error' }); }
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

// =====================================================================================
// DARSTELLUNG & PROGRAMMFARBEN
// =====================================================================================
function renderAppearance(root, ctx) {
  const s = ctx.state.settings;
  const a = appearance(ctx.state);
  const preset = THEME_PRESETS[a.preset] ? a.preset : 'navy';
  const p = THEME_PRESETS[preset];
  const theme = s.theme || 'auto';

  // Hell / Dunkel / Automatisch
  const themeCard = card('Hell oder dunkel',
    explain('„Automatisch“ richtet sich nach Windows bzw. dem Handy (tagsüber hell, abends dunkel – je nach Einstellung des Geräts).'),
    h('div.set-theme-opts', { role: 'radiogroup', 'aria-label': 'Hell oder dunkel' },
      [['light', '☀️', 'Hell'], ['dark', '🌙', 'Dunkel'], ['auto', '🖥', 'Automatisch']].map(([v, ic, l]) => h('button.set-theme-opt.set-theme-' + v + (theme === v ? '.active' : ''), {
        type: 'button', role: 'radio', 'aria-checked': String(theme === v), onclick: () => setSetting(ctx, 'theme', v, 'Design: ' + l),
      }, h('span.set-theme-mini', h('i'), h('b'), h('b')), h('span', ic + ' ' + l)))));

  // Farbvorlagen
  const presetCard = card('Farbvorlage',
    explain('Wähle eine Vorlage für die Programmfarben (Kopfzeile, Knöpfe, Menü). Eigene Farben weiter unten überschreiben die Vorlage.'),
    h('div.set-presets-grid', { role: 'radiogroup', 'aria-label': 'Farbvorlage' }, Object.entries(THEME_PRESETS).map(([id, x]) => {
      const active = id === preset && !a.primary && !a.accent;
      return h('button.set-preset' + (active ? '.active' : '') + (id === preset ? '.is-base' : ''), {
        type: 'button', role: 'radio', 'aria-checked': String(active), title: x.label,
        onclick: () => saveAppearance(ctx, (ap) => { ap.preset = id; ap.primary = ''; ap.accent = ''; }, 'Farbvorlage: ' + x.label),
        onmouseenter: () => { livePrimary(x.primary); liveAccent(x.accent); },
        onmouseleave: () => liveClear(),
        onfocus: () => { livePrimary(x.primary); liveAccent(x.accent); },
        onblur: () => liveClear(),
      },
      h('span.set-preset-bar', { style: { background: x.primary } }, h('i', { style: { background: x.accent } }), h('em'), h('em')),
      h('span.set-preset-body',
        h('span.set-preset-swatches', h('i', { style: { background: x.primary } }), h('i', { style: { background: x.accent } })),
        h('span.set-preset-label', x.label), active ? h('span.set-preset-check', '✓ aktiv') : null));
    })));

  // Eigene Farben
  const colorRow = (key, label, base, help, liveFn) => {
    const own = a[key];
    const inp = h('input.input.set-color', { type: 'color', value: toHex(own || base) || base, 'aria-label': label });
    const val = h('code.set-color-val', (own || base).toUpperCase());
    inp.addEventListener('input', () => { liveFn(inp.value); val.textContent = inp.value.toUpperCase(); });
    inp.addEventListener('change', () => saveAppearance(ctx, (ap) => { ap[key] = inp.value; }, label + ' geändert'));
    return h('div.set-color-row',
      h('div.set-color-label', h('strong', label), h('small', help)),
      h('div.set-color-ctrl', inp, val,
        own ? h('span.pill', 'eigene Farbe') : h('span.pill.set-pill-muted', 'aus Vorlage'),
        own ? h('button.btn.btn-small.btn-ghost', { type: 'button', title: 'Wieder die Farbe der Vorlage verwenden', onclick: () => saveAppearance(ctx, (ap) => { ap[key] = ''; }, label + ': Vorlage') }, '↺ Vorlage') : null));
  };
  const ownCard = card('Eigene Programmfarben',
    explain('Zum Ausprobieren einfach im Farbwähler ziehen – die Vorschau und die ganze App ändern sich sofort. Gespeichert wird beim Schließen des Farbwählers.'),
    colorRow('primary', 'Hauptfarbe', p.primary, 'Kopfzeile, Menü, Hauptknöpfe', livePrimary),
    colorRow('accent', 'Akzentfarbe', p.accent, 'Kleine Hervorhebungen, aktive Reiter, Hinweise', liveAccent),
    contrastHint(a.primary || p.primary));

  // Schriftgröße & Dichte
  const fs = Math.min(1.3, Math.max(0.85, Number(a.fontScale) || 1));
  const pct = h('output.set-range-val', Math.round(fs * 100) + ' %');
  const range = h('input.set-range', { type: 'range', min: 0.85, max: 1.3, step: 0.05, value: fs, 'aria-label': 'Schriftgröße', 'aria-valuetext': Math.round(fs * 100) + ' %' });
  range.addEventListener('input', () => { const v = Number(range.value); pct.textContent = Math.round(v * 100) + ' %'; range.setAttribute('aria-valuetext', pct.textContent); liveSet('--ui-scale', String(v)); });
  range.addEventListener('change', () => saveAppearance(ctx, (ap) => { ap.fontScale = Number(range.value); }, 'Schriftgröße ' + Math.round(Number(range.value) * 100) + ' %'));
  const stepFs = (d) => { const v = Math.round(Math.min(1.3, Math.max(0.85, fs + d)) * 100) / 100; if (v !== fs) saveAppearance(ctx, (ap) => { ap.fontScale = v; }, 'Schriftgröße ' + Math.round(v * 100) + ' %'); };
  const density = a.density === 'compact' ? 'compact' : 'normal';
  const sizeCard = card('Schriftgröße & Dichte',
    h('div.set-range-row',
      h('button.btn.btn-small', { type: 'button', 'aria-label': 'Kleiner', onclick: () => stepFs(-0.05) }, 'A−'),
      range,
      h('button.btn.btn-small', { type: 'button', 'aria-label': 'Größer', onclick: () => stepFs(0.05) }, 'A+'),
      pct,
      fs !== 1 ? h('button.btn.btn-small.btn-ghost', { type: 'button', onclick: () => saveAppearance(ctx, (ap) => { ap.fontScale = 1; }, 'Schriftgröße 100 %') }, '100 %') : null),
    explain('Vergrößert oder verkleinert den Inhalt (Kopfzeile und Menü bleiben gleich). Gut für große Bildschirme oder bessere Lesbarkeit.'),
    h('div.set-density', { role: 'radiogroup', 'aria-label': 'Dichte' },
      [['normal', 'Normal', 'Mehr Abstand, angenehm zu lesen'], ['compact', 'Kompakt', 'Weniger Abstand, mehr auf einen Blick']].map(([v, l, hlp]) => h('label.set-radio' + (density === v ? '.active' : ''),
        h('input', { type: 'radio', name: 'density', value: v, checked: density === v, onchange: () => saveAppearance(ctx, (ap) => { ap.density = v; }, 'Dichte: ' + l) }),
        h('span.set-radio-text', h('strong', l), h('small', hlp))))));

  // Vorschau
  const previewCard = card('Vorschau', appearancePreview(ctx));
  previewCard.classList.add('set-sticky-preview');

  const isDefault = preset === 'navy' && !a.primary && !a.accent && fs === 1 && density === 'normal' && theme === 'auto';
  const resetCard = card(null,
    h('div.row', h('div.grow', h('strong', 'Alles zurücksetzen'), h('p.set-explain', 'Stellt Navy & Gold, automatische Helligkeit, 100 % Schrift und normale Dichte wieder her. Kalenderfarben bleiben unverändert.')),
      h('button.btn', { type: 'button', disabled: isDefault, onclick: async () => {
        if (!(await confirmDialog('Darstellung auf den Standard zurücksetzen?', { title: 'Zurücksetzen', ok: 'Zurücksetzen' }))) return;
        ctx.store.update((st) => { st.settings.theme = 'auto'; st.settings.appearance = { ...appearance(st), preset: 'navy', primary: '', accent: '', fontScale: 1, density: 'normal' }; }, 'Darstellung zurückgesetzt');
        toast('Darstellung zurückgesetzt.', { type: 'success', action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
      } }, '↺ Zurücksetzen')));

  root.append(h('div.set-split',
    h('div.set-split-main', themeCard, presetCard, ownCard, sizeCard, resetCard),
    h('div.set-split-side', previewCard)));
}

/** Kontrast-Warnung: helle Hauptfarbe → weiße Schrift in der Kopfzeile schlecht lesbar */
function contrastHint(primary) {
  const [r, g, b] = hexToRgb(toHex(primary) || '#000000').map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const contrast = 1.05 / (lum + 0.05);
  if (contrast >= 4.5) return null;
  return h('p.set-warnbox.set-contrast', '⚠ Die Hauptfarbe ist sehr hell – die weiße Schrift in der Kopfzeile ist dann schlecht lesbar. Besser eine dunklere Farbe wählen.');
}

function appearancePreview(ctx) {
  const name = ctx.state.settings.ownerName || 'Chef';
  return h('div.set-preview-app', { 'aria-hidden': 'true' },
    h('div.set-pv-top', h('span.set-pv-brand', h('img', { src: 'icons/icon.svg', alt: '', width: 18, height: 18 }), 'Chef-Kalender', h('i')), h('span.set-pv-pill', '✓ gespeichert')),
    h('div.set-pv-body',
      h('div.set-pv-side', h('span.active', '🗓 Planer'), h('span', '👥 Mitarbeiter'), h('span', '⚙️ Einstellungen')),
      h('div.set-pv-main',
        h('div.set-pv-tabs', h('span.active', 'Monat'), h('span', 'Woche'), h('span', 'Jahr')),
        h('p', `Hallo ${name}! So sieht der Chef-Kalender aus.`),
        h('div.row', h('span.btn.btn-small.btn-primary', 'Speichern'), h('span.btn.btn-small.btn-gold', 'Excel'), h('span.btn.btn-small', 'Abbrechen')),
        h('div.row.set-pv-ampel', ['under', 'relaxed', 'ok', 'over'].map((st) => h('span.status-badge.status-' + st, AMPEL_SHORT[st]))),
        h('div.row', h('span.code-chip', { style: { background: '#92d050', color: '#14320a' } }, 'u'), h('span.code-chip', { style: { background: '#ff0000', color: '#fff' } }, 'k'), h('span.code-chip', { style: { background: '#dbeafe', color: '#1e3a8a' } }, 't'), h('span.muted', 'Kürzel')))));
}

// =====================================================================================
// KALENDERFARBEN
// =====================================================================================
const COLOR_HELP = {
  '--c-holiday': 'Gesetzliche Feiertage', '--c-custom': 'Karneval, Heiligabend …', '--c-event': 'Eigene Termine', '--c-birthday': 'Geburtstage & Jubiläen',
  '--c-school': 'Schulferien (Hintergrund)', '--c-duty': 'Notdienst-Tage', '--c-sunday': 'Sonntage (grau)', '--c-today': 'Der heutige Tag',
  '--c-week': 'Die laufende Woche', '--c-over-hours': 'Überstunden-Konto im Plus', '--c-minus-hours': 'Überstunden-Konto im Minus', '--c-daynote': 'Kurze Info zu einem Tag',
  '--st-under': 'Zu wenig Personal', '--st-relaxed': 'Zu wenig, aber in den Ferien erlaubt', '--st-ok': 'Genau so viele wie nötig', '--st-over': 'Mehr als nötig (Puffer)',
};

function renderCalendarColors(root, ctx) {
  const a = appearance(ctx.state);
  const preview = calendarPreview();
  const group = (title, vars, key, text) => {
    const saved = a[key] || {};
    const rows = vars.map(([prop, label]) => {
      const own = saved[prop];
      const def = defaultVar(prop);
      const cur = toHex(own) || def;
      const chip = h('span.set-cc-chip', { style: { background: cur } });
      const inp = h('input.input.set-color', { type: 'color', value: cur, 'aria-label': 'Farbe für ' + label });
      const val = h('code.set-color-val', cur.toUpperCase());
      inp.addEventListener('input', () => { liveSet(prop, inp.value); chip.style.background = inp.value; val.textContent = inp.value.toUpperCase(); });
      inp.addEventListener('change', () => saveAppearance(ctx, (ap) => { ap[key] = { ...(ap[key] || {}), [prop]: inp.value }; }, `Farbe „${label}“ geändert`));
      return h('div.set-cc-row' + (own ? '.is-custom' : ''),
        chip,
        h('div.set-cc-label', h('strong', label), h('small', COLOR_HELP[prop] || '')),
        h('div.set-cc-ctrl', inp, val,
          own ? h('button.btn.btn-small.btn-ghost', { type: 'button', title: `Standardfarbe (${def.toUpperCase()}) wiederherstellen`, onclick: () => saveAppearance(ctx, (ap) => { const n = { ...(ap[key] || {}) }; delete n[prop]; ap[key] = n; }, `Farbe „${label}“: Standard`) }, '↺ Standard')
            : h('span.set-cc-std', 'Standard')));
    });
    const n = Object.keys(saved).length;
    return card(null,
      h('div.card-head', h('h2', title), n ? h('button.btn.btn-small', { type: 'button', onclick: async () => {
        if (!(await confirmDialog(`Alle ${n} angepassten Farben in „${title}“ auf den Standard zurücksetzen?`, { title: 'Zurücksetzen', ok: 'Zurücksetzen' }))) return;
        saveAppearance(ctx, (ap) => { ap[key] = {}; }, title + ' zurückgesetzt');
      } }, `↺ Alle ${n} zurücksetzen`) : h('span.muted', 'alles Standard')),
      text ? explain(text) : null,
      h('div.set-cc-list', rows));
  };
  const previewCard = card('Vorschau', preview, h('p.set-explain.set-pv-note', 'Tipp: Ziehe im Farbwähler – Vorschau, Planer und Kalender ändern sich sofort.'));
  previewCard.classList.add('set-sticky-preview');
  root.append(h('div.set-split',
    h('div.set-split-main',
      group('Kalender', CALENDAR_COLOR_VARS, 'calendarColors', 'Die Farben stammen aus der Legende der Excel. Im Dunkelmodus werden helle Standardfarben automatisch abgedunkelt – eigene Farben gelten in beiden Modi.'),
      group('Ampel (Besetzung)', STATUS_COLOR_VARS, 'statusColors', 'Schrift- und Punktfarbe der Ampel im Planer und in der Besetzung. Achte auf gute Unterscheidbarkeit (auch bei Rot-Grün-Schwäche).')),
    h('div.set-split-side', previewCard)));
}

const AMPEL_SHORT = { under: 'Zu wenig', relaxed: 'Ferien – ok', ok: 'Genau besetzt', over: 'Puffer' };

function calendarPreview() {
  const days = [
    { wd: 'Mo', d: 14, cls: '', items: [['event', '10:00 Teamsitzung']], st: ['over', '6/5'] },
    { wd: 'Di', d: 15, cls: 'is-hol', items: [['hol', 'Feiertag']], st: null },
    { wd: 'Mi', d: 16, cls: 'is-today', items: [['bday', '🎂 Anna'], ['today', 'heute']], st: ['ok', '5/5'] },
    { wd: 'Do', d: 17, cls: 'is-school', items: [['custom', 'Weiberfastnacht'], ['school', 'Ferien']], st: ['relaxed', '4/5'] },
    { wd: 'Fr', d: 18, cls: '', items: [['duty', '🌙 Notdienst']], st: ['under', '3/5'] },
    { wd: 'Sa', d: 19, cls: '', items: [['note', '📝 Inventur']], st: ['ok', '3/3'] },
    { wd: 'So', d: 20, cls: 'is-sun', items: [], st: null },
  ];
  return h('div.set-cal-pv', { 'aria-hidden': 'true' },
    h('div.set-cal-pv-week',
      h('div.set-cal-pv-wk', h('b', 'KW 7'), h('span', 'aktuelle Woche')),
      days.map((x) => h('div.set-cal-pv-day' + (x.cls ? '.' + x.cls : ''),
        h('span.set-cal-pv-num', h('small', x.wd), h('b', x.d)),
        h('span.set-cal-pv-items', x.items.map(([k, t]) => h('span.set-cal-pv-item.pv-' + k, t))),
        h('span.set-cal-pv-st', x.st ? h('span.metric.status-' + x.st[0], x.st[1]) : h('span.metric.metric-none', '–'))))),
    h('div.set-cal-pv-legend',
      h('span.set-cal-pv-badge.pv-over', 'Konto +12,5 Std.'),
      h('span.set-cal-pv-badge.pv-minus', 'Konto −4 Std.')),
    h('div.set-cal-pv-legend', ['under', 'relaxed', 'ok', 'over'].map((st) => h('span.status-badge.status-' + st, AMPEL_SHORT[st]))));
}

// =====================================================================================
// MARKIERUNGSFARBEN
// =====================================================================================
function markUsage(state) {
  const counts = {};
  for (const days of Object.values(state.entries || {})) for (const e of Object.values(days || {})) if (e?.mark) counts[e.mark] = (counts[e.mark] || 0) + 1;
  return counts;
}

function renderMarkColors(root, ctx) {
  const marks = markColors(ctx.state);
  const usage = markUsage(ctx.state);
  const total = Object.values(usage).reduce((x, y) => x + y, 0);
  const upd = (i, fn, label) => ctx.store.update((s) => {
    const list = (Array.isArray(s.settings.markColors) && s.settings.markColors.length === 6 ? s.settings.markColors : DEFAULT_MARK_COLORS).map((m) => ({ ...m }));
    fn(list[i]); s.settings.markColors = list;
  }, label);
  const previewCells = [];
  const rows = marks.map((m, i) => {
    const def = DEFAULT_MARK_COLORS[i];
    const sw = h('span.set-mark-sw', { style: { background: m.color } }, String(i + 1));
    const color = h('input.input.set-color', { type: 'color', value: toHex(m.color) || def.color, 'aria-label': `Farbe ${i + 1}` });
    const label = input({ value: m.label || '', maxlength: 30, placeholder: def.label, 'aria-label': `Bezeichnung Farbe ${i + 1}`, class: 'set-mark-label' });
    color.addEventListener('input', () => { sw.style.background = color.value; previewCells[i]?.style.setProperty('--mk', color.value); });
    color.addEventListener('change', () => upd(i, (x) => { x.color = color.value; }, `Markierungsfarbe ${i + 1} geändert`));
    label.addEventListener('input', () => { const t = previewCells[i]?.querySelector('.set-mark-tip'); if (t) t.textContent = label.value || def.label; });
    label.addEventListener('change', () => { const v = label.value.trim() || def.label; upd(i, (x) => { x.label = v; }, `Markierung „${v}“ benannt`); });
    const n = usage[m.id] || 0;
    const changed = m.color.toLowerCase() !== def.color || m.label !== def.label;
    return h('div.set-mark-row',
      sw,
      h('div.set-mark-fields', label, h('div.set-mark-ctrl', color, h('code.set-color-val', m.color.toUpperCase()))),
      h('span.set-mark-count' + (n ? '' : '.muted'), { title: 'So oft im Planer verwendet' }, n ? `${n}× verwendet` : 'nicht verwendet'),
      changed ? h('button.icon-btn', { type: 'button', title: `Standard (${def.label}) wiederherstellen`, 'aria-label': `Farbe ${i + 1} auf Standard`, onclick: () => upd(i, (x) => { x.color = def.color; x.label = def.label; }, `Markierung ${i + 1} zurückgesetzt`) }, '↺') : h('span.set-mark-spacer'));
  });

  const st = ctx.state.staff.find((x) => x.active !== false) || { name: 'Anna Beispiel' };
  const pvRow = h('div.set-mark-pv', { 'aria-hidden': 'true' },
    h('div.set-mark-pv-name', st.short || st.name),
    marks.map((m, i) => {
      const code = ['t', 'v', 'u', 't', 'n', 'k'][i];
      const cell = h('div.set-mark-pv-cell', codeChip(ctx.state, code, { small: true }), h('span.set-mark-tip', m.label));
      cell.style.setProperty('--mk', m.color);
      previewCells.push(cell);
      return cell;
    }));

  const isDefault = marks.every((m, i) => m.color.toLowerCase() === DEFAULT_MARK_COLORS[i].color && m.label === DEFAULT_MARK_COLORS[i].label);
  root.append(
    card('Deine 6 Markierungsfarben',
      explain('Im Planer klickst du eine Person an einem Tag an und wählst eine dieser Farben – z.B. um zu zeigen, dass an dem Tag etwas Besonderes ist. Gib jeder Farbe eine Bezeichnung, damit alle wissen, was sie bedeutet (z.B. „Arzttermin“, „Schule“, „Prüfung“).'),
      h('div.set-mark-list', rows),
      h('div.row.set-actions',
        h('span.muted', total ? `Insgesamt ${total} Markierungen im Planer.` : 'Noch keine Markierungen im Planer.'),
        h('span.grow'),
        h('button.btn', { type: 'button', disabled: isDefault, onclick: async () => {
          if (!(await confirmDialog('Alle 6 Markierungsfarben und Bezeichnungen auf den Standard zurücksetzen? Vorhandene Markierungen im Planer bleiben erhalten, bekommen aber die Standardfarbe.', { title: 'Standard wiederherstellen', ok: 'Wiederherstellen' }))) return;
          ctx.store.update((s) => { s.settings.markColors = DEFAULT_MARK_COLORS.map((m) => ({ ...m })); }, 'Markierungsfarben zurückgesetzt');
        } }, '↺ Standard wiederherstellen'))),
    card('Vorschau im Planer', pvRow,
      h('p.set-explain.set-pv-note', 'So ungefähr sieht eine markierte Zelle aus: farbiger Rahmen und Ecke. Fährst du im Planer mit der Maus darüber, erscheint die Bezeichnung.')),
    card('Tipps',
      h('ul.set-list',
        h('li', 'Eine Markierung ist unabhängig vom Kürzel: „Eintrag löschen“ entfernt das Kürzel, aber nicht die Markierung – und umgekehrt.'),
        h('li', 'Kräftige, gut unterscheidbare Farben funktionieren am besten – auch im Ausdruck.'),
        h('li', 'Für Abwesenheiten (Urlaub, Krank, Schule) nimmst du besser ein Kürzel – das zählt dann auch für Besetzung und Urlaubskonto.'))));
}

// =====================================================================================
// LEGENDE – alle Zeichen & Farben (Übersicht + direkt anpassen)
// =====================================================================================
let legendQuery = ''; // Suchtext der Legende – bleibt beim Neuzeichnen erhalten
const legendFocus = { key: '', t: 0 }; // letztes bedientes Feld, damit der Fokus nach dem Speichern erhalten bleibt

/** Ampel: Schrift-/Punktfarbe (fg) und Hintergrund (bg). Wird wie die Kalenderfarben in appearance.statusColors gespeichert. */
const LG_STATUS = [
  { st: 'under', fg: '--st-under', bg: '--st-under-bg', word: 'rot', title: 'Unterbesetzt', sample: '3/5', diff: '−2',
    meaning: 'Es sind weniger Personen eingeplant, als laut Soll-Besetzung nötig sind.' },
  { st: 'relaxed', fg: '--st-relaxed', bg: '--st-relaxed-bg', word: 'orange', title: 'Zu wenig – in den Ferien erlaubt', sample: '4/5', diff: '−1',
    meaning: 'Unterbesetzt, aber in den Schulferien vormittags ausdrücklich erlaubt (Regel unter „Allgemein“).' },
  { st: 'ok', fg: '--st-ok', bg: '--st-ok-bg', word: 'gelb', title: 'Genau besetzt', sample: '5/5', diff: '0',
    meaning: 'Genau so viele wie nötig – kein Puffer, falls noch jemand ausfällt.' },
  { st: 'over', fg: '--st-over', bg: '--st-over-bg', word: 'grün', title: 'Gut besetzt (Puffer)', sample: '6/5', diff: '+1',
    meaning: 'Mehr Personal als nötig – hier kann eher jemand Urlaub bekommen.' },
  { st: 'closed', fg: null, bg: '--st-closed-bg', word: 'grau', title: 'Geschlossen / kein Bedarf', sample: '–', diff: '',
    meaning: 'Feiertag, Sonntag oder kein Soll eingetragen (z. B. Mittwochnachmittag) – hier wird nichts gezählt.' },
];

/** Vorschau-Art und Fundort je Kalenderfarbe */
const LG_CAL = {
  '--c-holiday': { chip: '🎌 Ostermontag', col: 38, where: 'Planer (ganze Spalte), Kalender, Übersicht' },
  '--c-custom': { chip: '🎭 Rosenmontag', col: 30, where: 'Planer (ganze Spalte), Kalender' },
  '--c-event': { chip: '📌 Termin', dot: true, border: true, where: 'Kalender (Termine der Kategorie Apotheke), Punkt in der Planer-Zeile „Ereignisse“' },
  '--c-birthday': { chip: '🎂 Geburtstag', dot: true, where: 'Kalender, Übersicht, Punkt in der Planer-Zeile „Ereignisse“' },
  '--c-school': { chip: '🎒 Ferien', txt: true, line: true, where: 'Kalender (Hintergrund), Linie unter dem Datum im Planer' },
  '--c-duty': { chip: '🌙 Notdienst', bar: true, where: 'Planer (Balken am Datum und unten in der Zelle), Kalender, Notdienste' },
  '--c-sunday': { chip: 'So', txt: true, col: 60, where: 'Planer (ganze Spalte), Kalender' },
  '--c-today': { chip: 'heute', txt: true, col: 40, today: true, where: 'Planer (Spalte mit Rahmen), Kalender' },
  '--c-week': { chip: 'KW', txt: true, col: 38, where: 'Planer (laufende Woche), Kalender' },
  '--c-over-hours': { hr: '+1,5', fg: '#0b3d12', where: 'Stunden-Badge oben rechts in der Planer-Zelle, Konten' },
  '--c-minus-hours': { hr: '−2', fg: '#9c0006', where: 'Stunden-Badge oben rechts in der Planer-Zelle, Konten' },
  '--c-daynote': { chip: '📝 Inventur', note: true, where: 'Planer-Zeile „Info“, Kalender, Übersicht' },
};

/** Zeichen und Symbole, die in der App vorkommen (nur Erklärung). pv: Text oder Funktion → Node */
const LG_SYMBOLS = [
  { group: 'Im Planer', items: [
    { pv: () => h('span.lgd-cell', h('span.code-chip.code-small.code-planned', 't')), title: 'Gestricheltes Kürzel', meaning: 'Steht so im Wochenplan der Person – noch nicht fest eingetragen, zählt aber für die Besetzung.' },
    { pv: (st) => lgCodeCell(st, '?'), title: 'Gepunktet unterstrichen', meaning: 'Urlaubsantrag („?“) – noch nicht genehmigt.' },
    { pv: () => h('span.lgd-cell', h('b.lgd-hr.lgd-hr-pos', '+1,5'), 't'), title: 'Stunden-Badge oben rechts', meaning: 'Plus- oder Minusstunden an diesem Tag (grün = Überstunden, rot = Minusstunden). Eintragen: Feld anklicken → „Über-/Minusstunden“ oder einfach eine Ziffer bzw. „−“ tippen.' },
    { pv: () => h('span.lgd-cell', h('i.lgd-nt'), 't'), title: 'Goldenes Dreieck oben links', meaning: 'Notiz zu dieser Person an diesem Tag – Maus darauf zeigt den Text.' },
    { pv: () => h('span.lgd-cell.lgd-cell-dt', 't'), title: 'Farbiger Balken unten', meaning: 'Die Person hat an diesem Tag Notdienst.' },
    { pv: () => h('span.lgd-cell.lgd-cell-conf', 'u'), title: 'Roter Rahmen', meaning: 'Konflikt: zum Notdienst eingeteilt, aber abwesend (⚠ im Tooltip).' },
    { pv: () => h('span.lgd-cell.lgd-cell-out'), title: 'Schraffiert', meaning: 'Person ist an diesem Tag (noch/nicht mehr) beschäftigt – Eintritt/Austritt.' },
    { pv: () => h('span.lgd-cell.lgd-cell-date', h('i.lgd-moon', '🌙'), '18'), title: '🌙 am Datum', meaning: 'An diesem Tag hat die Apotheke Notdienst (Balken in Notdienst-Farbe).' },
    { pv: () => h('span.lgd-cell.lgd-cell-date.lgd-cell-sf', '18'), title: 'Grüne Linie unter dem Datum', meaning: 'Schulferien.' },
    { pv: () => h('span.lgd-cell', h('i.lgd-dot', { style: { background: 'var(--c-holiday)' } }), h('i.lgd-dot', { style: { background: 'var(--c-birthday)' } }), h('i.lgd-more', '+')), title: 'Punkte in der Zeile „Ereignisse“', meaning: 'Feiertag, Brauchtum, Termin, Geburtstag oder Notdienst (Farbe wie unten bei den Kalenderfarben). „+“ = weitere Ereignisse – Maus darauf zeigt alle.' },
    { pv: () => h('span.lgd-cell.lgd-cell-info', 'i'), title: '„i“ / Text in der Zeile „Info“', meaning: 'Tagesinfo – kurze Notiz zum Tag für alle (📝). In kompakten Ansichten nur als „i“.' },
    { pv: () => h('span.lgd-sym-txt', 'KW 07'), title: 'KW', meaning: 'Kalenderwoche (nach DIN/ISO, Woche beginnt am Montag).' },
    { pv: () => h('span.lgd-sum', h('b', 'U'), h('b', 'K'), h('b', 'Ü')), title: 'Spalten U · K · Ü', meaning: 'Rechts neben jeder Person: Urlaubstage, Krankheitstage und Überstunden-Summe im angezeigten Zeitraum. Grün = Plus, rot = Minus.' },
    { pv: () => h('span.lgd-sym-txt.lgd-red', '▲3'), title: '▲ Zahl', meaning: 'In den Besetzungszeilen ganz rechts: an so vielen Tagen ist dieser Halbtag unterbesetzt.' },
    { pv: () => h('span.lgd-sym-txt', '🏷'), title: 'Markierung (im Tooltip)', meaning: 'Zeigt Farbe/Bezeichnung der Markierung beim Darüberfahren.' },
    { pv: () => h('span.lgd-sym-txt', '🎁'), title: 'Geschenk', meaning: 'Wunsch zum Geburtstag (im Tagesdetail des Planers).' },
  ] },
  { group: 'Kalender, Übersicht & Termine', items: [
    { pv: '🎌', title: 'Gesetzlicher Feiertag', meaning: 'Die Apotheke ist geschlossen (wenn unter „Allgemein“ so eingestellt).' },
    { pv: '🎭', title: 'Brauchtumstag', meaning: 'Karneval, Heiligabend, Silvester … (unter „Feiertage & Brauchtum“).' },
    { pv: '🎒', title: 'Schulferien', meaning: 'Ferienzeitraum – vormittags darf es dann knapper sein (Ampel orange).' },
    { pv: '🎂', title: 'Geburtstag / Jubiläum', meaning: 'Von Mitarbeitern oder aus der Geburtstagsliste.' },
    { pv: '💐', title: 'Blumen-/Geschenkwunsch', meaning: 'Hinterlegter Wunsch zum Geburtstag (Übersicht).' },
    { pv: '🌙', title: 'Notdienst', meaning: 'Notdienst der Apotheke; im Planer auch an der Person.' },
    { pv: '📝', title: 'Tagesinfo / Monatsnotiz', meaning: 'Kurze Notiz für alle – zum Tag oder zum Monat.' },
    { pv: '📌', title: 'Termin / angeheftete Info', meaning: 'Termin in der Übersicht bzw. oben angeheftete Information.' },
    { pv: '🔒', title: 'Privat / vertraulich', meaning: 'Privater Termin oder vertrauliche Info. In der Kopfzeile: Chef-Kalender sofort sperren.' },
    { pv: '↻', title: 'Wiederkehrend', meaning: 'Termin wiederholt sich (täglich, wöchentlich, monatlich, jährlich).' },
    { pv: '🕘', title: 'Meine Schicht', meaning: 'Deine eigene Schicht an diesem Tag (Kalender).' },
    { pv: 'ℹ️', title: 'Info', meaning: 'Allgemeine Information / Hinweis.' },
    { pv: '⤓', title: 'iCal', meaning: 'Termine, Notdienste und Feiertage für Outlook oder das Handy exportieren.' },
  ] },
  { group: 'Hinweise, Kopfzeile & Bedienung', items: [
    { pv: () => h('span.lgd-sym-txt.lgd-ok', '✓ gespeichert'), title: '✓ gespeichert', meaning: 'Alle Änderungen sind gespeichert (oben rechts). Auch: „alles in Ordnung“, „kein Konflikt“.' },
    { pv: () => h('span.lgd-sym-txt.lgd-warn', '⚠'), title: 'Warnung', meaning: 'Etwas wird knapp oder passt nicht – z. B. „knapp, wenn offene Anträge genehmigt werden“. Oben rechts „⚠ Datei“: Zugriff auf den Datenordner muss neu erlaubt werden.' },
    { pv: () => h('i.lgd-amp.lgd-amp-ok.lgd-risk'), title: '⚠ in der Ampel', meaning: 'Heute noch ausreichend – wird aber knapp, wenn offene Urlaubsanträge genehmigt werden.' },
    { pv: '⛔', title: 'Schwerer Konflikt', meaning: 'Bei den Notdiensten: so kann der Dienst nicht stattfinden.' },
    { pv: '↶ ↷', title: 'Rückgängig / Wiederholen', meaning: 'Letzte Änderung zurücknehmen (Strg+Z) bzw. wiederholen.' },
    { pv: '👁', title: 'Nur-Lesen', meaning: 'Mit dem Ansichts-Passwort geöffnet: alles ansehen, nichts ändern.' },
    { pv: '💾', title: 'Sicherung', meaning: 'Erinnerung an die Datensicherung bzw. „Speichern“.' },
    { pv: 'Ø', title: 'Durchschnitt', meaning: 'Durchschnittswert (z. B. eingeplant in den nächsten 8 Wochen).' },
    { pv: '🎯', title: 'Soll-Besetzung', meaning: 'Soll-Besetzung bzw. Ausnahme der Soll-Besetzung für einen Tag.' },
    { pv: '🔮', title: 'Was wäre wenn …', meaning: 'Durchspielen, wie sich ein Urlaub auf die Besetzung auswirkt.' },
    { pv: '± ', title: '± Stunden', meaning: 'Plus-/Minusstunden eintragen.' },
    { pv: '✎ 🗑', title: 'Bearbeiten / Löschen', meaning: 'Stift = bearbeiten, Mülleimer = löschen.' },
    { pv: () => h('span.lgd-sym-txt', h('kbd', '⇧'), ' ', h('kbd', '1'), '…', h('kbd', '6')), title: 'Umschalt + 1 … 6', meaning: 'Setzt im Planer die Markierung 1 … 6, Umschalt + 0 entfernt sie.' },
  ] },
];

const HALF = { vm: 'vormittags', nm: 'nachmittags', full: 'ganzer Tag' };
const dayAmount = (v) => (v === 0.5 ? 'halber Tag' : `${num(v)} ${Number(v) === 1 ? 'Tag' : 'Tage'}`);

/** Wirkung eines Kürzels in Worten: [[art, text], …] */
export function codeEffectWords(c, settings = {}) {
  const out = [];
  if (c.work) out.push(['work', c.work === 'full' ? 'Arbeit ganzer Tag' : `Arbeit ${HALF[c.work]}`]);
  if (c.request) {
    out.push(['req', 'Antrag – nicht genehmigt']);
    if (c.vacation) out.push(['vac', `nach Genehmigung: Urlaub ${dayAmount(c.vacation)}`]);
    out.push(['info', settings.requestCountsAsAbsent ? 'Ampel: zählt schon als abwesend' : 'Ampel: nur Warnung ⚠']);
  } else {
    if (c.absent) out.push(['abs', c.absent === 'full' ? 'abwesend ganzer Tag' : `abwesend ${HALF[c.absent]}`]);
    if (c.vacation) out.push(['vac', `zählt als Urlaub ${dayAmount(c.vacation)}`]);
    else if (c.absent && /urlaub/i.test(`${c.group} ${c.label}`)) out.push(['info', 'ohne Abzug vom Urlaubsanspruch']);
    if (c.sick) out.push(['sick', `zählt als Krank ${dayAmount(c.sick)}`]);
  }
  if (c.absent && c.absent !== 'full' && !c.request) out.push(['info', 'andere Hälfte laut Plan']);
  if (!out.length) out.push(['none', 'keine Wirkung (nur Hinweis)']);
  return out;
}

function lgCodeCell(state, id) {
  const def = E.getCode(state, id);
  return h('span.lgd-cell.lgd-cell-code' + (def?.request ? '.is-req' : ''), { style: def ? { background: def.color, color: def.text || '#000' } : {} }, h('span.lgd-cd', id));
}

function legendCustomCount(state) {
  let n = customColorCount(state);
  for (const c of state.codes) { const d = DEFAULT_CODES.find((x) => x.id === c.id); if (d && (d.color !== c.color || d.text !== c.text)) n++; }
  markColors(state).forEach((m, i) => { if (String(m.color).toLowerCase() !== DEFAULT_MARK_COLORS[i].color) n++; });
  return n;
}

/** Eine Zeile der Legende */
function lgRow({ pv, title, meaning, tags, ctrl, search = '', custom = false }) {
  return h('div.lgd-row' + (custom ? '.is-custom' : ''), { dataset: { q: norm(search) } },
    h('div.lgd-pv', { 'aria-hidden': 'true' }, pv),
    h('div.lgd-info', h('div.lgd-title', title), meaning ? h('p.lgd-mean', meaning) : null, tags && tags.length ? h('div.lgd-tags', tags) : null),
    ctrl ? h('div.lgd-ctrl', ctrl) : null);
}

function lgStd(custom, title, onReset, readOnly) {
  return custom
    ? h('button.btn.btn-small.btn-ghost.lgd-std', { type: 'button', title, disabled: readOnly, onclick: onReset }, '↺ Standard')
    : h('span.lgd-std.lgd-std-ok', 'Standard');
}

/** Farbwähler für eine CSS-Variable (Live-Vorschau am <html>, gespeichert bei „change“) */
function lgVarPicker(ctx, prop, key, label, caption, readOnly, onLive) {
  const saved = appearance(ctx.state)[key] || {};
  const cur = toHex(saved[prop]) || defaultVar(prop);
  const inp = h('input.input.set-color.lgd-color', { type: 'color', value: cur, disabled: readOnly, 'aria-label': `${caption ? caption + ' – ' : ''}${label}`, dataset: { lgk: `${key}${prop}` } });
  inp.addEventListener('input', () => { liveSet(prop, inp.value); onLive?.(inp.value); });
  inp.addEventListener('change', () => saveAppearance(ctx, (ap) => { ap[key] = { ...(ap[key] || {}), [prop]: inp.value }; }, `Farbe „${label}“ geändert`));
  return h('label.lgd-pick', inp, caption ? h('small', caption) : null);
}

function lgSection(id, icon, title, text, body, extra) {
  return h('section.card.set-card.lgd-sec', { id: 'lgd-' + id, dataset: { title: norm(title) } },
    h('div.card-head', h('h2', h('span', { 'aria-hidden': 'true' }, icon), ' ', title), extra || null),
    text ? explain(text) : null,
    body);
}

function lgGroup(title, rows) {
  return h('div.lgd-group', title ? h('h3.lgd-group-title', title) : null, h('div.lgd-list', rows));
}

function renderLegend(root, ctx) {
  const { state } = ctx;
  const readOnly = isReadOnly(ctx);
  const s = state.settings;

  // ---------- 1. Kürzel ----------
  const updCode = (id, fn, label) => ctx.store.update((st) => { const c = st.codes.find((x) => x.id === id); if (c) fn(c); }, label);
  const codeGroups = new Map();
  for (const c of state.codes) {
    const g = c.group || 'Sonstiges';
    if (!codeGroups.has(g)) codeGroups.set(g, []);
    const def = DEFAULT_CODES.find((d) => d.id === c.id);
    const cell = lgCodeCell(state, c.id);
    const chip = codeChip(state, c.id);
    const bg = h('input.input.set-color.lgd-color', { type: 'color', value: toHex(c.color) || '#e5e7eb', disabled: readOnly, 'aria-label': `Hintergrund – Kürzel ${c.id}`, dataset: { lgk: 'cbg' + c.id } });
    const fg = h('input.input.set-color.lgd-color', { type: 'color', value: toHex(c.text) || '#000000', disabled: readOnly, 'aria-label': `Schrift – Kürzel ${c.id}`, dataset: { lgk: 'cfg' + c.id } });
    bg.addEventListener('input', () => { cell.style.background = bg.value; chip.style.background = bg.value; });
    fg.addEventListener('input', () => { cell.style.color = fg.value; chip.style.color = fg.value; });
    bg.addEventListener('change', () => updCode(c.id, (x) => { x.color = bg.value; }, `Farbe von „${c.id}“ geändert`));
    fg.addEventListener('change', () => updCode(c.id, (x) => { x.text = fg.value; }, `Schriftfarbe von „${c.id}“ geändert`));
    const label = input({ value: c.label || '', maxlength: 60, disabled: readOnly, class: 'lgd-label', 'aria-label': `Bezeichnung für Kürzel ${c.id}`, dataset: { lgk: 'cl' + c.id } });
    label.addEventListener('change', () => { const v = label.value.trim(); if (v && v !== c.label) updCode(c.id, (x) => { x.label = v; }, `Kürzel „${c.id}“ umbenannt`); else label.value = c.label; });
    const changed = def && (def.color !== c.color || def.text !== c.text || def.label !== c.label);
    const effects = codeEffectWords(c, s);
    codeGroups.get(g).push(lgRow({
      pv: [cell, chip],
      title: [h('code.lgd-id', c.id), label],
      tags: effects.map(([k, t]) => h('span.lgd-tag.lgd-tag-' + k, t)),
      ctrl: [h('label.lgd-pick', bg, h('small', 'Hintergrund')), h('label.lgd-pick', fg, h('small', 'Schrift')),
        def ? lgStd(changed, `Standard wiederherstellen (${def.label}, ${def.color.toUpperCase()})`, () => updCode(c.id, (x) => { x.color = def.color; x.text = def.text; x.label = def.label; }, `„${c.id}“ zurückgesetzt`), readOnly)
          : h('span.lgd-std', 'eigenes Kürzel')],
      search: `kürzel code ${c.id} ${c.label} ${g} ${effects.map((e) => e[1]).join(' ')}`,
      custom: changed,
    }));
  }
  const codesSec = lgSection('codes', '🎨', 'Kürzel im Planer',
    'So sehen die Kürzel im Planer aus (links die Zelle, daneben als Plakette) und das bewirken sie. Farbe und Bezeichnung kannst du hier direkt ändern.',
    [...codeGroups.entries()].map(([g, rows]) => lgGroup(g, rows)),
    h('a.btn.btn-small', { href: '#/einstellungen?tab=kuerzel', title: 'Eigene Kürzel anlegen, Wirkung ändern, löschen' }, '＋ Kürzel anlegen / Wirkung ändern →'));

  // ---------- 2. Ampel ----------
  const statusRows = LG_STATUS.map((x) => {
    const saved = appearance(state).statusColors || {};
    const custom = !!(saved[x.bg] || (x.fg && saved[x.fg]));
    const lbl = STATUS_COLOR_VARS.find(([p]) => p === x.fg)?.[1] || `${x.title} (${x.word})`;
    return lgRow({
      pv: [h('span.status-badge.status-' + x.st, x.word), h('i.lgd-amp.lgd-amp-' + x.st), h('span.lgd-bc.status-' + x.st, x.sample)],
      title: [h('strong', x.title), h('span.lgd-sub', ` – ${x.word}`)],
      meaning: x.meaning,
      tags: x.diff ? [h('span.lgd-tag.lgd-tag-info', `Ist/Soll ${x.sample} · oder ${x.diff}`)] : null,
      ctrl: [x.fg ? lgVarPicker(ctx, x.fg, 'statusColors', lbl, 'Schrift/Punkt', readOnly) : null,
        lgVarPicker(ctx, x.bg, 'statusColors', `${x.title} Hintergrund`, 'Hintergrund', readOnly),
        lgStd(custom, 'Standardfarben wiederherstellen', () => saveAppearance(ctx, (ap) => { const n = { ...(ap.statusColors || {}) }; delete n[x.bg]; if (x.fg) delete n[x.fg]; ap.statusColors = n; }, `Ampel „${x.word}“: Standard`), readOnly)],
      search: `ampel besetzung status ${x.word} ${x.title} ${x.meaning}`,
      custom,
    });
  });
  statusRows.push(
    lgRow({ pv: [h('span.lgd-bc.status-over', '+1'), h('span.lgd-bc.status-under', '−2'), h('span.lgd-bc.status-ok', '0')], title: h('strong', '+ / − Zahlen in den Besetzungszeilen'),
      meaning: 'Ist − Soll je Halbtag: +1 = eine Person mehr als nötig, −2 = zwei fehlen, 0 = genau besetzt. Umschaltbar auf „Ist/Soll“ (z. B. 5/5).', search: 'plus minus zahl ist soll besetzung differenz' }),
    lgRow({ pv: h('i.lgd-amp.lgd-amp-ok.lgd-risk'), title: h('strong', '⚠ in der Ampel'),
      meaning: 'Jetzt ausreichend – wird aber knapp, wenn die offenen Urlaubsanträge genehmigt werden.', search: 'warnung knapp antrag ampel' }));
  const ampSec = lgSection('ampel', '🚦', 'Ampel / Besetzung',
    'Die Ampel-Zeile im Planer und die Besetzungszeilen darunter zeigen, ob genug Personal da ist. Schrift-/Punktfarbe und Hintergrund kannst du anpassen – achte auf gute Unterscheidbarkeit (auch bei Rot-Grün-Schwäche).',
    lgGroup(null, statusRows));

  // ---------- 3. Kalenderfarben ----------
  const calSaved = appearance(state).calendarColors || {};
  const calRows = CALENDAR_COLOR_VARS.map(([prop, label]) => {
    const p = LG_CAL[prop] || { chip: label };
    const v = `var(${prop})`;
    const pv = [];
    if (p.col) pv.push(h('span.lgd-cell.lgd-cell-col' + (p.today ? '.lgd-cell-today' : ''), { style: { background: `color-mix(in srgb, ${v} ${p.col}%, var(--surface))` } }, p.today ? '21' : ''));
    if (p.dot) pv.push(h('span.lgd-cell', h('i.lgd-dot', { style: { background: v } })));
    if (p.line) pv.push(h('span.lgd-cell.lgd-cell-date', { style: { boxShadow: `inset 0 -4px 0 ${v}` } }, '18'));
    if (p.bar) pv.push(h('span.lgd-cell.lgd-cell-date', { style: { backgroundImage: `linear-gradient(${v}, ${v})`, backgroundSize: '100% 5px', backgroundRepeat: 'no-repeat' } }, '18'));
    if (p.hr) pv.push(h('span.lgd-cell', h('b.lgd-hr', { style: { background: v, color: p.fg } }, p.hr), 't'));
    if (p.chip) pv.push(h('span.lgd-chip' + (p.border ? '.lgd-chip-ev' : '') + (p.note ? '.lgd-chip-note' : ''), { style: p.border ? { borderLeftColor: v, background: `color-mix(in srgb, ${v} 20%, var(--surface))` } : { background: v, color: p.txt ? 'var(--text)' : '' } }, p.chip));
    return lgRow({
      pv, title: h('strong', label), meaning: `${COLOR_HELP[prop] || ''}${p.where ? ' · ' + p.where : ''}`,
      ctrl: [lgVarPicker(ctx, prop, 'calendarColors', label, null, readOnly),
        lgStd(!!calSaved[prop], `Standardfarbe (${defaultVar(prop).toUpperCase()}) wiederherstellen`, () => saveAppearance(ctx, (ap) => { const n = { ...(ap.calendarColors || {}) }; delete n[prop]; ap.calendarColors = n; }, `Farbe „${label}“: Standard`), readOnly)],
      search: `kalender farbe tag ${label} ${COLOR_HELP[prop] || ''} ${p.where || ''} ${p.chip || ''}`,
      custom: !!calSaved[prop],
    });
  });
  const cats = [['privat', 'Privat', 'var(--focus)', 'Fokusfarbe (blau)'], ['apotheke', 'Apotheke', 'var(--c-event)', 'Termin-Farbe oben'], ['personal', 'Personal / Team', 'var(--st-over)', 'Ampel grün'], ['extern', 'Extern', 'var(--gold)', 'Akzentfarbe (Darstellung)']];
  calRows.push(lgRow({
    pv: h('span.lgd-chips', cats.map(([, l, c]) => h('span.lgd-chip.lgd-chip-ev', { style: { borderLeftColor: c, background: `color-mix(in srgb, ${c} 20%, var(--surface))` } }, l))),
    title: h('strong', 'Termin-Kategorien'),
    meaning: 'Termine haben links einen farbigen Streifen je Kategorie: ' + cats.map(([, l, , w]) => `${l} = ${w}`).join(', ') + '. Private Termine zusätzlich mit 🔒.',
    search: 'termin kategorie privat apotheke personal team extern',
  }));
  const calSec = lgSection('kalender', '🗓️', 'Kalender-Kategorien & Tagesfarben',
    'Farben für besondere Tage und Einträge – im Planer als Spaltenfarbe oder Punkt, im Kalender als farbiges Feld. Im Dunkelmodus werden helle Standardfarben automatisch abgedunkelt; eigene Farben gelten in beiden Modi.',
    lgGroup(null, calRows));

  // ---------- 4. Markierungen ----------
  const marks = markColors(state);
  const updMark = (i, fn, label) => ctx.store.update((st) => {
    const list = (Array.isArray(st.settings.markColors) && st.settings.markColors.length === 6 ? st.settings.markColors : DEFAULT_MARK_COLORS).map((m) => ({ ...m }));
    fn(list[i]); st.settings.markColors = list;
  }, label);
  const markRows = marks.map((m, i) => {
    const def = DEFAULT_MARK_COLORS[i];
    const pvCell = h('span.lgd-cell.lgd-mcell', codeChip(state, ['t', 'v', 'u', 't', 'n', 'k'][i], { small: true }), h('i.lgd-mkc'));
    const pill = h('span.lgd-mpill', h('i.lgd-mdot'), h('span', m.label || def.label));
    const wrap = h('span.lgd-mwrap', pvCell, pill);
    wrap.style.setProperty('--mk', m.color);
    const color = h('input.input.set-color.lgd-color', { type: 'color', value: toHex(m.color) || def.color, disabled: readOnly, 'aria-label': `Farbe Markierung ${i + 1}`, dataset: { lgk: 'mc' + i } });
    color.addEventListener('input', () => wrap.style.setProperty('--mk', color.value));
    color.addEventListener('change', () => updMark(i, (x) => { x.color = color.value; }, `Markierungsfarbe ${i + 1} geändert`));
    const label = input({ value: m.label || '', maxlength: 30, placeholder: def.label, disabled: readOnly, class: 'lgd-label', 'aria-label': `Bezeichnung Markierung ${i + 1}`, dataset: { lgk: 'ml' + i } });
    label.addEventListener('input', () => { pill.lastChild.textContent = label.value || def.label; });
    label.addEventListener('change', () => { const v = label.value.trim() || def.label; if (v !== m.label) updMark(i, (x) => { x.label = v; }, `Markierung „${v}“ benannt`); });
    const changed = String(m.color).toLowerCase() !== def.color || m.label !== def.label;
    return lgRow({
      pv: wrap,
      title: [h('span.lgd-mnum', String(i + 1)), label],
      tags: [h('span.lgd-tag.lgd-tag-info', h('kbd', 'Umschalt'), ' + ', h('kbd', String(i + 1)), ' im Planer')],
      ctrl: [h('label.lgd-pick', color, h('small', 'Farbe')),
        lgStd(changed, `Standard (${def.label}) wiederherstellen`, () => updMark(i, (x) => { x.color = def.color; x.label = def.label; }, `Markierung ${i + 1} zurückgesetzt`), readOnly)],
      search: `markierung markieren ${i + 1} ${m.label} ${def.label} umschalt`,
      custom: changed,
    });
  });
  markRows.push(lgRow({ pv: h('span.lgd-sym-txt', h('kbd', 'Umschalt'), ' + ', h('kbd', '0')), title: h('strong', 'Markierung entfernen'),
    meaning: 'Entfernt die Markierung (das Kürzel bleibt). Markierungen setzt du auch über die Malen-Leiste oder per Klick auf das Feld.', search: 'markierung entfernen löschen umschalt 0' }));
  const markSec = lgSection('markierungen', '🖍️', 'Markierungen (Person + Tag)',
    'Hebt eine Person an einem Tag hervor: farbiger Rahmen und Eck-Dreieck unten rechts – das Kürzel bleibt lesbar. Gib jeder Farbe eine Bezeichnung, damit alle wissen, was sie bedeutet.',
    lgGroup(null, markRows),
    h('a.btn.btn-small', { href: '#/einstellungen?tab=markierungen' }, 'Mehr zu Markierungen →'));

  // ---------- 5. Symbole ----------
  const symSec = lgSection('symbole', '🔣', 'Symbole & Zeichen',
    'Was die kleinen Zeichen in Planer, Kalender und Übersicht bedeuten (nur Erklärung).',
    LG_SYMBOLS.map((g) => lgGroup(g.group, g.items.map((x) => lgRow({
      pv: typeof x.pv === 'function' ? x.pv(state) : h('span.lgd-sym', x.pv),
      title: h('strong', x.title), meaning: x.meaning,
      search: `symbol zeichen ${g.group} ${typeof x.pv === 'string' ? x.pv : ''} ${x.title} ${x.meaning}`,
    })))));

  const sections = [codesSec, ampSec, calSec, markSec, symSec];

  // ---------- Kopf: Suche, Drucken, Zurücksetzen ----------
  const nCustom = legendCustomCount(state);
  const search = h('input.input.set-search.lgd-search', { type: 'search', placeholder: 'In der Legende suchen …  (z.B. Urlaub, rot, Notdienst, 🎂)', 'aria-label': 'In der Legende suchen', value: legendQuery, autocomplete: 'off' });
  const count = h('span.set-search-count', { 'aria-live': 'polite' });
  const empty = h('div.empty-hint.lgd-empty.lgd-hide', h('p', 'Nichts gefunden.'), h('p.muted', 'Versuch es z.B. mit „Urlaub“, „Ampel“, „Feiertag“ oder „Markierung“.'));
  const applyFilter = () => {
    legendQuery = search.value;
    const words = norm(search.value).split(/\s+/).filter(Boolean);
    let total = 0;
    for (const sec of sections) {
      let secN = 0;
      for (const g of sec.querySelectorAll('.lgd-group')) {
        let gn = 0;
        for (const r of g.querySelectorAll('.lgd-row')) {
          const hay = r.dataset.q + ' ' + sec.dataset.title;
          const ok = words.every((w) => hay.includes(w));
          r.classList.toggle('lgd-hide', !ok);
          if (ok) gn++;
        }
        g.classList.toggle('lgd-hide', !gn);
        secN += gn;
      }
      sec.classList.toggle('lgd-hide', !secN);
      total += secN;
    }
    empty.classList.toggle('lgd-hide', total > 0);
    count.textContent = words.length ? `${total} ${total === 1 ? 'Eintrag' : 'Einträge'}` : '';
  };
  search.addEventListener('input', applyFilter);
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = ''; applyFilter(); } });

  const jump = h('nav.lgd-jump', { 'aria-label': 'Abschnitte der Legende' },
    [['codes', '🎨 Kürzel'], ['ampel', '🚦 Ampel'], ['kalender', '🗓️ Kalender'], ['markierungen', '🖍️ Markierungen'], ['symbole', '🔣 Symbole']].map(([id, l]) => h('button.btn.btn-small.btn-ghost', {
      type: 'button', onclick: () => { if (legendQuery) { search.value = ''; applyFilter(); } document.getElementById('lgd-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    }, l)));

  const toolbar = h('div.card.lgd-toolbar',
    h('div.lgd-toolbar-row',
      h('div.set-search-wrap.lgd-search-wrap', h('span.set-search-icon', { 'aria-hidden': 'true' }, '🔍'), search, count),
      h('div.lgd-actions',
        h('button.btn', { type: 'button', onclick: () => printLegend() }, '🖨 Legende drucken'),
        h('button.btn', { type: 'button', disabled: readOnly || !nCustom, title: nCustom ? `${nCustom} angepasste Farbe(n)` : 'Alle Farben sind schon Standard', onclick: () => resetAllColors(ctx, nCustom) }, nCustom ? `↺ Alle Farben auf Standard (${nCustom})` : '↺ Alle Farben auf Standard'))),
    jump,
    h('p.set-explain.lgd-hint', readOnly ? 'Nur-Lesen: Du kannst die Legende ansehen und drucken, aber nichts ändern.'
      : 'Tipp: Beim Ziehen im Farbwähler ändern sich Vorschau, Planer und Kalender sofort; gespeichert wird beim Loslassen. Jede Änderung lässt sich mit ↶ (Strg+Z) rückgängig machen.'));

  const printHead = h('div.lgd-print-head', h('strong', 'Chef-Kalender – Legende aller Zeichen & Farben'), h('small', 'Stand ' + D.fmt(D.today())));
  const wrap = h('div.lgd', printHead, readOnly ? readOnlyBanner() : null, toolbar, empty, sections);
  wrap.addEventListener('focusin', (e) => { const k = e.target?.dataset?.lgk; legendFocus.key = k || ''; legendFocus.t = Date.now(); });
  wrap.addEventListener('input', () => { legendFocus.t = Date.now(); });
  wrap.addEventListener('change', () => { legendFocus.t = Date.now(); });
  root.append(wrap);
  applyFilter();

  // Fokus nach dem Speichern (Neuzeichnen) wiederherstellen
  if (legendFocus.key && Date.now() - legendFocus.t < 4000) {
    const key = legendFocus.key;
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const el = [...wrap.querySelectorAll('[data-lgk]')].find((x) => x.dataset.lgk === key);
      el?.focus({ preventScroll: true });
    });
  }
}

async function resetAllColors(ctx, n) {
  if (!(await confirmDialog(`Alle ${n} angepassten Farben (Kürzel, Ampel, Kalender, Markierungen) auf den Standard zurücksetzen? Die Bezeichnungen bleiben erhalten. Rückgängig geht mit ↶ bzw. Strg+Z.`, { title: 'Alle Farben auf Standard', ok: 'Zurücksetzen' }))) return;
  try {
    ctx.store.update((s) => {
      s.settings.appearance = { ...appearance(s), calendarColors: {}, statusColors: {} };
      for (const c of s.codes) { const d = DEFAULT_CODES.find((x) => x.id === c.id); if (d) { c.color = d.color; c.text = d.text; } }
      const list = Array.isArray(s.settings.markColors) && s.settings.markColors.length === 6 ? s.settings.markColors : DEFAULT_MARK_COLORS;
      s.settings.markColors = list.map((m, i) => ({ ...m, id: DEFAULT_MARK_COLORS[i].id, color: DEFAULT_MARK_COLORS[i].color }));
    }, 'Alle Farben auf Standard');
  } finally { liveClear(); }
  toast('Alle Farben stehen wieder auf Standard.', { type: 'success', timeout: 6000, action: { label: 'Rückgängig', run: () => ctx.store.undo() } });
}

function printLegend() {
  const root = document.documentElement;
  root.classList.add('lgd-print');
  // Hochformat nur für die Legende (print.css stellt sonst A4 quer für den Planer ein)
  const page = h('style#lgd-page', '@page { size: A4 portrait; margin: 10mm; }');
  document.head.append(page);
  const done = () => { root.classList.remove('lgd-print'); page.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  try { window.print(); } finally { setTimeout(done, 1500); }
}

// =====================================================================================
// PASSWORT & SICHERHEIT
// =====================================================================================
const AUTOLOCK = [{ value: '0', label: 'nie' }, { value: '5', label: 'nach 5 Minuten' }, { value: '10', label: 'nach 10 Minuten' }, { value: '15', label: 'nach 15 Minuten' }, { value: '30', label: 'nach 30 Minuten' }, { value: '60', label: 'nach 60 Minuten' }];

/** Grobe Passwortstärke 0–4 */
export function passwordStrength(pw) {
  const s = String(pw || '');
  if (!s) return { score: 0, label: '' };
  let score = 0;
  if (s.length >= 8) score++;
  if (s.length >= 12) score++;
  if (s.length >= 16) score++;
  const classes = [/[a-zäöüß]/, /[A-ZÄÖÜ]/, /\d/, /[^A-Za-z0-9äöüÄÖÜß]/].filter((r) => r.test(s)).length;
  if (classes >= 3) score++;
  if (/^(.)\1+$/.test(s) || /^(1234|passwort|password|qwert|apotheke)/i.test(s)) score = 0;
  if (s.length < 8) score = Math.min(score, 1);
  score = Math.min(4, score);
  return { score, label: ['sehr schwach', 'schwach', 'mittel', 'gut', 'stark'][score] };
}

function pwInput(label, attrs = {}) {
  const inp = h('input.input', { type: 'password', autocomplete: 'new-password', ...attrs, 'aria-label': label });
  const eye = h('button.icon-btn.set-pw-eye', { type: 'button', title: 'Passwort anzeigen', 'aria-label': 'Passwort anzeigen', onclick: () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; eye.textContent = show ? '🙈' : '👁'; } }, '👁');
  return { el: h('label.field', h('span.field-label', label), h('span.set-pw-wrap', inp, eye)), input: inp };
}

function strengthMeter(inp) {
  const bar = h('span.set-strength-bar');
  const txt = h('small.set-strength-txt');
  const wrap = h('div.set-strength', { 'data-score': '0' }, h('span.set-strength-track', bar), txt);
  const upd = () => { const r = passwordStrength(inp.value); wrap.dataset.score = String(inp.value ? r.score : -1); bar.style.width = inp.value ? ((r.score + 1) * 20) + '%' : '0'; txt.textContent = inp.value ? 'Stärke: ' + r.label + (inp.value.length < 8 ? ` (noch ${8 - inp.value.length} Zeichen)` : '') : 'Mindestens 8 Zeichen. Tipp: ein ganzer Satz, z.B. „Mein Hund frisst 3 Möhren!“'; };
  inp.addEventListener('input', upd);
  upd();
  return wrap;
}

function errText(e) { return String(e?.message || e || 'Unbekannter Fehler'); }

function renderSecurity(root, ctx) {
  const sec = ctx.store.security;
  const s = ctx.state.settings;
  const secSettings = { autoLockMinutes: 15, lockOnStart: true, ...(s.security || {}) };
  const available = secAvailable(sec);
  const enabled = available && !!safe(() => sec.isEnabled());
  const role = enabled ? safe(() => sec.role?.()) : null;
  const viewer = enabled && (role === 'viewer' || !!safe(() => sec.isReadOnly?.()));
  const info = enabled ? safe(() => sec.info?.(), null) : null;
  const hasViewerPw = info ? !!info.hasViewer : null;
  const viaRecovery = enabled && safe(() => sec.unlockedWith?.()) === 'recovery';
  const call = async (fn, ok) => {
    try { const r = await fn(); if (ok) toast(ok, { type: 'success', timeout: 5000 }); ctx.refresh(); return r ?? true; } catch (e) { console.error(e); toast(errText(e), { type: 'error', timeout: 6000 }); return null; }
  };

  // Status
  const statusCard = card(null,
    h('div.set-sec-status' + (enabled ? '.is-on' : '.is-off'),
      h('span.set-sec-icon', { 'aria-hidden': 'true' }, enabled ? '🔒' : '🔓'),
      h('div.grow',
        h('h2', !available ? 'Passwortschutz wird geladen …' : enabled ? 'Passwortschutz ist eingeschaltet' : 'Passwortschutz ist ausgeschaltet'),
        h('p.set-explain', !available
          ? 'Dieser Teil des Programms ist noch nicht verfügbar. Lade die Seite neu – falls die Meldung bleibt, ist der Passwortschutz in dieser Version noch nicht enthalten.'
          : enabled
            ? (viewer ? 'Du bist mit dem Nur-Lesen-Passwort angemeldet: du kannst alles ansehen, aber nichts ändern.' : 'Du bist mit dem Haupt-Passwort angemeldet (volle Rechte). Deine Daten werden verschlüsselt im Browser gespeichert.')
            : 'Jeder, der an diesen Computer kommt, kann den Chef-Kalender öffnen – auch Krankheitstage und Notizen. Schalte den Schutz ein, wenn andere Zugriff auf das Gerät haben.')),
      enabled ? h('div.set-sec-role', h('span.pill', viewer ? '👁 Nur lesen' : '👑 Chef (volle Rechte)'),
        h('button.btn.btn-primary', { type: 'button', onclick: () => { try { sec.lock(); } catch (e) { toast(errText(e), { type: 'error' }); } } }, '🔒 Jetzt sperren')) : null));

  const cards = [statusCard];

  if (available && !enabled) cards.push(enableCard(ctx, sec));

  if (available && enabled && !viewer) {
    // Passwort ändern
    const oldPw = pwInput('Aktuelles Passwort (oder Wiederherstellungscode)', { autocomplete: 'current-password' });
    const newPw = pwInput('Neues Passwort');
    const newPw2 = pwInput('Neues Passwort wiederholen');
    const err1 = h('p.danger-text.set-err', { role: 'alert' });
    const changeCard = card('Passwort ändern',
      viaRecovery ? h('p.set-warnbox', '🔑 Du hast mit dem Wiederherstellungscode entsperrt. Vergib jetzt am besten ein neues Passwort – oben den Code eingeben, darunter das neue Passwort.') : null,
      h('div.form-grid.set-sec-form', oldPw.el, h('div.stack', newPw.el, strengthMeter(newPw.input)), newPw2.el),
      err1,
      h('div.row.set-actions', h('button.btn.btn-primary', { type: 'button', onclick: async (e) => {
        err1.textContent = '';
        if (!oldPw.input.value) { err1.textContent = 'Bitte das aktuelle Passwort eingeben.'; oldPw.input.focus(); return; }
        if (newPw.input.value.length < 8) { err1.textContent = 'Das neue Passwort muss mindestens 8 Zeichen haben.'; newPw.input.focus(); return; }
        if (newPw.input.value !== newPw2.input.value) { err1.textContent = 'Die beiden neuen Passwörter stimmen nicht überein.'; newPw2.input.focus(); return; }
        e.target.disabled = true;
        try { await sec.changePassword(oldPw.input.value, newPw.input.value); toast('Passwort geändert. Dein Wiederherstellungscode bleibt gültig.', { type: 'success', timeout: 5000 }); ctx.refresh(); } catch (x) { err1.textContent = errText(x); e.target.disabled = false; }
      } }, 'Passwort ändern')));

    // Nur-Lesen-Passwort
    const vAdmin = pwInput('Dein Haupt-Passwort (zur Bestätigung)', { autocomplete: 'current-password' });
    const vPw = pwInput('Nur-Lesen-Passwort für Mitarbeitende');
    const err2 = h('p.danger-text.set-err', { role: 'alert' });
    const viewerCard = card('Nur-Lesen-Zugang für Mitarbeitende',
      explain('Mit einem zweiten Passwort können z.B. Mitarbeitende den Kalender ansehen, aber nichts ändern. Es muss sich vom Haupt-Passwort unterscheiden.'),
      hasViewerPw === true ? h('p', '✅ Ein Nur-Lesen-Passwort ist eingerichtet.') : hasViewerPw === false ? h('p.muted', 'Derzeit ist kein Nur-Lesen-Passwort eingerichtet.') : null,
      h('div.form-grid.set-sec-form', vAdmin.el, h('div.stack', vPw.el, strengthMeter(vPw.input))),
      err2,
      h('div.row.set-actions',
        h('button.btn.btn-primary', { type: 'button', onclick: async (e) => {
          err2.textContent = '';
          if (!vAdmin.input.value) { err2.textContent = 'Bitte dein Haupt-Passwort eingeben.'; vAdmin.input.focus(); return; }
          if (vPw.input.value.length < 8) { err2.textContent = 'Das Nur-Lesen-Passwort muss mindestens 8 Zeichen haben.'; vPw.input.focus(); return; }
          if (vPw.input.value === vAdmin.input.value) { err2.textContent = 'Das Nur-Lesen-Passwort muss sich vom Haupt-Passwort unterscheiden.'; return; }
          e.target.disabled = true;
          try { await sec.setViewerPassword(vAdmin.input.value, vPw.input.value); toast('Nur-Lesen-Passwort gespeichert.', { type: 'success' }); ctx.refresh(); } catch (x) { err2.textContent = errText(x); e.target.disabled = false; }
        } }, 'Nur-Lesen-Passwort setzen'),
        hasViewerPw !== false ? h('button.btn.btn-ghost', { type: 'button', onclick: async (e) => {
          err2.textContent = '';
          if (!vAdmin.input.value) { err2.textContent = 'Bitte dein Haupt-Passwort eingeben, um den Nur-Lesen-Zugang zu entfernen.'; vAdmin.input.focus(); return; }
          e.target.disabled = true;
          try { await sec.setViewerPassword(vAdmin.input.value, null); toast('Nur-Lesen-Zugang entfernt.', { type: 'success' }); ctx.refresh(); } catch (x) { err2.textContent = errText(x); e.target.disabled = false; }
        } }, 'Nur-Lesen-Zugang entfernen') : null));

    // Wiederherstellungscode
    const rAdmin = pwInput('Dein Haupt-Passwort', { autocomplete: 'current-password' });
    const err3 = h('p.danger-text.set-err', { role: 'alert' });
    const recoveryCard = card('Wiederherstellungscode',
      explain('Mit dem Wiederherstellungscode kommst du an deine Daten, falls du das Passwort vergisst. Hast du ihn verlegt, erzeuge hier einen neuen – der alte Code ist dann ungültig.'),
      h('div.form-grid.set-sec-form', rAdmin.el),
      err3,
      h('div.row.set-actions', h('button.btn', { type: 'button', onclick: async (e) => {
        err3.textContent = '';
        if (!rAdmin.input.value) { err3.textContent = 'Bitte dein Haupt-Passwort eingeben.'; rAdmin.input.focus(); return; }
        e.target.disabled = true;
        try { const code = await sec.newRecoveryCode(rAdmin.input.value); rAdmin.input.value = ''; await recoveryDialog(typeof code === 'string' ? code : code?.recoveryCode, { renewed: true }); ctx.refresh(); } catch (x) { err3.textContent = errText(x); e.target.disabled = false; }
      } }, '🔑 Neuen Wiederherstellungscode erzeugen')));

    // Ausschalten
    const dAdmin = pwInput('Dein Haupt-Passwort', { autocomplete: 'current-password' });
    const err4 = h('p.danger-text.set-err', { role: 'alert' });
    const disableCard = card('Passwortschutz ausschalten',
      explain('Die Daten werden danach wieder unverschlüsselt im Browser gespeichert. Jeder mit Zugang zu diesem Computer kann sie dann lesen.'),
      h('div.form-grid.set-sec-form', dAdmin.el),
      err4,
      h('div.row.set-actions', h('button.btn.btn-danger', { type: 'button', onclick: async (e) => {
        err4.textContent = '';
        if (!dAdmin.input.value) { err4.textContent = 'Bitte dein Haupt-Passwort eingeben.'; dAdmin.input.focus(); return; }
        if (!(await confirmDialog('Passwortschutz wirklich ausschalten? Die Daten sind danach nicht mehr verschlüsselt.', { title: 'Schutz ausschalten', ok: 'Ausschalten', danger: true }))) return;
        e.target.disabled = true;
        try { await sec.disable(dAdmin.input.value); toast('Passwortschutz ausgeschaltet.', { type: 'success' }); ctx.refresh(); } catch (x) { err4.textContent = errText(x); e.target.disabled = false; }
      } }, 'Schutz ausschalten …')));
    disableCard.classList.add('set-danger');

    cards.push(h('div.grid-2', changeCard, viewerCard), recoveryCard);
    cards.push(lockCard(ctx, secSettings, enabled), disableCard);
  } else if (!viewer) {
    cards.push(lockCard(ctx, secSettings, enabled));
  }

  cards.push(card('So schützt der Chef-Kalender deine Daten',
    h('ul.set-list',
      h('li', h('strong', 'Verschlüsselung im Browser: '), 'Bei eingeschaltetem Schutz werden alle Daten mit AES-256 verschlüsselt, bevor sie gespeichert werden. Das Passwort selbst wird nirgends gespeichert.'),
      h('li', h('strong', 'Wiederherstellungscode: '), 'Er ist der Ersatzschlüssel. Drucke ihn aus oder schreibe ihn auf und bewahre ihn sicher auf (z.B. im Tresor).'),
      h('li.danger-text', h('strong', 'Wichtig: '), 'Ohne Passwort UND ohne Wiederherstellungscode sind die Daten verloren – niemand (auch nicht der Entwickler) kann sie dann wiederherstellen.'),
      h('li', h('strong', 'Sicherungen: '), 'Beim Herunterladen einer Sicherung (Daten & Sicherung) wählst du, ob die Datei verschlüsselt (empfohlen) oder unverschlüsselt erstellt wird.'),
      h('li', h('strong', 'Nur-Lesen-Zugang: '), 'Mitarbeitende mit dem zweiten Passwort sehen alles, können aber nichts ändern – auch keine Einstellungen.'),
      h('li', 'Die Sperre schützt vor neugierigen Blicken. Sperre trotzdem auch Windows (', h('kbd', 'Win'), '+', h('kbd', 'L'), '), wenn du den Platz verlässt.'))));

  root.append(...cards);
}

function enableCard(ctx, sec) {
  const pw = pwInput('Passwort *');
  const pw2 = pwInput('Passwort wiederholen *');
  const withViewer = checkbox('Zusätzlich ein Nur-Lesen-Passwort für Mitarbeitende einrichten', false);
  const vPw = pwInput('Nur-Lesen-Passwort');
  const vBox = h('div.stack.hidden.set-sec-viewer', vPw.el, strengthMeter(vPw.input), h('small.muted', 'Wer sich damit anmeldet, kann alles ansehen, aber nichts ändern.'));
  withViewer.input.addEventListener('change', () => vBox.classList.toggle('hidden', !withViewer.input.checked));
  const err = h('p.danger-text.set-err', { role: 'alert' });
  const btn = h('button.btn.btn-primary', { type: 'button' }, '🔒 Passwortschutz einschalten');
  btn.addEventListener('click', async () => {
    err.textContent = '';
    const a = pw.input.value;
    if (a.length < 8) { err.textContent = 'Das Passwort muss mindestens 8 Zeichen haben.'; pw.input.focus(); return; }
    if (passwordStrength(a).score < 1) { err.textContent = 'Dieses Passwort ist zu leicht zu erraten. Bitte wähle ein anderes.'; pw.input.focus(); return; }
    if (a !== pw2.input.value) { err.textContent = 'Die beiden Passwörter stimmen nicht überein.'; pw2.input.focus(); return; }
    let viewerPw = null;
    if (withViewer.input.checked) {
      viewerPw = vPw.input.value;
      if (viewerPw.length < 8) { err.textContent = 'Das Nur-Lesen-Passwort muss mindestens 8 Zeichen haben.'; vPw.input.focus(); return; }
      if (viewerPw === a) { err.textContent = 'Das Nur-Lesen-Passwort muss sich vom Haupt-Passwort unterscheiden.'; vPw.input.focus(); return; }
    }
    btn.disabled = true;
    btn.textContent = 'Wird verschlüsselt …';
    let res;
    try { res = await sec.enable(a, { viewerPw }); } catch (e) { console.error(e); err.textContent = errText(e); btn.disabled = false; btn.textContent = '🔒 Passwortschutz einschalten'; return; }
    const code = typeof res === 'string' ? res : res?.recoveryCode;
    if (code) await recoveryDialog(code);
    toast('Passwortschutz ist eingeschaltet. Deine Daten sind jetzt verschlüsselt.', { type: 'success', timeout: 6000 });
    ctx.refresh();
  });
  const supported = safe(() => sec.isSupported?.(), true) !== false;
  if (!supported) btn.disabled = true;
  return card('Passwortschutz einschalten',
    supported ? null : h('p.set-warnbox', '⚠ Dieser Browser kann nicht verschlüsseln. Bitte nutze einen aktuellen Microsoft Edge oder Google Chrome.'),
    explain('Nach dem Einschalten fragt der Chef-Kalender beim Öffnen nach dem Passwort. Die Daten werden verschlüsselt gespeichert. Du bekommst einen Wiederherstellungscode – bitte sicher aufbewahren!'),
    h('div.form-grid.set-sec-form', h('div.stack', pw.el, strengthMeter(pw.input)), pw2.el),
    h('div.set-switch', withViewer.el, vBox),
    err,
    h('div.row.set-actions', btn));
}

function lockCard(ctx, secSettings, enabled) {
  const sel = select(AUTOLOCK, String(secSettings.autoLockMinutes ?? 15), {
    'aria-label': 'Automatisch sperren',
    onchange: (e) => ctx.store.update((s) => { s.settings.security = { ...(s.settings.security || {}), autoLockMinutes: Number(e.target.value) }; }, 'Automatische Sperre geändert'),
  });
  return card('Automatische Sperre',
    h('div.form-grid.set-sec-form',
      field('Sperren, wenn nicht benutzt', sel, enabled ? 'Danach ist zum Weiterarbeiten das Passwort nötig.' : 'Wirkt, sobald der Passwortschutz eingeschaltet ist.'),
      h('div.field', h('span.field-label', 'Beim Start'), h('p.set-explain.set-start-info', enabled ? '🔒 Beim Öffnen wird immer nach dem Passwort gefragt – die Daten sind verschlüsselt und können ohne Passwort gar nicht gelesen werden.' : 'Sobald der Passwortschutz an ist, fragt der Chef-Kalender beim Öffnen immer nach dem Passwort.'))));
}

/** Großer Dialog mit dem Wiederherstellungscode. Schließen erst nach Bestätigung möglich (kein Esc, kein Klick daneben). */
function recoveryDialog(code, { renewed = false } = {}) {
  return new Promise((resolve) => {
    if (!code) { resolve(); return; }
    const prevFocus = document.activeElement;
    const confirmBox = checkbox('Ich habe den Code sicher aufbewahrt (ausgedruckt oder aufgeschrieben).', false);
    const done = h('button.btn.btn-primary', { type: 'button', disabled: true }, 'Fertig');
    confirmBox.input.addEventListener('change', () => { done.disabled = !confirmBox.input.checked; });
    const codeEl = h('div.set-recovery-code', { tabindex: '0', 'aria-label': 'Wiederherstellungscode' }, code);
    const copy = h('button.btn', { type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(code); copy.textContent = '✓ Kopiert'; } catch { const r = document.createRange(); r.selectNodeContents(codeEl); getSelection().removeAllRanges(); getSelection().addRange(r); copy.textContent = 'Markiert – Strg+C drücken'; }
      setTimeout(() => { copy.textContent = '📋 Kopieren'; }, 2500);
    } }, '📋 Kopieren');
    const print = h('button.btn', { type: 'button', onclick: () => printRecovery(code) }, '🖨 Drucken');
    const dlg = h('div.modal.set-recovery', { role: 'alertdialog', 'aria-modal': 'true', 'aria-label': 'Dein Wiederherstellungscode', tabindex: '-1' },
      h('header.modal-head', h('h2', renewed ? '🔑 Dein neuer Wiederherstellungscode' : '🔑 Dein Wiederherstellungscode')),
      h('div.modal-body.stack',
        h('p', 'Mit diesem Code kommst du an deine Daten, wenn du das Passwort vergessen hast. ', h('strong', 'Er wird nur jetzt angezeigt.')),
        codeEl,
        h('div.row', copy, print),
        h('div.set-warnbox', h('strong', '⚠ Ohne Passwort und ohne diesen Code sind deine Daten für immer verloren.'), h('br'), 'Drucke ihn aus oder schreibe ihn ab und bewahre ihn getrennt vom Computer auf – nicht als Datei auf demselben Computer.'),
        renewed ? h('p.muted', 'Der bisherige Wiederherstellungscode ist ab sofort ungültig.') : null,
        confirmBox.el),
      h('footer.modal-actions', done));
    const backdrop = h('div.modal-backdrop.set-recovery-backdrop', dlg);
    const trap = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); }
      if (e.key === 'Tab') {
        const f = [...dlg.querySelectorAll('button:not(:disabled), input, [tabindex="0"]')];
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
      }
    };
    done.addEventListener('click', () => { document.removeEventListener('keydown', trap, true); backdrop.remove(); prevFocus?.focus?.(); resolve(); });
    document.addEventListener('keydown', trap, true);
    document.body.appendChild(backdrop);
    setTimeout(() => codeEl.focus(), 30);
  });
}

function printRecovery(code) {
  const w = window.open('', '_blank', 'width=640,height=520');
  if (!w) { toast('Das Druckfenster wurde blockiert. Bitte schreibe den Code ab.', { type: 'warn' }); return; }
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  w.document.write(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Chef-Kalender – Wiederherstellungscode</title>
<style>body{font:15px/1.5 "Segoe UI",Arial,sans-serif;margin:40px;color:#111}h1{font-size:20px}.code{font:700 22px ui-monospace,Consolas,monospace;letter-spacing:2px;border:2px dashed #333;padding:18px;margin:20px 0;word-break:break-all;text-align:center}small{color:#555}</style></head>
<body><h1>Chef-Kalender – Wiederherstellungscode</h1><p>Erstellt am ${esc(new Date().toLocaleString('de-DE'))}</p>
<div class="code">${esc(code)}</div>
<p>Mit diesem Code kannst du deine Daten entschlüsseln, falls du das Passwort vergessen hast.</p>
<p><strong>Sicher aufbewahren</strong> (z.B. im Tresor) und nicht weitergeben. Ohne Passwort und ohne diesen Code sind die Daten verloren.</p>
<small>Erzeugst du einen neuen Code, ist dieser hier ungültig.</small>
<script>window.onload=function(){window.print();}<\/script></body></html>`);
  w.document.close();
}
