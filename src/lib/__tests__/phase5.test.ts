import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvDateTime, csvField, csvMoney, safeFileName, toCsv } from '../csv';
import { periodDays, periodRange } from '../periods';
import { dayKey } from '../dates';
import { toMoney } from '../money';

test('csv fields: quoting, formulas, numbers', () => {
  assert.equal(csvField('plain'), 'plain');
  assert.equal(csvField('a,b'), '"a,b"');
  assert.equal(csvField('say "hi"'), '"say ""hi"""');
  assert.equal(csvField('line\nbreak'), '"line\nbreak"');
  assert.equal(csvField('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvField('-12.5'), '-12.5'); // a number written as text stays a number
  assert.equal(csvField(-3), '-3');
  assert.equal(csvField(null), '');
  assert.equal(csvField(true), 'yes');
  const csv = toCsv(['Name', 'Qty'], [['چائے', 2]]);
  assert.ok(csv.startsWith('﻿Name,Qty\r\n'));
  assert.ok(csv.endsWith('چائے,2\r\n'));
});

test('csv money and dates', () => {
  assert.equal(csvMoney(toMoney(1250.5), 2), '1250.50');
  assert.equal(csvMoney(toMoney(1250.5), 0), '1251');
  assert.equal(csvMoney(null, 2), '');
  assert.match(csvDateTime('2026-12-05T09:05:00.000Z'), /^2026-12-0[45] \d{2}:\d{2}$/);
  assert.equal(safeFileName('Sales: Dec/2026 <Ali & Sons>'), 'Sales Dec2026 Ali Sons');
});

test('report periods', () => {
  const now = new Date(2026, 11, 5, 15, 30); // Saturday 5 Dec 2026
  const today = periodRange('today', now);
  assert.equal(dayKey(today.from), '2026-12-05');
  assert.equal(dayKey(today.to), '2026-12-06');
  assert.equal(dayKey(periodRange('yesterday', now).from), '2026-12-04');
  const week = periodRange('week', now);
  assert.equal(dayKey(week.from), '2026-11-30'); // Monday
  assert.equal(periodDays(week), 6);
  assert.equal(dayKey(periodRange('month', now).from), '2026-12-01');
  const last = periodRange('lastMonth', now);
  assert.deepEqual([dayKey(last.from), dayKey(last.to)], ['2026-11-01', '2026-12-01']);
  assert.equal(periodDays(periodRange('last30', now)), 30);
  assert.equal(dayKey(periodRange('year', now).from), '2026-01-01');
  const jan = periodRange('lastMonth', new Date(2027, 0, 10));
  assert.equal(dayKey(jan.from), '2026-12-01');
  const custom = periodRange('custom', now, { from: new Date(2026, 10, 3), to: new Date(2026, 10, 9) });
  assert.equal(periodDays(custom), 7);
  assert.ok(custom.label.length > 0);
});
