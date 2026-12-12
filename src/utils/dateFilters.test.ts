import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterByPeriod,
  getPeriodLabel,
  getWeekRange,
  matchesPeriod,
  shiftAnchorDate,
} from './dateFilters';

test('getWeekRange returns Monday through Sunday in UTC', () => {
  const week = getWeekRange('2026-12-11'); // Friday
  assert.deepEqual(week, { start: '2026-12-07', end: '2026-12-13' });
});

test('matchesPeriod accurately filters daily, weekly, monthly, and yearly records', () => {
  const anchor = '2026-12-11';
  assert.equal(matchesPeriod('2026-12-11', 'daily', anchor), true);
  assert.equal(matchesPeriod('2026-12-12', 'daily', anchor), false);

  assert.equal(matchesPeriod('2026-12-07', 'weekly', anchor), true);
  assert.equal(matchesPeriod('2026-12-13', 'weekly', anchor), true);
  assert.equal(matchesPeriod('2026-12-14', 'weekly', anchor), false);

  assert.equal(matchesPeriod('2026-12-28', 'monthly', anchor), true);
  assert.equal(matchesPeriod('2027-01-08', 'monthly', anchor), false);

  assert.equal(matchesPeriod('2026-03-19', 'yearly', anchor), true);
  assert.equal(matchesPeriod('2027-01-08', 'yearly', anchor), false);

  assert.equal(matchesPeriod('2027-01-08', 'all', anchor), true);
});

test('filterByPeriod filters generic collections cleanly', () => {
  const items = [
    { id: '1', date: '2026-12-11' },
    { id: '2', date: '2026-12-12' },
    { id: '3', date: '2026-12-22' },
    { id: '4', date: '2027-01-08' },
  ];
  assert.equal(filterByPeriod(items, (x) => x.date, 'daily', '2026-12-11').length, 1);
  assert.equal(filterByPeriod(items, (x) => x.date, 'weekly', '2026-12-11').length, 2);
  assert.equal(filterByPeriod(items, (x) => x.date, 'monthly', '2026-12-11').length, 3);
  assert.equal(filterByPeriod(items, (x) => x.date, 'yearly', '2026-12-11').length, 3);
  assert.equal(filterByPeriod(items, (x) => x.date, 'all', '2026-12-11').length, 4);
});

test('shiftAnchorDate and getPeriodLabel step cleanly across periods', () => {
  assert.equal(shiftAnchorDate('2026-12-11', 'daily', 1), '2026-12-12');
  assert.equal(shiftAnchorDate('2026-12-11', 'weekly', 1), '2026-12-18');
  assert.equal(shiftAnchorDate('2026-12-11', 'monthly', -1), '2026-11-11');
  assert.equal(shiftAnchorDate('2026-12-11', 'yearly', 1), '2027-12-11');
  assert.equal(getPeriodLabel('monthly', '2026-12-11'), 'December 2026');
  assert.equal(getPeriodLabel('yearly', '2026-12-11'), 'Year 2026');
});
