import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accounts } from '../js/core/engine.js';
import { emptyState, newStaff } from '../js/core/model.js';

function setup() {
  const s = emptyState();
  const st = newStaff({ name: 'Erika Test' });
  s.staff.push(st);
  s.entries[st.id] = {
    '2028-02-01': { code: 'u' },
    '2028-02-02': { code: 'uv' },
    '2028-02-03': { code: 'un' },
    '2028-02-04': { code: 'ul' },
    '2028-02-05': { code: '?' },
    '2028-03-01': { code: 'k' },
    '2028-03-02': { code: 'kh' },
    '2028-03-03': { code: 'kv' },
    '2028-03-04': { code: 'kn' },
    '2028-04-01': { hours: 2.5 },
    '2028-04-02': { hours: -1 },
    '2028-04-03': { code: 'U', hours: 1 },
    '2027-12-31': { code: 'u', hours: 9 }, // anderes Jahr
  };
  s.overtimeExtra.push({ id: 'x', staffId: st.id, date: '2028-05-05', hours: 3, note: '' });
  return { s, st };
}

test('Konten: Urlaub 1/0,5, ul zählt nicht, ? als Anfrage, Krank inkl. kh 0,5, Überstunden-Summe', () => {
  const { s, st } = setup();
  const a = accounts(s, st, 2028, '2028-12-31');
  assert.equal(a.vacTaken, 1 + 0.5 + 0.5 + 1); // u, uv, un, U (Großbuchstabe)
  assert.equal(a.vacUnpaid, 1);
  assert.equal(a.vacRequested, 1);
  assert.equal(a.sick, 1 + 0.5 + 0.5 + 0.5);
  assert.equal(a.overtimeCalendar, 2.5);
  assert.equal(a.overtimeExtra, 3);
  assert.equal(a.overtime, 5.5);
  assert.equal(a.vacRemaining, a.entitlement + a.carryOver - 3);
});

test('Konten: geplant vs. genommen nach Stichtag, Resturlaub Vorjahr', () => {
  const { s, st } = setup();
  st.vacation.carryOver[2028] = 2.5;
  const a = accounts(s, st, 2028, '2028-02-01');
  assert.equal(a.vacTaken, 1);
  assert.equal(a.vacPlanned, 2);
  assert.equal(a.carryOver, 2.5);
  assert.equal(a.vacRemaining, a.entitlement + 2.5 - 3);
});
