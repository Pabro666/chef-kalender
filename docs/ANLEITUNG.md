# Anleitung Chef-Kalender

## 1. Einmalig: GitHub Pages einschalten
1. Öffne https://github.com/Pabro666/chef-kalender → **Settings** → **Pages**.
2. Unter „Build and deployment“ bei **Source** die Option **GitHub Actions** wählen.
3. Unter **Actions** startet die Veröffentlichung automatisch nach jeder Änderung (Workflow „GitHub Pages“), alternativ manuell über „Run workflow“.
4. Nach 1–2 Minuten ist der Kalender erreichbar: **https://pabro666.github.io/chef-kalender/**

> **Hinweis zu privaten Repositories:** GitHub Pages für *private* Repositories gibt es nur mit einem kostenpflichtigen GitHub-Tarif (Pro/Team). Bietet GitHub die Pages-Einstellung nicht an, gibt es zwei Wege:
> - das Repository auf **Public** stellen (Settings → General → Danger Zone → Change visibility). Das ist unbedenklich, weil im Repository nur das Programm liegt und **keine** Mitarbeiterdaten. Die Daten bleiben ausschließlich in deinem Browser.
> - oder den Tarif upgraden.

## 2. Als App installieren (Edge)
1. https://pabro666.github.io/chef-kalender/ in Edge öffnen.
2. In der Adressleiste auf das App-Symbol klicken (oder Menü „…“ → **Apps** → **Diese Website als App installieren**).
3. Name „Chef-Kalender“ bestätigen. Die App bekommt ein eigenes Fenster und Symbol (navy/gold mit Kalender).

**Keine Verwechslung mit Kalender/QM:** Der Chef-Kalender meldet sich bei Edge mit einer eigenen, eindeutigen App-ID (`chef-kalender-luisen-apotheke`) und ist nur für den Ordner `/chef-kalender/` zuständig. Edge bietet deshalb kein „Aktualisieren“ einer anderen App an, sondern installiert eine eigene. Die Daten liegen in eigenen Speicherbereichen (`chefkalender_…`).

## 3. Erster Start
Beim ersten Öffnen erscheint die Einrichtung:
- **Excel-Datei importieren** (empfohlen): deine `Chef_Kalender.xlsx` auswählen. Übernommen werden Mitarbeiter, Wochenplan, Soll-Besetzung, Urlaubsansprüche, Einträge, Geburtstage, Schulferien und Scheingewichte. Du siehst vorher einen Bericht und bestätigst dann.
- **Sicherung laden**: eine früher exportierte `.json`-Datei.
- **Demo-Daten**: zum Ausprobieren mit erfundenen Namen.
- **Leer starten**: alles selbst eingeben.

## 4. Täglich arbeiten
| Ich möchte … | So geht's |
|---|---|
| sehen, ob genug Personal da ist | **Übersicht** (Startseite) oder **Besetzung**: rot = zu wenig, gelb = genau, grün = Puffer, orange = in den Ferien vormittags erlaubt |
| Urlaub eintragen | **Planer** → in der Zeile der Person auf den Tag klicken → „u“. Mehrere Tage: Maus gedrückt halten und ziehen |
| eine Urlaubsanfrage notieren | Kürzel „?“. Auf der Übersicht dann mit einem Klick genehmigen oder ablehnen |
| Krankheit eintragen | Kürzel „k“, halbe Tage „kv“/„kn“ |
| Überstunden notieren | Planer → Tag anklicken → „± Stunden / Notiz …“ |
| einen neuen Mitarbeiter anlegen | **Mitarbeiter** → „Neuer Mitarbeiter“ → Stammdaten, Wochenplan, Urlaub |
| Arbeitszeiten ändern (ab einem Datum) | Mitarbeiter → Wochenplan → „Neue Version ab …“ |
| Notdienste planen | **Notdienste** → „Notdienst hinzufügen“ (auch mehrere Daten auf einmal) |
| Termine/Geburtstage | **Kalender** oder **Termine & Geburtstage** |
| Resturlaub ins neue Jahr übernehmen | **Urlaub & Konten** → „Jahresabschluss“ |
| eine zweite Apotheke anlegen | **Einstellungen → Apotheken** → „Apotheke hinzufügen“. Danach in der Kopfzeile zwischen den Apotheken und „Alle“ wechseln |

Fehler gemacht? **Strg + Z** macht es rückgängig.

## 5. Daten sichern (wichtig!)
Die Daten liegen im Browser dieses Geräts. Es gibt drei Schutzstufen:
1. **Automatisch:** Jede Änderung wird sofort gespeichert. Dazu kommt täglich eine interne Sicherung, die letzten 14 Tage bleiben erhalten.
2. **Sicherungsdatei (empfohlen):** Einstellungen → Daten → „Sicherungsdatei verbinden“ und eine Datei z. B. im OneDrive-Ordner wählen. Edge schreibt dann jede Änderung automatisch mit.
3. **Export:** Einstellungen → Daten → „Exportieren“ legt eine `.json`-Datei an. Die App erinnert dich alle 14 Tage daran.

Achtung: Wenn du in Edge „Browserdaten löschen → Cookies und Websitedaten“ wählst, sind die lokalen Daten weg. Dann hilft nur die Sicherungsdatei bzw. der Export.

## 6. Auf einem anderen PC weiterarbeiten
Auf PC 1 exportieren (oder die Sicherungsdatei nutzen), auf PC 2 die App öffnen und unter Einstellungen → Daten importieren bzw. die Sicherungsdatei öffnen.

## 7. Tagesinfo, Markierungen, Einstellungen, Passwort

- **Tagesinfo:** Im Planer in der Zeile „Info“ auf den Tag klicken (oder im Kalender den Tag öffnen) → kurzen Text eingeben, Strg+Enter speichert. Tage mit Info sind gelb.
- **Markierung Person + Tag:** Feld im Planer anklicken → Zeile „Markieren“ → eine der 6 Farben. Schneller: Feld(er) auswählen und Umschalt+1 … Umschalt+6, Umschalt+0 entfernt. Im Malmodus gibt es die Farben ebenfalls. Namen und Farben der 6 Markierungen: Einstellungen → Markierungsfarben.
- **Einstellungen:** Kachel-Übersicht mit Suchfeld. Programmfarben (6 Vorlagen oder eigene Farben), Schriftgröße, kompakte Ansicht, alle Kalender- und Ampelfarben, Kürzel, Feiertage, Daten & Sicherung.
- **Passwort:** Einstellungen → Passwort & Sicherheit → Schutz einschalten. Alle Daten werden dann im Browser mit AES-256 verschlüsselt. Optional ein zweites **Ansichts-Passwort** (nur lesen).
  - Der **Wiederherstellungscode** wird nur einmal angezeigt: ausdrucken und sicher (z. B. im Tresor) aufbewahren. **Ohne Passwort und ohne Code sind die Daten unwiederbringlich verloren.**
  - Automatische Sperre nach 5–60 Minuten ohne Eingabe; 🔒 oben rechts sperrt sofort.
  - Sicherungen können verschlüsselt (empfohlen) oder unverschlüsselt exportiert werden. Ausdrucke/PDFs sind nicht geschützt.

## 8. Datenordner auf dem Laufwerk

- Beim Öffnen in Edge fragt der Chef-Kalender: **„Wo sollen deine Daten gespeichert werden?“** → „📁 Ordner wählen …“. Dort entsteht die Datei `chef-kalender-daten.json`; jede Änderung wird automatisch hineingeschrieben (mit Passwortschutz verschlüsselt).
- Liegt im Ordner schon eine Chef-Kalender-Datei, kannst du sie laden oder mit den Browser-Daten überschreiben.
- Nach einem Neustart von Edge kann einmal „✔ Zugriff erlauben“ nötig sein (Browser-Regel). Bietet Edge „Bei jedem Besuch zulassen“ an, das wählen.
- Wurde die Datei an einem anderen PC geändert, lädt der Chef-Kalender den neuen Stand beim Öffnen automatisch. Gibt es einen Konflikt, fragt er, welche Version gelten soll.
- Ordner ändern: Einstellungen → Daten & Sicherung → „Anderen Datenordner wählen …“.

## 9. Über-/Minusstunden, Konten, Werkzeuge

- **Über-/Minusstunden:** Im Planer Feld (Person + Tag) anklicken → Bereich „Über-/Minusstunden“: frei eintippen (`1h`, `30 min`, `0,5h`, `15 min`, `1:30`, `-45 min`) oder Schnellknöpfe. Oder im Planer einfach eine Ziffer bzw. „−“ tippen. Darunter eine Notiz zu Person & Tag. Jedes Fenster schließt mit ✕.
- **Urlaub & Konten:** Übersicht aller Mitarbeiter (Resturlaub, Stundensaldo). Klick auf eine Person → genaue Auflistung jeder Über-/Minusstunde und jedes Urlaubstages mit laufendem Saldo, Korrekturen (Auszahlung, Freizeitausgleich, Übertrag), Drucken mit Unterschriftszeile, CSV für Excel.
- **Werkzeuge:** Jeder Rechner hat „⚙ Anpassen“. Neu: **Notdienst-Vergütung** mit Übersicht je Wochentag und Feiertag. Die Startwerte sind Beispiele – bitte an Tarif/Arbeitsvertrag anpassen.
