import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import type { PeriodFilter } from '../types';
import { getPeriodLabel, shiftAnchorDate } from '../utils/dateFilters';

interface PeriodFilterBarProps {
  period: PeriodFilter;
  anchorDate: string;
  onPeriodChange: (period: PeriodFilter) => void;
  onAnchorDateChange: (date: string) => void;
  onDownloadPdf?: () => void;
  downloadLabel?: string;
}

const PERIOD_OPTIONS: { id: PeriodFilter; label: string }[] = [
  { id: 'all', label: 'All Time' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
];

export function PeriodFilterBar({
  period,
  anchorDate,
  onPeriodChange,
  onAnchorDateChange,
  onDownloadPdf,
  downloadLabel = 'Download Record PDF',
}: PeriodFilterBarProps) {
  const periodLabel = getPeriodLabel(period, anchorDate);

  return (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 px-5 py-3 bg-slate-50/70 border-b border-slate-200">
      <div className="flex items-center flex-wrap gap-2">
        <div
          className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg"
          role="tablist"
          aria-label="Time period filter"
        >
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={period === opt.id}
              onClick={() => onPeriodChange(opt.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                period === opt.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {period !== 'all' && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onAnchorDateChange(shiftAnchorDate(anchorDate, period, -1))}
              aria-label="Previous period"
              className="p-1.5 text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-md"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <input
              type="date"
              aria-label="Filter reference date"
              value={anchorDate}
              onChange={(e) => onAnchorDateChange(e.target.value)}
              className="px-2.5 py-1 text-xs font-mono bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            <button
              type="button"
              onClick={() => onAnchorDateChange(shiftAnchorDate(anchorDate, period, 1))}
              aria-label="Next period"
              className="p-1.5 text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-md"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-medium text-slate-700 ml-1 whitespace-nowrap">
              {periodLabel}
            </span>
          </div>
        )}
      </div>

      {onDownloadPdf && (
        <button
          type="button"
          onClick={onDownloadPdf}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          {downloadLabel}
        </button>
      )}
    </div>
  );
}
