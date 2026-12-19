import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { buildXlsx, buildZip, isoToSerial } from './_xlsx-builder.js';
import { readZip, readText } from '../js/core/zip.js';
import { importExcel, readWorkbook, Grid, serialToISO, matchStaff, parseWeekCode } from '../js/core/xlsx-import.js';
import { plannedCode, accounts, vacationEntitlement } from '../js/core/engine.js';
import { emptyState } from '../js/core/model.js';
import * as D from '../js/core/dates.js';

const toAB = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

test('ZIP: gespeicherte und gepackte (deflate) Einträge, UTF-8-Namen', async () => {
  for (const method of [0, 8]) {
    const zip = await buildZip({ 'a.txt': 'Hallo Welt', 'ordner/ü.xml': '<x>Größe ' + 'z'.repeat(5000) + '</x>' }, method);
    const map = await readZip(toAB(zip));
    assert.equal(await readText(map, 'a.txt'), 'Hallo Welt');
    assert.ok((await readText(map, 'ordner/ü.xml')).startsWith('<x>Größe zzz'));
    assert.equal(await readText(map, 'fehlt.txt'), null);
  }
  await assert.rejects(() => readZip(new Uint8Array(100).buffer), /keine gültige Excel-Datei/);
});

test('Excel-Datumszahlen → ISO (1900-System)', () => {
  assert.equal(serialToISO(46753), '2028-01-01');
  assert.equal(serialToISO(isoToSerial('2030-06-24')), '2030-06-24');
  assert.equal(serialToISO(1), '1900-01-01');
  assert.equal(serialToISO(61), '1900-03-01');
  assert.equal(serialToISO(0, true), '1904-01-01');
});

test('Namenszuordnung: Präfix in beide Richtungen, Chef↔Ich, Tippfehler', () => {
  const P = [
    { name: 'Chef', short: 'Ich', isOwner: true }, { name: 'Dreyer', short: 'Pet' }, { name: 'Marlene Rot', short: 'Ma' },
    { name: 'Musterfrau', short: 'Mus' }, { name: 'Schmitz', short: 'Schm' },
  ];
  assert.equal(matchStaff('Ich', P).name, 'Chef');
  assert.equal(matchStaff('chef', P).name, 'Chef');
  assert.equal(matchStaff('Drey', P).name, 'Dreyer');
  assert.equal(matchStaff('Musk', P).name, 'Musterfrau');
  assert.equal(matchStaff('Schmits', P).name, 'Schmitz');
  assert.equal(matchStaff('Rot', P).name, 'Marlene Rot');
  assert.equal(matchStaff('Mama', P), null); // „Ma“ ist zu kurz für Präfix-Treffer
  assert.equal(matchStaff('Unbekannt', P), null);
});

test('Wochenplan-Codes: Rotation → Anker wie Excel WEEKNUM(;2)', () => {
  assert.deepEqual(parseWeekCode('v/2/1', 2028).rule, { code: 'v', every: 2, anchor: '2027-12-27' });
  assert.deepEqual(parseWeekCode('v/2/0', 2028).rule, { code: 'v', every: 2, anchor: '2027-12-20' });
  assert.deepEqual(parseWeekCode('t ', 2028).rule, { code: 't', every: 1, anchor: null });
  assert.equal(parseWeekCode('u', 2028).problem, 'kein Schichtcode');
});

// ---- synthetische Mini-Excel (erfundene Namen, Jahr 2030) ----
async function miniXlsx({ withCache = false } = {}) {
  const Y = 2030;
  const c = {
    B1: 'Jahr', C1: Y, B2: 'Wochenplan Arbeitszeiten',
    D3: 'Mo', E3: 'Di', F3: 'Mi', G3: 'Do', H3: 'Fr', I3: 'Sa', J3: 'So',
    B4: 'Apo', C4: 'Chef', D4: 't', E4: 't', F4: 'v', G4: 't', H4: 'v',
    B5: 'PTA', C5: 'Anna Beispiel', D5: 't', E5: { s: 'v' }, I5: 'v/2/1',
    B6: 'x', C6: 'x',
    B7: 'Hausmeister', C7: 'Otto Fleißig', D7: 'v',
    B18: 'Soll Besetzung Personal', F18: '( in Ferienzeiten Unterschreitung vormittags 0k)',
    C19: 'Mo', D19: 'Di', E19: 'Mi', F19: 'Do', G19: 'Fr', H19: 'Sa', I19: 'So',
    B20: 'Vormittag', C20: 2, D20: 2, E20: 2, F20: 2, G20: 2, H20: 1, I20: -1,
    B21: 'Nachmittag', C21: 1, D21: 1, E21: -1, F21: 1, G21: 1, H21: -1, I21: -1,
    B22: 'V-PTA', C22: 1, D22: 1, E22: 1, F22: 1, G22: 1, H22: 1, I22: -1,
    B23: 'N-PTA', C23: 1, D23: 1, E23: -1, F23: 1, G23: 1, H23: -1, I23: -1,
    B24: 'V-Apo', C24: 1, D24: 1, E24: 1, F24: 1, G24: 1, H24: -1, I24: -1,
    B25: 'N-Apo', C25: 1, D25: 1, E25: -1, F25: 1, G25: 1, H25: -1, I25: -1,
    B26: 'Wichtige Termine', B27: 'Datum', C27: 'Termin',
    B28: isoToSerial('2030-03-04'), C28: 'Steuerberater',
    B70: 'Feiertage zum Eintragen', B71: { f: 'C1', v: withCache ? Y : undefined }, B72: 'Berechnung',
    B73: { f: 'DATE($B$71,1,1)' }, C73: 'Neujahr',
    B82: { f: '7*ROUND((4&-$B$71)/7+MOD(19*MOD($B$71,19)-7,30)*0.14,)-6' }, C82: 'Ostersonntag ',
    B83: { f: '(7*ROUND((4&-$B$71)/7+MOD(19*MOD($B$71,19)-7,30)*0.14,)-6)-2' }, C83: 'Karfreitag',
    B89: 'Brauchtumstage zum Eintragen', B90: 'Berechnung',
    B91: { f: '7*ROUND((4&-$B$71)/7+MOD(19*MOD($B$71,19)-7,30)*0.14,)-6-48' }, C91: 'Rosenmontag',
    B92: { f: '7*ROUND((4&-$B$71)/7+MOD(19*MOD($B$71,19)-7,30)*0.14,)-6-47' }, C92: 'Veilchendienstag',
    B93: { f: 'DATE($B$71,12,24)' }, C93: 'Heiligabend',
    B95: 'Geburtstage Mitarbeiter',
    B96: { f: 'DATE($B$71,6,24)' }, C96: 'Chef',
    B97: { f: 'DATE($B$71,2,3)', v: withCache ? isoToSerial('2030-02-03') : undefined }, C97: 'Anna Beispiel',
    B98: { f: 'DATE($B$71,7,1)' }, C98: 'Muster-Apotheke (1970)',
    B99: isoToSerial('1980-10-10'), C99: 'Tante Frieda',
    B114: 'Schulferien', B115: 'Start', C115: 'Ende', D115: 'Ferienart',
    B116: isoToSerial('2030-07-15'), C116: isoToSerial('2030-08-27'), D116: 'Sommer',
    B133: 'Blumen für Personal', B135: 'Person', C135: 'Wünsche', B136: 'Anna Beispiel', C136: 'Tulpen', B137: 'Fremde Person', C137: 'Rosen',
    G40: 'Notdienst Apotheker', G41: 'Chef', G45: 'Notdienste', G46: 'Tag', H46: 'Apotheker', I46: 'PTA',
    G47: isoToSerial('2030-01-09'), H47: 'Chef', I47: 'Anna',
    J45: 'Stundenrechnung', J46: 'Tag', K46: 'Zeitraum', L46: 'Stunden', J47: 'Mo-Fr', K47: '18:30-22:00', L47: 4,
    G69: 'Urlaubsanspruch Rechnung', G70: 'Person', H70: 'Stunden', I70: 'Rechnung',
    G71: 'Chef', H71: 28, I71: '34*5/6',
    G72: 'Anna', H72: 20, I72: '33*3,5/6',
    G73: 'x', G74: 'Otto', H74: 4,
    G111: 'Kasse Waage', H112: 'Gramm', I112: 'Euro', J112: 'g/Schein', G114: '50er', J114: 0.95,
    // Kalender
    S18: 'Wichtige Informationen/Termine', S20: 'Allgemeine Monatsnotiz Januar', Y21: 'Tagesnotiz am 3.',
    T28: 'Name', T29: 'Fahrer',
    T30: { f: '$C4', v: 'Chef' }, T31: { f: '', v: 'Anna Beispiel' }, T32: { f: '$C6', v: 'x' }, T33: { f: '', v: 'Otto Fleißig' },
    S52: 'Person', U52: 'Ich', W52: 'AnB', AA52: 'Ot',
    AV52: 'Person', BD52: 'Ich', BF52: 'AnB', AV56: 'Urlaub Selbsternannt', AV57: 'Resturlaub Vorjahr', BF57: 2.5, BF56: 1,
    X67: 'Überstunden Sondereintragungen', X68: 'Ich', AC68: 'AnB', AH68: 'x', AM68: 'Ot',
    X69: 'Datum', AA69: 'Zeit', AC69: 'Datum', AF69: 'Zeit', AH69: 'Datum', AK69: 'Zeit', AM69: 'Datum', AP69: 'Zeit',
    X70: isoToSerial('2029-05-02'), AA70: 3, AF70: -1.5, AF71: 2,
    U81: 'Auflistung Überstunden:',
  };
  // Datumszeile 27 und Personenzeilen für Januar + Februar
  const months = [1, 2];
  for (const m of months) {
    const start = 21 + 65 * (m - 1);
    for (let d = 1; d <= 31; d++) {
      const col = colName(start + 2 * (d - 1));
      const valid = d <= D.daysInMonth(Y, m - 1);
      const iso = valid ? D.makeISO(Y, m, d) : null;
      const f = d === 1 ? `DATE($C$1,${m},1)` : `IFERROR(IF(MONTH(${colName(start + 2 * (d - 2))}27+1)=MONTH(${colName(start + 2 * (d - 2))}27),${colName(start + 2 * (d - 2))}27+1,""),"")`;
      c[`${col}27`] = withCache ? { f, v: valid ? isoToSerial(iso) : '' } : { f };
      for (const r of [30, 31, 32, 33]) c[`${col}${r}`] = { f: 'IFERROR(…)', v: '' };
    }
  }
  // echte Einträge (überschreiben die Formel)
  c.Y30 = 'u';                     // 03.01. Chef Urlaub
  c.AA30 = 2.5;                    // 04.01. Chef Überstunden (Formel weg)
  c.AC31 = 'K';                    // 05.01. Anna krank (Großbuchstabe)
  c.AE31 = 'zz';                   // 06.01. unbekanntes Kürzel
  c.AG31 = 'n'; c.AH31 = 1;        // 07.01. Anna (Plan t) von Hand Nachmittag + 1 Std. in 2. Spalte
  delete c.AI30;                   // 08.01. Formel gelöscht (Chef, Di = t)
  c.AE33 = 'ul';                   // 06.01. Otto
  c.AA25 = 'Besuch Großhandel';    // Zeile „Infos“ von Hand überschrieben (04.01.)
  c.CH31 = 'uv';                   // 01.02. Anna
  return buildXlsx(c, { method: 8 });
}
function colName(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

for (const withCache of [false, true]) {
  test(`Import Mini-Excel (${withCache ? 'mit' : 'ohne'} gespeicherte Formelwerte)`, async () => {
    const { state, report, warnings } = await importExcel(await miniXlsx({ withCache }));
    const Y = 2030;
    assert.equal(state.settings.year, Y);
    assert.equal(state.staff.length, 3);
    const [chef, anna, otto] = state.staff;
    assert.equal(chef.name, 'Chef'); assert.equal(chef.isOwner, true); assert.equal(chef.short, 'Ich'); assert.equal(chef.roleId, 'apo');
    assert.equal(anna.short, 'AnB'); assert.equal(anna.roleId, 'pta');
    assert.equal(otto.roleId, 'pta'); // unbekannte Gruppe → PTA + Warnung
    assert.ok(warnings.some((w) => /Hausmeister/.test(w)));
    // Wochenplan + Rotation
    assert.deepEqual(anna.schedules[0].week[5], { code: 'v', every: 2, anchor: D.addDays(D.mondayOf('2030-01-01'), 0) });
    assert.equal(anna.schedules[0].week[1].code, 'v');
    // Soll
    assert.deepEqual(state.targets.ph_main.vm, [2, 2, 2, 2, 2, 1, null]);
    assert.deepEqual(state.targets.ph_main.vApo, [1, 1, 1, 1, 1, null, null]);
    // Einträge
    assert.deepEqual(state.entries[chef.id]['2030-01-03'], { code: 'u' });
    assert.deepEqual(state.entries[chef.id]['2030-01-04'], { hours: 2.5 });
    assert.deepEqual(state.entries[anna.id]['2030-01-05'], { code: 'k' });
    assert.equal(state.entries[anna.id]['2030-01-06'].code, 'zz');
    assert.ok(state.codes.some((x) => x.id === 'zz' && x.absent === 'full'));
    assert.ok(warnings.some((w) => /„zz“/.test(w)));
    assert.deepEqual(state.entries[anna.id]['2030-01-07'], { code: 'n', hours: 1 });
    assert.deepEqual(state.entries[anna.id]['2030-02-01'], { code: 'uv' });
    assert.deepEqual(state.entries[otto.id]['2030-01-06'], { code: 'ul' });
    assert.ok(warnings.some((w) => /Formel gelöscht/.test(w)));
    // Urlaubsanspruch
    assert.equal(chef.vacation.base, 34); assert.equal(vacationEntitlement(chef, Y), 28);
    assert.equal(anna.vacation.base, 33); assert.equal(anna.vacation.daysPerWeek, 3.5);
    assert.equal(anna.vacation.override[Y], 20); // 19,25 → Excel 20
    assert.equal(otto.vacation.override[Y], 4);
    assert.equal(anna.vacation.carryOver[Y], 2.5);
    assert.equal(anna.vacation.selfDeclared[Y], 1);
    // Sondereintragungen: Datum aus anderem Jahr → ins Importjahr verschoben
    const ue = state.overtimeExtra;
    assert.equal(ue.length, 3);
    assert.ok(ue.some((x) => x.staffId === chef.id && x.hours === 3 && x.date === '2030-05-02'));
    assert.equal(accounts(state, anna, Y, '2030-12-31').overtime, 1 + 0.5);
    assert.equal(accounts(state, chef, Y, '2030-12-31').overtime, 2.5 + 3);
    // Listen
    assert.equal(state.events.find((e) => e.title === 'Steuerberater').date, '2030-03-04');
    assert.equal(state.events.find((e) => e.title === 'Besuch Großhandel').date, '2030-01-04');
    assert.equal(chef.birthday, '--06-24');
    assert.equal(anna.birthday, '--02-03');
    assert.deepEqual(state.birthdays.map((b) => [b.name, b.date, b.kind]).sort(), [
      ['Muster-Apotheke (1970)', '1970-07-01', 'jubilaeum'], ['Tante Frieda', '1980-10-10', 'privat']]);
    assert.equal(anna.wishes, 'Tulpen');
    assert.ok(warnings.some((w) => /Fremde Person/.test(w)));
    assert.deepEqual(state.schoolHolidays.map((f) => [f.start, f.end]), [['2030-07-15', '2030-08-27']]);
    // Brauchtum weicht ab (Veilchendienstag statt Fettdonnerstag/Silvester) → eigene Liste
    const cd = state.settings.customDays;
    assert.ok(Array.isArray(cd));
    assert.ok(cd.some((x) => x.name === 'Veilchendienstag' && x.rule.easter === -47));
    assert.ok(cd.some((x) => x.id === 'rosenmontag'));
    assert.ok(!cd.some((x) => x.id === 'silvester'));
    // Notdienst
    assert.equal(chef.canDoDuty, true);
    assert.equal(state.duties.length, 1);
    assert.equal(state.duties[0].apoId, chef.id);
    assert.equal(state.duties[0].ptaId, anna.id);
    assert.equal(state.settings.dutyTypes.find((t) => t.id === 'wt_abend').hours, 4);
    assert.equal(state.settings.cashScale[50], 0.95);
    // Notizen
    assert.equal(state.monthNotes['2030-01'], 'Allgemeine Monatsnotiz Januar');
    assert.ok(state.infos.some((i) => i.text === 'Tagesnotiz am 3.' && i.from === '2030-01-03'));
    assert.ok(report.some((l) => /3 Mitarbeiter übernommen/.test(l)));
    // Wochenplan wirkt im Zustand
    assert.equal(plannedCode(state, chef, '2030-01-08'), 't');
  });
}

test('Import behält Einstellungen eines bestehenden Zustands', async () => {
  const cur = emptyState();
  cur.settings.theme = 'dark';
  cur.pharmacies[0].name = 'Test-Apotheke';
  const { state } = await importExcel(await miniXlsx(), cur);
  assert.equal(state.settings.theme, 'dark');
  assert.equal(state.settings.year, 2030);
  assert.equal(state.pharmacies[0].name, 'Test-Apotheke');
});

// ---- optional: echte Datei (wird übersprungen, wenn CHEF_XLSX nicht gesetzt ist) ----
const REAL = process.env.CHEF_XLSX;
test('Import der echten Excel-Datei (CHEF_XLSX)', { skip: !REAL || !existsSync(REAL) ? 'CHEF_XLSX nicht gesetzt' : false }, async () => {
  const buf = readFileSync(REAL);
  const ab = toAB(buf);
  const { state, report, warnings, meta } = await importExcel(ab);
  assert.ok(state.staff.length >= 5, 'Mitarbeiter gefunden');
  assert.ok(state.staff.every((s) => s.name && s.short));
  assert.equal(state.staff.filter((s) => s.isOwner).length, 1);
  assert.ok(report.length > 10);
  assert.ok(Array.isArray(warnings));
  // Jede Kalenderzelle mit Formel und gespeichertem Wert muss dem Wochenplan der App entsprechen
  const wb = await readWorkbook(ab);
  const G = new Grid(await wb.sheet(meta.sheetName), wb.date1904);
  let compared = 0, diff = 0;
  for (const st of state.staff) {
    const r = meta.calRows[st.id];
    for (const [ref, cell] of G.cells) {
      if (cell.r !== r || !cell.hasF || typeof cell.v !== 'string') continue;
      const dcell = G.cell(cell.c, meta.dateRow);
      if (!dcell || typeof dcell.v !== 'number' || cell.c < 21) continue;
      const iso = serialToISO(dcell.v);
      compared++;
      if (plannedCode(state, st, iso) !== cell.v.trim()) diff++;
    }
  }
  assert.ok(compared > 1000, `verglichen: ${compared}`);
  assert.equal(diff, 0, `${diff} Abweichungen Wochenplan App ↔ Excel`);
});
