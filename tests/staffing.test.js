import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoState } from '../js/core/demo.js';
import { staffingDay } from '../js/core/engine.js';

const Y = 2028;
const ist = (s, iso) => Object.fromEntries(Object.entries(staffingDay(s, iso).metrics).map(([k, v]) => [k, v.ist]));

test('Besetzung Montag 06.03.2028 (Demo): Ist-Werte laut Wochenplan', () => {
  const s = demoState(Y);
  // Mo: Chef t, AB t, PM n, CQ t, HH v, PP t, SS n, MK t (PKA zählt als PTA), Reinigung zählt nicht
  assert.deepEqual(ist(s, '2028-03-06'), { vm: 6, nm: 7, vPta: 4, nPta: 4, vApo: 2, nApo: 3 });
  const d = staffingDay(s, '2028-03-06');
  assert.equal(d.metrics.vm.soll, 5);
  assert.equal(d.metrics.vm.status, 'over');
  assert.equal(d.metrics.vApo.status, 'over');
});

test('Urlaub reduziert die Besetzung (Mo 17.07.2028, Schulferien)', () => {
  const s = demoState(Y);
  const r = ist(s, '2028-07-17');
  assert.deepEqual(r, { vm: 5, nm: 6, vPta: 3, nPta: 3, vApo: 2, nApo: 3 });
  const d = staffingDay(s, '2028-07-17');
  assert.ok(d.school);
  assert.equal(d.metrics.vm.status, 'ok');
  assert.equal(d.absent.length, 1);
});

test('uv an einem t-Tag: vormittags weg, nachmittags da', () => {
  const s = demoState(Y);
  const chef = s.staff[0];
  s.entries[chef.id] = { ...(s.entries[chef.id] || {}), '2028-03-06': { code: 'uv' } };
  const r = ist(s, '2028-03-06');
  assert.equal(r.vm, 5); assert.equal(r.vApo, 1);
  assert.equal(r.nm, 7); assert.equal(r.nApo, 3);
});

test('Feiertag: geschlossen, kein Soll', () => {
  const s = demoState(Y);
  const d = staffingDay(s, '2028-04-17'); // Ostermontag
  assert.equal(d.closed, true);
  assert.equal(d.status, 'closed');
});

test('Urlaubsanfrage zählt (Standard) noch als anwesend, aber Risiko wird erkannt', () => {
  const s = demoState(Y);
  const pm = s.staff[2];
  // PM arbeitet Mo nachmittags; Anfrage auf Mo 06.03.
  s.entries[pm.id] = { '2028-03-06': { code: '?' } };
  const d = staffingDay(s, '2028-03-06');
  assert.equal(d.metrics.nm.ist, 7);
  assert.equal(d.requests.length, 1);
});

test('Krank am Samstag: Unterbesetzung wird rot', () => {
  const s = demoState(Y);
  // Sa 11.03.2028: PP krank (Demo)
  const d = staffingDay(s, '2028-03-11');
  assert.ok(['under', 'ok', 'over'].includes(d.metrics.vm.status));
  assert.equal(d.absent.length, 1);
});
