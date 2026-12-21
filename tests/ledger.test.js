import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accounts, ledger, vacationLedger, autoCarry, extraKind } from '../js/core/engine.js';
import { emptyState, newStaff } from '../js/core/model.js';

function setup() {
  const s = emptyState();
  const st = newStaff({ name: 'Test Person' });
  s.staff.push(st);
  s.entries[st.id] = {
    '2028-03-01': { hours: 1.5, note: 'Inventur' },
    '2028-03-02': { hours: -0.25 },
    '2028-03-10': { hours: 2 },
    '2028-04-05': { hours: -1, code: 'u' },
  };
  s.overtimeExtra.push(
    { id: 'k1', staffId: st.id, date: '2028-05-01', hours: 0.5, note: 'Korrektur', kind: 'korrektur' },
    { id: 'a1', staffId: st.id, date: '2028-06-30', hours: -1, note: 'ausgezahlt', kind: 'auszahlung' },
    { id: 'f1', staffId: st.id, date: '2028-06-15', hours: -0.5, kind: 'abbau' },
  );
  return { s, st };
}

test('Stundenkonto: Plus/Minus getrennt, laufender Saldo, Arten', () => {
  const { s, st } = setup();
  const L = ledger(s, st, 2028, '2028-12-31');
  assert.equal(L.plus, 3.5);
  assert.equal(L.minus, -1.25);
  assert.equal(L.correction, 0.5);
  assert.equal(L.payout, -1);
  assert.equal(L.reduce, -0.5);
  assert.equal(L.plusTotal, 4);
  assert.equal(L.minusTotal, -2.75);
  assert.equal(L.balance, 1.25);
  assert.equal(L.balance, accounts(s, st, 2028, '2028-12-31').overtime);
  assert.deepEqual(L.rows.map((r) => r.kind), ['plus', 'minus', 'plus', 'minus', 'korrektur', 'abbau', 'auszahlung']);
  assert.deepEqual(L.rows.map((r) => r.balance), [1.5, 1.25, 3.25, 2.25, 2.75, 2.25, 1.25]);
  assert.equal(L.rows[0].note, 'Inventur');
  assert.equal(L.byMonth[2], 3.25);
});

test('Stundenkonto: Saldo bis Stichtag', () => {
  const { s, st } = setup();
  const L = ledger(s, st, 2028, '2028-03-31');
  assert.equal(L.balanceAsOf, 3.25);
  assert.equal(L.balance, 1.25);
});

test('Stundenkonto: Notdienst nur bei eingeschalteter Gutschrift', () => {
  const { s, st } = setup();
  s.duties.push({ id: 'd1', date: '2028-07-02', typeId: 'so_komplett', apoId: st.id });
  assert.equal(ledger(s, st, 2028, '2028-12-31').duty, 0);
  const s2 = { ...s, settings: { ...s.settings, dutyCreditsOvertime: true } }; // neuer Zustand (Zwischenspeicher je Objekt)
  const L = ledger(s2, st, 2028, '2028-12-31');
  assert.equal(L.duty, 19);
  assert.equal(L.balance, 20.25);
});

test('Übertrag: alte Jahresabschluss-Einträge gelten als Übertrag und stehen vorne', () => {
  const { s, st } = setup();
  s.overtimeExtra.push({ id: 't', staffId: st.id, date: '2028-01-01', hours: 4, note: 'Übertrag', transfer: 2027 });
  s.entries[st.id]['2028-01-01'] = { hours: 1 };
  assert.equal(extraKind(s.overtimeExtra.at(-1)), 'uebertrag');
  const L = ledger(s, st, 2028, '2028-12-31');
  assert.equal(L.rows[0].kind, 'uebertrag');
  assert.equal(L.carry, 4);
  assert.equal(L.plusTotal, 5); // Übertrag zählt nicht als Überstunde
});

test('Übertrag automatisch aus dem Vorjahr (nur mit Einstellung, nie doppelt)', () => {
  const { s, st } = setup();
  s.entries[st.id]['2027-11-11'] = { hours: 3 };
  s.entries[st.id]['2027-11-12'] = { hours: -0.5 };
  assert.equal(autoCarry(s, st, 2028), 0); // aus
  s.settings.overtimeAutoCarry = true;
  assert.equal(autoCarry(s, st, 2028), 2.5);
  assert.equal(autoCarry(s, st, 2027), 0); // davor keine Daten
  const L = ledger(s, st, 2028, '2028-12-31');
  assert.equal(L.carry, 2.5);
  assert.equal(L.rows[0].source, 'uebertrag-auto');
  assert.equal(L.balance, 3.75);
  assert.equal(accounts(s, st, 2028, '2028-12-31').overtime, 3.75);
  // 2029: Saldo Ende 2028 inkl. Übertrag 2027
  assert.equal(autoCarry(s, st, 2029), 3.75);
  // eigener Übertrag vorhanden → kein automatischer
  const s2 = { ...s, overtimeExtra: [...s.overtimeExtra, { id: 'u', staffId: st.id, date: '2028-01-01', hours: 1, kind: 'uebertrag' }] };
  assert.equal(autoCarry(s2, st, 2028), 0);
  assert.equal(ledger(s2, st, 2028, '2028-12-31').carry, 1);
});

test('Urlaubskonto: halbe Tage, Status, laufender Rest, Zeiträume', () => {
  const s = emptyState();
  const st = newStaff({ name: 'Test Person' });
  st.vacation.override = { 2028: 10 };
  st.vacation.carryOver = { 2028: 1 };
  st.schedules = [{ id: 'p', validFrom: '2028-01-01', week: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ code: i < 5 ? 't' : '', every: 1 })) }];
  s.staff.push(st);
  s.entries[st.id] = {
    '2028-02-07': { code: 'u' }, '2028-02-08': { code: 'u' }, '2028-02-09': { code: 'uv' }, // Mo–Mi
    '2028-02-11': { code: 'u' }, // Fr (Lücke Do → neuer Zeitraum)
    '2028-02-14': { code: 'u' }, // Mo nach Wochenende (frei) → gleicher Zeitraum
    '2028-03-01': { code: '?' }, '2028-03-02': { code: 'ul' },
    '2028-06-01': { code: 'un' },
  };
  const V = vacationLedger(s, st, 2028, '2028-03-31');
  assert.equal(V.available, 11);
  assert.deepEqual(V.days.map((d) => d.status), ['taken', 'taken', 'taken', 'taken', 'taken', 'request', 'unpaid', 'planned']);
  assert.deepEqual(V.days.map((d) => d.rest), [10, 9, 8.5, 7.5, 6.5, 6.5, 6.5, 6]);
  assert.deepEqual(V.periods.map((p) => [p.from, p.to, p.days, p.status]), [
    ['2028-02-07', '2028-02-09', 2.5, 'taken'],
    ['2028-02-11', '2028-02-14', 2, 'taken'],
    ['2028-03-01', '2028-03-01', 1, 'request'],
    ['2028-03-02', '2028-03-02', 0, 'unpaid'],
    ['2028-06-01', '2028-06-01', 0.5, 'planned'],
  ]);
  assert.equal(accounts(s, st, 2028, '2028-03-31').vacRemaining, 6);
});
