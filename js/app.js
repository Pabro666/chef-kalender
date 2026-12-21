// App-Hülle: Navigation, Kopfzeile (Apotheke/Jahr), Router, Tastenkürzel, Start.
import * as store from './core/store.js';
import * as D from './core/dates.js';
import { h, clear, toast, $, modal } from './ui/dom.js';
import { THEME_PRESETS } from './core/model.js';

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
import folderView from './views/folder.js';
import lockScreen from './views/lock.js';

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
      h('button.icon-btn', { title: 'Hilfe & Tastenkürzel (?)', onclick: showHelp }, '?'),
      store.security.isEnabled() ? h('button.icon-btn.lock-now', { title: 'Jetzt sperren', 'aria-label': 'Chef-Kalender jetzt sperren', onclick: () => lockNow() }, '🔒') : null));
  // Nur-Lesen: gut sichtbares Band in der Kopfzeile
  const ro = store.security.isReadOnly();
  document.body.classList.toggle('readonly', ro);
  if (ro) header.querySelector('.topbar-right').prepend(h('span.readonly-band', { title: 'Mit dem Ansichts-Passwort geöffnet: Du kannst alles ansehen, aber nichts ändern. Zum Bearbeiten sperren und mit dem Admin-Passwort öffnen.' }, '👁', h('span.readonly-text', 'Nur-Lesen-Modus')));
  if (saveInfo.fileNeedsPermission) {
    const b = header.querySelector('.save-state');
    b.style.cursor = 'pointer';
    b.onclick = () => store.grantFilePermission();
  }
}

function renderNav() {
  clear(nav).append(h('ul', VIEWS.map((v) => h('li', h('a' + (route.view === v.id ? '.active' : ''), { href: '#/' + v.id, 'aria-current': route.view === v.id ? 'page' : null },
    h('span.nav-icon', { 'aria-hidden': 'true' }, v.icon), h('span.nav-label', v.title))))));
  const reminder = backupReminder();
  if (reminder) nav.append(reminder);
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

// ---------- Datenordner auf dem Laufwerk ----------
// Beim Öffnen: Ist noch kein Ordner gewählt, wird gefragt, wo die Daten gespeichert werden sollen.
// Nach einem Browser-Neustart muss der Zugriff ggf. mit einem Klick erneut erlaubt werden.
let folderGate = null; // 'choose' | 'permission' | null
const FOLDER_SKIP_KEY = 'chefkalender_folder_skip';
async function decideFolderGate() {
  const st = await store.fileAccessState();
  if (st === 'granted') { folderGate = null; await store.syncFromFile(); return; }
  if (st === 'prompt' || st === 'denied') { folderGate = 'permission'; return; }
  let skipped = false;
  try { skipped = sessionStorage.getItem(FOLDER_SKIP_KEY) === '1'; } catch { /* egal */ }
  folderGate = st === 'none' && store.folderPickerSupported() && !skipped ? 'choose' : null;
}
function renderFolder() {
  const root = $('#app');
  clear(root);
  header = null; nav = null; main = null;
  document.title = 'Datenordner · Chef-Kalender';
  folderView.render(root, {
    store,
    mode: folderGate,
    done: (how) => {
      folderGate = null;
      route = parseHash();
      render();
      if (how === 'load') toast('Daten aus deinem Ordner geladen.', { type: 'success' });
      else toast('Ordner verbunden – jede Änderung wird automatisch dort gespeichert.', { type: 'success', timeout: 5000 });
    },
    skip: () => {
      try { sessionStorage.setItem(FOLDER_SKIP_KEY, '1'); } catch { /* egal */ }
      folderGate = null;
      render();
      toast('Die Daten werden diesmal nur im Browser gespeichert. Beim nächsten Öffnen wird wieder nach dem Ordner gefragt.', { timeout: 7000 });
    },
  });
}

let conflictOpen = false;
async function showFileConflict() {
  if (conflictOpen || store.needsUnlock()) return;
  conflictOpen = true;
  const v = await modal({
    title: 'Die Datei wurde woanders geändert',
    body: h('div',
      h('p', 'Die Datei in deinem Datenordner wurde inzwischen an einem anderen PC (oder in einem anderen Fenster) geändert.'),
      h('p', 'Welche Daten sollen gelten? Die andere Version geht dabei verloren.')),
    actions: [
      { label: 'Später', kind: 'ghost', value: null },
      { label: 'Meine Version speichern (Datei überschreiben)', kind: 'ghost', value: 'overwrite' },
      { label: 'Datei laden', kind: 'primary', value: 'load' },
    ],
  });
  conflictOpen = false;
  if (v) await store.resolveFileConflict(v);
}
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || folderGate || store.needsUnlock()) return;
  if (await store.checkFileChanged()) {
    if (await store.syncFromFile()) toast('Neuer Stand aus deinem Datenordner geladen.', { type: 'success' });
  }
});

function render() {
  if (folderGate) { renderFolder(); return; }
  if (store.needsUnlock()) { renderLock(); return; } // vor der Ersteinrichtung prüfen – sonst würden Daten überschrieben!
  lockShown = false;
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

// ---------- Passwortschutz: Sperrbildschirm, Sperren, automatische Sperre ----------
let lockShown = false;
function renderLock() {
  const root = $('#app');
  // Alles, was Daten zeigen könnte, entfernen (Dialoge, Menüs, Meldungen)
  document.querySelectorAll('.modal-backdrop, .popover').forEach((el) => el.remove());
  document.querySelectorAll('.toast-host .toast').forEach((el) => el.remove());
  document.body.classList.remove('readonly');
  clear(root);
  header = null; nav = null; main = null;
  lockShown = true;
  document.title = 'Gesperrt · Chef-Kalender';
  lockScreen.render(root, {
    store,
    done: ({ role, passwordChanged } = {}) => {
      lockShown = false;
      lastActivity = Date.now();
      lastSettingsYear = store.get()?.settings?.year ?? null;
      route = parseHash();
      store.applyPendingFile();
      buildShell();
      render();
      if (passwordChanged) toast('Neues Passwort gespeichert.', { type: 'success' });
      if (role === 'viewer') toast('Nur-Lesen-Modus: Du kannst alles ansehen, aber nichts ändern.', { type: 'warn', timeout: 6000 });
    },
  });
}

function lockNow(reason) {
  if (!store.security.isEnabled() || store.needsUnlock()) return;
  store.security.lock();
  renderLock();
  if (reason === 'auto') toast('Automatisch gesperrt (keine Eingabe).', { timeout: 5000 });
}

let lastActivity = Date.now();
const markActive = () => { lastActivity = Date.now(); };
for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) document.addEventListener(ev, markActive, { capture: true, passive: true });
function checkAutoLock() {
  if (!store.security.isEnabled() || store.needsUnlock()) return;
  const min = Number(store.get()?.settings?.security?.autoLockMinutes) || 0;
  if (min > 0 && Date.now() - lastActivity >= min * 60000) lockNow('auto');
}
setInterval(checkAutoLock, 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkAutoLock(); });

function showHelp() {
  modal({
    title: 'Hilfe & Tastenkürzel',
    wide: true,
    body: h('div.help',
      h('h3', 'Tastenkürzel'),
      h('table.mini-table', h('tbody',
        [['Strg + Z', 'Rückgängig'], ['Strg + Y', 'Wiederholen'], ['g dann ü/p/k/b/m/u/n/t/e', 'Gehe zu Übersicht / Planer / Kalender / Besetzung / Mitarbeiter / Urlaub & Konten / Notdienste / Termine / Einstellungen'],
          ['← →', 'Im Planer/Kalender: vorheriger/nächster Monat'],
          ['Planer: Buchstabe', 'Kürzel in markierte Zelle setzen (u, k, kv, ?, …)'], ['Planer: Ziffer / + / −', 'Über-/Minusstunden eintragen (z. B. 30 min, 1h, -1:15)'],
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
  if (lockShown || store.needsUnlock()) return; // gesperrt: keine Tastenkürzel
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

window.addEventListener('hashchange', () => { route = parseHash(); if (!nav || !main) return; if (window.innerWidth <= 900 && ui.sidebar) { ui.sidebar = false; $('.layout')?.classList.add('sidebar-collapsed'); } if (!store.isEmpty() && !store.needsUnlock()) { renderNav(); renderMain(); main?.focus({ preventScroll: true }); } });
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
    if (folderGate) return;
    if (store.needsUnlock()) { if (!lockShown) renderLock(); return; }
    if (store.isEmpty()) return;
    if (lockShown) return; // Sperrbildschirm schließt sich nur über „Entsperren“
    if (!header) { buildShell(); }
    renderHeader(); renderNav(); renderMain();
  });
  if (meta && (meta.undo || meta.redo)) toast(meta.label, { timeout: 1800 });
  if (meta?.blocked) toast(meta.label, { type: 'warn', timeout: 2500 });
  if (meta?.fileConflict) showFileConflict();
});

// Theme
// Theme: hell/dunkel + Programmfarben + Kalender-/Ampelfarben aus den Einstellungen
function applyTheme() {
  const s = store.get()?.settings;
  const root = document.documentElement;
  root.dataset.theme = s?.theme || 'auto';
  const a = s?.appearance || {};
  const preset = THEME_PRESETS[a.preset] || THEME_PRESETS.navy;
  const primary = a.primary || preset.primary;
  const accent = a.accent || preset.accent;
  const vars = {
    '--navy': primary, '--navy-2': shade(primary, 0.12), '--navy-3': shade(primary, 0.25),
    '--gold': accent, '--gold-soft': mix(accent, '#ffffff', 0.72),
    ...(a.calendarColors || {}), ...(a.statusColors || {}),
  };
  let css = ':root{';
  for (const [k, v] of Object.entries(vars)) if (v && /^--[a-z0-9-]+$/.test(k) && /^#[0-9a-f]{3,8}$/i.test(v)) css += `${k}:${v};`;
  css += `--ui-scale:${Math.min(1.3, Math.max(0.85, Number(a.fontScale) || 1))};}`;
  let tag = document.getElementById('theme-vars');
  if (!tag) { tag = document.createElement('style'); tag.id = 'theme-vars'; document.head.appendChild(tag); }
  tag.textContent = css;
  root.dataset.density = a.density || 'normal';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', primary);
}
function hexToRgb(h) { const x = h.replace('#', ''); const f = x.length === 3 ? x.split('').map((c) => c + c).join('') : x.slice(0, 6); return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)); }
function rgbToHex(r) { return '#' + r.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join(''); }
function mix(a, b, t) { const x = hexToRgb(a), y = hexToRgb(b); return rgbToHex(x.map((v, i) => v + (y[i] - v) * t)); }
function shade(c, t) { return mix(c, '#ffffff', t); }
store.subscribe(applyTheme);

async function start() {
  await store.load();
  lastSettingsYear = store.get()?.settings?.year ?? null;
  route = parseHash();
  applyTheme();
  try { await decideFolderGate(); } catch (e) { console.warn('Datenordner', e); folderGate = null; }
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
