import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roundVacation, vacationEntitlement, workDaysPerWeek } from '../js/core/engine.js';
import { newStaff, emptyWeek } from '../js/core/model.js';

test('roundVacation (Standard: auf halbe Tage abrunden) wie in der Excel', () => {
  assert.equal(roundVacation(34 * 5 / 6), 28); // 28,33
  assert.equal(roundVacation(33 * 5.5 / 6), 30); // 30,25
  assert.equal(roundVacation(33 * 3.25 / 6), 17.5); // 17,875
  assert.equal(roundVacation(27.5), 27.5);
  assert.equal(roundVacation(28.33), 28);
  assert.equal(roundVacation(30.25), 30);
});

test('Urlaubsanspruch aus Wochenplan (Rhythmus zählt 1/n) und Override', () => {
  const week = emptyWeek();
  ['t', 't', 'v', 't', 't'].forEach((c, i) => (week[i] = { code: c, every: 1, anchor: null }));
  week[5] = { code: 'v', every: 2, anchor: '2027-12-27' };
  const st = newStaff({ schedules: [{ id: 'a', validFrom: '', week, note: '' }], vacation: { base: 33, daysPerWeek: null, override: {}, carryOver: {}, selfDeclared: {} } });
  assert.equal(workDaysPerWeek(st, '2028-07-01'), 5.5);
  assert.equal(vacationEntitlement(st, 2028), 30);
  st.vacation.override[2028] = 31;
  assert.equal(vacationEntitlement(st, 2028), 31);
  st.vacation.override = {};
  st.startDate = '2028-07-01'; // halbes Jahr
  assert.equal(vacationEntitlement(st, 2028), 15);
});
