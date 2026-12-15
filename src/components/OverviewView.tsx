import { useState } from 'react';
import { ArrowRight, CheckCircle2, CreditCard, FileText } from 'lucide-react';
import { motion } from 'motion/react';
import type {
  AppSection,
  AutomatedActivityEvent,
  Booking,
  Client,
  Invoice,
  Payment,
  PeriodFilter,
  Venue,
} from '../types';
import { formatCurrency, formatDisplayDate, formatDisplayTime } from '../utils/billing';
import { filterByPeriod } from '../utils/dateFilters';
import { PeriodFilterBar } from './PeriodFilterBar';
import { BookingStatusLabel, formatPaymentMethod, InvoiceStatusLabel } from './StatusText';

interface OverviewViewProps {
  venues: Venue[];
  clients: Client[];
  bookings: Booking[];
  invoices: Invoice[];
  payments: Payment[];
  activities: AutomatedActivityEvent[];
  canManageBookings?: boolean;
  canManageBilling?: boolean;
  onNavigate: (section: AppSection) => void;
  onCreateInvoiceFromBooking: (booking: Booking) => void;
  onPreviewInvoice: (invoice: Invoice) => void;
  onRecordPayment: (invoice: Invoice) => void;
}

export function OverviewView({
  venues,
  clients,
  bookings,
  invoices,
  payments,
  activities,
  canManageBookings = true,
  canManageBilling = true,
  onNavigate,
  onCreateInvoiceFromBooking,
  onPreviewInvoice,
  onRecordPayment,
}: OverviewViewProps) {
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [anchorDate, setAnchorDate] = useState('2026-12-11');

  const venueMap = new Map(venues.map((v) => [v.id, v]));
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const invoiceMap = new Map(invoices.map((i) => [i.id, i]));
  const invoicedBookingIds = new Set(
    invoices.filter((i) => i.status !== 'void').map((i) => i.bookingId)
  );

  const scopedBookings = filterByPeriod(bookings, (b) => b.eventDate, period, anchorDate);
  const scopedInvoices = filterByPeriod(invoices, (i) => i.issueDate, period, anchorDate);
  const scopedPayments = filterByPeriod(payments, (p) => p.paymentDate, period, anchorDate);

  const activeBookings = scopedBookings.filter(
    (b) => b.status === 'confirmed' || b.status === 'pending'
  );
  const activeInvoices = scopedInvoices.filter((i) => i.status !== 'void');
  const totalInvoiced = activeInvoices.reduce((s, i) => s + i.totalAmount, 0);
  const totalCollected =
    period === 'all'
      ? activeInvoices.reduce((s, i) => s + i.amountPaid, 0)
      : scopedPayments.reduce((s, p) => s + p.amount, 0);
  const outstandingBalance = activeInvoices.reduce((s, i) => s + i.balanceDue, 0);
  const overdueCount = activeInvoices.filter((i) => i.status === 'overdue').length;

  const upcomingBookings = [...scopedBookings]
    .filter((b) => b.status !== 'cancelled')
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate))
    .slice(0, 6);

  const openInvoices = activeInvoices
    .filter((i) => i.balanceDue > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 5);

  const recentPayments = [...scopedPayments]
    .sort(
      (a, b) =>
        b.paymentDate.localeCompare(a.paymentDate) ||
        (b.paymentTime || '').localeCompare(a.paymentTime || '')
    )
    .slice(0, 5);

  return (
    <div className="space-y-6">
      {/* Period Selector */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <PeriodFilterBar
          period={period}
          anchorDate={anchorDate}
          onPeriodChange={setPeriod}
          onAnchorDateChange={setAnchorDate}
        />
      </section>

      {/* 4-column flat hairline-divided KPI strip */}
      <motion.section
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        aria-label="Key financial and booking metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 shadow-xs"
      >
        <div className="p-5 hover:bg-slate-50/70 transition-colors">
          <p className="text-xs font-medium text-slate-500">Active Bookings</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {activeBookings.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Across {venues.filter((v) => v.status === 'available').length} active venues
          </p>
        </div>

        <div className="p-5 hover:bg-slate-50/70 transition-colors">
          <p className="text-xs font-medium text-slate-500">Total Invoiced</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatCurrency(totalInvoiced)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {activeInvoices.length} active client invoices
          </p>
        </div>

        <div className="p-5 hover:bg-slate-50/70 transition-colors">
          <p className="text-xs font-medium text-slate-500">Collected Revenue</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {formatCurrency(totalCollected)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {totalInvoiced > 0
              ? `${Math.round((totalCollected / totalInvoiced) * 100)}% collection rate`
              : '0% collection rate'}
          </p>
        </div>

        <div className="p-5 hover:bg-slate-50/70 transition-colors">
          <p className="text-xs font-medium text-slate-500">Outstanding Receivables</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatCurrency(outstandingBalance)}
          </p>
          <p className={`mt-1 text-xs ${overdueCount > 0 ? 'text-red-700 font-medium' : 'text-slate-500'}`}>
            {overdueCount > 0 ? `${overdueCount} overdue invoice${overdueCount > 1 ? 's' : ''}` : 'All open balances current'}
          </p>
        </div>
      </motion.section>

      {/* Main 12-col split: Upcoming Bookings + Open Receivables */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Upcoming Venue Schedule</h2>
              <p className="text-xs text-slate-500 mt-0.5">Confirmed and pending reservations by date</p>
            </div>
            {canManageBookings && (
              <button
                type="button"
                onClick={() => onNavigate('bookings')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                View all bookings
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {upcomingBookings.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600">No upcoming venue bookings scheduled.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Date & Slot</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Event & Venue</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Quote & Billing</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {upcomingBookings.map((booking) => {
                    const venue = venueMap.get(booking.venueId);
                    const client = clientMap.get(booking.clientId);
                    const hasInvoice = invoicedBookingIds.has(booking.id);
                    return (
                      <tr key={booking.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          <div className="font-mono text-xs font-medium text-slate-900">
                            {formatDisplayDate(booking.eventDate)}
                          </div>
                          <div className="font-mono text-xs text-slate-500">
                            {booking.startTime}–{booking.endTime}
                          </div>
                        </td>
                        <td className="py-3 px-3.5 min-w-0">
                          <div className="font-medium text-slate-900 truncate max-w-[230px]">
                            {booking.eventTitle}
                          </div>
                          <div className="text-xs text-slate-500 truncate max-w-[230px]">
                            {venue?.name || 'Venue'} · {client?.company || client?.name || 'Client'}
                          </div>
                        </td>
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          <BookingStatusLabel status={booking.status} />
                        </td>
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <div className="font-mono text-xs font-medium text-slate-900">
                            {formatCurrency(booking.quotedTotal)}
                          </div>
                          <div className="mt-0.5">
                            {hasInvoice ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const linked = invoices.find(
                                    (i) => i.bookingId === booking.id && i.status !== 'void'
                                  );
                                  if (linked) onPreviewInvoice(linked);
                                }}
                                className="text-xs font-medium text-blue-700 hover:text-blue-900"
                              >
                                View Invoice
                              </button>
                            ) : canManageBilling ? (
                              <button
                                type="button"
                                onClick={() => onCreateInvoiceFromBooking(booking)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                              >
                                <FileText className="w-3 h-3" />
                                Create Invoice
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">Pending billing</span>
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

        <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Open Client Invoices</h2>
              <p className="text-xs text-slate-500 mt-0.5">Balances awaiting collection</p>
            </div>
            {canManageBilling && (
              <button
                type="button"
                onClick={() => onNavigate('invoices')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                All invoices
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {openInvoices.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600">All issued invoices are settled.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {openInvoices.map((inv) => {
                const client = clientMap.get(inv.clientId);
                const pctPaid =
                  inv.totalAmount > 0 ? Math.min(100, Math.round((inv.amountPaid / inv.totalAmount) * 100)) : 0;
                return (
                  <div key={inv.id} className="p-4 hover:bg-slate-50/70 transition-colors space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <button
                            type="button"
                            onClick={() => onPreviewInvoice(inv)}
                            className="font-mono font-semibold text-slate-900 hover:text-blue-700"
                          >
                            {inv.invoiceNumber}
                          </button>
                          <span aria-hidden="true">·</span>
                          <span>Due {formatDisplayDate(inv.dueDate)}</span>
                        </div>
                        <p className="text-sm font-medium text-slate-900 truncate mt-0.5">
                          {client?.company || client?.name || 'Client'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-sm font-semibold text-slate-900">
                          {formatCurrency(inv.balanceDue)}
                        </div>
                        <div className="mt-0.5">
                          <InvoiceStatusLabel status={inv.status} />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-800 rounded-full transition-all"
                          style={{ width: `${pctPaid}%` }}
                        />
                      </div>
                      {canManageBilling && (
                        <button
                          type="button"
                          onClick={() => onRecordPayment(inv)}
                          aria-label={`Record payment for ${inv.invoiceNumber}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                        >
                          <CreditCard className="w-3 h-3" />
                          Record Payment
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Recent Payment Activity + Automated Admin Sync Feed */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Recent Payments Received</h2>
              <p className="text-xs text-slate-500 mt-0.5">Latest client deposits and settlements</p>
            </div>
            {canManageBilling && (
              <button
                type="button"
                onClick={() => onNavigate('payments')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                Payment ledger
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {recentPayments.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600">No payments logged for this period.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4 whitespace-nowrap">Date &amp; Time</th>
                    <th className="py-2.5 px-4">Invoice</th>
                    <th className="py-2.5 px-4">Client</th>
                    <th className="py-2.5 px-4">Method &amp; Reference</th>
                    <th className="py-2.5 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {recentPayments.map((pay) => {
                    const inv = invoiceMap.get(pay.invoiceId);
                    const client = clientMap.get(pay.clientId);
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
                        <td className="py-3 px-4 text-slate-900">
                          {client?.company || client?.name || 'Client'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {formatPaymentMethod(pay.method)}
                          {pay.reference ? ` · ${pay.reference}` : ''}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-emerald-700 whitespace-nowrap">
                          +{formatCurrency(pay.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section
          aria-label="Automated admin updates"
          className="xl:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Automated Updates</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Client bookings &amp; payments synced automatically
            </p>
          </div>
          {activities.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600">No recent automated events.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {activities.slice(0, 6).map((act) => (
                <div key={act.id} className="p-4 flex items-start gap-3">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">{act.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{act.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
