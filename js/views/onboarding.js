// Ersteinrichtung: erscheint, solange noch keine Daten gespeichert sind.
// Wege: Excel-Datei importieren (empfohlen) · Sicherung laden · Sicherungsdatei öffnen · Demo · Leer starten.
import { h, clear, toast, num } from '../ui/dom.js';
import { emptyState, newStaff, uid, emptyWeek } from '../core/model.js';
import { demoState } from '../core/demo.js';
import { STATES } from '../core/holidays.js';
import * as E from '../core/engine.js';
import * as D from '../core/dates.js';

const ROLE_SHORT = { apo: 'Apo', pta: 'PTA', pka: 'PKA', azubi: 'Azubi', fahrer: 'Fahrer', reinigung: 'Reinigung' };

export default {
  id: 'onboarding',
  title: 'Willkommen',
  icon: '👋',
  render(root, { store, done }) {
    // UI-Zustand dieser Ansicht (lebt nur, solange die Ersteinrichtung offen ist)
    const ui = { step: 'start', busy: false, error: '', result: null, fileName: '' };

    const finish = (state, label) => {
      try {
        store.init(state);
        toast(label || 'Alles eingerichtet – viel Erfolg!', { type: 'success' });
        done();
      } catch (e) {
        console.error(e);
        ui.error = 'Speichern hat nicht geklappt: ' + (e.message || e);
        paint();
      }
    };

    async function handleExcel(file) {
      if (!file) return;
      ui.busy = true; ui.error = ''; ui.fileName = file.name; ui.step = 'start';
      paint();
      try {
        const { importExcel } = await import('../core/xlsx-import.js');
        const buf = await file.arrayBuffer();
        ui.result = await importExcel(buf, null);
        ui.step = 'preview';
      } catch (e) {
        console.error(e);
        ui.error = 'Die Excel-Datei konnte nicht gelesen werden: ' + (e.message || e);
      }
      ui.busy = false;
      paint();
    }

    async function handleJson(file) {
      if (!file) return;
      ui.error = '';
      try {
        const state = await (store.parseImportAsync || store.parseImport)(await file.text());
        finish(state, 'Sicherung geladen – ' + state.staff.length + ' Mitarbeiter.');
      } catch (e) {
        if (e && e.name === 'AbortError') return;
        ui.error = 'Diese Datei ist keine gültige Chef-Kalender-Sicherung. ' + (e.message || '');
        paint();
      }
    }

    async function openLinkedFile() {
      ui.error = '';
      try {
        await store.openFile();
        toast('Sicherungsdatei verbunden – Änderungen werden automatisch dort gespeichert.', { type: 'success' });
        done();
      } catch (e) {
        if (e && e.name === 'AbortError') return;
        ui.error = 'Die Datei konnte nicht geöffnet werden: ' + (e.message || e);
        paint();
      }
    }

    function handleDrop(file) {
      if (!file) return;
      if (/\.xlsx$/i.test(file.name)) handleExcel(file);
      else if (/\.json$/i.test(file.name)) handleJson(file);
      else { ui.error = 'Bitte eine Excel-Datei (.xlsx) oder eine Sicherung (.json) ablegen. Alte .xls-Dateien bitte in Excel als .xlsx speichern.'; paint(); }
    }

    // versteckte Datei-Auswahlen (fest im DOM, damit sie auch per Tastatur/Automatisierung erreichbar sind)
    const xlsxInput = h('input#ob-xlsx.ob-file', { type: 'file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', tabindex: '-1', 'aria-hidden': 'true',
      onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; handleExcel(f); } });
    const jsonInput = h('input#ob-json.ob-file', { type: 'file', accept: '.json,application/json', tabindex: '-1', 'aria-hidden': 'true',
      onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; handleJson(f); } });

    const shell = h('div.ob', {
      ondragover: (e) => { e.preventDefault(); shell.classList.add('ob-drag'); },
      ondragleave: (e) => { if (e.target === shell) shell.classList.remove('ob-drag'); },
      ondrop: (e) => { e.preventDefault(); shell.classList.remove('ob-drag'); handleDrop(e.dataTransfer?.files?.[0]); },
    });
    const inner = h('div.ob-inner');
    shell.append(inner, xlsxInput, jsonInput);
    clear(root).append(shell);

    function paint() {
      clear(inner);
      inner.append(header());
      if (ui.error) inner.append(h('div.ob-error', { role: 'alert' }, h('strong', 'Hoppla: '), ui.error));
      if (ui.step === 'preview' && ui.result) inner.append(preview());
      else if (ui.step === 'wizard') inner.append(wizard());
      else inner.append(startScreen());
      inner.append(privacy());
    }

    function header() {
      return h('header.ob-head',
        h('img.ob-logo', { src: 'icons/icon.svg', alt: '', width: 72, height: 72 }),
        h('div',
          h('h1', 'Willkommen beim Chef-Kalender'),
          h('p.ob-sub', 'Personal, Urlaub, Besetzung und Notdienste deiner Apotheke – auf einen Blick.')));
    }

    function option({ icon, title, text, action, label, recommended = false, id, disabled = false }) {
      return h('div.ob-option' + (recommended ? '.ob-recommended' : ''), { id },
        recommended ? h('span.ob-badge', 'Empfohlen') : null,
        h('div.ob-option-icon', { 'aria-hidden': 'true' }, icon),
        h('h2', title),
        h('p', text),
        h('button.btn' + (recommended ? '.btn-gold' : '.btn-primary'), { type: 'button', onclick: action, disabled: disabled || ui.busy }, label));
    }

    function startScreen() {
      const opts = [
        option({
          id: 'ob-opt-excel', icon: '📊', recommended: true, title: 'Excel-Datei importieren',
          text: 'Übernimmt Mitarbeiter, Wochenplan, Soll-Besetzung, Urlaubsanspruch, Geburtstage, Notizen und alle Einträge aus deiner bisherigen Chef-Kalender-Tabelle. Du siehst vorher eine Vorschau.',
          label: ui.busy ? 'Wird gelesen …' : 'Excel-Datei wählen', action: () => xlsxInput.click(),
        }),
        option({
          id: 'ob-opt-json', icon: '💾', title: 'Sicherung laden',
          text: 'Du hast schon einmal mit dem Chef-Kalender gearbeitet? Lade deine Sicherungsdatei (.json) – z. B. von einem anderen Computer.',
          label: 'Sicherung wählen', action: () => jsonInput.click(),
        }),
        store.fileSyncSupported?.() ? option({
          id: 'ob-opt-file', icon: '🔗', title: 'Sicherungsdatei verbinden',
          text: 'Öffnet deine Sicherungsdatei und speichert jede Änderung automatisch dort (z. B. in einem OneDrive-Ordner).',
          label: 'Datei öffnen', action: openLinkedFile,
        }) : null,
        option({
          id: 'ob-opt-demo', icon: '🧪', title: 'Mit Demo-Daten ausprobieren',
          text: 'Erfundene Beispiel-Apotheke mit 11 Personen, Urlauben und Notdiensten. Ideal zum Kennenlernen – später einfach unter Einstellungen löschen.',
          label: 'Demo starten', action: () => finish(demoState(new Date().getFullYear()), 'Demo-Daten geladen. Viel Spaß beim Ausprobieren!'),
        }),
        option({
          id: 'ob-opt-empty', icon: '✨', title: 'Leer starten',
          text: 'Ein kurzer Assistent fragt Apothekenname, Bundesland und Jahr. Mitarbeiter trägst du danach selbst ein.',
          label: 'Assistent starten', action: () => { ui.step = 'wizard'; ui.error = ''; paint(); },
        }),
      ];
      return h('section.ob-start',
        ui.busy ? h('div.ob-busy', { role: 'status' }, h('span.ob-spinner', { 'aria-hidden': 'true' }), `„${ui.fileName}“ wird gelesen …`) : null,
        h('div.ob-options', opts),
        h('p.ob-drop-hint', 'Tipp: Du kannst die Excel- oder Sicherungsdatei auch einfach in dieses Fenster ziehen.'));
    }

    function weekChips(st) {
      const w = st.schedules?.[0]?.week || emptyWeek();
      return h('span.ob-week', w.map((r, i) => h('span.ob-day' + (r.code ? '.ob-day-' + r.code : ''), { title: D.WEEKDAYS_LONG[i] + (r.code ? (r.every > 1 ? ` – jede ${r.every}. Woche` : '') : ' – frei') },
        h('small', D.WEEKDAYS_SHORT[i]), r.code ? r.code + (r.every > 1 ? '/' + r.every : '') : '·')));
    }

    function preview() {
      const { state, report, warnings } = ui.result;
      const year = state.settings.year;
      const pharm = state.pharmacies[0];
      const nameIn = h('input.input', { value: pharm.name, 'aria-label': 'Name der Apotheke' });
      const stateSel = h('select.input', { 'aria-label': 'Bundesland' }, Object.entries(STATES).map(([k, v]) => h('option', { value: k, selected: k === state.settings.state }, v)));
      const accept = () => {
        const s = structuredClone(state);
        s.pharmacies[0].name = nameIn.value.trim() || pharm.name;
        s.settings.state = stateSel.value;
        finish(s, `Import abgeschlossen: ${s.staff.length} Mitarbeiter übernommen.`);
      };
      const rows = state.staff.map((st) => {
        let ent = '–';
        try { ent = num(E.vacationEntitlement({ ...st, __rounding: state.settings.vacationRounding }, year), 2); } catch { /* ignorieren */ }
        return h('tr',
          h('td', h('strong', st.name), st.isOwner ? h('span.ob-owner', ' (du)') : null),
          h('td', st.short),
          h('td', ROLE_SHORT[st.roleId] || st.roleId),
          h('td', weekChips(st)),
          h('td.num', ent),
          h('td', st.birthday ? D.fmt(st.birthday.startsWith('--') ? `${year}-${st.birthday.slice(2)}` : st.birthday, { short: true }) : '–'));
      });
      return h('section.ob-preview',
        h('div.card',
          h('div.card-head', h('h2', `Vorschau: ${ui.fileName}`), h('span.pill', `Jahr ${year}`)),
          h('p.muted', 'So würde der Chef-Kalender deine Daten übernehmen. Es wird noch nichts gespeichert. Alles lässt sich später unter „Mitarbeiter“ und „Einstellungen“ ändern.'),
          h('div.ob-cols',
            h('div',
              h('h3', '✓ Übernommen'),
              h('ul.ob-report', report.map((l) => h('li', l)))),
            h('div',
              h('h3', warnings.length ? `⚠ Bitte prüfen (${warnings.length})` : '✓ Keine Auffälligkeiten'),
              warnings.length ? h('ul.ob-warnings', warnings.map((l) => h('li', l))) : h('p.muted', 'Alles sah eindeutig aus.')))),
        h('div.card',
          h('h3', `Mitarbeiter (${state.staff.length})`),
          h('div.table-wrap.ob-staff', h('table.table',
            h('thead', h('tr', h('th', 'Name'), h('th', 'Kürzel'), h('th', 'Gruppe'), h('th', 'Wochenplan'), h('th.num', 'Urlaub ' + year), h('th', 'Geburtstag'))),
            h('tbody', rows.length ? rows : h('tr', h('td', { colspan: 6 }, 'Keine Mitarbeiter gefunden.')))))),
        h('div.card.ob-finish',
          h('div.ob-finish-fields',
            h('label.field', h('span.field-label', 'Name der Apotheke'), nameIn),
            h('label.field', h('span.field-label', 'Bundesland (für Feiertage)'), stateSel)),
          h('div.ob-actions',
            h('button.btn.btn-ghost', { type: 'button', onclick: () => { ui.step = 'start'; ui.result = null; paint(); } }, '← Zurück'),
            h('button.btn', { type: 'button', onclick: () => xlsxInput.click() }, 'Andere Datei wählen'),
            h('button#ob-accept.btn.btn-gold.ob-big', { type: 'button', onclick: accept }, 'Übernehmen und loslegen'))));
    }

    function wizard() {
      const y = new Date().getFullYear();
      const nameIn = h('input.input', { value: 'Luisen-Apotheke', 'aria-label': 'Name der Apotheke', autofocus: true });
      const stateSel = h('select.input', { 'aria-label': 'Bundesland' }, Object.entries(STATES).map(([k, v]) => h('option', { value: k, selected: k === 'NW' }, v)));
      const yearIn = h('input.input', { type: 'number', min: 2000, max: 2100, value: y, 'aria-label': 'Jahr' });
      const staffIn = h('textarea.input.ob-textarea', { rows: 5, placeholder: 'Optional – ein Name pro Zeile, z. B.\nAnna Beispiel; PTA\nPeter Muster; Apo', 'aria-label': 'Erste Mitarbeiter' });
      const start = () => {
        const s = emptyState();
        s.pharmacies[0].name = nameIn.value.trim() || 'Meine Apotheke';
        s.settings.state = stateSel.value;
        const yr = Number(yearIn.value);
        s.settings.year = yr >= 2000 && yr <= 2100 ? yr : y;
        const ph = s.pharmacies[0].id;
        const roleOf = (t) => ({ apo: 'apo', apotheker: 'apo', apothekerin: 'apo', pta: 'pta', pka: 'pka', azubi: 'azubi', fahrer: 'fahrer', reinigung: 'reinigung' }[String(t || '').trim().toLowerCase()] || 'pta');
        staffIn.value.split('\n').map((l) => l.trim()).filter(Boolean).forEach((line, i) => {
          const [name, role] = line.split(/[;,\t]/);
          const roleId = roleOf(role);
          s.staff.push(newStaff({ id: uid('st'), name: name.trim(), short: name.trim().slice(0, 3), roleId, sortOrder: i, pharmacyIds: [ph], homePharmacyId: ph, canDoDuty: roleId === 'apo' }));
        });
        finish(s, 'Los geht’s! Lege jetzt unter „Mitarbeiter“ die Wochenpläne an.');
      };
      return h('section.card.ob-wizard',
        h('h2', 'Neu einrichten'),
        h('p.muted', 'Nur drei Angaben – alles Weitere kannst du jederzeit unter „Einstellungen“ ändern.'),
        h('div.ob-wizard-grid',
          h('label.field', h('span.field-label', '1. Name der Apotheke'), nameIn),
          h('label.field', h('span.field-label', '2. Bundesland'), stateSel, h('small.field-hint', 'Bestimmt die gesetzlichen Feiertage.')),
          h('label.field', h('span.field-label', '3. Jahr'), yearIn),
          h('label.field.ob-span', h('span.field-label', 'Erste Mitarbeiter (optional)'), staffIn, h('small.field-hint', 'Format: Name; Gruppe (Apo, PTA, PKA, Azubi, Fahrer, Reinigung). Ohne Gruppe → PTA.'))),
        h('div.ob-actions',
          h('button.btn.btn-ghost', { type: 'button', onclick: () => { ui.step = 'start'; paint(); } }, '← Zurück'),
          h('button#ob-wizard-start.btn.btn-gold.ob-big', { type: 'button', onclick: start }, 'Chef-Kalender einrichten')));
    }

    function privacy() {
      return h('footer.ob-privacy',
        h('span', { 'aria-hidden': 'true' }, '🔒'),
        h('div',
          h('strong', 'Deine Daten bleiben auf diesem Gerät.'),
          ' Der Chef-Kalender speichert alles nur hier im Browser – nichts wird ins Internet hochgeladen, auch nicht die Excel-Datei. ',
          'Lege regelmäßig eine Sicherung an (Einstellungen → Daten).'));
    }

    paint();
  },
};
