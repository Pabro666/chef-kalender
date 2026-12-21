import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDuration, formatDuration } from '../js/core/duration.js';

test('freie Zeitangaben', () => {
  const cases = { '1h': 1, '30 min': 0.5, '0,5h': 0.5, '15 min': 0.25, '1:30': 1.5, '-45min': -0.75, '1h 15min': 1.25, '+2': 2, '2h15': 2.25,
    '-1,5 h': -1.5, 'minus 30 min': -0.5, '1 Stunde': 1, '90 Minuten': 1.5, '0.25': 0.25, '−1h': -1, ',5': 0.5 };
  for (const [s, v] of Object.entries(cases)) assert.equal(parseDuration(s), v, s);
  for (const s of ['', 'abc', '1:75', 'h']) assert.equal(parseDuration(s), null, s);
});

test('Anzeige', () => {
  assert.equal(formatDuration(1.5), '1 h 30 min');
  assert.equal(formatDuration(-0.25), '−15 min');
  assert.equal(formatDuration(2, { signed: true }), '+2 h');
  assert.equal(formatDuration(0), '0 h');
});
