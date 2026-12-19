# Excel → Chef-Kalender: Abgleich aller Funktionen

Grundlage: die Excel-Vorlage „Chef_Kalender.xlsx“ (Blatt „Vorlage“, 242 Zeilen × 928 Spalten, 16.359 Formeln,
2.727 Matrixformeln, 50 Farbregeln, 14.656 verbundene Zellen). Jede Funktion der Excel ist hier einer Stelle
in der App zugeordnet. **Nichts fällt weg** – einige Dinge sind korrigiert oder erweitert.

## 1. Wochenplan (B3:J16)
| Excel | App |
|---|---|
| Gruppe (Apo/PTA/PKA/Reinigung) in Spalte B | Rolle der Person (Mitarbeiter → Stammdaten). Rollen sind frei anlegbar und bestimmen, wozu jemand in der Besetzung zählt. |
| Name in Spalte C | Mitarbeiter → Name/Kürzel |
| Codes t / v / n je Wochentag | Mitarbeiter → Wochenplan: „ganzer Tag / Vormittag / Nachmittag“ |
| Rotation „v/2/1“ = jede 2. Woche ab Woche 1 | Rhythmus „jede 2. Woche“ + „erste Woche ab“ (Datum) |
| Platzhalter-Zeilen x / y für neue Leute | „Neuer Mitarbeiter“ – beliebig viele |
| Änderung, z. B. „ab Mai freitags erst ab 13:30“, nur als Notiz | Wochenplan-Versionen mit „gültig ab“ – die Schichten ändern sich automatisch ab dem Datum |

**Korrigiert:**
- Die Excel zählt die Wochen für den Rhythmus anders als die angezeigte KW (WEEKNUM Typ 2) und beginnt jedes Jahr neu. Dadurch springt ein 14-tägiger Rhythmus am Jahreswechsel. Die App rechnet ab einem festen Startdatum und läuft über Jahresgrenzen sauber weiter.
- Intervall und Startwoche durften nur einstellig sein, jetzt sind beliebige Werte möglich.

## 2. Kalender-Raster (Zeilen 24–44, je Monat 65 Spalten)
| Excel | App |
|---|---|
| Monatsblöcke Januar–Dezember nebeneinander | **Planer** – Monat, Quartal oder ganzes Jahr, mit feststehender Namensspalte und Kopfzeile |
| Zeile 25: Feiertag/Termin/Geburtstag (nur 1 Eintrag pro Tag) | Ereigniszeile mit **allen** Ereignissen des Tages |
| Zeile 26: KW (montags) | KW-Zeile |
| Zeile 27/28: Datum, Wochentag | Datum/Wochentag |
| Zeile 29: Fahrer | Notdienst mit Fahrer (Notdienste) bzw. Rolle „Fahrer/Bote“ |
| Zeilen 30–42: Schicht je Person (Formel) bzw. manueller Eintrag | Planschicht wird automatisch angezeigt, ein Eintrag (u, k, …) liegt *darüber* – löscht man ihn, gilt der Plan wieder |
| Zahl in der Zelle = Über-/Minusstunden | eigenes Feld „± Stunden“ pro Tag (Schicht bleibt erhalten) |

**Korrigiert:**
- In der Excel war die Formel nach dem Überschreiben weg. Wer einen Urlaub wieder löschte, verlor die Schicht an dem Tag.
- Eine Stundenzahl ersetzte die Schicht, die Person zählte dann als abwesend.
- In Zeile 41 (y) fehlte am 4. jedes Monats die Formel.

## 3. Legende & Farben (K10:O28, 50 bedingte Formatierungen)
| Kürzel | Bedeutung | Farbe |
|---|---|---|
| k / kv / kn | krank ganz / vormittags / nachmittags | rot #FF0000 |
| kh | krank halber Tag (in Excel gezählt, aber ohne Legende) | hellrot |
| u / uv / un | Urlaub ganz / vormittags / nachmittags | grün #92D050 |
| ul | Urlaub ohne Berechnung (zählt nicht zum Urlaubskonto) | hellgrün (Excel: keine Farbe) |
| ? | Urlaubsanfrage | rosa #FFCCFF |
| v / n / t | Vormittag / Nachmittag / ganzer Tag | dezent blau/lila |
| +Zahl / −Zahl | Über-/Minusstunden | grün #BBE7BD / rot #FFC7CE |
| Feiertag / Brauchtum | Spalte eingefärbt | #FF7575 / #FF8BD8 |
| Termin / Geburtstag | Ereignis-Marker | #54D454 / #99CCFF |
| Schulferien | Datumszeile | #CDFFD3 |
| Sonntag | grau (Samstag ist Arbeitstag) | #BFBFBF |
| heute / aktuelle Woche | hervorgehoben | #99FF66 / #FFFF99 |

Alle Farben und Kürzel lassen sich unter Einstellungen → Kürzel & Farben ändern. Eigene Kürzel kommen neu dazu, z. B. „f“ für frei/Überstundenabbau und „s“ für Schule/Fortbildung.

**Korrigiert:**
- Die Legendenfarben wichen teilweise vom Kalender ab (Überstunden, Termine, Schulferien).
- Die beiden Notdienst-Apotheker hatten vertauschte Farben.
- „ul“ hatte keine Farbe.

## 4. Soll-Besetzung & Besetzungs-Ampel (B18:I25, Zeilen 43–64, Hilfstabellen 120–242)
| Excel | App |
|---|---|
| Soll je Wochentag: Vormittag, Nachmittag, V-PTA, N-PTA, V-Apo, N-Apo | Besetzung → Soll-Besetzung (je Apotheke) |
| −1 = geschlossen | leeres Feld = kein Bedarf (eigener Status „geschlossen/kein Bedarf“) |
| Ist = Anzahl v/t bzw. n/t; Apotheker = Zeilen 30–32, PTA = 33–39 | Ist zählt nach **Rolle**: Apotheker zählen als Apo, PTA und PKA als PTA, Reinigung zählt nicht mit |
| besetzt = Ist − Soll: rot < 0, gelb = 0, grün > 0 | gleiche Ampel: **rot** zu wenig, **gelb** genau besetzt, **grün** Puffer |
| Hinweis „in Ferienzeiten Unterschreitung vormittags ok“ (nur Text) | wirkt jetzt: in Schulferien wird vormittags **orange** (erlaubt) statt rot angezeigt (abschaltbar) |
| – | Feiertage = geschlossen (keine Soll-Besetzung), abschaltbar |
| – | Ausnahmen für einzelne Tage (z. B. Inventur) |
| – | Warnung „knapp, wenn offene Urlaubsanfragen genehmigt werden“ |
| – | „Wer könnte einspringen?“ und „Was wäre wenn“-Vorschau |

**Korrigiert:**
- Halbtags-Urlaub (uv) an einem ganzen Arbeitstag nahm die Person für den ganzen Tag aus der Besetzung. Jetzt bleibt sie nachmittags drin (abschaltbar).
- Neue Mitarbeiter in den Zeilen x/y zählten nie als Apotheker/PTA.

## 5. Konten je Person (Zeilen 52–59, 12 Monatsblöcke)
| Excel | App (Urlaub & Konten) |
|---|---|
| Krankheitstage: k = 1, kv/kn/kh = 0,5 | identisch |
| Urlaub genommen: u = 1, uv/un = 0,5; ul zählt nicht | identisch, zusätzlich getrennt nach „genommen (bis heute)“ und „geplant“ |
| Urlaub zu nehmen = Anspruch − genommen + Resturlaub Vorjahr | „übrig“, zusätzlich „übrig, wenn Anfragen genehmigt“ |
| Überstunden = Summe der Zahlen + Sondereintragungen | identisch, wahlweise plus Notdienststunden |
| Urlaub selbsternannt / Resturlaub selbsternannt | Feld „Urlaub selbsternannt“ je Jahr |
| Tarif. Urlaubsanspruch | berechnet (Basis × Arbeitstage ÷ 6, Rundung wie Excel), manuell überschreibbar |

**Korrigiert:**
- Die 12 Monatsblöcke zeigten alle dieselben Jahreswerte. Die App zeigt echte Monatswerte.
- Der Resturlaub Vorjahr wirkte nur im Januar-Block.
- Der Anspruch einer Person war fest eingetippt statt verknüpft.

## 6. Urlaubsanspruch-Rechnung (G69:K82)
- Excel: „34*5/6“ usw., Werte von Hand gerundet.
- App: Basis (34/33/24) × Arbeitstage pro Woche ÷ 6. Die Arbeitstage werden automatisch aus dem Wochenplan berechnet (jede n-te Woche zählt 1/n, z. B. 5,25). Gerundet wird einstellbar, Standard „auf halbe Tage abrunden“ wie in der Excel. Bei Ein- oder Austritt im Jahr wird anteilig gerechnet.

## 7. Auflistungen Überstunden/Urlaub (Zeilen 83–175, Matrixformeln)
- Excel: chronologische Listen pro Person. Beim Verlängern mussten verbundene Zellen getrennt und STRG+Shift+Enter gedrückt werden.
- App: automatische, unbegrenzte Listen unter Urlaub & Konten → Person.

**Korrigiert:**
- Ab dem 27. Eintrag waren die Daten einer Person in geraden Monaten falsch.
- Die Summen erfassten nur 31 von 67 Plätzen.

## 8. Notdienste (G40:L66)
| Excel | App (Notdienste) |
|---|---|
| Notdienst-Apotheker (G41:G43) | Mitarbeiter mit „notdienstfähig“ |
| Liste Tag/Apotheker/PTA (max. 14 Einträge) | unbegrenzte Liste mit Apotheke, Typ, Apotheker, PTA, Fahrer, Stunden |
| Stundentabelle (Mo–Fr 18:30–22:00 3,5 h …) | Notdienst-Typen (bearbeitbar), Stunden werden vorgeschlagen |
| Tarifauszug als Bild („NUR für PTA-Notdienste“) | Info-Box mit Zuschlägen und Rechner |
| – | Konflikt-Warnungen (Urlaub/krank am Notdiensttag), Verteilung je Person, iCal-Export |

## 9. Feiertage, Brauchtum, Schulferien, Geburtstage, Termine, Infos
| Excel | App |
|---|---|
| Feiertage B70:B88 inkl. Osterformel | automatisch je Bundesland (Standard NRW), einzeln abschaltbar |
| Brauchtumstage (Rosenmontag, Fettdonnerstag, Heiligabend, Silvester) | Einstellungen → Feiertage: frei erweiterbar, optional „Apotheke geschlossen“ |
| Schulferien B116:D127 (nur 2026, Ferienart wurde nicht angezeigt) | Termine → Schulferien, mit eingebauten NRW-Daten |
| Geburtstage Mitarbeiter & privat | am Mitarbeiter bzw. Termine → Geburtstage; Alter und Jubiläen werden berechnet |
| „Blumen für Personal / Wünsche“ | Mitarbeiter → Wünsche (wird beim Geburtstag angezeigt) |
| Wichtige Termine B26:E… | Termine (auch wiederkehrend, mit Uhrzeit, privat/Apotheke) |
| Wichtige Informationen/Termine (Notizen an Tagesspalten) | Infos & Notizen mit Gültigkeitszeitraum, Monatsnotiz im Planer |

**Korrigiert:**
- Geburtstage, die auf einen Feiertag fielen (z. B. 01.05.), wurden verdeckt.
- Zwei Geburtstage am Ende der Liste lagen außerhalb des Suchbereichs (nur Farbe, kein Name).
- Ein privater Geburtstag war fest auf 2027 eingetragen.
- Notizen hingen an der Spalte statt am Datum.

## 10. Kasse-Waage (G111:K118)
- Werkzeuge → Kasse-Waage: Gramm je Scheinart ergeben Anzahl und Euro.
- Gewichte wie in der Excel (50 € 0,941 g; 20 € 0,864 g; 10 € 0,76 g; 5 € 0,717 g).
- Zusätzlich 100 €/200 € und Münzen. Die Gewichte sind einstellbar.

## 11. Jahreswechsel
- Excel: Jahr in C1 ändern und Einträge, Notizen, Schulferien sowie Resturlaub von Hand leeren bzw. pflegen. Praktisch hieß das eine Datei pro Jahr.
- App: Alle Jahre liegen in einer Datenbasis. Oben wählst du das Jahr. „Jahresabschluss“ unter Urlaub & Konten überträgt den Resturlaub ins Folgejahr.
