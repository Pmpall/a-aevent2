import type { PeriodFilter } from '../types';

function parseUtcDate(dateStr: string): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function formatUtcYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWeekRange(anchorDateStr: string): { start: string; end: string } {
  const dt = parseUtcDate(anchorDateStr) ?? new Date(Date.UTC(2026, 11, 11));
  const day = dt.getUTCDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(dt);
  monday.setUTCDate(dt.getUTCDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return {
    start: formatUtcYmd(monday),
    end: formatUtcYmd(sunday),
  };
}

export function matchesPeriod(
  itemDateStr: string,
  period: PeriodFilter,
  anchorDateStr: string
): boolean {
  if (period === 'all') return true;
  if (!itemDateStr || !anchorDateStr) return false;

  switch (period) {
    case 'daily':
      return itemDateStr === anchorDateStr;
    case 'weekly': {
      const { start, end } = getWeekRange(anchorDateStr);
      return itemDateStr >= start && itemDateStr <= end;
    }
    case 'monthly':
      return itemDateStr.slice(0, 7) === anchorDateStr.slice(0, 7);
    case 'yearly':
      return itemDateStr.slice(0, 4) === anchorDateStr.slice(0, 4);
  }
}

export function filterByPeriod<T>(
  items: T[],
  getDate: (item: T) => string,
  period: PeriodFilter,
  anchorDateStr: string
): T[] {
  if (period === 'all') return items;
  return items.filter((item) => matchesPeriod(getDate(item), period, anchorDateStr));
}

export function shiftAnchorDate(
  anchorDateStr: string,
  period: PeriodFilter,
  direction: -1 | 1
): string {
  const dt = parseUtcDate(anchorDateStr) ?? new Date(Date.UTC(2026, 11, 11));
  const next = new Date(dt);
  switch (period) {
    case 'daily':
      next.setUTCDate(dt.getUTCDate() + direction);
      break;
    case 'weekly':
      next.setUTCDate(dt.getUTCDate() + direction * 7);
      break;
    case 'monthly':
      next.setUTCMonth(dt.getUTCMonth() + direction);
      break;
    case 'yearly':
      next.setUTCFullYear(dt.getUTCFullYear() + direction);
      break;
    case 'all':
      break;
  }
  return formatUtcYmd(next);
}

export function getPeriodLabel(period: PeriodFilter, anchorDateStr: string): string {
  if (period === 'all') return 'All Dates';
  const dt = parseUtcDate(anchorDateStr);
  if (!dt) return anchorDateStr;

  const fmtShort = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

  switch (period) {
    case 'daily':
      return fmtShort.format(dt);
    case 'weekly': {
      const { start, end } = getWeekRange(anchorDateStr);
      const startDt = parseUtcDate(start)!;
      const endDt = parseUtcDate(end)!;
      const fmtMonthDay = new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
      return `${fmtMonthDay.format(startDt)} – ${fmtShort.format(endDt)}`;
    }
    case 'monthly':
      return new Intl.DateTimeFormat('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(dt);
    case 'yearly':
      return `Year ${dt.getUTCFullYear()}`;
  }
}
