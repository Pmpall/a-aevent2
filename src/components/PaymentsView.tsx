import { useState } from 'react';
import { CreditCard, Download, Search, Trash2 } from 'lucide-react';
import type { Booking, Client, Invoice, Payment, PaymentMethod, PeriodFilter, Venue } from '../types';
import { formatCurrency, formatDisplayDate, formatDisplayTime } from '../utils/billing';
import { filterByPeriod, getPeriodLabel } from '../utils/dateFilters';
import { downloadPaymentReceiptPdf, downloadPaymentsRecordPdf } from '../utils/pdfExport';
import { PeriodFilterBar } from './PeriodFilterBar';
import { formatPaymentMethod } from './StatusText';

interface PaymentsViewProps {
  payments: Payment[];
  invoices: Invoice[];
  clients: Client[];
  bookings: Booking[];
  venues: Venue[];
  onRecordPayment: () => void;
  onPreviewInvoice: (invoice: Invoice) => void;
  onDeletePayment: (paymentId: string) => void;
}

const METHOD_FILTERS: { id: 'all' | PaymentMethod; label: string }[] = [
  { id: 'all', label: 'All Methods' },
  { id: 'mpesa', label: 'MPESA' },
  { id: 'bank_transfer', label: 'Bank Transfer' },
  { id: 'credit_card', label: 'Credit Card' },
  { id: 'wire', label: 'Wire' },
  { id: 'check', label: 'Check' },
  { id: 'cash', label: 'Cash' },
];

export function PaymentsView({
  payments,
  invoices,
  clients,
  bookings,
  venues,
  onRecordPayment,
  onPreviewInvoice,
  onDeletePayment,
}: PaymentsViewProps) {
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [anchorDate, setAnchorDate] = useState('2026-12-11');
  const [confirmReverseId, setConfirmReverseId] = useState<string | null>(null);

  const invoiceMap = new Map(invoices.map((i) => [i.id, i]));
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const bookingMap = new Map(bookings.map((b) => [b.id, b]));
  const venueMap = new Map(venues.map((v) => [v.id, v]));

  const activeInvoices = invoices.filter((i) => i.status !== 'void');
  const totalInvoiced = activeInvoices.reduce((s, i) => s + i.totalAmount, 0);
  const totalCollected = payments.reduce((s, p) => s + p.amount, 0);
  const openReceivables = activeInvoices.reduce((s, i) => s + i.balanceDue, 0);
  const collectionRate = totalInvoiced > 0 ? Math.round((totalCollected / totalInvoiced) * 100) : 0;

  const filtered = filterByPeriod(payments, (p) => p.paymentDate, period, anchorDate)
    .filter((p) => {
      if (methodFilter !== 'all' && p.method !== methodFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const inv = invoiceMap.get(p.invoiceId);
        const client = clientMap.get(p.clientId);
        return (
          p.reference.toLowerCase().includes(q) ||
          p.notes.toLowerCase().includes(q) ||
          (inv?.invoiceNumber.toLowerCase().includes(q) ?? false) ||
          (client?.name.toLowerCase().includes(q) ?? false) ||
          (client?.company.toLowerCase().includes(q) ?? false)
        );
      }
      return true;
    })
    .sort(
      (a, b) =>
        b.paymentDate.localeCompare(a.paymentDate) ||
        (b.paymentTime || '').localeCompare(a.paymentTime || '')
    );

  return (
    <div className="space-y-6">
      {/* Flat Hairline-Divided Payment Summary */}
      <section
        aria-label="Payment collection summary"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Total Collected</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {formatCurrency(totalCollected)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Verified across all payment channels</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Open Receivables</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatCurrency(openReceivables)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Remaining due on active invoices</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Collection Progress</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {collectionRate}%
          </p>
          <div className="mt-2 h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full transition-all"
              style={{ width: `${Math.min(100, collectionRate)}%` }}
            />
          </div>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Logged Transactions</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {payments.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Deposits &amp; final settlements</p>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto" role="tablist" aria-label="Payment method filter">
            {METHOD_FILTERS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={methodFilter === tab.id}
                onClick={() => setMethodFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  methodFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search payments"
                placeholder="Search reference, client, invoice..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>
        </div>

        <PeriodFilterBar
          period={period}
          anchorDate={anchorDate}
          onPeriodChange={setPeriod}
          onAnchorDateChange={setAnchorDate}
          onDownloadPdf={() =>
            downloadPaymentsRecordPdf({
              payments: filtered,
              invoices,
              clients,
              periodLabel: getPeriodLabel(period, anchorDate),
            })
          }
          downloadLabel="Download Record PDF"
        />

        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <CreditCard className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-600">No payments match your filter.</p>
            <button
              type="button"
              onClick={onRecordPayment}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              Record First Payment
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Date &amp; Time</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Invoice</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Client</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Method</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Reference &amp; Notes</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Amount</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map((pay) => {
                  const inv = invoiceMap.get(pay.invoiceId);
                  const client = clientMap.get(pay.clientId);
                  const booking = inv ? bookingMap.get(inv.bookingId) : undefined;
                  const venue = booking ? venueMap.get(booking.venueId) : undefined;
                  return (
                    <tr key={pay.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-xs font-medium text-slate-900">
                          {formatDisplayDate(pay.paymentDate)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {formatDisplayTime(pay.paymentTime)}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {inv ? (
                          <button
                            type="button"
                            onClick={() => onPreviewInvoice(inv)}
                            className="font-mono text-xs font-semibold text-blue-700 hover:text-blue-900"
                          >
                            {inv.invoiceNumber}
                          </button>
                        ) : (
                          <span className="font-mono text-xs text-slate-500">{pay.invoiceId}</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">
                          {client?.company || client?.name || 'Client'}
                        </div>
                        <div className="text-xs text-slate-500">{client?.name}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {formatPaymentMethod(pay.method)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs text-slate-800">
                          {pay.reference || '—'}
                        </div>
                        {pay.notes && (
                          <div className="text-xs text-slate-500 truncate max-w-[240px]">
                            {pay.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-emerald-700 whitespace-nowrap">
                        +{formatCurrency(pay.amount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              downloadPaymentReceiptPdf({
                                payment: pay,
                                invoice: inv,
                                client,
                                booking,
                                venue,
                              })
                            }
                            aria-label={`Download receipt PDF for ${pay.reference || pay.id}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Receipt PDF
                          </button>

                          {confirmReverseId === pay.id ? (
                            <span className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeletePayment(pay.id);
                                  setConfirmReverseId(null);
                                }}
                                className="text-xs font-semibold text-red-700 hover:text-red-900"
                              >
                                Confirm Reverse
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmReverseId(null)}
                                className="text-xs text-slate-500 hover:text-slate-700"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmReverseId(pay.id)}
                              aria-label={`Reverse payment ${pay.reference || pay.id}`}
                              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-700"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Reverse
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
