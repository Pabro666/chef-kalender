# Abgleich App ↔ Excel (Testergebnisse)

Diese Datei dokumentiert, wie genau der Chef-Kalender die bisherige Excel-Tabelle („Vorlage“, Jahr 2028)
nachrechnet. Es stehen hier bewusst **keine Namen** – die Excel enthält echte Personaldaten und wird nie ins
Repository kopiert.

## Automatische Tests (`node --test "tests/*.test.js"`)

| Datei | Prüft |
|---|---|
| `tests/holidays.test.js` | Ostersonntag 2024–2035, alle NRW-Feiertage 2028, Brauchtumstage, Bundesland-Unterschiede |
| `tests/rotation.test.js` | Nachbau der Excel-Formel P0 (`MOD(WEEKNUM(Datum;2) − Start; Intervall) = 0`). Für 2026, 2027, 2028 und 2033 werden **alle Tage** für **alle** Codes `t|v|n / 1–9 / 0–9` verglichen (≈ 98 000 Tage je Jahr): 0 Abweichungen. Außerdem: Rhythmus läuft in der App über den Jahreswechsel gleichmäßig weiter (Excel springt). |
| `tests/staffing.test.js` | Besetzung mit Demo-Daten: Ist-Werte, Urlaub reduziert, `uv` an einem `t`-Tag lässt den Nachmittag stehen, Feiertag = geschlossen, Urlaubsanfrage |
| `tests/accounts.test.js` | Urlaub 1 / 0,5, `ul` zählt nicht, `?` als Anfrage, Krank inkl. `kh` = 0,5, Überstunden-Summe inkl. Sondereintragungen, Resturlaub |
| `tests/rounding.test.js` | Urlaubsrundung 28,33→28 · 30,25→30 · 17,875→17,5 · 27,5; Anspruch aus Wochenplan (Rhythmus zählt 1/n), anteilig bei Eintritt |
| `tests/import.test.js` | ZIP-Leser (gespeichert + deflate), Datumszahlen, Namenszuordnung, synthetische Mini-Excel mit erfundenen Namen (mit **und ohne** gespeicherte Formelwerte), optional die echte Datei über `CHEF_XLSX` |

Echte Datei einbeziehen: `CHEF_XLSX=/pfad/Chef_Kalender.xlsx node --test "tests/*.test.js"` (ohne die Variable wird der Test übersprungen).

Ergebnis (19.12.2026): **28 Tests, 28 bestanden.**

## Abgleich mit den gespeicherten Excel-Werten (echte Datei, 366 Tage)

Verglichen wurden die von Excel zuletzt berechneten (gespeicherten) Werte mit dem Rechenkern der App
nach dem Import:

| Vergleich | Werte | Abweichungen |
|---|---|---|
| Schichtcode je Person und Tag (Kalenderzeilen 30–42, Formel P0) | 4 026 | **0** |
| Ist-Besetzung der Hilfstabellen (V-PTA, V-Apo, N-PTA, N-Apo, Vormittag da, Nachmittag da; Jan 229–234, Feb/Mär 167–172, Apr–Dez 120–125) | 2 196 | **0** |
| Zeilen „Vormittag da“/„Nachmittag da“ (63/64) | 732 | **0** |
| Soll-Besetzung (Hilfstabellen 237–242 / 175–180 / 128–133), ohne Feiertage | 2 130 | **0** |
| Differenz Ist − Soll (Zeilen 43/44/47–50), nur Tage mit Bedarf | 1 503 | **0** |

### Bewusste Unterschiede (Excel-Fehler bzw. gewollte Verbesserungen)

1. **Feiertage (11 Tage, 60 Soll-Werte):** Excel verlangt an gesetzlichen Feiertagen die normale Soll-Besetzung
   (z. B. Ostermontag mit möglicher roter Unterbesetzung). Die App behandelt Feiertage als „geschlossen“
   (abschaltbar: Einstellungen → „an gesetzlichen Feiertagen keine Soll-Besetzung“). Die Ist-Zahlen sind identisch.
2. **Soll −1:** Excel nutzt −1 als Trick für „kein Bedarf“ (Zelle wird dadurch immer grün). Die App zeigt
   „kein Bedarf“ neutral an. Die Werte stimmen ansonsten überein.
3. **Rhythmus am Jahreswechsel:** Excel beginnt die Wochenzählung jedes Jahr neu (WEEKNUM Typ 2), dadurch
   kommen z. B. bei „jede 2. Woche“ zwei Samstage hintereinander. Die App rechnet ab einem festen Startmontag
   und läuft gleichmäßig weiter. Innerhalb eines Jahres sind die Tage identisch (siehe Test).
4. **Halbe Abwesenheit:** Excel zählt bei `uv`/`kv` (bzw. `un`/`kn`) die Person auch für die andere Tageshälfte
   als abwesend. Die App lässt die andere Hälfte laut Plan stehen (abschaltbar).
5. **Überstunden-Zahl im Tag:** In Excel löscht eine eingetippte Stundenzahl den Schichtcode – die Person zählt
   an dem Tag als nicht da. In der App sind Stunden ein eigenes Feld; die Schicht bleibt bestehen.
6. **Gelöschte Formeln:** Leert man in Excel eine Kalenderzelle, ist die Wochenplan-Formel dauerhaft weg. Der
   Import meldet solche Tage als Warnung; die App zeigt dort wieder die Schicht laut Wochenplan.
7. **Platzhalter x/y:** In Excel zählen sie nur zur Gesamtbesetzung, nie zu PTA/Apo. In der App zählt jede
   Person nach ihrer Rolle.

### Import der Vorlage – was übernommen wird

11 Mitarbeiter (Platzhalter x/y übersprungen), Wochenplan inkl. 5 Rhythmus-Regeln, Soll-Besetzung,
Urlaubsanspruch (Basis und Tage/Woche aus der Spalte „Rechnung“; ein Wert mit abweichender Excel-Rundung als
fester Wert), 11 Geburtstage bei Mitarbeitern + weitere Geburtstage/Jubiläum, Blumenwünsche, Schulferien
(stammen aus 2026 → Warnung), Notizen (Tages- und Monatsnotizen, überschriebene „Infos“-Zelle),
Notdienst-Apotheker (soweit Name zuordenbar). Die Vorlage enthält keine Kalendereinträge.

Zusätzlich geprüft mit einer veränderten Kopie **ohne gespeicherte Formelwerte** (wie nach Speichern durch ein
Fremdprogramm) und mit Einträgen (u, k, KV, ?, Stunden, unbekanntes Kürzel, Resturlaub, Sondereintragung,
Termin, Notdienst): alle Werte werden korrekt erkannt; Datumswerte werden dann aus dem Jahr in C1 selbst berechnet.
