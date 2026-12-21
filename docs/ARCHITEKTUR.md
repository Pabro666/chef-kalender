# Chef-Kalender – Architektur

Reine Web-App ohne Build-Schritt (HTML + CSS + JavaScript-Module), gehostet über GitHub Pages unter
`https://pabro666.github.io/chef-kalender/`. Installierbar als App (PWA) in Edge/Chrome.

## Trennung von anderen Apps derselben Domain (wichtig!)
Alle GitHub-Pages-Seiten von Pabro666 teilen sich die Domain `pabro666.github.io`. Damit Edge den
Chef-Kalender nie mit „Kalender“ oder „QM“ verwechselt:

| Was | Wert |
|---|---|
| Manifest `id` | `./?app=chef-kalender-luisen-apotheke` (wird zu `/chef-kalender/?app=…`) |
| Manifest `scope` / `start_url` | `./` bzw. `./?source=pwa` → nur `/chef-kalender/` |
| Service Worker | `/chef-kalender/sw.js`, Scope `./`, bedient nur Pfade unter `/chef-kalender/` |
| Cache-Namen | beginnen mit `chefkalender-` |
| localStorage-Schlüssel | beginnen mit `chefkalender_` |
| IndexedDB | `chefkalender_db` |

**Regel für alle Module:** Niemals andere Schlüssel/Caches anfassen. `localStorage` nur über `store.js`
bzw. mit dem Präfix `store.STORAGE_PREFIX`.

## Ordner
```
index.html, manifest.webmanifest, sw.js, icons/
css/app.css            Basis-Design + Bausteine (Variablen, .btn, .card, .input, .table, .tabs, .status-*, .tag-*, Modal, Toast, Popover)
css/views/<view>.css   Ansichts-spezifische Styles (jede Ansicht eigene Datei)
css/print.css          Druck
js/app.js              Hülle, Router (#/ansicht?param=…), Kopfzeile, Tastenkürzel
js/core/dates.js       Datums-Hilfen (ISO-Strings "YYYY-MM-DD")
js/core/holidays.js    Feiertage je Bundesland, Ostern, Brauchtumstage
js/core/model.js       Datenmodell, Standardwerte (Codes, Rollen, Soll-Besetzung, Notdienst-Typen), Migration
js/core/engine.js      Rechenkern (reine Funktionen, gecacht pro Zustandsobjekt)
js/core/store.js       Laden/Speichern, Undo/Redo, Sicherungen, Export/Import, Sicherungsdatei
js/core/zip.js         Mini-ZIP-Leser (für .xlsx)
js/core/xlsx-import.js Import der alten Excel-Datei
js/ui/dom.js           h(), modal(), confirmDialog(), toast(), popover(), field(), select(), download(), pickFile() …
js/ui/common.js        codeChip, statusBadge, metricCell, dayDetails, codePicker, sectionHead, statNumber, emptyHint
js/views/*.js          Ansichten
tests/                 Node-Tests für den Rechenkern (node --test)
```

## Ansichts-Vertrag
Jede Datei `js/views/<name>.js` exportiert:
```js
export default {
  id: 'planer',            // Route: #/planer
  title: 'Planer',
  icon: '📅',
  render(root, ctx) { … }  // baut die Ansicht komplett in root (wird bei jeder Datenänderung neu aufgerufen)
};
```
`ctx`:
- `state` – aktueller Zustand (NICHT direkt verändern!)
- `store` – `store.update(draft => { … }, 'Beschreibung für Rückgängig')` ändert Daten (Undo inklusive)
- `params` – Query-Parameter der Route (Strings), `setParams({...})` ändert sie ohne Neuaufbau der Navigation
- `year` – gewähltes Jahr (Kopfzeile), `setYear(y)`
- `pharmacyId` – `'all'` oder Apotheken-ID (Kopfzeile), `setPharmacy(id)`, `multiPharmacy` (bool)
- `nav(view, params)` – zu anderer Ansicht wechseln

Nach `store.update` rendert die App automatisch neu (per requestAnimationFrame). Ansichten halten
UI-Zustand (gewählter Monat, Tab, Filter) in `ctx.params` (überlebt Neu-Rendern und ist verlinkbar).
Scroll-Positionen großer Raster bitte vor dem Neuaufbau merken und wiederherstellen.

## Datenmodell (siehe js/core/model.js → emptyState)
- `settings` – year, state (Bundesland, Standard NW), holidaysClosed, schoolHolidayRelaxVm, partialAbsenceKeepsRest, requestCountsAsAbsent, customDays (Brauchtumstage), disabledHolidays, dutyTypes, dutyCreditsOvertime, theme, cashScale, lastBackupAt …
- `pharmacies[]` – {id, name, short, color, active}
- `roles[]` – {id, name, short, staffing:'apo'|'pta'|null, inTotal, color}
- `codes[]` – Kürzel {id, label, group, work:'vm'|'nm'|'full', absent:'vm'|'nm'|'full', vacation, sick, request, color, text, system}
- `targets[pharmacyId][metric][weekday0..6]` – Soll-Besetzung (null = kein Bedarf); Metriken: vm, nm, vPta, nPta, vApo, nApo
- `targetOverrides[iso][pharmacyId][metric]` – Ausnahme für einen Tag (zusätzlich optional `note`: Anlass – beim Durchlaufen der Schlüssel auslassen)
- `staff[]` – {id, name, short, roleId, pharmacyIds[], homePharmacyId, active, startDate, endDate, birthday, color, notes, wishes, isOwner, canDoDuty, weeklyHours, vacation:{base, daysPerWeek, override{jahr}, carryOver{jahr}, selfDeclared{jahr}}, schedules:[{id, validFrom, week:[7×{code:'t'|'v'|'n'|'', every:n, anchor:iso}], note}], sortOrder}
- `entries[staffId][iso]` – {code?, hours?, note?, pharmacyId?}  (Kürzel überschreibt die Planschicht; hours = ± Überstunden wie die 2. Tagesspalte der Excel)
- `overtimeExtra[]` – {id, staffId, date, hours, note} (Excel „Überstunden Sondereintragungen“)
- `duties[]` – Notdienste {id, date, pharmacyId, typeId, hours?, apoId, ptaId, driverId, note}
- `events[]` – Termine {id, date, endDate, time, endTime, title, category, staffId, pharmacyId, note, repeat:'none'|'daily'|'weekly'|'monthly'|'yearly', repeatUntil, exDates:[iso] (ausgelassene Wiederholungen), private}
- `birthdays[]` – {id, name, date:'YYYY-MM-DD' | '--MM-DD', kind:'privat'|'jubilaeum'|'extern', note}
- `schoolHolidays[]` – {id, name, start, end}
- `infos[]` – Notizen {id, text, from, to, pinned, staffId, confidential}
- `monthNotes['YYYY-MM']` – Freitext je Monat

## Rechenkern (js/core/engine.js) – wichtigste Funktionen
- `staffList(state, {pharmacyId, includeInactive, year})`
- `plannedCode(state, st, iso)` – Schicht aus Wochenplan (Rotation „jede n-te Woche ab anchor“ läuft über Jahresgrenzen korrekt weiter)
- `dayStatus(state, st, iso)` → {planned, code, codeDef, entry, vm, nm, pharmacyId, request, hours, display}
- `staffingDay(state, iso, pharmacyId)` → {closed, holidays, school, metrics{vm,nm,vPta,nPta,vApo,nApo:{ist,soll,diff,status}}, status, present{vm,nm}, absent, requests, riskIfApproved}
  Status: `under` (rot) · `relaxed` (orange: Unterbesetzung vormittags in Schulferien, erlaubt) · `ok` (grün, genau) · `over` (blau/türkis, mehr als nötig) · `none` · `closed`
- `staffingRange(state, from, to, pharmacyId)` → {days, count, problems}
- `accounts(state, st, year)` → {sick, vacTaken, vacPlanned, vacRequested, vacUnpaid, entitlement, carryOver, vacRemaining, vacRemainingIfApproved, overtime, overtimeCalendar, overtimeExtra, overtimeDuty, vacationList, sickList, overtimeList, codeCounts}
- `vacationEntitlement(st, year)`, `workDaysPerWeek(st, iso)`
- `dayInfo(state, iso)` → {holidays, school, birthdays, events, duties, infos}
- `upcoming(state, from, days)`, `warningsFor(state, st, iso)`
- `holidaysOn`, `isClosedHoliday`, `schoolHolidayOn`, `getCode`, `getRole`, `getStaff`, `getPharmacy`, `STATUS_LABEL`

## Abbildung der Excel-Funktionen
Siehe `docs/EXCEL-ABGLEICH.md` (jede Excel-Funktion → Stelle in der App, inkl. behobener Excel-Fehler).

## Gestaltung
- Farben/Abstände ausschließlich über CSS-Variablen aus `css/app.css` (Dark-Mode funktioniert dann automatisch).
- Kalenderfarben wie in der Excel-Legende: Feiertag `--c-holiday`, Brauchtum `--c-custom`, Termin `--c-event`, Geburtstag `--c-birthday`, Schulferien `--c-school`, Notdienst `--c-duty`, Sonntag `--c-sunday`, heute `--c-today`, aktuelle Woche `--c-week`, Überstunden `--c-over-hours`, Minusstunden `--c-minus-hours`. Kürzel-Farben kommen aus `state.codes[].color/text`.
- Samstag ist Arbeitstag (nur Sonntag grau).
- Deutsch, Du-Form, klare Beschriftungen, keine Fachbegriffe aus der Programmierung in der Oberfläche.
- Barrierearm: Buttons mit `aria-label`/`title`, Tastaturbedienung, Kontraste.

## Erweiterung (Dezember 2026): Tagesinfo, Markierungen, Darstellung, Passwort
- `state.dayNotes[iso]` – kurze Tagesinfo (für alle sichtbar). `engine.dayInfo(...).note` liefert sie.
- `entries[staffId][iso].mark` – Markierung Person+Tag, Wert = id aus `settings.markColors` (6 Einträge `{id:'m1'..'m6', color, label}`). `engine.markFor(state, staffId, iso)` → `{id,color,label}|null`. Ein Eintrag kann NUR eine Markierung haben (ohne Code) – „Eintrag löschen“ (Code entfernen) darf die Markierung nicht entfernen und umgekehrt.
- `settings.appearance` – `{preset, primary, accent, fontScale, density, calendarColors{'--c-…':hex}, statusColors{'--st-…':hex}}`; `app.js applyTheme()` setzt daraus CSS-Variablen (`THEME_PRESETS`, `CALENDAR_COLOR_VARS`, `STATUS_COLOR_VARS` in model.js). Neue Variable `--c-daynote` (Tagesinfo).
- `settings.security` – `{autoLockMinutes, lockOnStart}` (keine Geheimnisse!). Passwort/Verschlüsselung: siehe `js/core/crypto.js` und `store.security`.

## Werkzeuge: anpassbare Rechner und Notdienst-Vergütung (Dezember 2026)
- Jeder Rechner in `js/views/tools.js` hat „⚙ Anpassen“ (aufklappbar, mit „↺ Standard“) und eine Zeile „So wird gerechnet: …“.
  Gespeichert in `settings.tools` (`DEFAULT_TOOL_SETTINGS`, `normalizeToolSettings` in model.js):
  `cash {tolerance, countMode:'round'|'floor'}`, `vacation {base, basisDays, dpw, prorate}`, `date {saturday, holidays:'closed'|'legal'|'none', inclusive}`.
  Weiterverwendet: `settings.cashScale`/`coinScale` (Gewichte), `settings.vacationRounding` (gilt auch für die Urlaubskonten).
- Notdienst-Vergütung: Regeln in `settings.dutyComp` (`DEFAULT_DUTY_COMP`, `normalizeDutyComp`; **Beispielwerte**, keine Tarifauskunft):
  `{standbyPct, night{from,to,pct}, satPct, sunPct, holPct, stack:'max'|'sum', surchargeStandby, rounding:'n15'|'u15'|'d15'|'n30'|'u30'|'d30'|'none',
  days[0..6] (Start Mo..So): {start, end, openFrom, openTo, standbyFrom, standbyTo, flat}, holiday:{start, end, standbyFrom, standbyTo, flat}}`.
- Rechenkern `js/core/dutycomp.js` (rein, Tests: `tests/dutycomp.test.js`): `dutyCredit(rules, {startIso|weekday, isHoliday, nextIsHoliday})`
  → `{hours, raw, flat, rowKey, start, end, segments, parts:[{label, detail, hours}], totals}`; `dutyCreditForDate(rules, iso, settings)` erkennt
  Feiertage am Start- und Folgetag über `holidays.specialDays` (nur geschlossene); `dutyOverview(rules)` = Mo→Di … So→Mo, Feiertag, Vortag Feiertag.
  Minutengenau: Öffnungszeit des jeweiligen Kalendertags zählt nicht (an Feiertagen keine), Bereitschaftsfenster × standbyPct, sonst aktiv 100 %,
  Zuschläge (Nacht/Sa/So/Feiertag) auf aktive Zeit (optional auch Bereitschaft), dann Rundung; Pauschale ersetzt die Berechnung.
- „Als Stunden-Gutschrift nutzen“ schreibt nach Vorschau + Bestätigung `duties[].hours` für Notdienste des Jahres ohne eigene Stunden (per `store.update`).

## Erweiterung (Dezember 2026): Stundenkonto in „Urlaub & Konten“
- `overtimeExtra[].kind` – `'korrektur'|'auszahlung'|'abbau'|'uebertrag'`; `hours` ist immer die Wirkung auf den Saldo
  (Auszahlung/Freizeitausgleich negativ gespeichert). Alte Einträge ohne `kind`: mit `transfer` → Übertrag, sonst Korrektur (`engine.extraKind`).
- `settings.overtimeAutoCarry` (Standard aus) – Saldo am 31.12. des Vorjahres wird automatisch als Übertrag gezählt
  (`engine.autoCarry`), aber nur, wenn im Jahr KEIN eigener Übertrag gebucht ist (nie doppelt). `accounts().overtimeCarryAuto` enthält ihn, `accounts().overtime` schließt ihn ein.
- `engine.ledger(state, st, year, asOf)` → `{rows:[{iso, weekday, kind, label, hours, note, source, id, balance}], carry, plus, minus, duty, correction, payout, reduce, plusTotal, minusTotal, balance, balanceAsOf, byKind, byMonth}` – `balance === accounts().overtime`.
- `engine.vacationLedger(state, st, year, asOf)` → `{available, days:[{iso, code, value, status:'taken'|'planned'|'request'|'unpaid', rest}], periods:[{from, to, days, count, status, codes, rest}]}`.
- `engine.LEDGER_KINDS` – Bezeichnungen der Buchungsarten.
