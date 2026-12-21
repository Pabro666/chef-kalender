import test from 'node:test';
import assert from 'node:assert/strict';
import { dutyCredit, dutyCreditForDate, dutyOverview, roundHours, toMin } from '../js/core/dutycomp.js';
import { DEFAULT_DUTY_COMP, migrate } from '../js/core/model.js';

const R = () => structuredClone(DEFAULT_DUTY_COMP);
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} ≠ ${b}`);

test('Do → Fr (Standard-Beispielwerte)', () => {
  const r = dutyCredit(R(), { weekday: 3 });
  near(r.totals.regular, 10, 'regulär 9–18:30 + Fr 8:30–9:00');
  near(r.totals.active, 3.5, 'aktiv 18:30–22:00');
  near(r.totals.standby, 10.5, 'Bereitschaft 22:00–8:30');
  near(r.totals.surcharge, 0.5, 'Nacht 20–22 Uhr 25 %');
  near(r.hours, 9.25, 'Gutschrift');
  assert.ok(r.parts.some((p) => p.label === 'Bereitschaft' && /22:00–8:30/.test(p.detail)));
});

test('Datum statt Wochentag: 2026-12-17 ist ein Donnerstag', () => {
  const r = dutyCreditForDate(R(), '2026-12-17', { state: 'NW' });
  assert.equal(r.isHoliday, false); assert.equal(r.nextIsHoliday, false);
  near(r.hours, 9.25, 'wie Do → Fr');
});

test('Sa → So: Samstag mittags zu, Sonntag ohne Öffnung', () => {
  const r = dutyCredit(R(), { weekday: 5 });
  near(r.totals.regular, 4, 'Sa 9–13');
  near(r.totals.active, 9, 'aktiv 13–22');
  near(r.totals.standby, 11, 'Bereitschaft 22–9');
  near(r.hours, 15, 'Gutschrift');
});

test('Feiertag (Fronleichnam 2026, NRW) und Vortag', () => {
  const hol = dutyCreditForDate(R(), '2026-06-04', { state: 'NW' });
  assert.equal(hol.isHoliday, true);
  assert.ok(hol.holidays.includes('Fronleichnam'));
  assert.equal(hol.rowKey, 'hol');
  near(hol.totals.active, 13, 'aktiv 9–22');
  near(hol.totals.surcharge, 6.5, 'Feiertag 50 % (höher als Nacht)');
  near(hol.hours, 24.75, 'Gutschrift');
  const pre = dutyCreditForDate(R(), '2026-06-03', { state: 'NW' });
  assert.equal(pre.nextIsHoliday, true);
  near(pre.totals.standby, 11, 'Folgetag ohne Öffnung → bis 9 Uhr Bereitschaft');
  near(pre.hours, 15, 'Gutschrift');
  // in Bayern ist der 31.10. kein Feiertag, in Sachsen schon
  assert.equal(dutyCreditForDate(R(), '2026-10-31', { state: 'SN' }).isHoliday, true);
  assert.equal(dutyCreditForDate(R(), '2026-10-31', { state: 'NW' }).isHoliday, false);
});

test('Pauschale statt Berechnung', () => {
  const rules = R(); rules.days[0].flat = 8;
  const r = dutyCredit(rules, { weekday: 0 });
  assert.equal(r.hours, 8); assert.equal(r.flat, 8);
  assert.equal(r.parts.length, 1);
  const h = R(); h.holiday.flat = '12';
  assert.equal(dutyCredit(h, { weekday: 4, isHoliday: true }).hours, 12);
});

test('Rundung', () => {
  const rules = R(); rules.standbyPct = 33; // 3,5 + 3,465 + 0,5 = 7,465
  const by = (m) => dutyCredit({ ...rules, rounding: m }, { weekday: 3 }).hours;
  near(by('n15'), 7.5, 'n15'); near(by('d15'), 7.25, 'd15'); near(by('u15'), 7.5, 'u15');
  near(by('n30'), 7.5, 'n30'); near(by('d30'), 7, 'd30'); near(by('none'), 448 / 60, 'Minute');
  assert.equal(roundHours(1.125, 'n15'), 1.25); assert.equal(roundHours(1.01, 'u30'), 1.5); assert.equal(roundHours(0.2, 'd15'), 0);
});

test('Zuschläge: höchster vs. addiert, Bereitschaft optional', () => {
  const max = dutyCredit(R(), { weekday: 6 });
  near(max.hours, 21.5, 'So → Mo, nur höchster');
  near(dutyCredit({ ...R(), stack: 'sum' }, { weekday: 6 }).hours, 22, 'So → Mo, addiert');
  // Bereitschaft So 22–24 mit Sonntag 25 % und Mo 0–6 Nacht 25 %: zusätzlich (8 h × 0,5) × 25 % = 1
  near(dutyCredit({ ...R(), surchargeStandby: true }, { weekday: 6 }).hours, 22.5, 'auch auf Bereitschaft');
});

test('Zeiten und andere Dienstzeiten', () => {
  assert.equal(toMin('9:00'), 540); assert.equal(toMin('24:00'), 1440); assert.equal(toMin(''), null); assert.equal(toMin('25:00'), null);
  const rules = R(); Object.assign(rules.days[0], { start: '18:30', end: '22:00' }); // nur Abenddienst
  const r = dutyCredit(rules, { weekday: 0 });
  near(r.totals.active, 3.5, 'aktiv'); near(r.hours, 4, '3,5 + Nacht 0,5');
});

test('Übersicht und Migration', () => {
  const rows = dutyOverview(R());
  assert.equal(rows.length, 9);
  near(rows[3].res.hours, 9.25, 'Do');
  const m = migrate({ settings: { dutyComp: { standbyPct: 40, days: [{ start: '08:00' }] } } });
  assert.equal(m.settings.dutyComp.standbyPct, 40);
  assert.equal(m.settings.dutyComp.days[0].start, '08:00');
  assert.equal(m.settings.dutyComp.days[0].openTo, '18:30');
  assert.equal(m.settings.dutyComp.days.length, 7);
  assert.equal(m.settings.tools.vacation.base, 34);
  assert.equal(m.settings.tools.date.saturday, true);
});
