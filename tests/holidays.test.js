import { test } from 'node:test';
import assert from 'node:assert/strict';
import { easterSunday, specialDays } from '../js/core/holidays.js';

test('Ostersonntag 2024–2035 stimmt mit bekannten Daten überein', () => {
  const known = {
    2024: '2024-03-31', 2025: '2025-04-20', 2026: '2026-04-05', 2027: '2027-03-28', 2028: '2028-04-16', 2029: '2029-04-01',
    2030: '2030-04-21', 2031: '2031-04-13', 2032: '2032-03-28', 2033: '2033-04-17', 2034: '2034-04-09', 2035: '2035-03-25',
  };
  for (const [y, d] of Object.entries(known)) assert.equal(easterSunday(Number(y)), d, `Ostern ${y}`);
});

test('NRW-Feiertage 2028 vollständig', () => {
  const map = specialDays(2028, { state: 'NW' });
  const legal = [...map].filter(([, l]) => l.some((h) => h.kind === 'gesetzlich')).map(([d]) => d).sort();
  assert.deepEqual(legal, [
    '2028-01-01', '2028-04-14', '2028-04-17', '2028-05-01', '2028-05-25', '2028-06-05', '2028-06-15',
    '2028-10-03', '2028-11-01', '2028-12-25', '2028-12-26',
  ]);
  const custom = [...map].filter(([, l]) => l.some((h) => h.kind === 'brauchtum')).map(([d]) => d).sort();
  assert.deepEqual(custom, ['2028-02-24', '2028-02-28', '2028-12-24', '2028-12-31']);
});

test('Bundesland-spezifisch: Bayern hat Hl. Drei Könige, NRW nicht', () => {
  assert.ok(specialDays(2028, { state: 'BY' }).has('2028-01-06'));
  assert.ok(!specialDays(2028, { state: 'NW' }).has('2028-01-06'));
});
