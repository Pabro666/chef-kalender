// Datenordner: Beim Öffnen in Edge/Chrome fragt der Chef-Kalender, in welchem Ordner die Daten gespeichert werden.
// Dort liegt dann die Datei „chef-kalender-daten.json“; jede Änderung wird automatisch hineingeschrieben.
// Nach einem Neustart des Browsers muss der Zugriff ggf. mit einem Klick erneut erlaubt werden (Browser-Regel).
import { h, clear, modal } from '../ui/dom.js';

const fmtDate = (ms) => new Date(ms).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Ordner wählen und übernehmen (auch aus den Einstellungen nutzbar).
 * Liegt im Ordner schon eine Datei, wird gefragt: laden oder überschreiben.
 * @returns {Promise<'load'|'save'|null>} null = abgebrochen
 */
export async function chooseDataFolder(store, { hasLocalData = !store.isEmpty() } = {}) {
  let pick;
  try { pick = await store.pickDataFolder(); } catch (e) { if (e?.name === 'AbortError') return null; throw e; }
  let mode = 'save';
  if (pick.existing) {
    if (!hasLocalData) mode = 'load';
    else {
      const v = await modal({
        title: 'Im Ordner liegen schon Chef-Kalender-Daten',
        body: h('div',
          h('p', 'Im Ordner „', h('strong', pick.folderName), '“ gibt es bereits die Datei ', h('code', store.DATA_FILE_NAME), ' (Stand: ', h('strong', fmtDate(pick.existing.lastModified)), pick.existing.encrypted ? ', mit Passwort verschlüsselt' : '', ').'),
          h('p', 'Welche Daten sollen gelten?')),
        actions: [
          { label: 'Abbrechen', kind: 'ghost', value: null },
          { label: 'Daten aus diesem Browser speichern (Datei überschreiben)', kind: 'ghost', value: 'save' },
          { label: 'Datei aus dem Ordner laden', kind: 'primary', value: 'load' },
        ],
      });
      if (!v) return null;
      mode = v;
    }
  }
  await store.useDataFolder(pick, { mode });
  return mode;
}

export default {
  id: 'datenordner',
  title: 'Datenordner',
  icon: '📁',
  /** mode: 'choose' (noch kein Ordner) | 'permission' (Zugriff nach Neustart erneut erlauben) */
  render(root, { store, mode, done, skip }) {
    const ui = { busy: false, error: '' };
    const wrap = h('div.lock', { role: 'main' });
    clear(root).append(wrap);

    function paint() {
      clear(wrap);
      const card = h('div.lock-card.folder-card');
      wrap.append(card);
      const add = card.append.bind(card);
      card.append = (...els) => add(...els.filter((x) => x !== null && x !== undefined && x !== false));
      card.append(h('img.lock-logo', { src: 'icons/icon.svg', alt: '', width: 72, height: 72 }));
      if (mode === 'permission') {
        const loc = store.dataLocation();
        card.append(
          h('h1.lock-title', 'Zugriff auf deinen Datenordner'),
          h('p.lock-sub', 'Der Chef-Kalender speichert in ', h('strong', loc?.folderName ? `Ordner „${loc.folderName}“ → ` : ''), h('code', loc?.fileName || store.DATA_FILE_NAME), '. Der Browser verlangt nach einem Neustart, dass du den Zugriff einmal bestätigst.'),
          h('p.lock-sub.folder-tip', 'Tipp: Wenn Edge „Bei jedem Besuch zulassen“ anbietet, wähle das – dann entfällt diese Frage künftig.'),
          ui.error ? h('p.lock-error', { role: 'alert' }, ui.error) : null,
          h('button.btn.btn-gold.lock-btn.folder-btn', { type: 'button', disabled: ui.busy, onclick: allow }, ui.busy ? 'Einen Moment …' : '✔ Zugriff erlauben'),
          h('button.btn.btn-ghost.folder-alt', { type: 'button', disabled: ui.busy, onclick: () => choose() }, 'Anderen Ordner wählen …'));
      } else {
        card.append(
          h('h1.lock-title', 'Wo sollen deine Daten gespeichert werden?'),
          h('p.lock-sub', 'Wähle einen Ordner auf deinem Laufwerk (z. B. auf D:, einem Netzlaufwerk oder in OneDrive). Der Chef-Kalender legt dort die Datei ', h('code', store.DATA_FILE_NAME), ' an und speichert jede Änderung automatisch hinein.'),
          h('ul.folder-points',
            h('li', 'Liegt dort schon eine Chef-Kalender-Datei, kannst du sie direkt laden.'),
            h('li', 'Mit Passwortschutz wird die Datei verschlüsselt gespeichert.'),
            h('li', 'Bitte nicht gleichzeitig an zwei PCs mit derselben Datei arbeiten.')),
          ui.error ? h('p.lock-error', { role: 'alert' }, ui.error) : null,
          h('button.btn.btn-gold.lock-btn.folder-btn', { type: 'button', disabled: ui.busy, onclick: () => choose() }, ui.busy ? 'Einen Moment …' : '📁 Ordner wählen …'),
          h('button.btn.btn-ghost.folder-alt', { type: 'button', disabled: ui.busy, onclick: () => skip() }, 'Diesmal nur im Browser speichern'));
      }
    }

    async function allow() {
      ui.busy = true; ui.error = ''; paint();
      try {
        const ok = await store.grantFilePermission();
        if (ok) { done(); return; }
        ui.error = 'Der Zugriff wurde nicht erlaubt. Ohne Zugriff kann nicht in den Ordner gespeichert werden.';
      } catch (e) { ui.error = 'Fehler: ' + (e.message || e); }
      ui.busy = false; paint();
    }

    async function choose() {
      ui.busy = true; ui.error = ''; paint();
      try {
        const r = await chooseDataFolder(store);
        if (r) { done(r); return; }
      } catch (e) { ui.error = 'Der Ordner konnte nicht verwendet werden: ' + (e.message || e); }
      ui.busy = false; paint();
    }

    paint();
  },
};
