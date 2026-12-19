// App-Hülle: Navigation, Kopfzeile (Apotheke/Jahr), Router, Tastenkürzel, Start.
import * as store from './core/store.js';
import * as D from './core/dates.js';
import { h, clear, toast, $, modal } from './ui/dom.js';

// Ansichten (jede Datei exportiert default {id, title, icon, render(root, ctx)})
import dashboard from './views/dashboard.js';
import planner from './views/planner.js';
import calendar from './views/calendar.js';
import staffing from './views/staffing.js';
import staff from './views/staff.js';
import accounts from './views/accounts.js';
import duties from './views/duties.js';
import events from './views/events.js';
import settings from './views/settings.js';
import tools from './views/tools.js';
import onboarding from './views/onboarding.js';

export const VIEWS = [dashboard, planner, calendar, staffing, staff, accounts, duties, events, tools, settings];
const UI_KEY = store.STORAGE_PREFIX + 'ui_v1';

const ui = Object.assign({ pharmacyId: 'all', year: null, sidebar: window.innerWidth > 900 }, safeJSON(localStorage.getItem(UI_KEY)));
if (window.innerWidth <= 900) ui.sidebar = false; // auf dem Handy startet das Menü zugeklappt
function safeJSON(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }
function saveUI() { localStorage.setItem(UI_KEY, JSON.stringify(ui)); }

let route = { view: 'uebersicht', params: {} };
let main, nav, header;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query] = raw.split('?');
  const params = Object.fromEntries(new URLSearchParams(query || ''));
  return { view: path || 'uebersicht', params };
}

export function navigate(view, params = {}) {
  const q = new URLSearchParams(params).toString();
  location.hash = '#/' + view + (q ? '?' + q : '');
}

function ctx() {
  const state = store.get();
  const year = ui.year || state.settings.year || new Date().getFullYear();
  const pharmacyId = state.pharmacies.some((p) => p.id === ui.pharmacyId) ? ui.pharmacyId : 'all';
  return {
    state,
    store,
    params: route.params,
    year,
    pharmacyId,
    multiPharmacy: state.pharmacies.filter((p) => p.active !== false).length > 1,
    nav: navigate,
    setYear: (y) => { ui.year = Number(y); saveUI(); render(); },
    setPharmacy: (id) => { ui.pharmacyId = id; saveUI(); render(); },
    setParams: (p, replace = true) => {
      const q = new URLSearchParams({ ...route.params, ...p });
      for (const [k, v] of [...q]) if (v === '' || v === 'null' || v === 'undefined') q.delete(k);
      const url = '#/' + route.view + (q.toString() ? '?' + q : '');
      if (replace) history.replaceState(null, '', url); else history.pushState(null, '', url);
      route = parseHash();
      renderMain();
    },
    refresh: () => render(),
  };
}

function buildShell() {
  const root = $('#app');
  clear(root);
  header = h('header.topbar');
  nav = h('nav.sidebar', { 'aria-label': 'Hauptnavigation' });
  main = h('main.main', { id: 'main', tabindex: '-1' });
  root.append(header, h('div.layout' + (ui.sidebar ? '' : '.sidebar-collapsed'), nav, main));
}

function renderHeader() {
  const c = ctx();
  const st = c.state;
  const saveInfo = store.saveInfo();
  const years = [];
  for (let y = c.year - 3; y <= c.year + 3; y++) years.push(y);
  clear(header).append(
    h('button.icon-btn.menu-toggle', { 'aria-label': 'Menü ein-/ausblenden', onclick: () => { ui.sidebar = !ui.sidebar; saveUI(); $('.layout').classList.toggle('sidebar-collapsed', !ui.sidebar); } }, '☰'),
    h('a.brand', { href: '#/uebersicht' }, h('img', { src: 'icons/icon.svg', alt: '', width: 28, height: 28 }), h('span', 'Chef-Kalender')),
    h('div.topbar-controls',
      h('div.year-switch',
        h('button.icon-btn', { 'aria-label': 'Vorheriges Jahr', onclick: () => c.setYear(c.year - 1) }, '‹'),
        h('select.input.input-compact', { 'aria-label': 'Jahr', onchange: (e) => c.setYear(e.target.value) }, years.map((y) => h('option', { value: y, selected: y === c.year }, y))),
        h('button.icon-btn', { 'aria-label': 'Nächstes Jahr', onclick: () => c.setYear(c.year + 1) }, '›')),
      h('select.input.input-compact.pharmacy-switch', { 'aria-label': 'Apotheke', onchange: (e) => c.setPharmacy(e.target.value) },
        c.multiPharmacy ? h('option', { value: 'all', selected: c.pharmacyId === 'all' }, 'Alle Apotheken') : null,
        st.pharmacies.filter((p) => p.active !== false).map((p) => h('option', { value: p.id, selected: c.pharmacyId === p.id || (!c.multiPharmacy) }, p.name)))),
    h('div.topbar-right',
      h('button.icon-btn', { title: store.canUndo() ? 'Rückgängig: ' + store.undoLabel() + ' (Strg+Z)' : 'Nichts rückgängig zu machen', disabled: !store.canUndo(), onclick: () => store.undo() }, '↶'),
      h('button.icon-btn', { title: store.canRedo() ? 'Wiederholen: ' + store.redoLabel() + ' (Strg+Y)' : 'Nichts zu wiederholen', disabled: !store.canRedo(), onclick: () => store.redo() }, '↷'),
      h('span.save-state' + (saveInfo.ok ? '' : '.save-error'), { title: saveInfo.ok ? 'Automatisch im Browser gespeichert' + (saveInfo.file ? ' + Datei ' + (saveInfo.fileName || '') : '') : 'Speichern fehlgeschlagen: ' + saveInfo.error },
        saveInfo.ok ? (saveInfo.fileNeedsPermission ? '⚠ Datei' : '✓ gespeichert') : '⚠ Fehler'),
      h('button.icon-btn', { title: 'Hilfe & Tastenkürzel (?)', onclick: showHelp }, '?')));
  if (saveInfo.fileNeedsPermission) {
    const b = header.querySelector('.save-state');
    b.style.cursor = 'pointer';
    b.onclick = () => store.grantFilePermission();
  }
}

function renderNav() {
  clear(nav).append(h('ul', VIEWS.map((v) => h('li', h('a' + (route.view === v.id ? '.active' : ''), { href: '#/' + v.id, 'aria-current': route.view === v.id ? 'page' : null },
    h('span.nav-icon', { 'aria-hidden': 'true' }, v.icon), h('span.nav-label', v.title))))),
  backupReminder());
}

function backupReminder() {
  const st = store.get();
  const info = store.saveInfo();
  if (info.file) return null;
  const last = st.settings.lastBackupAt;
  const days = last ? D.diffDays(last.slice(0, 10), D.today()) : 999;
  if (days < 14) return null;
  return h('a.backup-reminder', { href: '#/einstellungen?tab=daten' }, '💾 ', last ? `Letzte Sicherung vor ${days} Tagen` : 'Noch keine Sicherung', h('br'), h('small', 'Jetzt sichern →'));
}

function renderMain() {
  const view = VIEWS.find((v) => v.id === route.view) || dashboard;
  document.title = view.title + ' · Chef-Kalender';
  clear(main);
  try {
    view.render(main, ctx());
  } catch (e) {
    console.error(e);
    main.append(h('div.error-box', h('h2', 'Hier ist etwas schiefgelaufen'), h('pre', String(e.stack || e)), h('p', 'Deine Daten sind sicher gespeichert. Bitte lade die Seite neu.')));
  }
}

function render() {
  if (store.isEmpty()) { renderOnboarding(); return; }
  if (!header) buildShell();
  renderHeader();
  renderNav();
  renderMain();
}

function renderOnboarding() {
  const root = $('#app');
  clear(root);
  header = null;
  onboarding.render(root, { store, done: () => { buildShell(); render(); } });
}

function showHelp() {
  modal({
    title: 'Hilfe & Tastenkürzel',
    wide: true,
    body: h('div.help',
      h('h3', 'Tastenkürzel'),
      h('table.mini-table', h('tbody',
        [['Strg + Z', 'Rückgängig'], ['Strg + Y', 'Wiederholen'], ['g dann ü/p/k/b/m/u/n/t/e', 'Gehe zu Übersicht / Planer / Kalender / Besetzung / Mitarbeiter / Urlaub & Konten / Notdienste / Termine / Einstellungen'],
          ['← →', 'Im Planer/Kalender: vorheriger/nächster Monat'],
          ['Planer: Buchstabe', 'Kürzel in markierte Zelle setzen (u, k, kv, ?, …)'], ['Planer: Ziffer / +', 'Stunden eintragen'],
          ['Planer: Entf', 'Eintrag löschen (Plan gilt wieder)'], ['Planer: Enter', 'Kürzel-Auswahl öffnen'], ['Planer: Bild ↑/↓', 'Monat wechseln'],
          ['Kalender: H', 'Zu heute springen'], ['Esc', 'Dialog schließen']].map(([k, v]) => h('tr', h('td', h('kbd', k)), h('td', v))))),
      h('h3', 'So funktioniert es'),
      h('ul',
        h('li', 'Der Wochenplan jeder Person (Mitarbeiter → Wochenplan) erzeugt automatisch die Schichten im Planer – wie in der Excel-Zeile 4–16.'),
        h('li', 'Im Planer klickst du auf einen Tag einer Person und wählst ein Kürzel (u, k, uv …). Mehrere Tage: Maus gedrückt halten und ziehen.'),
        h('li', 'Die Besetzungszeilen unter dem Planer und die Ampel zeigen sofort, ob genug Personal da ist (rot = zu wenig).'),
        h('li', 'Alle Daten bleiben nur auf diesem Gerät im Browser. Unter Einstellungen → Daten kannst du eine Sicherungsdatei anlegen.'))),
    actions: [{ label: 'Schließen', kind: 'primary' }],
  });
}

// Tastenkürzel
let gPressed = false;
document.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && !typing && document.querySelector('.modal-backdrop') === null) {
    if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); store.undo(); }
    else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); store.redo(); }
    return;
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '?') { showHelp(); return; }
  if (gPressed) {
    const map = { ü: 'uebersicht', u: 'konten', p: 'planer', k: 'kalender', b: 'besetzung', m: 'personal', n: 'notdienste', t: 'termine', e: 'einstellungen', w: 'werkzeuge' };
    if (map[e.key]) navigate(map[e.key]);
    gPressed = false;
    return;
  }
  if (e.key === 'g') { gPressed = true; setTimeout(() => (gPressed = false), 1200); }
});

window.addEventListener('hashchange', () => { route = parseHash(); if (!nav || !main) return; if (window.innerWidth <= 900 && ui.sidebar) { ui.sidebar = false; $('.layout')?.classList.add('sidebar-collapsed'); } if (!store.isEmpty()) { renderNav(); renderMain(); main?.focus({ preventScroll: true }); } });
window.addEventListener('popstate', () => { route = parseHash(); });

let renderQueued = false;
let lastSettingsYear = null;
store.subscribe((s, meta) => {
  // Wird das Standard-Jahr in den Einstellungen geändert, springt die Anzeige dorthin
  const sy = s?.settings?.year;
  if (lastSettingsYear !== null && sy && sy !== lastSettingsYear) { ui.year = sy; saveUI(); }
  lastSettingsYear = sy ?? lastSettingsYear;
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (store.isEmpty()) return;
    if (!header) { buildShell(); }
    renderHeader(); renderNav(); renderMain();
  });
  if (meta && (meta.undo || meta.redo)) toast(meta.label, { timeout: 1800 });
});

// Theme
function applyTheme() {
  const t = store.get()?.settings?.theme || 'auto';
  document.documentElement.dataset.theme = t;
}
store.subscribe(applyTheme);

async function start() {
  await store.load();
  lastSettingsYear = store.get()?.settings?.year ?? null;
  route = parseHash();
  applyTheme();
  render();
  // Service Worker – nur für diesen Ordner (Scope ./), damit andere Apps unter derselben Domain unberührt bleiben.
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            toast('Eine neue Version des Chef-Kalenders ist da.', { timeout: 20000, action: { label: 'Neu laden', run: () => location.reload() } });
          }
        });
      });
    }).catch((e) => console.warn('SW', e));
  }
}

start();
