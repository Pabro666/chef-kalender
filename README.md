# Chef-Kalender

Personal-, Urlaubs- und Notdienstplanung für den Apothekenchef. Er ersetzt die bisherige Excel-Tabelle „Chef_Kalender.xlsx“ mit allen Funktionen und ist übersichtlicher und erweiterbar (mehr Personal, weitere Apotheke).

**Adresse (nach Einrichtung von GitHub Pages):** https://pabro666.github.io/chef-kalender/

## Was er kann
- **Planer** wie das Excel-Raster: Personen × Tage, Schichten automatisch aus dem Wochenplan, Urlaub/Krank/Anfragen per Klick oder durch Ziehen über mehrere Tage, ± Überstunden, Notizen
- **Besetzungs-Ampel** für jeden Tag (Vormittag/Nachmittag, gesamt, PTA/PKA, Apotheker): rot = zu wenig, gelb = genau, grün = Puffer
- **Kalender** (Monat/Woche/Jahr/Agenda) mit Arbeitszeiten, Urlaub, Krankheit, Notdiensten, Feiertagen, Schulferien, Geburtstagen und Terminen
- **Urlaub & Konten**: Anspruch, genommen, geplant, übrig, Krankheitstage, Überstunden, Jahresabschluss
- **Notdienste** mit Stunden, Konfliktprüfung und Verteilung
- **Mitarbeiter** mit Wochenplan (inkl. „jede 2./4. Woche“ und Änderungen ab Datum), Rollen, Apotheken
- **Mehrere Apotheken** vorbereitet
- **Excel-Import**, Sicherungen, Offline-Betrieb, als App installierbar

## Datenschutz
Alle Daten (Namen, Urlaube, Krankheitstage) bleiben **nur lokal im Browser** auf deinem Gerät. Ins Internet oder ins Repository geht nichts. Sicherungen erstellst du selbst unter Einstellungen → Daten.

## Trennung von anderen Apps
Der Chef-Kalender hat eine eigene App-ID, einen eigenen Bereich (`/chef-kalender/`), einen eigenen Service Worker und eigene Speicher-Schlüssel (`chefkalender_…`). Edge verwechselt ihn deshalb nicht mit „Kalender“ oder „QM“, und die Daten bleiben getrennt. Details: [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md).

## Dokumentation
- [Anleitung](docs/ANLEITUNG.md): Einrichtung, Installation als App, Bedienung
- [Excel-Abgleich](docs/EXCEL-ABGLEICH.md): jede Excel-Funktion und wo sie in der App steckt (inkl. behobener Fehler)
- [Ergänzungen & Zukunftsideen](docs/ERWEITERUNGEN.md)
- [Architektur](docs/ARCHITEKTUR.md): für Weiterentwicklung

## Entwicklung
Kein Build nötig, reines HTML/CSS/JavaScript.
```bash
python3 -m http.server 8000   # dann http://localhost:8000
npm test                      # Tests des Rechenkerns (Node 22)
```
