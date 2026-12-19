import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleActive, plannedCode } from '../js/core/engine.js';
import { emptyState, newStaff, emptyWeek } from '../js/core/model.js';
import { parseWeekCode } from '../js/core/xlsx-import.js';
import * as D from '../js/core/dates.js';

// ---- Unabhängige Nachbildung der Excel-Formel P0 (ohne dates.js) ----
function excelWeeknum2(y, m, d) {
  // WEEKNUM(datum; 2): Woche beginnt Montag, Woche 1 enthält den 1. Januar
  const jan1 = new Date(Date.UTC(y, 0, 1));
  const wdJan1 = (jan1.getUTCDay() + 6) % 7; // 0 = Montag
  const doy = Math.round((Date.UTC(y, m - 1, d) - jan1) / 86400000);
  return Math.floor((doy + wdJan1) / 7) + 1;
}
const excelMod = (a, n) => a - n * Math.floor(a / n);
function excelP0(code, y, m, d) {
  if (code === '') return '';
  const p = code.indexOf('/');
  if (p < 0) return code;
  const interval = Number(code.substr(p + 1, 1));
  const start = Number(code.substr(p + 3, 1));
  if (!Number.isFinite(interval) || !Number.isFinite(start) || interval === 0) return '';
  return excelMod(excelWeeknum2(y, m, d) - start, interval) === 0 ? code[0] : '';
}

function stateWithRule(code, year) {
  const s = emptyState();
  const week = emptyWeek();
  const { rule } = parseWeekCode(code, year);
  for (let i = 0; i < 7; i++) week[i] = { ...rule };
  const st = newStaff({ name: 'Test', schedules: [{ id: 'sc', validFrom: '', week, note: '' }] });
  s.staff.push(st);
  return { s, st };
}

for (const year of [2026, 2028, 2027, 2033]) {
  test(`Rotation: App liefert ${year} für alle Codes dieselben Tage wie die Excel-Formel`, () => {
    let checked = 0;
    for (const c of ['t', 'v', 'n']) {
      for (let every = 1; every <= 9; every++) {
        for (let start = 0; start <= 9; start++) {
          const code = `${c}/${every}/${start}`;
          const { s, st } = stateWithRule(code, year);
          for (const iso of D.yearDays(year)) {
            const { y, m, d } = D.ymd(iso);
            assert.equal(plannedCode(s, st, iso), excelP0(code, y, m, d), `${code} am ${iso}`);
            checked++;
          }
        }
      }
    }
    assert.ok(checked > 90000);
  });
}

test('dates.excelWeekNum2 entspricht WEEKNUM(;2)', () => {
  for (const y of [2026, 2027, 2028, 2029]) for (const iso of D.yearDays(y)) {
    const { m, d } = D.ymd(iso);
    assert.equal(D.excelWeekNum2(iso), excelWeeknum2(y, m, d), iso);
  }
});

test('ruleActive: Rhythmus läuft über die Jahresgrenze gleichmäßig weiter', () => {
  const rule = { code: 'v', every: 2, anchor: '2027-12-27' }; // jede 2. Woche ab Mo 27.12.2027
  const sats = [];
  for (let iso = '2028-12-02'; iso <= '2029-01-31'; iso = D.addDays(iso, 7)) sats.push([iso, ruleActive(rule, iso)]);
  for (let i = 1; i < sats.length; i++) assert.notEqual(sats[i][1], sats[i - 1][1], `Wechsel zwischen ${sats[i - 1][0]} und ${sats[i][0]}`);
  // Excel würde hier zwei Samstage hintereinander (30.12.2028 und 06.01.2029) gleich behandeln
  assert.equal(excelP0('v/2/1', 2028, 12, 30), 'v');
  assert.equal(excelP0('v/2/1', 2029, 1, 6), 'v');
  assert.notEqual(ruleActive(rule, '2028-12-30'), ruleActive(rule, '2029-01-06'));
});

test('ruleActive: every=1 immer aktiv, leerer Code nie, Anker vor Datum und danach', () => {
  assert.equal(ruleActive({ code: 't', every: 1 }, '2030-05-05'), true);
  assert.equal(ruleActive({ code: '', every: 1 }, '2030-05-05'), false);
  const r = { code: 'v', every: 4, anchor: '2028-01-10' };
  assert.equal(ruleActive(r, '2028-01-15'), true);
  assert.equal(ruleActive(r, '2027-12-18'), true); // 4 Wochen vor dem Anker
  assert.equal(ruleActive(r, '2028-01-22'), false);
});
